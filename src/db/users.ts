import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { profiles } from './schema.ts';

export type ProfileRow = typeof profiles.$inferSelect;

const DEFAULT_ADMIN_EMAILS = ['velamalavarshitha117@gmail.com'];

export function isAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const envList = (process.env['ADMIN_EMAILS'] ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return DEFAULT_ADMIN_EMAILS.includes(normalized) || envList.includes(normalized);
}

export async function getOrCreateProfile(input: {
  uid: string;
  email: string;
  fullName?: string;
  avatarUrl?: string;
}): Promise<ProfileRow> {
  try {
    const shouldBeAdmin = isAdminEmail(input.email);
    const existing = await db
      .select()
      .from(profiles)
      .where(eq(profiles.uid, input.uid))
      .limit(1);

    if (existing[0]) {
      const row = existing[0];
      if (shouldBeAdmin && row.role !== 'admin') {
        const updated = await db
          .update(profiles)
          .set({ role: 'admin', updatedAt: new Date() })
          .where(eq(profiles.id, row.id))
          .returning();
        return updated[0] ?? row;
      }
      return row;
    }

    const inserted = await db
      .insert(profiles)
      .values({
        uid: input.uid,
        email: input.email,
        fullName: input.fullName?.trim() || input.email.split('@')[0] || 'Reader',
        avatarUrl: input.avatarUrl || '',
        role: shouldBeAdmin ? 'admin' : 'user',
      })
      .onConflictDoUpdate({
        target: profiles.uid,
        set: {
          email: input.email,
          updatedAt: new Date(),
        },
      })
      .returning();

    return inserted[0];
  } catch (error) {
    console.error('Database profile upsert failed:', error);
    throw new Error('Unable to load account profile. Please try again.', {
      cause: error,
    });
  }
}
