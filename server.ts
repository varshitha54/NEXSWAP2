import 'dotenv/config';
import express from 'express';
import http from 'http';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { z } from 'zod';
import {
  and,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  ne,
  or,
  sql,
  gte,
  lte,
} from 'drizzle-orm';
import { checkDatabaseHealth, closePool, db } from './src/db/index.ts';
import {
  books,
  cartItems,
  categories,
  conversations,
  coupons,
  emailNotificationLogs,
  exchangeHistory,
  exchangeRequests,
  messages,
  notifications,
  orderItems,
  orders,
  payments,
  profiles,
  reports,
  reviews,
  userCredentials,
  userLocations,
  wishlist,
} from './src/db/schema.ts';
import { isAdminEmail } from './src/db/users.ts';
import {
  generateResetToken,
  hashPassword,
  hashResetToken,
  signSessionToken,
  verifyPassword,
} from './server/authSession.ts';
import {
  optionalAuth,
  requireAdmin,
  requireAuth,
  type AuthRequest,
} from './src/middleware/auth.ts';
import { attachWebSocketServer, emitToUser } from './server/realtime.ts';
import {
  createInAppNotification,
  runExchangeDeadlineReminders,
  sendResendEmail,
} from './server/services/emailAndReminders.ts';
import { haversineDistanceKm, roundApproxCoord } from './server/services/geo.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProd = process.env['NODE_ENV'] === 'production';
const app = express();
app.set('trust proxy', 1);

function resolvePort(): number {
  if (isProd) {
    const parsed = Number(process.env['PORT']);
    return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : 8080;
  }
  const devPort = Number(process.env['DEV_PORT']);
  return Number.isInteger(devPort) && devPort > 0 && devPort <= 65535 ? devPort : 3000;
}

const PORT = resolvePort();

app.use(express.json({ limit: '5mb' }));

// Reject overly generic wildcard CORS while permitting same-origin requests
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const requestHost = String(host).split(',')[0].trim().toLowerCase();
      if (originHost === requestHost) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
      }
    } catch {
      // ignore malformed Origin header
    }
  }
  next();
});

const safeImageUrl = (url: string): boolean => {
  if (!url) return false;
  return (
    url.startsWith('/src/assets/') ||
    url.startsWith('https://') ||
    url.startsWith('http://') ||
    url.startsWith('data:image/jpeg;base64,') ||
    url.startsWith('data:image/png;base64,') ||
    url.startsWith('data:image/webp;base64,')
  );
};

const DELIVERY_FLAT_INR = 49;
const FREE_DELIVERY_THRESHOLD = 999;

function computeDelivery(subtotal: number): number {
  if (subtotal <= 0 || subtotal >= FREE_DELIVERY_THRESHOLD) return 0;
  return DELIVERY_FLAT_INR;
}

function parsePositiveInt(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isInteger(val) && val > 0 ? val : null;
  }
  if (typeof val === 'string' && /^\d+$/.test(val.trim())) {
    const n = Number(val.trim());
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

function parseFiniteNumber(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function getPgErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const e = err as { code?: unknown; cause?: { code?: unknown } };
  if (typeof e.code === 'string') return e.code;
  if (e.cause && typeof e.cause.code === 'string') return e.cause.code;
  return undefined;
}

function makeCode(prefix: string): string {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  const stamp = Date.now().toString().slice(-5);
  return `${prefix}-${stamp}-${rand}`;
}

async function computeCouponDiscount(
  codeRaw: string | undefined,
  subtotal: number,
): Promise<{ code: string; discountInr: number; error?: string }> {
  const code = (codeRaw ?? '').trim().toUpperCase();
  if (!code) return { code: '', discountInr: 0 };
  const found = await db
    .select()
    .from(coupons)
    .where(and(eq(coupons.code, code), eq(coupons.active, true)))
    .limit(1);
  if (!found[0]) {
    return { code: '', discountInr: 0, error: 'Coupon code is invalid or inactive.' };
  }
  const c = found[0];
  if (subtotal < c.minOrderInr) {
    return {
      code: '',
      discountInr: 0,
      error: `Minimum order of ₹${c.minOrderInr} required for ${c.code}.`,
    };
  }
  const raw = Math.round((subtotal * c.discountPercent) / 100);
  return { code: c.code, discountInr: Math.min(raw, c.maxDiscountInr) };
}

function asyncHandler(
  fn: (req: AuthRequest, res: express.Response) => Promise<void>,
) {
  return (req: express.Request, res: express.Response) => {
    Promise.resolve(fn(req as AuthRequest, res)).catch((err: unknown) => {
      console.error('API route error:', err);
      const pgCode = getPgErrorCode(err);
      if (pgCode === '22P02') {
        res.status(400).json({ error: 'Invalid identifier or parameter format.' });
        return;
      }
      if (pgCode === '23505') {
        res.status(409).json({ error: 'A record with this value already exists.' });
        return;
      }
      if (pgCode === '23503') {
        res.status(400).json({ error: 'Referenced record does not exist.' });
        return;
      }
      const message =
        err instanceof Error && !err.message.includes('SQL') && !err.message.includes('Failed query')
          ? err.message
          : 'An unexpected server error occurred.';
      res.status(500).json({ error: message });
    });
  };
}

// ==================================================
// PUBLIC CONFIG & HEALTH
// ==================================================

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, status: 'healthy', timestamp: new Date().toISOString() });
});

app.get('/api/health/ready', async (_req, res) => {
  try {
    await checkDatabaseHealth();
    res.json({ ok: true, database: 'connected' });
  } catch (err) {
    console.error('Readiness check failed:', err);
    res.status(503).json({ ok: false, database: 'disconnected' });
  }
});

app.get('/api/config/public', (_req, res) => {
  const razorpayKeyId = process.env['RAZORPAY_KEY_ID']?.trim() || '';
  const razorpaySecret = process.env['RAZORPAY_KEY_SECRET']?.trim() || '';
  const resendKey = process.env['RESEND_API_KEY']?.trim() || '';
  res.json({
    razorpayConfigured: Boolean(razorpayKeyId && razorpaySecret),
    razorpayKeyId: razorpayKeyId && razorpaySecret ? razorpayKeyId : '',
    resendConfigured: Boolean(resendKey),
    deliveryFlatInr: DELIVERY_FLAT_INR,
    freeDeliveryThresholdInr: FREE_DELIVERY_THRESHOLD,
    timezone: 'Asia/Kolkata',
  });
});

// ==================================================
// CREDENTIAL AUTHENTICATION (EMAIL + PASSWORD)
// ==================================================

const registerAuthSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(180),
  password: z.string().min(6).max(128),
});

const loginAuthSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(1).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(6).max(128),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(180),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(16).max(200),
  newPassword: z.string().min(6).max(128),
});

app.post(
  '/api/auth/register',
  asyncHandler(async (req, res) => {
    const parsed = registerAuthSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please provide a valid name, email address, and password (at least 6 characters).',
      });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const fullName = parsed.data.fullName.trim();

    const [existingCred, existingProfile] = await Promise.all([
      db
        .select({ id: userCredentials.id })
        .from(userCredentials)
        .where(eq(userCredentials.email, email))
        .limit(1),
      db
        .select({ id: profiles.id })
        .from(profiles)
        .where(ilike(profiles.email, email))
        .limit(1),
    ]);

    if (existingCred[0] || existingProfile[0]) {
      res.status(409).json({
        error: 'An account with this email already exists. Try signing in instead.',
      });
      return;
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const uid = `local:${crypto.randomUUID()}`;
    const role = isAdminEmail(email) ? 'admin' : 'user';

    const createdProfile = await db.transaction(async (tx) => {
      const insertedProfiles = await tx
        .insert(profiles)
        .values({
          uid,
          email,
          fullName,
          avatarUrl: '',
          role,
        })
        .returning();
      const profile = insertedProfiles[0];
      await tx.insert(userCredentials).values({
        userId: profile.id,
        email,
        passwordHash,
      });
      return profile;
    });

    const token = signSessionToken({
      profileId: createdProfile.id,
      uid: createdProfile.uid,
      email: createdProfile.email,
      role: createdProfile.role,
    });

    res.status(201).json({ token, profile: createdProfile });
  }),
);

app.post(
  '/api/auth/login',
  asyncHandler(async (req, res) => {
    const parsed = loginAuthSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email and password.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const credRows = await db
      .select({
        id: userCredentials.id,
        userId: userCredentials.userId,
        passwordHash: userCredentials.passwordHash,
      })
      .from(userCredentials)
      .where(eq(userCredentials.email, email))
      .limit(1);

    const cred = credRows[0];
    if (!cred) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const valid = await verifyPassword(parsed.data.password, cred.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const profileRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.id, cred.userId))
      .limit(1);
    const profile = profileRows[0];
    if (!profile) {
      res.status(401).json({ error: 'Account profile not found.' });
      return;
    }
    if (profile.isSuspended) {
      res.status(403).json({ error: 'This account has been suspended.' });
      return;
    }

    const token = signSessionToken({
      profileId: profile.id,
      uid: profile.uid,
      email: profile.email,
      role: profile.role,
    });

    res.json({ token, profile });
  }),
);

app.post(
  '/api/auth/change-password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please enter your current password and a new password (at least 6 characters).',
      });
      return;
    }

    const credRows = await db
      .select()
      .from(userCredentials)
      .where(eq(userCredentials.userId, req.profile!.id))
      .limit(1);
    const cred = credRows[0];
    if (!cred) {
      res.status(400).json({
        error: 'Password login is not configured for this account.',
      });
      return;
    }

    const matches = await verifyPassword(parsed.data.currentPassword, cred.passwordHash);
    if (!matches) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const nextHash = await hashPassword(parsed.data.newPassword);
    await db
      .update(userCredentials)
      .set({
        passwordHash: nextHash,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(userCredentials.id, cred.id));

    res.json({ ok: true });
  }),
);

app.post(
  '/api/auth/forgot-password',
  asyncHandler(async (req, res) => {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const credRows = await db
      .select({ id: userCredentials.id })
      .from(userCredentials)
      .where(eq(userCredentials.email, email))
      .limit(1);

    if (credRows[0]) {
      const { rawToken, tokenHash } = generateResetToken();
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await db
        .update(userCredentials)
        .set({
          resetTokenHash: tokenHash,
          resetTokenExpiresAt: expiresAt,
          updatedAt: new Date(),
        })
        .where(eq(userCredentials.id, credRows[0].id));

      const appUrl = (process.env['APP_URL'] ?? '').replace(/\/$/, '');
      const resetLink = appUrl ? `${appUrl}/?resetToken=${encodeURIComponent(rawToken)}` : rawToken;
      await sendResendEmail({
        to: email,
        subject: 'NexSwap – Reset Your Password',
        text: `Use this link or code within 1 hour to reset your NexSwap password: ${resetLink}`,
        html: `<p>Use the link or code below within 1 hour to reset your NexSwap password:</p><p><code>${resetLink}</code></p>`,
      });
    }

    res.json({
      ok: true,
      message: 'If an account exists for that email, password reset instructions have been sent.',
    });
  }),
);

app.post(
  '/api/auth/reset-password',
  asyncHandler(async (req, res) => {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please provide a valid reset token and new password (at least 6 characters).',
      });
      return;
    }

    const tokenHash = hashResetToken(parsed.data.token);
    const rows = await db
      .select()
      .from(userCredentials)
      .where(eq(userCredentials.resetTokenHash, tokenHash))
      .limit(1);

    const cred = rows[0];
    if (
      !cred ||
      !cred.resetTokenExpiresAt ||
      cred.resetTokenExpiresAt.getTime() < Date.now()
    ) {
      res.status(400).json({ error: 'This password reset link is invalid or expired.' });
      return;
    }

    const nextHash = await hashPassword(parsed.data.newPassword);
    await db
      .update(userCredentials)
      .set({
        passwordHash: nextHash,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(userCredentials.id, cred.id));

    res.json({ ok: true });
  }),
);

// ==================================================
// PROFILE & LOCATION
// ==================================================

app.get(
  '/api/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const profile = req.profile!;
    const loc = await db
      .select()
      .from(userLocations)
      .where(eq(userLocations.userId, profile.id))
      .limit(1);

    const [unreadNotif] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, profile.id), eq(notifications.isRead, false)));

    const myConvos = await db
      .select({ id: conversations.id })
      .from(conversations)
      .where(
        or(
          eq(conversations.participantAId, profile.id),
          eq(conversations.participantBId, profile.id),
        ),
      );
    let unreadMessages = 0;
    if (myConvos.length > 0) {
      const ids = myConvos.map((c) => c.id);
      const [mCount] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(messages)
        .where(
          and(
            inArray(messages.conversationId, ids),
            ne(messages.senderId, profile.id),
            sql`${messages.readAt} IS NULL`,
          ),
        );
      unreadMessages = mCount?.count ?? 0;
    }

    res.json({
      profile: {
        id: profile.id,
        uid: profile.uid,
        email: profile.email,
        fullName: profile.fullName,
        phone: profile.phone,
        bio: profile.bio,
        avatarUrl: profile.avatarUrl,
        role: profile.role,
        isSuspended: profile.isSuspended,
        locationLabel: profile.locationLabel,
        shareLocation: profile.shareLocation,
        createdAt: profile.createdAt,
      },
      location: loc[0]
        ? {
            latitude: loc[0].latitude,
            longitude: loc[0].longitude,
            approximateArea: loc[0].approximateArea,
            sharingEnabled: loc[0].sharingEnabled,
            updatedAt: loc[0].updatedAt,
          }
        : null,
      unreadNotifications: unreadNotif?.count ?? 0,
      unreadMessages,
    });
  }),
);

const profileUpdateSchema = z.object({
  fullName: z.string().min(1).max(80).optional(),
  phone: z.string().max(24).optional(),
  bio: z.string().max(400).optional(),
  avatarUrl: z.string().max(2500000).optional(),
  locationLabel: z.string().max(120).optional(),
  shareLocation: z.boolean().optional(),
});

app.patch(
  '/api/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = profileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile details.' });
      return;
    }
    const data = parsed.data;
    if (data.avatarUrl !== undefined && data.avatarUrl !== '' && !safeImageUrl(data.avatarUrl)) {
      res.status(400).json({ error: 'Unsupported avatar image format.' });
      return;
    }

    const updated = await db
      .update(profiles)
      .set({
        ...(data.fullName !== undefined ? { fullName: data.fullName.trim() } : {}),
        ...(data.phone !== undefined ? { phone: data.phone.trim() } : {}),
        ...(data.bio !== undefined ? { bio: data.bio.trim() } : {}),
        ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
        ...(data.locationLabel !== undefined ? { locationLabel: data.locationLabel.trim() } : {}),
        ...(data.shareLocation !== undefined ? { shareLocation: data.shareLocation } : {}),
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, req.profile!.id))
      .returning();

    res.json({ profile: updated[0] });
  }),
);

const locationUpdateSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  approximateArea: z.string().max(120).optional(),
  sharingEnabled: z.boolean(),
});

app.post(
  '/api/me/location',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = locationUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid coordinates are required.' });
      return;
    }
    const { latitude, longitude, approximateArea, sharingEnabled } = parsed.data;
    const area = approximateArea?.trim() || req.profile!.locationLabel || 'Shared Area';

    const saved = await db
      .insert(userLocations)
      .values({
        userId: req.profile!.id,
        latitude,
        longitude,
        approximateArea: area,
        sharingEnabled,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userLocations.userId,
        set: {
          latitude,
          longitude,
          approximateArea: area,
          sharingEnabled,
          updatedAt: new Date(),
        },
      })
      .returning();

    await db
      .update(profiles)
      .set({
        shareLocation: sharingEnabled,
        locationLabel: area,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, req.profile!.id));

    res.json({ location: saved[0] });
  }),
);

app.delete(
  '/api/me/location',
  requireAuth,
  asyncHandler(async (req, res) => {
    await db
      .update(userLocations)
      .set({ sharingEnabled: false, updatedAt: new Date() })
      .where(eq(userLocations.userId, req.profile!.id));
    await db
      .update(profiles)
      .set({ shareLocation: false, updatedAt: new Date() })
      .where(eq(profiles.id, req.profile!.id));
    res.json({ ok: true });
  }),
);

// ==================================================
// CATEGORIES & BOOKS
// ==================================================

app.get(
  '/api/categories',
  asyncHandler(async (_req, res) => {
    const rows = await db.select().from(categories).orderBy(categories.name);
    res.json({ categories: rows });
  }),
);

app.get(
  '/api/books',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const categorySlug = String(req.query.category ?? '').trim();
    const condition = String(req.query.condition ?? '').trim();
    const listingType = String(req.query.listingType ?? '').trim();
    const minPrice = parseFiniteNumber(req.query.minPrice);
    const maxPrice = parseFiniteNumber(req.query.maxPrice);
    const sort = String(req.query.sort ?? 'latest').trim();
    const mine = req.query.mine === 'true';
    const userLat = parseFiniteNumber(req.query.lat);
    const userLng = parseFiniteNumber(req.query.lng);
    const radiusKm = parseFiniteNumber(req.query.radiusKm);

    if (mine && !req.profile) {
      res.status(401).json({ error: 'Authentication required to view your listings.' });
      return;
    }

    const conditions = [];
    if (mine && req.profile) {
      conditions.push(eq(books.sellerId, req.profile.id));
      conditions.push(ne(books.status, 'removed'));
    } else {
      conditions.push(eq(books.status, 'available'));
    }

    if (q) {
      const pattern = `%${q}%`;
      conditions.push(
        or(
          ilike(books.title, pattern),
          ilike(books.author, pattern),
          ilike(books.isbn, pattern),
          ilike(books.locationLabel, pattern),
        ),
      );
    }

    if (condition && ['New', 'Like New', 'Good', 'Fair'].includes(condition)) {
      conditions.push(eq(books.condition, condition));
    }

    if (listingType === 'sell') {
      conditions.push(inArray(books.listingType, ['sell', 'both']));
    } else if (listingType === 'exchange') {
      conditions.push(inArray(books.listingType, ['exchange', 'both']));
    }

    if (minPrice !== null && Number.isFinite(minPrice) && minPrice >= 0) {
      conditions.push(gte(books.priceInr, minPrice));
    }
    if (maxPrice !== null && Number.isFinite(maxPrice) && maxPrice > 0) {
      conditions.push(lte(books.priceInr, maxPrice));
    }

    const rows = await db
      .select({
        id: books.id,
        sellerId: books.sellerId,
        sellerName: profiles.fullName,
        sellerAvatar: profiles.avatarUrl,
        sellerLocation: profiles.locationLabel,
        categoryId: books.categoryId,
        categoryName: categories.name,
        categorySlug: categories.slug,
        title: books.title,
        author: books.author,
        isbn: books.isbn,
        description: books.description,
        condition: books.condition,
        priceInr: books.priceInr,
        quantity: books.quantity,
        listingType: books.listingType,
        status: books.status,
        images: books.images,
        locationLabel: books.locationLabel,
        latitude: books.latitude,
        longitude: books.longitude,
        createdAt: books.createdAt,
        updatedAt: books.updatedAt,
      })
      .from(books)
      .innerJoin(profiles, eq(books.sellerId, profiles.id))
      .leftJoin(categories, eq(books.categoryId, categories.id))
      .where(and(...conditions))
      .orderBy(desc(books.createdAt));

    // Fetch seller average ratings & book average ratings
    const [sellerRatingRows, bookRatingRows] = await Promise.all([
      db
        .select({
          targetUserId: reviews.targetUserId,
          avgRating: sql<number>`ROUND(AVG(${reviews.rating})::numeric, 1)::float`,
          reviewCount: sql<number>`count(*)::int`,
        })
        .from(reviews)
        .groupBy(reviews.targetUserId),
      db
        .select({
          bookId: reviews.bookId,
          avgRating: sql<number>`ROUND(AVG(${reviews.rating})::numeric, 1)::float`,
          reviewCount: sql<number>`count(*)::int`,
        })
        .from(reviews)
        .where(isNotNull(reviews.bookId))
        .groupBy(reviews.bookId),
    ]);

    const ratingMap = new Map(sellerRatingRows.map((r) => [r.targetUserId, r]));
    const bookRatingMap = new Map(bookRatingRows.map((r) => [r.bookId, r]));

    let enriched = rows
      .filter((r) => !categorySlug || r.categorySlug === categorySlug)
      .map((r) => {
        const approxLat = roundApproxCoord(r.latitude);
        const approxLng = roundApproxCoord(r.longitude);
        const distanceKm =
          userLat !== null &&
          userLng !== null &&
          Number.isFinite(userLat) &&
          Number.isFinite(userLng) &&
          approxLat !== null &&
          approxLng !== null
            ? haversineDistanceKm(userLat, userLng, approxLat, approxLng)
            : null;
        const rating = ratingMap.get(r.sellerId);
        const bRating = bookRatingMap.get(r.id);
        return {
          ...r,
          latitude: approxLat,
          longitude: approxLng,
          distanceKm,
          sellerRating: rating?.avgRating ?? null,
          sellerReviewCount: rating?.reviewCount ?? 0,
          avgRating: bRating?.avgRating ?? null,
          reviewCount: bRating?.reviewCount ?? 0,
        };
      });

    if (
      radiusKm !== null &&
      radiusKm > 0 &&
      userLat !== null &&
      userLng !== null
    ) {
      enriched = enriched.filter(
        (b) => b.distanceKm !== null && b.distanceKm <= radiusKm,
      );
    }

    if (sort === 'price_asc') {
      enriched.sort((a, b) => a.priceInr - b.priceInr);
    } else if (sort === 'price_desc') {
      enriched.sort((a, b) => b.priceInr - a.priceInr);
    } else if (sort === 'nearest') {
      enriched.sort((a, b) => (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999));
    }

    res.json({ books: enriched });
  }),
);

app.get(
  '/api/books/recommendations',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const userLat = parseFiniteNumber(req.query.lat);
    const userLng = parseFiniteNumber(req.query.lng);

    const available = await db
      .select({
        id: books.id,
        sellerId: books.sellerId,
        sellerName: profiles.fullName,
        categoryId: books.categoryId,
        categoryName: categories.name,
        categorySlug: categories.slug,
        title: books.title,
        author: books.author,
        condition: books.condition,
        priceInr: books.priceInr,
        quantity: books.quantity,
        listingType: books.listingType,
        status: books.status,
        images: books.images,
        locationLabel: books.locationLabel,
        latitude: books.latitude,
        longitude: books.longitude,
        createdAt: books.createdAt,
      })
      .from(books)
      .innerJoin(profiles, eq(books.sellerId, profiles.id))
      .leftJoin(categories, eq(books.categoryId, categories.id))
      .where(eq(books.status, 'available'))
      .orderBy(desc(books.createdAt))
      .limit(24);

    const bookRatingRows = await db
      .select({
        bookId: reviews.bookId,
        avgRating: sql<number>`ROUND(AVG(${reviews.rating})::numeric, 1)::float`,
        reviewCount: sql<number>`count(*)::int`,
      })
      .from(reviews)
      .where(isNotNull(reviews.bookId))
      .groupBy(reviews.bookId);
    const bookRatingMap = new Map(bookRatingRows.map((r) => [r.bookId, r]));

    const mapped = available.map((b) => {
      const approxLat = roundApproxCoord(b.latitude);
      const approxLng = roundApproxCoord(b.longitude);
      const distanceKm =
        userLat !== null && userLng !== null && approxLat !== null && approxLng !== null
          ? haversineDistanceKm(userLat, userLng, approxLat, approxLng)
          : null;
      const bRating = bookRatingMap.get(b.id);
      return {
        ...b,
        latitude: approxLat,
        longitude: approxLng,
        distanceKm,
        avgRating: bRating?.avgRating ?? null,
        reviewCount: bRating?.reviewCount ?? 0,
      };
    });

    const exchangeNearby = mapped.filter(
      (b) => b.listingType === 'exchange' || b.listingType === 'both',
    );

    if (userLat !== null && userLng !== null) {
      exchangeNearby.sort((a, b) => (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999));
    }

    const nearbySorted = [...mapped];
    if (userLat !== null && userLng !== null) {
      nearbySorted.sort((a, b) => (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999));
    }

    res.json({
      nearbyBooks: nearbySorted.slice(0, 6),
      nearbyExchanges: exchangeNearby.slice(0, 6),
      recentlyListed: mapped.slice(0, 6),
    });
  }),
);

app.get(
  '/api/books/:id',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid book ID.' });
      return;
    }

    const rows = await db
      .select({
        id: books.id,
        sellerId: books.sellerId,
        sellerName: profiles.fullName,
        sellerBio: profiles.bio,
        sellerAvatar: profiles.avatarUrl,
        sellerLocation: profiles.locationLabel,
        categoryId: books.categoryId,
        categoryName: categories.name,
        categorySlug: categories.slug,
        title: books.title,
        author: books.author,
        isbn: books.isbn,
        description: books.description,
        condition: books.condition,
        priceInr: books.priceInr,
        quantity: books.quantity,
        listingType: books.listingType,
        status: books.status,
        images: books.images,
        locationLabel: books.locationLabel,
        latitude: books.latitude,
        longitude: books.longitude,
        createdAt: books.createdAt,
        updatedAt: books.updatedAt,
      })
      .from(books)
      .innerJoin(profiles, eq(books.sellerId, profiles.id))
      .leftJoin(categories, eq(books.categoryId, categories.id))
      .where(eq(books.id, id))
      .limit(1);

    if (!rows[0] || rows[0].status === 'removed') {
      res.status(404).json({ error: 'Book listing not found.' });
      return;
    }

    const book = rows[0];
    const [bookReviews, sellerReviews] = await Promise.all([
      db
        .select({
          id: reviews.id,
          reviewerId: reviews.reviewerId,
          targetUserId: reviews.targetUserId,
          bookId: reviews.bookId,
          orderId: reviews.orderId,
          exchangeId: reviews.exchangeId,
          rating: reviews.rating,
          comment: reviews.comment,
          createdAt: reviews.createdAt,
          reviewerName: profiles.fullName,
        })
        .from(reviews)
        .innerJoin(profiles, eq(reviews.reviewerId, profiles.id))
        .where(eq(reviews.bookId, book.id))
        .orderBy(desc(reviews.createdAt))
        .limit(50),
      db
        .select({
          id: reviews.id,
          reviewerId: reviews.reviewerId,
          targetUserId: reviews.targetUserId,
          bookId: reviews.bookId,
          orderId: reviews.orderId,
          exchangeId: reviews.exchangeId,
          rating: reviews.rating,
          comment: reviews.comment,
          createdAt: reviews.createdAt,
          reviewerName: profiles.fullName,
        })
        .from(reviews)
        .innerJoin(profiles, eq(reviews.reviewerId, profiles.id))
        .where(eq(reviews.targetUserId, book.sellerId))
        .orderBy(desc(reviews.createdAt))
        .limit(20),
    ]);

    const sellerAvgRating =
      sellerReviews.length > 0
        ? Math.round(
            (sellerReviews.reduce((acc, r) => acc + r.rating, 0) /
              sellerReviews.length) *
              10,
          ) / 10
        : null;

    const bookAvgRating =
      bookReviews.length > 0
        ? Math.round(
            (bookReviews.reduce((acc, r) => acc + r.rating, 0) /
              bookReviews.length) *
              10,
          ) / 10
        : null;

    const similar = book.categoryId
      ? await db
          .select({
            id: books.id,
            title: books.title,
            author: books.author,
            priceInr: books.priceInr,
            condition: books.condition,
            listingType: books.listingType,
            images: books.images,
            locationLabel: books.locationLabel,
          })
          .from(books)
          .where(
            and(
              eq(books.categoryId, book.categoryId),
              ne(books.id, book.id),
              eq(books.status, 'available'),
            ),
          )
          .limit(3)
      : [];

    res.json({
      book: {
        ...book,
        latitude: roundApproxCoord(book.latitude),
        longitude: roundApproxCoord(book.longitude),
        sellerRating: sellerAvgRating,
        sellerReviewCount: sellerReviews.length,
        avgRating: bookAvgRating,
        reviewCount: bookReviews.length,
      },
      reviews: bookReviews,
      sellerReviews,
      similar,
    });
  }),
);

const createBookSchema = z.object({
  title: z.string().min(2).max(160),
  author: z.string().min(2).max(120),
  isbn: z.string().max(40).optional(),
  categoryId: z.number().int().positive().nullable().optional(),
  description: z.string().max(2000).optional(),
  condition: z.enum(['New', 'Like New', 'Good', 'Fair']),
  priceInr: z.number().int().min(0).max(100000),
  quantity: z.number().int().min(1).max(100),
  listingType: z.enum(['sell', 'exchange', 'both']),
  images: z.array(z.string()).max(4).optional(),
  locationLabel: z.string().min(2).max(120),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
});

app.post(
  '/api/books',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = createBookSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required book listing fields.' });
      return;
    }
    const d = parsed.data;
    const safeImages = (d.images ?? []).filter((img) => safeImageUrl(img));

    if (d.categoryId !== undefined && d.categoryId !== null) {
      const cat = await db
        .select({ id: categories.id })
        .from(categories)
        .where(eq(categories.id, d.categoryId))
        .limit(1);
      if (!cat[0]) {
        res.status(400).json({ error: 'Selected category does not exist.' });
        return;
      }
    }

    const inserted = await db
      .insert(books)
      .values({
        sellerId: req.profile!.id,
        categoryId: d.categoryId ?? null,
        title: d.title.trim(),
        author: d.author.trim(),
        isbn: (d.isbn ?? '').trim(),
        description: (d.description ?? '').trim(),
        condition: d.condition,
        priceInr: d.priceInr,
        quantity: d.quantity,
        listingType: d.listingType,
        status: 'available',
        images: safeImages,
        locationLabel: d.locationLabel.trim(),
        latitude: d.latitude ?? null,
        longitude: d.longitude ?? null,
      })
      .returning();

    res.status(201).json({ book: inserted[0] });
  }),
);

const updateBookSchema = createBookSchema.partial().extend({
  status: z.enum(['available', 'reserved', 'sold']).optional(),
});

app.patch(
  '/api/books/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid book ID.' });
      return;
    }
    const existingRows = await db
      .select()
      .from(books)
      .where(eq(books.id, id))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'Book not found.' });
      return;
    }
    if (existing.sellerId !== req.profile!.id && req.profile!.role !== 'admin') {
      res.status(403).json({ error: 'You can only edit your own listings.' });
      return;
    }

    const parsed = updateBookSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid book update fields.' });
      return;
    }
    const d = parsed.data;
    if (d.categoryId !== undefined && d.categoryId !== null) {
      const cat = await db
        .select({ id: categories.id })
        .from(categories)
        .where(eq(categories.id, d.categoryId))
        .limit(1);
      if (!cat[0]) {
        res.status(400).json({ error: 'Selected category does not exist.' });
        return;
      }
    }
    const nextImages = d.images ? d.images.filter((i) => safeImageUrl(i)) : undefined;

    const nextStatus =
      d.quantity !== undefined && d.quantity === 0
        ? 'sold'
        : d.status ?? (d.quantity && d.quantity > 0 && existing.status === 'sold' ? 'available' : existing.status);

    const updated = await db
      .update(books)
      .set({
        ...(d.title !== undefined ? { title: d.title.trim() } : {}),
        ...(d.author !== undefined ? { author: d.author.trim() } : {}),
        ...(d.isbn !== undefined ? { isbn: d.isbn.trim() } : {}),
        ...(d.categoryId !== undefined ? { categoryId: d.categoryId } : {}),
        ...(d.description !== undefined ? { description: d.description.trim() } : {}),
        ...(d.condition !== undefined ? { condition: d.condition } : {}),
        ...(d.priceInr !== undefined ? { priceInr: d.priceInr } : {}),
        ...(d.quantity !== undefined ? { quantity: d.quantity } : {}),
        ...(d.listingType !== undefined ? { listingType: d.listingType } : {}),
        ...(nextImages !== undefined ? { images: nextImages } : {}),
        ...(d.locationLabel !== undefined ? { locationLabel: d.locationLabel.trim() } : {}),
        ...(d.latitude !== undefined ? { latitude: d.latitude } : {}),
        ...(d.longitude !== undefined ? { longitude: d.longitude } : {}),
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(eq(books.id, id))
      .returning();

    // Wishlist price-change & restock alerts
    const watchers = await db
      .select()
      .from(wishlist)
      .where(eq(wishlist.bookId, id));
    if (watchers.length > 0) {
      if (d.priceInr !== undefined && d.priceInr !== existing.priceInr) {
        for (const w of watchers) {
          await createInAppNotification({
            userId: w.userId,
            type: 'wishlist_price',
            title: 'Wishlist Price Updated',
            message: `${existing.title} changed from ₹${existing.priceInr} to ₹${d.priceInr}.`,
            linkType: 'book',
            linkId: id,
          });
        }
      }
      if (existing.status !== 'available' && nextStatus === 'available') {
        for (const w of watchers) {
          await createInAppNotification({
            userId: w.userId,
            type: 'wishlist_available',
            title: 'Wishlist Book Available',
            message: `${existing.title} is back in stock.`,
            linkType: 'book',
            linkId: id,
          });
        }
      }
    }

    res.json({ book: updated[0] });
  }),
);

app.delete(
  '/api/books/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid book ID.' });
      return;
    }
    const existingRows = await db
      .select()
      .from(books)
      .where(eq(books.id, id))
      .limit(1);
    if (!existingRows[0]) {
      res.status(404).json({ error: 'Book not found.' });
      return;
    }
    if (existingRows[0].sellerId !== req.profile!.id && req.profile!.role !== 'admin') {
      res.status(403).json({ error: 'You can only delete your own listings.' });
      return;
    }
    await db
      .update(books)
      .set({ status: 'removed', updatedAt: new Date() })
      .where(eq(books.id, id));
    res.json({ ok: true });
  }),
);

// ==================================================
// WISHLIST
// ==================================================

app.get(
  '/api/wishlist',
  requireAuth,
  asyncHandler(async (req, res) => {
    const rows = await db
      .select({
        wishlistId: wishlist.id,
        savedPriceInr: wishlist.savedPriceInr,
        savedAt: wishlist.createdAt,
        id: books.id,
        title: books.title,
        author: books.author,
        priceInr: books.priceInr,
        condition: books.condition,
        quantity: books.quantity,
        status: books.status,
        listingType: books.listingType,
        images: books.images,
        locationLabel: books.locationLabel,
        sellerId: books.sellerId,
        sellerName: profiles.fullName,
      })
      .from(wishlist)
      .innerJoin(books, eq(wishlist.bookId, books.id))
      .innerJoin(profiles, eq(books.sellerId, profiles.id))
      .where(eq(wishlist.userId, req.profile!.id))
      .orderBy(desc(wishlist.createdAt));

    res.json({ items: rows });
  }),
);

app.post(
  '/api/wishlist',
  requireAuth,
  asyncHandler(async (req, res) => {
    const bookId = Number(req.body?.bookId);
    if (!Number.isInteger(bookId) || bookId <= 0) {
      res.status(400).json({ error: 'Invalid book ID.' });
      return;
    }
    const bookRows = await db
      .select({ id: books.id, priceInr: books.priceInr })
      .from(books)
      .where(eq(books.id, bookId))
      .limit(1);
    if (!bookRows[0]) {
      res.status(404).json({ error: 'Book not found.' });
      return;
    }
    await db
      .insert(wishlist)
      .values({
        userId: req.profile!.id,
        bookId,
        savedPriceInr: bookRows[0].priceInr,
      })
      .onConflictDoNothing();
    res.status(201).json({ ok: true });
  }),
);

app.delete(
  '/api/wishlist/:bookId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const bookId = parsePositiveInt(req.params.bookId);
    if (!bookId) {
      res.status(400).json({ error: 'Invalid book ID.' });
      return;
    }
    await db
      .delete(wishlist)
      .where(
        and(eq(wishlist.userId, req.profile!.id), eq(wishlist.bookId, bookId)),
      );
    res.json({ ok: true });
  }),
);

// ==================================================
// CART & COUPONS
// ==================================================

async function fetchUserCart(userId: number, couponCode?: string) {
  const rows = await db
    .select({
      cartItemId: cartItems.id,
      bookId: books.id,
      quantity: cartItems.quantity,
      title: books.title,
      author: books.author,
      priceInr: books.priceInr,
      availableQuantity: books.quantity,
      status: books.status,
      listingType: books.listingType,
      condition: books.condition,
      images: books.images,
      sellerId: books.sellerId,
      sellerName: profiles.fullName,
    })
    .from(cartItems)
    .innerJoin(books, eq(cartItems.bookId, books.id))
    .innerJoin(profiles, eq(books.sellerId, profiles.id))
    .where(eq(cartItems.userId, userId))
    .orderBy(desc(cartItems.createdAt));

  const subtotalInr = rows.reduce((sum, r) => sum + r.priceInr * r.quantity, 0);
  const deliveryInr = computeDelivery(subtotalInr);
  const couponResult = await computeCouponDiscount(couponCode, subtotalInr);
  const totalInr = Math.max(0, subtotalInr + deliveryInr - couponResult.discountInr);

  return {
    items: rows,
    subtotalInr,
    deliveryInr,
    discountInr: couponResult.discountInr,
    appliedCoupon: couponResult.code,
    couponError: couponResult.error ?? '',
    totalInr,
  };
}

app.get(
  '/api/cart',
  requireAuth,
  asyncHandler(async (req, res) => {
    const coupon = String(req.query.coupon ?? '');
    const summary = await fetchUserCart(req.profile!.id, coupon);
    res.json(summary);
  }),
);

app.post(
  '/api/cart',
  requireAuth,
  asyncHandler(async (req, res) => {
    const bookId = parsePositiveInt(req.body?.bookId);
    const rawQty = req.body?.quantity === undefined ? 1 : Number(req.body.quantity);
    if (!bookId) {
      res.status(400).json({ error: 'Valid book ID is required.' });
      return;
    }
    if (!Number.isInteger(rawQty) || rawQty < 1 || rawQty > 50) {
      res.status(400).json({ error: 'Quantity must be a positive whole number.' });
      return;
    }
    const addQty = rawQty;
    const bookRows = await db
      .select()
      .from(books)
      .where(eq(books.id, bookId))
      .limit(1);
    const book = bookRows[0];
    if (!book || book.status !== 'available' || book.quantity < 1) {
      res.status(400).json({ error: 'This book is currently unavailable.' });
      return;
    }
    if (book.listingType === 'exchange') {
      res.status(400).json({ error: 'This book is listed for exchange only.' });
      return;
    }
    if (book.sellerId === req.profile!.id) {
      res.status(400).json({ error: 'You cannot add your own listing to the cart.' });
      return;
    }

    const existing = await db
      .select()
      .from(cartItems)
      .where(
        and(eq(cartItems.userId, req.profile!.id), eq(cartItems.bookId, bookId)),
      )
      .limit(1);

    const nextQty = Math.min(book.quantity, (existing[0]?.quantity ?? 0) + addQty);
    await db
      .insert(cartItems)
      .values({ userId: req.profile!.id, bookId, quantity: nextQty })
      .onConflictDoUpdate({
        target: [cartItems.userId, cartItems.bookId],
        set: { quantity: nextQty },
      });

    const summary = await fetchUserCart(req.profile!.id);
    res.status(201).json(summary);
  }),
);

app.patch(
  '/api/cart/:bookId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const bookId = parsePositiveInt(req.params.bookId);
    if (!bookId) {
      res.status(400).json({ error: 'Invalid book ID.' });
      return;
    }
    const qty = Number(req.body?.quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      res.status(400).json({ error: 'Quantity must be at least 1.' });
      return;
    }
    const bookRows = await db
      .select({ quantity: books.quantity, status: books.status })
      .from(books)
      .where(eq(books.id, bookId))
      .limit(1);
    if (!bookRows[0] || bookRows[0].status !== 'available') {
      res.status(400).json({ error: 'Book is no longer available.' });
      return;
    }
    const capped = Math.min(qty, bookRows[0].quantity);
    await db
      .update(cartItems)
      .set({ quantity: capped })
      .where(
        and(eq(cartItems.userId, req.profile!.id), eq(cartItems.bookId, bookId)),
      );
    res.json(await fetchUserCart(req.profile!.id));
  }),
);

app.delete(
  '/api/cart/:bookId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const bookId = parsePositiveInt(req.params.bookId);
    if (!bookId) {
      res.status(400).json({ error: 'Invalid book ID.' });
      return;
    }
    await db
      .delete(cartItems)
      .where(
        and(eq(cartItems.userId, req.profile!.id), eq(cartItems.bookId, bookId)),
      );
    res.json(await fetchUserCart(req.profile!.id));
  }),
);

// ==================================================
// ORDERS & PAYMENTS (RAZORPAY + SERVER-VERIFIED COD)
// ==================================================

const checkoutSchema = z.object({
  shippingName: z.string().min(2).max(120),
  shippingPhone: z.string().min(7).max(20),
  shippingAddress: z.string().min(5).max(300),
  shippingPostalCode: z.string().min(4).max(16),
  couponCode: z.string().max(40).optional(),
});

async function finalizeOrderInventoryAndNotifications(orderId: number) {
  const orderRows = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  const order = orderRows[0];
  if (!order) return;

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));

  for (const item of items) {
    if (!item.bookId) continue;
    await db
      .update(books)
      .set({
        quantity: sql`GREATEST(0, ${books.quantity} - ${item.quantity})`,
        status: sql`CASE WHEN ${books.quantity} - ${item.quantity} <= 0 THEN 'sold' ELSE 'available' END`,
        updatedAt: new Date(),
      })
      .where(eq(books.id, item.bookId));

    if (item.sellerId) {
      await createInAppNotification({
        userId: item.sellerId,
        type: 'order_sale',
        title: 'New Book Purchase',
        message: `${item.quantity}× "${item.title}" purchased in order ${order.orderNumber}.`,
        linkType: 'order',
        linkId: order.id,
      });
    }
  }

  await db.delete(cartItems).where(eq(cartItems.userId, order.buyerId));

  await createInAppNotification({
    userId: order.buyerId,
    type: 'order_confirmed',
    title: 'Order Confirmed',
    message: `Order ${order.orderNumber} for ₹${order.totalInr} has been confirmed.`,
    linkType: 'order',
    linkId: order.id,
  });
}

app.post(
  '/api/payments/razorpay/create-order',
  requireAuth,
  asyncHandler(async (req, res) => {
    const keyId = process.env['RAZORPAY_KEY_ID']?.trim();
    const keySecret = process.env['RAZORPAY_KEY_SECRET']?.trim();
    if (!keyId || !keySecret) {
      res.status(503).json({
        configured: false,
        error:
          'Razorpay test keys are not configured yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Settings → Secrets to enable online card/UPI checkout, or place your order via Cash on Delivery.',
      });
      return;
    }

    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all shipping details.' });
      return;
    }

    const cart = await fetchUserCart(req.profile!.id, parsed.data.couponCode);
    if (cart.items.length === 0) {
      res.status(400).json({ error: 'Your cart is empty.' });
      return;
    }
    for (const item of cart.items) {
      if (item.sellerId === req.profile!.id) {
        res.status(400).json({ error: `You cannot purchase your own listing "${item.title}".` });
        return;
      }
      if (item.status !== 'available' || item.availableQuantity < item.quantity) {
        res.status(400).json({
          error: `"${item.title}" no longer has sufficient stock.`,
        });
        return;
      }
    }

    const orderNumber = makeCode('NXO');
    const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const rpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: cart.totalInr * 100,
        currency: 'INR',
        receipt: orderNumber,
      }),
    });

    if (!rpRes.ok) {
      const errText = await rpRes.text();
      console.error('Razorpay order create error:', errText);
      res.status(502).json({ error: 'Could not initialize payment gateway order.' });
      return;
    }
    const rpOrder = (await rpRes.json()) as { id: string; amount: number; currency: string };

    const insertedOrder = await db
      .insert(orders)
      .values({
        orderNumber,
        buyerId: req.profile!.id,
        subtotalInr: cart.subtotalInr,
        deliveryInr: cart.deliveryInr,
        discountInr: cart.discountInr,
        totalInr: cart.totalInr,
        couponCode: cart.appliedCoupon,
        shippingName: parsed.data.shippingName.trim(),
        shippingPhone: parsed.data.shippingPhone.trim(),
        shippingAddress: parsed.data.shippingAddress.trim(),
        shippingPostalCode: parsed.data.shippingPostalCode.trim(),
        status: 'pending_payment',
      })
      .returning();
    const order = insertedOrder[0];

    await db.insert(orderItems).values(
      cart.items.map((item) => ({
        orderId: order.id,
        bookId: item.bookId,
        sellerId: item.sellerId,
        title: item.title,
        priceInr: item.priceInr,
        quantity: item.quantity,
      })),
    );

    await db.insert(payments).values({
      orderId: order.id,
      userId: req.profile!.id,
      provider: 'razorpay',
      razorpayOrderId: rpOrder.id,
      amountInr: cart.totalInr,
      status: 'created',
      receiptNumber: makeCode('RCP'),
    });

    res.json({
      configured: true,
      keyId,
      razorpayOrderId: rpOrder.id,
      amount: rpOrder.amount,
      currency: rpOrder.currency,
      orderId: order.id,
      orderNumber: order.orderNumber,
    });
  }),
);

app.post(
  '/api/payments/razorpay/verify',
  requireAuth,
  asyncHandler(async (req, res) => {
    const keySecret = process.env['RAZORPAY_KEY_SECRET']?.trim();
    if (!keySecret) {
      res.status(503).json({ error: 'Razorpay secret is not configured.' });
      return;
    }

    const schema = z.object({
      orderId: z.number().int().positive(),
      razorpay_order_id: z.string().min(1),
      razorpay_payment_id: z.string().min(1),
      razorpay_signature: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment verification payload.' });
      return;
    }

    const payRows = await db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.orderId, parsed.data.orderId),
          eq(payments.userId, req.profile!.id),
          eq(payments.razorpayOrderId, parsed.data.razorpay_order_id),
        ),
      )
      .limit(1);

    const payment = payRows[0];
    if (!payment) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }
    if (payment.status === 'verified') {
      res.json({ ok: true, alreadyVerified: true, orderId: payment.orderId });
      return;
    }

    const expected = crypto
      .createHmac('sha256', keySecret)
      .update(`${parsed.data.razorpay_order_id}|${parsed.data.razorpay_payment_id}`)
      .digest('hex');

    const sigBuf = Buffer.from(parsed.data.razorpay_signature, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    const valid =
      sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);

    if (!valid) {
      await db
        .update(payments)
        .set({ status: 'failed', updatedAt: new Date() })
        .where(eq(payments.id, payment.id));
      await createInAppNotification({
        userId: req.profile!.id,
        type: 'payment_failed',
        title: 'Payment Verification Failed',
        message: 'Signature mismatch prevented order confirmation. Please retry.',
        linkType: 'order',
        linkId: payment.orderId,
      });
      res.status(400).json({ error: 'Payment signature verification failed.' });
      return;
    }

    await db
      .update(payments)
      .set({
        razorpayPaymentId: parsed.data.razorpay_payment_id,
        razorpaySignature: parsed.data.razorpay_signature,
        status: 'verified',
        paymentMethod: 'razorpay_online',
        updatedAt: new Date(),
      })
      .where(eq(payments.id, payment.id));

    const updatedOrderRows = await db
      .update(orders)
      .set({ status: 'paid', updatedAt: new Date() })
      .where(
        and(eq(orders.id, payment.orderId), eq(orders.status, 'pending_payment')),
      )
      .returning({ id: orders.id });

    if (updatedOrderRows.length > 0) {
      await finalizeOrderInventoryAndNotifications(payment.orderId);
    }

    res.json({
      ok: true,
      orderId: payment.orderId,
      receiptNumber: payment.receiptNumber,
    });
  }),
);

app.post(
  '/api/payments/cod',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all shipping details.' });
      return;
    }

    const cart = await fetchUserCart(req.profile!.id, parsed.data.couponCode);
    if (cart.items.length === 0) {
      res.status(400).json({ error: 'Your cart is empty.' });
      return;
    }
    for (const item of cart.items) {
      if (item.sellerId === req.profile!.id) {
        res.status(400).json({ error: `You cannot purchase your own listing "${item.title}".` });
        return;
      }
      if (item.status !== 'available' || item.availableQuantity < item.quantity) {
        res.status(400).json({
          error: `"${item.title}" no longer has sufficient stock.`,
        });
        return;
      }
    }

    const orderNumber = makeCode('NXO');
    const inserted = await db
      .insert(orders)
      .values({
        orderNumber,
        buyerId: req.profile!.id,
        subtotalInr: cart.subtotalInr,
        deliveryInr: cart.deliveryInr,
        discountInr: cart.discountInr,
        totalInr: cart.totalInr,
        couponCode: cart.appliedCoupon,
        shippingName: parsed.data.shippingName.trim(),
        shippingPhone: parsed.data.shippingPhone.trim(),
        shippingAddress: parsed.data.shippingAddress.trim(),
        shippingPostalCode: parsed.data.shippingPostalCode.trim(),
        status: 'confirmed',
      })
      .returning();

    const order = inserted[0];
    await db.insert(orderItems).values(
      cart.items.map((item) => ({
        orderId: order.id,
        bookId: item.bookId,
        sellerId: item.sellerId,
        title: item.title,
        priceInr: item.priceInr,
        quantity: item.quantity,
      })),
    );

    const receiptNumber = makeCode('RCP');
    await db.insert(payments).values({
      orderId: order.id,
      userId: req.profile!.id,
      provider: 'cod',
      amountInr: cart.totalInr,
      status: 'created',
      paymentMethod: 'cash_on_delivery',
      receiptNumber,
    });

    await finalizeOrderInventoryAndNotifications(order.id);

    res.status(201).json({ order, receiptNumber });
  }),
);

app.get(
  '/api/orders',
  requireAuth,
  asyncHandler(async (req, res) => {
    const myOrders = await db
      .select()
      .from(orders)
      .where(eq(orders.buyerId, req.profile!.id))
      .orderBy(desc(orders.createdAt));

    const orderIds = myOrders.map((o) => o.id);
    const itemsRows =
      orderIds.length > 0
        ? await db
            .select()
            .from(orderItems)
            .where(inArray(orderItems.orderId, orderIds))
        : [];
    const paymentRows =
      orderIds.length > 0
        ? await db
            .select()
            .from(payments)
            .where(inArray(payments.orderId, orderIds))
        : [];

    res.json({
      orders: myOrders.map((o) => ({
        ...o,
        items: itemsRows.filter((i) => i.orderId === o.id),
        payment: paymentRows.find((p) => p.orderId === o.id) ?? null,
      })),
    });
  }),
);

app.get(
  '/api/orders/sales',
  requireAuth,
  asyncHandler(async (req, res) => {
    const sold = await db
      .select({
        orderItemId: orderItems.id,
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        orderStatus: orders.status,
        buyerName: profiles.fullName,
        title: orderItems.title,
        priceInr: orderItems.priceInr,
        quantity: orderItems.quantity,
        createdAt: orders.createdAt,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .innerJoin(profiles, eq(orders.buyerId, profiles.id))
      .where(eq(orderItems.sellerId, req.profile!.id))
      .orderBy(desc(orders.createdAt));

    res.json({ sales: sold });
  }),
);

app.post(
  '/api/orders/:id/cancel',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    const rows = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.buyerId, req.profile!.id)))
      .limit(1);
    const order = rows[0];
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (!['pending_payment', 'confirmed', 'paid'].includes(order.status)) {
      res.status(400).json({ error: 'This order can no longer be cancelled.' });
      return;
    }

    const shouldRestoreStock = ['confirmed', 'paid'].includes(order.status);

    const cancelledRows = await db
      .update(orders)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(
        and(
          eq(orders.id, id),
          inArray(orders.status, ['pending_payment', 'confirmed', 'paid']),
        ),
      )
      .returning({ id: orders.id });

    if (cancelledRows.length === 0) {
      res.status(400).json({ error: 'This order can no longer be cancelled.' });
      return;
    }

    if (shouldRestoreStock) {
      const items = await db
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, id));
      for (const item of items) {
        if (!item.bookId) continue;
        await db
          .update(books)
          .set({
            quantity: sql`${books.quantity} + ${item.quantity}`,
            status: 'available',
            updatedAt: new Date(),
          })
          .where(eq(books.id, item.bookId));
      }
    }

    res.json({ ok: true });
  }),
);

app.get(
  '/api/payments',
  requireAuth,
  asyncHandler(async (req, res) => {
    const rows = await db
      .select({
        id: payments.id,
        orderId: payments.orderId,
        orderNumber: orders.orderNumber,
        provider: payments.provider,
        razorpayOrderId: payments.razorpayOrderId,
        razorpayPaymentId: payments.razorpayPaymentId,
        amountInr: payments.amountInr,
        status: payments.status,
        paymentMethod: payments.paymentMethod,
        receiptNumber: payments.receiptNumber,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .innerJoin(orders, eq(payments.orderId, orders.id))
      .where(eq(payments.userId, req.profile!.id))
      .orderBy(desc(payments.createdAt));

    res.json({ payments: rows });
  }),
);

// ==================================================
// BOOK EXCHANGE
// ==================================================

async function hydrateExchanges(rows: (typeof exchangeRequests.$inferSelect)[]) {
  if (rows.length === 0) return [];
  const userIds = Array.from(
    new Set(rows.flatMap((r) => [r.requesterId, r.recipientId])),
  );
  const exIds = rows.map((r) => r.id);

  const usersRows = await db
    .select({
      id: profiles.id,
      fullName: profiles.fullName,
      email: profiles.email,
      locationLabel: profiles.locationLabel,
    })
    .from(profiles)
    .where(inArray(profiles.id, userIds));
  const userMap = new Map(usersRows.map((u) => [u.id, u]));

  const historyRows = await db
    .select()
    .from(exchangeHistory)
    .where(inArray(exchangeHistory.exchangeId, exIds))
    .orderBy(desc(exchangeHistory.createdAt));

  return rows.map((r) => ({
    ...r,
    requester: userMap.get(r.requesterId) ?? null,
    recipient: userMap.get(r.recipientId) ?? null,
    history: historyRows.filter((h) => h.exchangeId === r.id),
  }));
}

app.get(
  '/api/exchanges',
  requireAuth,
  asyncHandler(async (req, res) => {
    const rows = await db
      .select()
      .from(exchangeRequests)
      .where(
        or(
          eq(exchangeRequests.requesterId, req.profile!.id),
          eq(exchangeRequests.recipientId, req.profile!.id),
        ),
      )
      .orderBy(desc(exchangeRequests.createdAt));

    res.json({ exchanges: await hydrateExchanges(rows) });
  }),
);

const createExchangeSchema = z.object({
  requesterBookId: z.number().int().positive().nullable().optional(),
  recipientBookId: z.number().int().positive(),
  proposedDeadline: z.string().min(4),
  lateChargePerDayInr: z.number().int().min(0).max(5000).optional(),
  lateChargeNote: z.string().max(300).optional(),
  message: z.string().max(600).optional(),
});

app.post(
  '/api/exchanges',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = createExchangeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select a target book and a valid proposed deadline.' });
      return;
    }

    const recBookRows = await db
      .select()
      .from(books)
      .where(eq(books.id, parsed.data.recipientBookId))
      .limit(1);
    const recBook = recBookRows[0];
    if (!recBook) {
      res.status(404).json({ error: 'The requested book was not found.' });
      return;
    }
    if (recBook.sellerId === req.profile!.id) {
      res.status(400).json({ error: 'You cannot request your own listing.' });
      return;
    }
    if (recBook.listingType === 'sell') {
      res.status(400).json({ error: 'The requested book is not open for exchange or borrowing.' });
      return;
    }

    let reqBook: typeof books.$inferSelect | null = null;
    if (parsed.data.requesterBookId) {
      const reqBookRows = await db
        .select()
        .from(books)
        .where(eq(books.id, parsed.data.requesterBookId))
        .limit(1);
      reqBook = reqBookRows[0] ?? null;
      if (!reqBook) {
        res.status(404).json({ error: 'The book you offered was not found.' });
        return;
      }
      if (reqBook.sellerId !== req.profile!.id) {
        res.status(403).json({ error: 'You must offer one of your own listed books.' });
        return;
      }
    }

    const deadlineDate = new Date(parsed.data.proposedDeadline);
    if (Number.isNaN(deadlineDate.getTime()) || deadlineDate.getTime() < Date.now()) {
      res.status(400).json({ error: 'Return/exchange deadline must be a future date.' });
      return;
    }

    const exchangeCode = makeCode('EXG');
    const inserted = await db
      .insert(exchangeRequests)
      .values({
        exchangeCode,
        requesterId: req.profile!.id,
        recipientId: recBook.sellerId,
        requesterBookId: reqBook ? reqBook.id : null,
        recipientBookId: recBook.id,
        requesterBookTitle: reqBook ? reqBook.title : '',
        recipientBookTitle: recBook.title,
        message: (parsed.data.message ?? '').trim(),
        status: 'pending',
        proposedDeadline: deadlineDate,
        lateChargePerDayInr: parsed.data.lateChargePerDayInr ?? 0,
        lateChargeNote: (parsed.data.lateChargeNote ?? '').trim(),
      })
      .returning();

    const ex = inserted[0];
    await db.insert(exchangeHistory).values({
      exchangeId: ex.id,
      actorId: req.profile!.id,
      event: 'requested',
      note: reqBook
        ? `Proposed swapping "${reqBook.title}" for "${recBook.title}".`
        : `Requested to borrow "${recBook.title}" without offering a swap book.`,
    });

    await createInAppNotification({
      userId: recBook.sellerId,
      type: 'exchange_request',
      title: reqBook ? 'New Exchange Request' : 'New Borrow Request',
      message: reqBook
        ? `${req.profile!.fullName} wants to exchange "${reqBook.title}" for your "${recBook.title}".`
        : `${req.profile!.fullName} requested to borrow your "${recBook.title}" (no swap book).`,
      linkType: 'exchange',
      linkId: ex.id,
    });

    res.status(201).json({ exchange: ex });
  }),
);

app.post(
  '/api/exchanges/:id/accept',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid exchange ID.' });
      return;
    }
    const rows = await db
      .select()
      .from(exchangeRequests)
      .where(eq(exchangeRequests.id, id))
      .limit(1);
    const ex = rows[0];
    if (!ex) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }
    if (ex.recipientId !== req.profile!.id) {
      res.status(403).json({ error: 'Only the recipient can accept this request.' });
      return;
    }
    if (ex.status !== 'pending') {
      res.status(400).json({ error: 'Only pending exchanges can be accepted.' });
      return;
    }

    const now = new Date();
    const startDate = req.body?.startDate ? new Date(req.body.startDate) : now;
    if (Number.isNaN(startDate.getTime())) {
      res.status(400).json({ error: 'Please provide a valid exchange start date.' });
      return;
    }
    const defaultDeadline = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const deadlineDate = req.body?.deadline
      ? new Date(req.body.deadline)
      : ex.proposedDeadline ?? defaultDeadline;

    if (Number.isNaN(deadlineDate.getTime()) || deadlineDate.getTime() <= now.getTime()) {
      res.status(400).json({ error: 'Please select a valid future deadline date.' });
      return;
    }

    const lateChargePerDayInr =
      req.body?.lateChargePerDayInr !== undefined && req.body?.lateChargePerDayInr !== ''
        ? Math.max(0, Math.min(5000, Math.round(Number(req.body.lateChargePerDayInr) || 0)))
        : ex.lateChargePerDayInr;

    const updated = await db
      .update(exchangeRequests)
      .set({
        status: 'accepted',
        acceptedAt: now,
        exchangeStartDate: startDate,
        exchangeDeadline: deadlineDate,
        lateChargePerDayInr,
        updatedAt: now,
      })
      .where(eq(exchangeRequests.id, id))
      .returning();

    await db.insert(exchangeHistory).values({
      exchangeId: id,
      actorId: req.profile!.id,
      event: 'accepted',
      note: `Accepted on ${now.toLocaleDateString('en-IN')}. Deadline set for ${deadlineDate.toLocaleDateString('en-IN')}.${lateChargePerDayInr > 0 ? ` Late charge: ₹${lateChargePerDayInr}/day.` : ''}`,
    });

    await createInAppNotification({
      userId: ex.requesterId,
      type: 'exchange_accepted',
      title: 'Exchange Accepted',
      message: `${ex.exchangeCode} was accepted. Complete the swap by ${deadlineDate.toLocaleDateString('en-IN')}.`,
      linkType: 'exchange',
      linkId: id,
    });

    // Optional confirmation email if Resend is configured
    const reqUser = await db
      .select()
      .from(profiles)
      .where(eq(profiles.id, ex.requesterId))
      .limit(1);
    if (reqUser[0]) {
      const pairLabel = ex.requesterBookTitle
        ? `${ex.requesterBookTitle} ↔ ${ex.recipientBookTitle}`
        : `Borrow Request: ${ex.recipientBookTitle}`;
      const pairHtml = ex.requesterBookTitle
        ? `${ex.requesterBookTitle} &harr; ${ex.recipientBookTitle}`
        : `Borrow Request: ${ex.recipientBookTitle}`;
      const emailRes = await sendResendEmail({
        to: reqUser[0].email,
        subject: ex.requesterBookTitle
          ? 'NexSwap – Exchange Request Accepted'
          : 'NexSwap – Borrow Request Accepted',
        text: `Your request ${ex.exchangeCode} (${pairLabel}) was accepted on ${now.toLocaleDateString('en-IN')}. Deadline: ${deadlineDate.toLocaleDateString('en-IN')}.`,
        html: `<p>Your request <strong>${ex.exchangeCode}</strong> (${pairHtml}) was accepted.</p><p><strong>Deadline:</strong> ${deadlineDate.toLocaleDateString('en-IN')}</p>`,
      });
      await db
        .insert(emailNotificationLogs)
        .values({
          exchangeId: id,
          recipientUserId: reqUser[0].id,
          recipientEmail: reqUser[0].email,
          reminderType: 'exchange_accepted',
          subject: 'NexSwap – Exchange Request Accepted',
          status: emailRes.status,
          providerMessageId: emailRes.providerMessageId,
        })
        .onConflictDoNothing();
    }

    res.json({ exchange: updated[0] });
  }),
);

app.patch(
  '/api/exchanges/:id/late-charge',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid exchange ID.' });
      return;
    }
    const rows = await db
      .select()
      .from(exchangeRequests)
      .where(eq(exchangeRequests.id, id))
      .limit(1);
    const ex = rows[0];
    if (!ex) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }
    const isParticipant =
      ex.requesterId === req.profile!.id || ex.recipientId === req.profile!.id;
    if (!isParticipant && req.profile!.role !== 'admin') {
      res.status(403).json({ error: 'Not authorized to update late charge.' });
      return;
    }

    const schema = z.object({
      lateChargePerDayInr: z.number().int().min(0).max(5000).optional(),
      overdueChargeInr: z.number().int().min(0).max(100000).optional(),
      lateChargeNote: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter valid non-negative charge amounts.' });
      return;
    }

    const nextPerDay =
      parsed.data.lateChargePerDayInr !== undefined
        ? parsed.data.lateChargePerDayInr
        : ex.lateChargePerDayInr;
    const nextOverdue =
      parsed.data.overdueChargeInr !== undefined
        ? parsed.data.overdueChargeInr
        : ex.overdueChargeInr;
    const nextNote =
      parsed.data.lateChargeNote !== undefined
        ? parsed.data.lateChargeNote.trim()
        : ex.lateChargeNote;

    const updated = await db
      .update(exchangeRequests)
      .set({
        lateChargePerDayInr: nextPerDay,
        overdueChargeInr: nextOverdue,
        lateChargeNote: nextNote,
        updatedAt: new Date(),
      })
      .where(eq(exchangeRequests.id, id))
      .returning();

    await db.insert(exchangeHistory).values({
      exchangeId: id,
      actorId: req.profile!.id,
      event: 'late_charge_updated',
      note: `Updated late charge: ₹${nextPerDay}/day · Overdue total: ₹${nextOverdue}${nextNote ? ` (${nextNote})` : ''}.`,
    });

    const otherId =
      ex.requesterId === req.profile!.id ? ex.recipientId : ex.requesterId;
    await createInAppNotification({
      userId: otherId,
      type: 'exchange_charge',
      title: 'Exchange Late Charge Updated',
      message: `${ex.exchangeCode}: Late charge set to ₹${nextOverdue > 0 ? `${nextOverdue} overdue total` : `${nextPerDay}/day if overdue`}.`,
      linkType: 'exchange',
      linkId: id,
    });

    res.json({ exchange: updated[0] });
  }),
);

app.post(
  '/api/exchanges/:id/reject',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid exchange ID.' });
      return;
    }
    const rows = await db
      .select()
      .from(exchangeRequests)
      .where(eq(exchangeRequests.id, id))
      .limit(1);
    const ex = rows[0];
    if (!ex || ex.recipientId !== req.profile!.id || ex.status !== 'pending') {
      res.status(400).json({ error: 'Cannot reject this exchange request.' });
      return;
    }

    await db
      .update(exchangeRequests)
      .set({ status: 'rejected', updatedAt: new Date() })
      .where(eq(exchangeRequests.id, id));
    await db.insert(exchangeHistory).values({
      exchangeId: id,
      actorId: req.profile!.id,
      event: 'rejected',
      note: 'Recipient declined the exchange proposal.',
    });
    await createInAppNotification({
      userId: ex.requesterId,
      type: 'exchange_rejected',
      title: 'Exchange Declined',
      message: `${ex.exchangeCode} (${ex.requesterBookTitle ? `${ex.requesterBookTitle} ↔ ${ex.recipientBookTitle}` : `Borrow Request: ${ex.recipientBookTitle}`}) was declined.`,
      linkType: 'exchange',
      linkId: id,
    });
    res.json({ ok: true });
  }),
);

app.post(
  '/api/exchanges/:id/confirm',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid exchange ID.' });
      return;
    }
    const rows = await db
      .select()
      .from(exchangeRequests)
      .where(eq(exchangeRequests.id, id))
      .limit(1);
    const ex = rows[0];
    if (!ex) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }
    const isRequester = ex.requesterId === req.profile!.id;
    const isRecipient = ex.recipientId === req.profile!.id;
    if (!isRequester && !isRecipient) {
      res.status(403).json({ error: 'Not authorized for this exchange.' });
      return;
    }
    if (!['accepted', 'in_progress'].includes(ex.status)) {
      res.status(400).json({ error: 'Exchange must be accepted before confirmation.' });
      return;
    }

    const reqConf = isRequester ? true : ex.requesterConfirmed;
    const recConf = isRecipient ? true : ex.recipientConfirmed;
    const bothDone = reqConf && recConf;

    const updated = await db
      .update(exchangeRequests)
      .set({
        requesterConfirmed: reqConf,
        recipientConfirmed: recConf,
        status: bothDone ? 'completed' : 'in_progress',
        completedAt: bothDone ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(exchangeRequests.id, id))
      .returning();

    await db.insert(exchangeHistory).values({
      exchangeId: id,
      actorId: req.profile!.id,
      event: bothDone ? 'completed' : 'confirmed',
      note: bothDone
        ? 'Both participants confirmed completion. Future deadline reminders stopped.'
        : `${req.profile!.fullName} confirmed the exchange handoff.`,
    });

    const otherId = isRequester ? ex.recipientId : ex.requesterId;
    await createInAppNotification({
      userId: otherId,
      type: bothDone ? 'exchange_completed' : 'exchange_progress',
      title: bothDone ? 'Exchange Completed' : 'Partner Confirmed Exchange',
      message: bothDone
        ? `${ex.exchangeCode} is now complete!`
        : `${req.profile!.fullName} confirmed ${ex.exchangeCode}. Confirm on your end to complete it.`,
      linkType: 'exchange',
      linkId: id,
    });

    res.json({ exchange: updated[0] });
  }),
);

app.post(
  '/api/exchanges/:id/cancel',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid exchange ID.' });
      return;
    }
    const rows = await db
      .select()
      .from(exchangeRequests)
      .where(eq(exchangeRequests.id, id))
      .limit(1);
    const ex = rows[0];
    if (!ex) {
      res.status(404).json({ error: 'Exchange not found.' });
      return;
    }
    if (
      ex.requesterId !== req.profile!.id &&
      ex.recipientId !== req.profile!.id &&
      req.profile!.role !== 'admin'
    ) {
      res.status(403).json({ error: 'Not authorized.' });
      return;
    }
    if (['completed', 'cancelled', 'rejected'].includes(ex.status)) {
      res.status(400).json({ error: 'Exchange is already closed.' });
      return;
    }
    await db
      .update(exchangeRequests)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(eq(exchangeRequests.id, id));
    await db.insert(exchangeHistory).values({
      exchangeId: id,
      actorId: req.profile!.id,
      event: 'cancelled',
      note: 'Exchange cancelled. All future deadline reminders stopped.',
    });
    res.json({ ok: true });
  }),
);

// ==================================================
// REAL-TIME CHAT & CONVERSATIONS
// ==================================================

app.get(
  '/api/conversations',
  requireAuth,
  asyncHandler(async (req, res) => {
    const myId = req.profile!.id;
    const convos = await db
      .select()
      .from(conversations)
      .where(
        or(
          eq(conversations.participantAId, myId),
          eq(conversations.participantBId, myId),
        ),
      )
      .orderBy(desc(conversations.updatedAt));

    if (convos.length === 0) {
      res.json({ conversations: [] });
      return;
    }

    const userIds = Array.from(
      new Set(convos.flatMap((c) => [c.participantAId, c.participantBId])),
    );
    const userRows = await db
      .select({
        id: profiles.id,
        fullName: profiles.fullName,
        avatarUrl: profiles.avatarUrl,
        locationLabel: profiles.locationLabel,
      })
      .from(profiles)
      .where(inArray(profiles.id, userIds));
    const userMap = new Map(userRows.map((u) => [u.id, u]));

    const result = [];
    for (const c of convos) {
      const otherId = c.participantAId === myId ? c.participantBId : c.participantAId;
      const lastMsg = await db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, c.id))
        .orderBy(desc(messages.createdAt))
        .limit(1);
      const [unread] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, c.id),
            ne(messages.senderId, myId),
            sql`${messages.readAt} IS NULL`,
          ),
        );
      result.push({
        ...c,
        otherUser: userMap.get(otherId) ?? null,
        lastMessage: lastMsg[0] ?? null,
        unreadCount: unread?.count ?? 0,
      });
    }

    res.json({ conversations: result });
  }),
);

app.post(
  '/api/conversations',
  requireAuth,
  asyncHandler(async (req, res) => {
    const otherUserId = parsePositiveInt(req.body?.otherUserId);
    const bookId = req.body?.bookId !== undefined && req.body?.bookId !== null && req.body?.bookId !== ''
      ? parsePositiveInt(req.body.bookId)
      : null;
    const exchangeId = req.body?.exchangeId !== undefined && req.body?.exchangeId !== null && req.body?.exchangeId !== ''
      ? parsePositiveInt(req.body.exchangeId)
      : null;

    if (!otherUserId) {
      res.status(400).json({ error: 'Valid recipient user ID required.' });
      return;
    }
    if (otherUserId === req.profile!.id) {
      res.status(400).json({ error: 'You cannot start a conversation with yourself.' });
      return;
    }

    const otherUserRows = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.id, otherUserId))
      .limit(1);
    if (!otherUserRows[0]) {
      res.status(404).json({ error: 'Recipient user not found.' });
      return;
    }

    let validBookId: number | null = bookId;
    if (validBookId) {
      const bRows = await db
        .select({ id: books.id })
        .from(books)
        .where(eq(books.id, validBookId))
        .limit(1);
      if (!bRows[0]) validBookId = null;
    }

    let validExchangeId: number | null = exchangeId;
    if (validExchangeId) {
      const exRows = await db
        .select({ id: exchangeRequests.id })
        .from(exchangeRequests)
        .where(eq(exchangeRequests.id, validExchangeId))
        .limit(1);
      if (!exRows[0]) validExchangeId = null;
    }

    const a = Math.min(req.profile!.id, otherUserId);
    const b = Math.max(req.profile!.id, otherUserId);
    const existing = await db
      .select()
      .from(conversations)
      .where(
        and(eq(conversations.participantAId, a), eq(conversations.participantBId, b)),
      )
      .limit(1);

    if (existing[0]) {
      res.json({ conversation: existing[0] });
      return;
    }

    const inserted = await db
      .insert(conversations)
      .values({
        participantAId: a,
        participantBId: b,
        bookId: validBookId,
        exchangeId: validExchangeId,
      })
      .returning();

    res.status(201).json({ conversation: inserted[0] });
  }),
);

app.get(
  '/api/conversations/:id/messages',
  requireAuth,
  asyncHandler(async (req, res) => {
    const cid = parsePositiveInt(req.params.id);
    if (!cid) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }
    const convoRows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, cid))
      .limit(1);
    const convo = convoRows[0];
    if (
      !convo ||
      (convo.participantAId !== req.profile!.id &&
        convo.participantBId !== req.profile!.id)
    ) {
      res.status(403).json({ error: 'Not authorized to read this conversation.' });
      return;
    }

    const rows = await db
      .select({
        id: messages.id,
        conversationId: messages.conversationId,
        senderId: messages.senderId,
        senderName: profiles.fullName,
        body: messages.body,
        sharedBookId: messages.sharedBookId,
        readAt: messages.readAt,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(profiles, eq(messages.senderId, profiles.id))
      .where(eq(messages.conversationId, cid))
      .orderBy(messages.createdAt);

    // Mark incoming messages as read
    await db
      .update(messages)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(messages.conversationId, cid),
          ne(messages.senderId, req.profile!.id),
          sql`${messages.readAt} IS NULL`,
        ),
      );

    res.json({ messages: rows });
  }),
);

app.post(
  '/api/conversations/:id/messages',
  requireAuth,
  asyncHandler(async (req, res) => {
    const cid = parsePositiveInt(req.params.id);
    if (!cid) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }
    const body = String(req.body?.body ?? '').trim();
    const sharedBookId = req.body?.sharedBookId !== undefined && req.body?.sharedBookId !== null && req.body?.sharedBookId !== ''
      ? parsePositiveInt(req.body.sharedBookId)
      : null;
    if (!body && !sharedBookId) {
      res.status(400).json({ error: 'Message text cannot be empty.' });
      return;
    }

    const convoRows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, cid))
      .limit(1);
    const convo = convoRows[0];
    if (
      !convo ||
      (convo.participantAId !== req.profile!.id &&
        convo.participantBId !== req.profile!.id)
    ) {
      res.status(403).json({ error: 'Not authorized to message in this conversation.' });
      return;
    }

    let validSharedBookId: number | null = sharedBookId;
    if (validSharedBookId) {
      const sb = await db
        .select({ id: books.id })
        .from(books)
        .where(eq(books.id, validSharedBookId))
        .limit(1);
      if (!sb[0]) {
        res.status(400).json({ error: 'Shared book not found.' });
        return;
      }
    }

    const inserted = await db
      .insert(messages)
      .values({
        conversationId: cid,
        senderId: req.profile!.id,
        body: body.slice(0, 2000),
        sharedBookId: validSharedBookId,
      })
      .returning();

    await db
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(eq(conversations.id, cid));

    const payload = {
      ...inserted[0],
      senderName: req.profile!.fullName,
    };

    const otherId =
      convo.participantAId === req.profile!.id
        ? convo.participantBId
        : convo.participantAId;

    emitToUser(otherId, 'message:new', payload);
    emitToUser(req.profile!.id, 'message:new', payload);

    await createInAppNotification({
      userId: otherId,
      type: 'chat_message',
      title: `Message from ${req.profile!.fullName}`,
      message: body.slice(0, 100) || 'Shared a book listing',
      linkType: 'conversation',
      linkId: cid,
    });

    res.status(201).json({ message: payload });
  }),
);

// ==================================================
// NOTIFICATIONS
// ==================================================

app.get(
  '/api/notifications',
  requireAuth,
  asyncHandler(async (req, res) => {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.profile!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(60);
    res.json({ notifications: rows });
  }),
);

app.post(
  '/api/notifications/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(eq(notifications.id, id), eq(notifications.userId, req.profile!.id)),
      );
    res.json({ ok: true });
  }),
);

app.post(
  '/api/notifications/read-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, req.profile!.id));
    res.json({ ok: true });
  }),
);

// ==================================================
// REVIEWS & REPORTS
// ==================================================

app.get(
  '/api/reviews/mine',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.profile!.id;
    const [writtenRows, receivedRows] = await Promise.all([
      db
        .select({
          id: reviews.id,
          reviewerId: reviews.reviewerId,
          targetUserId: reviews.targetUserId,
          bookId: reviews.bookId,
          bookTitle: books.title,
          orderId: reviews.orderId,
          exchangeId: reviews.exchangeId,
          rating: reviews.rating,
          comment: reviews.comment,
          createdAt: reviews.createdAt,
          targetUserName: profiles.fullName,
        })
        .from(reviews)
        .innerJoin(profiles, eq(reviews.targetUserId, profiles.id))
        .leftJoin(books, eq(reviews.bookId, books.id))
        .where(eq(reviews.reviewerId, userId))
        .orderBy(desc(reviews.createdAt))
        .limit(100),
      db
        .select({
          id: reviews.id,
          reviewerId: reviews.reviewerId,
          targetUserId: reviews.targetUserId,
          bookId: reviews.bookId,
          bookTitle: books.title,
          orderId: reviews.orderId,
          exchangeId: reviews.exchangeId,
          rating: reviews.rating,
          comment: reviews.comment,
          createdAt: reviews.createdAt,
          reviewerName: profiles.fullName,
        })
        .from(reviews)
        .innerJoin(profiles, eq(reviews.reviewerId, profiles.id))
        .leftJoin(books, eq(reviews.bookId, books.id))
        .where(eq(reviews.targetUserId, userId))
        .orderBy(desc(reviews.createdAt))
        .limit(100),
    ]);

    res.json({
      written: writtenRows.map((r) => ({
        ...r,
        reviewerName: req.profile!.fullName,
      })),
      received: receivedRows,
    });
  }),
);

app.post(
  '/api/reviews',
  requireAuth,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      targetUserId: z.number().int().positive().optional(),
      bookId: z.number().int().positive().nullable().optional(),
      orderId: z.number().int().positive().nullable().optional(),
      exchangeId: z.number().int().positive().nullable().optional(),
      rating: z.number().int().min(1).max(5),
      comment: z.string().max(800).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a rating between 1 and 5 stars.' });
      return;
    }
    const d = parsed.data;
    let resolvedTargetUserId = d.targetUserId ?? null;
    let bookTitle: string | null = null;

    if (d.bookId) {
      const bookRows = await db
        .select({ id: books.id, sellerId: books.sellerId, title: books.title, status: books.status })
        .from(books)
        .where(eq(books.id, d.bookId))
        .limit(1);
      const book = bookRows[0];
      if (!book || book.status === 'removed') {
        res.status(404).json({ error: 'Book listing not found.' });
        return;
      }
      resolvedTargetUserId = book.sellerId;
      bookTitle = book.title;
    }

    if (!resolvedTargetUserId) {
      res.status(400).json({ error: 'Select a book or seller to review.' });
      return;
    }

    if (resolvedTargetUserId === req.profile!.id) {
      res.status(400).json({ error: 'You cannot review your own listing or account.' });
      return;
    }

    const targetRows = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.id, resolvedTargetUserId))
      .limit(1);
    if (!targetRows[0]) {
      res.status(404).json({ error: 'Seller account not found.' });
      return;
    }

    if (d.orderId) {
      const ordRows = await db
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.id, d.orderId))
        .limit(1);
      if (!ordRows[0]) {
        res.status(404).json({ error: 'Referenced order not found.' });
        return;
      }
    }

    if (d.exchangeId) {
      const exRows = await db
        .select({ id: exchangeRequests.id })
        .from(exchangeRequests)
        .where(eq(exchangeRequests.id, d.exchangeId))
        .limit(1);
      if (!exRows[0]) {
        res.status(404).json({ error: 'Referenced exchange not found.' });
        return;
      }
    }

    if (d.bookId) {
      const dup = await db
        .select({ id: reviews.id })
        .from(reviews)
        .where(
          and(
            eq(reviews.reviewerId, req.profile!.id),
            eq(reviews.bookId, d.bookId),
          ),
        )
        .limit(1);
      if (dup[0]) {
        res.status(400).json({ error: 'You already reviewed this book.' });
        return;
      }
    }

    if (d.orderId) {
      const dup = await db
        .select({ id: reviews.id })
        .from(reviews)
        .where(
          and(
            eq(reviews.reviewerId, req.profile!.id),
            eq(reviews.orderId, d.orderId),
          ),
        )
        .limit(1);
      if (dup[0]) {
        res.status(400).json({ error: 'You already reviewed this order.' });
        return;
      }
    }

    if (d.exchangeId) {
      const dup = await db
        .select({ id: reviews.id })
        .from(reviews)
        .where(
          and(
            eq(reviews.reviewerId, req.profile!.id),
            eq(reviews.exchangeId, d.exchangeId),
          ),
        )
        .limit(1);
      if (dup[0]) {
        res.status(400).json({ error: 'You already reviewed this exchange.' });
        return;
      }
    }

    const inserted = await db
      .insert(reviews)
      .values({
        reviewerId: req.profile!.id,
        targetUserId: resolvedTargetUserId,
        bookId: d.bookId ?? null,
        orderId: d.orderId ?? null,
        exchangeId: d.exchangeId ?? null,
        rating: d.rating,
        comment: (d.comment ?? '').trim(),
      })
      .returning();

    await createInAppNotification({
      userId: resolvedTargetUserId,
      type: 'review_received',
      title: bookTitle ? `New Review on ${bookTitle}` : 'New Seller Review',
      message: `${req.profile!.fullName} left a ${d.rating}-star review.`,
      linkType: d.bookId ? 'book' : 'dashboard',
      linkId: d.bookId ?? null,
    });

    res.status(201).json({
      review: {
        ...inserted[0],
        reviewerName: req.profile!.fullName,
      },
    });
  }),
);

app.delete(
  '/api/reviews/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid review ID.' });
      return;
    }
    const existingRows = await db
      .select()
      .from(reviews)
      .where(eq(reviews.id, id))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'Review not found.' });
      return;
    }
    if (existing.reviewerId !== req.profile!.id && req.profile!.role !== 'admin') {
      res.status(403).json({ error: 'You can only delete your own reviews.' });
      return;
    }
    await db.delete(reviews).where(eq(reviews.id, id));
    res.json({ ok: true });
  }),
);

app.post(
  '/api/reports',
  requireAuth,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      targetType: z.enum(['book', 'user', 'exchange']),
      targetId: z.number().int().positive(),
      reason: z.string().min(5).max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please explain the reason for reporting.' });
      return;
    }
    const inserted = await db
      .insert(reports)
      .values({
        reporterId: req.profile!.id,
        targetType: parsed.data.targetType,
        targetId: parsed.data.targetId,
        reason: parsed.data.reason.trim(),
      })
      .returning();
    res.status(201).json({ report: inserted[0] });
  }),
);

// ==================================================
// ADMIN DASHBOARD (RBAC ENFORCED)
// ==================================================

app.get(
  '/api/admin/overview',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const [totalUsers] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(profiles);
    const [activeUsers] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(profiles)
      .where(eq(profiles.isSuspended, false));
    const [totalBooks] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(books)
      .where(ne(books.status, 'removed'));
    const [soldBooks] = await db
      .select({ count: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int` })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(inArray(orders.status, ['paid', 'confirmed', 'shipped', 'delivered']));
    const [totalOrders] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(orders);
    const [verifiedPayments] = await db
      .select({
        count: sql<number>`count(*)::int`,
        revenue: sql<number>`coalesce(sum(${payments.amountInr}), 0)::int`,
      })
      .from(payments)
      .where(eq(payments.status, 'verified'));
    const exRows = await db.select({ status: exchangeRequests.status }).from(exchangeRequests);
    const exchangeStats = {
      total: exRows.length,
      pending: exRows.filter((e) => e.status === 'pending').length,
      accepted: exRows.filter((e) => e.status === 'accepted' || e.status === 'in_progress').length,
      completed: exRows.filter((e) => e.status === 'completed').length,
      expired: exRows.filter((e) => e.status === 'expired').length,
    };

    const catBreakdown = await db
      .select({
        name: categories.name,
        count: sql<number>`count(${books.id})::int`,
      })
      .from(categories)
      .leftJoin(books, and(eq(books.categoryId, categories.id), eq(books.status, 'available')))
      .groupBy(categories.name);

    res.json({
      stats: {
        totalUsers: totalUsers?.count ?? 0,
        activeUsers: activeUsers?.count ?? 0,
        totalBooks: totalBooks?.count ?? 0,
        soldBooks: soldBooks?.count ?? 0,
        totalOrders: totalOrders?.count ?? 0,
        successfulPayments: verifiedPayments?.count ?? 0,
        revenueInr: verifiedPayments?.revenue ?? 0,
        exchanges: exchangeStats,
      },
      categories: catBreakdown,
    });
  }),
);

app.get(
  '/api/admin/users',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({
        id: profiles.id,
        email: profiles.email,
        fullName: profiles.fullName,
        role: profiles.role,
        isSuspended: profiles.isSuspended,
        locationLabel: profiles.locationLabel,
        shareLocation: profiles.shareLocation,
        createdAt: profiles.createdAt,
      })
      .from(profiles)
      .orderBy(desc(profiles.createdAt));
    res.json({ users: rows });
  }),
);

app.patch(
  '/api/admin/users/:id',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const isSuspended = Boolean(req.body?.isSuspended);
    if (id === req.profile!.id && isSuspended) {
      res.status(400).json({ error: 'You cannot suspend your own admin account.' });
      return;
    }
    const updated = await db
      .update(profiles)
      .set({ isSuspended, updatedAt: new Date() })
      .where(eq(profiles.id, id))
      .returning();
    if (!updated[0]) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: updated[0] });
  }),
);

app.get(
  '/api/admin/books',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({
        id: books.id,
        title: books.title,
        author: books.author,
        priceInr: books.priceInr,
        quantity: books.quantity,
        status: books.status,
        listingType: books.listingType,
        locationLabel: books.locationLabel,
        sellerName: profiles.fullName,
        createdAt: books.createdAt,
      })
      .from(books)
      .innerJoin(profiles, eq(books.sellerId, profiles.id))
      .orderBy(desc(books.createdAt));
    res.json({ books: rows });
  }),
);

app.get(
  '/api/admin/orders',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        buyerName: profiles.fullName,
        buyerEmail: profiles.email,
        totalInr: orders.totalInr,
        status: orders.status,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .innerJoin(profiles, eq(orders.buyerId, profiles.id))
      .orderBy(desc(orders.createdAt));
    res.json({ orders: rows });
  }),
);

app.patch(
  '/api/admin/orders/:id/status',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    const status = String(req.body?.status ?? '');
    if (!['confirmed', 'shipped', 'delivered', 'cancelled', 'refunded'].includes(status)) {
      res.status(400).json({ error: 'Invalid order status.' });
      return;
    }
    const existingRows = await db
      .select()
      .from(orders)
      .where(eq(orders.id, id))
      .limit(1);
    const existingOrder = existingRows[0];
    if (!existingOrder) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const updated = await db
      .update(orders)
      .set({ status, updatedAt: new Date() })
      .where(eq(orders.id, id))
      .returning();

    const shouldRestoreStock =
      ['cancelled', 'refunded'].includes(status) &&
      ['confirmed', 'paid', 'shipped'].includes(existingOrder.status);
    if (shouldRestoreStock) {
      const items = await db
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, id));
      for (const item of items) {
        if (!item.bookId) continue;
        await db
          .update(books)
          .set({
            quantity: sql`${books.quantity} + ${item.quantity}`,
            status: 'available',
            updatedAt: new Date(),
          })
          .where(eq(books.id, item.bookId));
      }
    }

    if (updated[0]) {
      await createInAppNotification({
        userId: updated[0].buyerId,
        type: 'order_status',
        title: `Order ${updated[0].orderNumber} Updated`,
        message: `Your order status is now "${status}".`,
        linkType: 'order',
        linkId: updated[0].id,
      });
    }
    res.json({ order: updated[0] });
  }),
);

app.get(
  '/api/admin/exchanges',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select()
      .from(exchangeRequests)
      .orderBy(desc(exchangeRequests.createdAt));
    res.json({ exchanges: await hydrateExchanges(rows) });
  }),
);

app.get(
  '/api/admin/reports',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({
        id: reports.id,
        targetType: reports.targetType,
        targetId: reports.targetId,
        reason: reports.reason,
        status: reports.status,
        reporterName: profiles.fullName,
        createdAt: reports.createdAt,
      })
      .from(reports)
      .innerJoin(profiles, eq(reports.reporterId, profiles.id))
      .orderBy(desc(reports.createdAt));
    res.json({ reports: rows });
  }),
);

app.get(
  '/api/admin/email-logs',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select()
      .from(emailNotificationLogs)
      .orderBy(desc(emailNotificationLogs.sentAt))
      .limit(100);
    res.json({ logs: rows });
  }),
);

app.post(
  '/api/admin/reminders/run',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const result = await runExchangeDeadlineReminders();
    res.json(result);
  }),
);

app.post(
  '/api/admin/categories',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    if (!name) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    if (!slug) {
      res.status(400).json({ error: 'Category name must contain letters or numbers.' });
      return;
    }
    const existing = await db
      .select({ id: categories.id })
      .from(categories)
      .where(or(eq(categories.slug, slug), ilike(categories.name, name)))
      .limit(1);
    if (existing[0]) {
      res.status(409).json({ error: 'A category with this name already exists.' });
      return;
    }
    const inserted = await db
      .insert(categories)
      .values({ name, slug, description: String(req.body?.description ?? '').trim() })
      .returning();
    res.status(201).json({ category: inserted[0] });
  }),
);

// ==================================================
// STATIC ASSETS / VITE DEV MIDDLEWARE
// ==================================================

// Return JSON 404 for unknown API endpoints instead of falling through to SPA HTML
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Handle malformed JSON bodies and unexpected middleware errors cleanly
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    console.error('Unhandled Express error:', err);
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  },
);

async function startServer() {
  const httpServer = http.createServer(app);
  const realtime = attachWebSocketServer(httpServer);

  // Schedule exchange deadline reminder check every hour (Asia/Kolkata aware)
  const ONE_HOUR = 60 * 60 * 1000;
  const reminderTimer = setInterval(() => {
    runExchangeDeadlineReminders().catch((err) => {
      console.error('Scheduled deadline reminder run failed:', err);
    });
  }, ONE_HOUR);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const rootDir =
      path.basename(__dirname) === 'dist-server'
        ? path.resolve(__dirname, '..')
        : __dirname;
    const distPath = path.resolve(rootDir, 'dist');
    app.use(express.static(distPath, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path === '/ws') {
        next();
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `NexSwap server listening on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`,
    );
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}; shutting down gracefully...`);
    clearInterval(reminderTimer);
    const forceTimer = setTimeout(() => {
      process.exit(1);
    }, 10000);
    forceTimer.unref();

    realtime
      .close()
      .catch(() => {})
      .finally(() => {
        httpServer.close(() => {
          closePool()
            .catch(() => {})
            .finally(() => {
              clearTimeout(forceTimer);
              process.exit(0);
            });
        });
      });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start NexSwap server:', err);
  process.exit(1);
});
