import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { profiles } from '../db/schema.ts';
import { getOrCreateProfile, type ProfileRow } from '../db/users.ts';
import { verifySessionToken } from '../../server/authSession.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  profile?: ProfileRow;
}

async function resolveProfileFromToken(token: string): Promise<{
  profile: ProfileRow | null;
  firebaseUser?: DecodedIdToken;
}> {
  const session = verifySessionToken(token);
  if (session) {
    const rows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.id, session.pid))
      .limit(1);
    const found = rows[0];
    if (found && found.uid === session.uid) {
      return { profile: found };
    }
    return { profile: null };
  }

  const decoded = await adminAuth.verifyIdToken(token);
  const profile = await getOrCreateProfile({
    uid: decoded.uid,
    email: decoded.email ?? '',
    fullName: decoded.name ?? decoded.email?.split('@')[0] ?? 'Reader',
    avatarUrl: decoded.picture ?? '',
  });
  return { profile, firebaseUser: decoded };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please sign in to access this resource.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token missing.' });
    return;
  }

  try {
    const resolved = await resolveProfileFromToken(token);
    if (!resolved.profile) {
      res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
      return;
    }
    if (resolved.profile.isSuspended) {
      res.status(403).json({ error: 'This account has been suspended.' });
      return;
    }
    if (resolved.firebaseUser) {
      req.user = resolved.firebaseUser;
    }
    req.profile = resolved.profile;
    next();
  } catch (error) {
    console.error('Auth verification error:', error);
    res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const resolved = await resolveProfileFromToken(token);
        if (resolved.profile && !resolved.profile.isSuspended) {
          if (resolved.firebaseUser) req.user = resolved.firebaseUser;
          req.profile = resolved.profile;
        }
      } catch {
        // Proceed as anonymous visitor
      }
    }
  }
  next();
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.profile || req.profile.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
};
