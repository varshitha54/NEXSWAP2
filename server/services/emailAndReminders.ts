import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  emailNotificationLogs,
  exchangeHistory,
  exchangeRequests,
  notifications,
  profiles,
} from '../../src/db/schema.ts';
import { emitToUser } from '../realtime.ts';

const IST_TIMEZONE = 'Asia/Kolkata';

function formatIstDate(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: IST_TIMEZONE,
  }).format(date);
}

function getIstDayStartMs(date: Date): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  const [y, m, d] = parts.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function getRemainingDaysIst(deadline: Date, now: Date = new Date()): number {
  const diffMs = getIstDayStartMs(deadline) - getIstDayStartMs(now);
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export async function createInAppNotification(input: {
  userId: number;
  type: string;
  title: string;
  message: string;
  linkType?: string;
  linkId?: number | null;
}) {
  const inserted = await db
    .insert(notifications)
    .values({
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      linkType: input.linkType ?? '',
      linkId: input.linkId ?? null,
    })
    .returning();

  const row = inserted[0];
  if (row) {
    emitToUser(input.userId, 'notification:new', row);
  }
  return row;
}

export async function sendResendEmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ status: 'sent' | 'logged_no_key' | 'failed'; providerMessageId: string }> {
  const apiKey = process.env['RESEND_API_KEY']?.trim();
  const fromEmail =
    process.env['RESEND_FROM_EMAIL']?.trim() || 'NexSwap <onboarding@resend.dev>';

  if (!apiKey) {
    return { status: 'logged_no_key', providerMessageId: '' };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [params.to],
        subject: params.subject,
        text: params.text,
        html: params.html,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      console.error('Resend API error:', res.status, errBody);
      return { status: 'failed', providerMessageId: '' };
    }
    const data = (await res.json()) as { id?: string };
    return { status: 'sent', providerMessageId: data.id ?? '' };
  } catch (err) {
    console.error('Resend send failure:', err);
    return { status: 'failed', providerMessageId: '' };
  }
}

function buildReminderContent(input: {
  exchangeCode: string;
  userAName: string;
  userBName: string;
  book1: string;
  book2: string;
  acceptedAt: Date | null;
  startDate: Date | null;
  deadline: Date;
  remainingDays: number;
  status: string;
  lateChargePerDayInr?: number;
}) {
  const remainingLabel =
    input.remainingDays === 0
      ? 'Today (Final Day)'
      : input.remainingDays === 1
        ? '1 Day'
        : `${input.remainingDays} Days`;

  const lateChargeLine =
    input.lateChargePerDayInr && input.lateChargePerDayInr > 0
      ? `Late Charge (if deadline exceeded): ₹${input.lateChargePerDayInr}/day`
      : 'Late Charge (if deadline exceeded): None';

  const subject = 'NexSwap – Upcoming Book Exchange Deadline';
  const text = [
    'Your book exchange deadline is approaching!',
    '',
    'Exchange Details:',
    `Exchange ID: ${input.exchangeCode}`,
    `User 1: ${input.userAName}`,
    `User 2: ${input.userBName}`,
    `Book 1: ${input.book1}`,
    `Book 2: ${input.book2}`,
    `Exchange Accepted Date: ${formatIstDate(input.acceptedAt)}`,
    `Exchange Start Date: ${formatIstDate(input.startDate)}`,
    `Exchange Deadline: ${formatIstDate(input.deadline)}`,
    `Remaining Time: ${remainingLabel}`,
    lateChargeLine,
    `Exchange Status: ${input.status}`,
    '',
    'Please complete your exchange before the deadline.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #171614; max-width: 560px; margin: 0 auto; padding: 24px;">
      <h2 style="margin: 0 0 12px; color: #1B4332;">NexSwap – Upcoming Book Exchange Deadline</h2>
      <p style="margin: 0 0 18px; color: #4A4640;">Your book exchange deadline is approaching. Please coordinate handoff and confirm completion in NexSwap before the deadline.</p>
      <table style="width: 100%; border-collapse: collapse; font-size: 14px; border-top: 1px solid #E6E3DC;">
        <tr><td style="padding: 8px 0; color: #5C5852; border-bottom: 1px solid #E6E3DC;">Exchange ID</td><td style="padding: 8px 0; font-weight: 600; border-bottom: 1px solid #E6E3DC;">${input.exchangeCode}</td></tr>
        <tr><td style="padding: 8px 0; color: #5C5852; border-bottom: 1px solid #E6E3DC;">Participants</td><td style="padding: 8px 0; border-bottom: 1px solid #E6E3DC;">${input.userAName} &amp; ${input.userBName}</td></tr>
        <tr><td style="padding: 8px 0; color: #5C5852; border-bottom: 1px solid #E6E3DC;">Book 1</td><td style="padding: 8px 0; border-bottom: 1px solid #E6E3DC;">${input.book1}</td></tr>
        <tr><td style="padding: 8px 0; color: #5C5852; border-bottom: 1px solid #E6E3DC;">Book 2</td><td style="padding: 8px 0; border-bottom: 1px solid #E6E3DC;">${input.book2}</td></tr>
        <tr><td style="padding: 8px 0; color: #5C5852; border-bottom: 1px solid #E6E3DC;">Exchange Accepted Date</td><td style="padding: 8px 0; border-bottom: 1px solid #E6E3DC;">${formatIstDate(input.acceptedAt)}</td></tr>
        <tr><td style="padding: 8px 0; color: #5C5852; border-bottom: 1px solid #E6E3DC;">Exchange Start Date</td><td style="padding: 8px 0; border-bottom: 1px solid #E6E3DC;">${formatIstDate(input.startDate)}</td></tr>
        <tr><td style="padding: 8px 0; color: #5C5852; border-bottom: 1px solid #E6E3DC;">Exchange Deadline</td><td style="padding: 8px 0; font-weight: 600; border-bottom: 1px solid #E6E3DC;">${formatIstDate(input.deadline)}</td></tr>
        <tr><td style="padding: 8px 0; color: #5C5852; border-bottom: 1px solid #E6E3DC;">Remaining Time</td><td style="padding: 8px 0; font-weight: 600; color: #B45309; border-bottom: 1px solid #E6E3DC;">${remainingLabel}</td></tr>
        <tr><td style="padding: 8px 0; color: #5C5852; border-bottom: 1px solid #E6E3DC;">Late Charge (if overdue)</td><td style="padding: 8px 0; border-bottom: 1px solid #E6E3DC;">${input.lateChargePerDayInr && input.lateChargePerDayInr > 0 ? `₹${input.lateChargePerDayInr}/day` : 'None'}</td></tr>
        <tr><td style="padding: 8px 0; color: #5C5852;">Status</td><td style="padding: 8px 0; text-transform: capitalize;">${input.status.replace('_', ' ')}</td></tr>
      </table>
    </div>
  `;

  return { subject, text, html, remainingLabel };
}

export async function runExchangeDeadlineReminders(): Promise<{
  checked: number;
  expiredCount: number;
  remindersProcessed: number;
}> {
  const now = new Date();
  const active = await db
    .select()
    .from(exchangeRequests)
    .where(inArray(exchangeRequests.status, ['accepted', 'in_progress']));

  let expiredCount = 0;
  let remindersProcessed = 0;

  for (const ex of active) {
    if (!ex.exchangeDeadline) continue;
    const remainingDays = getRemainingDaysIst(ex.exchangeDeadline, now);

    // Expire past-deadline exchanges automatically
    if (remainingDays < 0) {
      const daysOverdue = Math.abs(remainingDays);
      const calculatedOverdue =
        ex.overdueChargeInr > 0
          ? ex.overdueChargeInr
          : ex.lateChargePerDayInr > 0
            ? daysOverdue * ex.lateChargePerDayInr
            : 0;

      await db
        .update(exchangeRequests)
        .set({
          status: 'expired',
          overdueChargeInr: calculatedOverdue,
          updatedAt: new Date(),
        })
        .where(eq(exchangeRequests.id, ex.id));

      await db.insert(exchangeHistory).values({
        exchangeId: ex.id,
        event: 'expired',
        note:
          calculatedOverdue > 0
            ? `Deadline passed (${daysOverdue}d overdue). Late charge set to ₹${calculatedOverdue}.`
            : 'Deadline passed without both confirmations.',
      });

      for (const uid of [ex.requesterId, ex.recipientId]) {
        await createInAppNotification({
          userId: uid,
          type: 'exchange_expired',
          title: 'Exchange Expired',
          message:
            calculatedOverdue > 0
              ? `Exchange ${ex.exchangeCode} exceeded its deadline. Overdue charge: ₹${calculatedOverdue}.`
              : `Exchange ${ex.exchangeCode} passed its deadline on ${formatIstDate(ex.exchangeDeadline)}.`,
          linkType: 'exchange',
          linkId: ex.id,
        });
      }
      expiredCount += 1;
      continue;
    }

    let reminderType: 'deadline_3d' | 'deadline_1d' | 'deadline_0d' | null = null;
    if (remainingDays === 3) reminderType = 'deadline_3d';
    else if (remainingDays === 1) reminderType = 'deadline_1d';
    else if (remainingDays === 0) reminderType = 'deadline_0d';

    if (!reminderType) continue;

    const usersRows = await db
      .select()
      .from(profiles)
      .where(inArray(profiles.id, [ex.requesterId, ex.recipientId]));

    const userA = usersRows.find((u) => u.id === ex.requesterId);
    const userB = usersRows.find((u) => u.id === ex.recipientId);
    if (!userA || !userB) continue;

    const content = buildReminderContent({
      exchangeCode: ex.exchangeCode,
      userAName: userA.fullName,
      userBName: userB.fullName,
      book1: ex.requesterBookTitle || 'Direct Borrow (No swap book)',
      book2: ex.recipientBookTitle || 'Book 2',
      acceptedAt: ex.acceptedAt,
      startDate: ex.exchangeStartDate,
      deadline: ex.exchangeDeadline,
      remainingDays,
      status: ex.status,
      lateChargePerDayInr: ex.lateChargePerDayInr,
    });

    for (const recipient of [userA, userB]) {
      const existing = await db
        .select({ id: emailNotificationLogs.id })
        .from(emailNotificationLogs)
        .where(
          and(
            eq(emailNotificationLogs.exchangeId, ex.id),
            eq(emailNotificationLogs.recipientUserId, recipient.id),
            eq(emailNotificationLogs.reminderType, reminderType),
          ),
        )
        .limit(1);

      if (existing[0]) continue;

      const sendResult = await sendResendEmail({
        to: recipient.email,
        subject: content.subject,
        text: content.text,
        html: content.html,
      });

      await db
        .insert(emailNotificationLogs)
        .values({
          exchangeId: ex.id,
          recipientUserId: recipient.id,
          recipientEmail: recipient.email,
          reminderType,
          subject: content.subject,
          status: sendResult.status,
          providerMessageId: sendResult.providerMessageId,
        })
        .onConflictDoNothing();

      await createInAppNotification({
        userId: recipient.id,
        type: reminderType,
        title: `Exchange Deadline: ${content.remainingLabel}`,
        message: `${ex.exchangeCode}: ${ex.requesterBookTitle ? `${ex.requesterBookTitle} ↔ ${ex.recipientBookTitle}` : `Borrow Request: ${ex.recipientBookTitle}`} is due ${formatIstDate(ex.exchangeDeadline)}.`,
        linkType: 'exchange',
        linkId: ex.id,
      });

      remindersProcessed += 1;
    }
  }

  return { checked: active.length, expiredCount, remindersProcessed };
}
