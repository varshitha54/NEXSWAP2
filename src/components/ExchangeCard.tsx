import { useEffect, useState } from 'react';
import { Check, Clock, MessageSquare, Star, XCircle } from 'lucide-react';
import type { ExchangeRecord } from '../types';
import { formatDate } from '../types';
import { authFetch } from '../lib/firebase';

interface ExchangeCardProps {
  exchange: ExchangeRecord;
  currentUserId: number;
  onUpdated: () => void;
  onChatPartner: (otherUserId: number, exchangeId: number) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

function getCountdownLabel(deadlineIso: string | null, status: string, nowMs: number): {
  text: string;
  tone: 'normal' | 'warning' | 'urgent';
} {
  if (!deadlineIso || !['accepted', 'in_progress'].includes(status)) {
    return { text: '—', tone: 'normal' };
  }
  const diff = new Date(deadlineIso).getTime() - nowMs;
  if (diff <= 0) return { text: 'Deadline reached', tone: 'urgent' };
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const text = `${days}d ${hours}h ${mins}m remaining`;
  if (days <= 1) return { text, tone: 'urgent' };
  if (days <= 3) return { text, tone: 'warning' };
  return { text, tone: 'normal' };
}

export function ExchangeCard({
  exchange,
  currentUserId,
  onUpdated,
  onChatPartner,
  onToast,
}: ExchangeCardProps) {
  const [nowMs, setNowMs] = useState(Date.now());
  const [acceptDeadline, setAcceptDeadline] = useState(() => {
    const src = exchange.proposedDeadline ?? new Date(Date.now() + 7 * 86400000).toISOString();
    return new Date(src).toISOString().split('T')[0];
  });
  const [acceptLateCharge, setAcceptLateCharge] = useState(
    String(exchange.lateChargePerDayInr ?? 0),
  );
  const [overdueChargeInput, setOverdueChargeInput] = useState(
    String(exchange.overdueChargeInr ?? 0),
  );
  const [lateChargeNoteInput, setLateChargeNoteInput] = useState(
    exchange.lateChargeNote ?? '',
  );
  const [showReview, setShowReview] = useState(false);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!['accepted', 'in_progress'].includes(exchange.status)) return;
    const t = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(t);
  }, [exchange.status]);

  const isRequester = exchange.requesterId === currentUserId;
  const isRecipient = exchange.recipientId === currentUserId;
  const otherUser = isRequester ? exchange.recipient : exchange.requester;
  const myConfirmed = isRequester ? exchange.requesterConfirmed : exchange.recipientConfirmed;
  const countdown = getCountdownLabel(exchange.exchangeDeadline, exchange.status, nowMs);

  const act = async (path: string, body?: unknown, successMsg?: string) => {
    setBusy(true);
    try {
      const res = await authFetch(path, {
        method: 'POST',
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed');
      if (successMsg) onToast(successMsg);
      onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const deadlineDateObj = exchange.exchangeDeadline
    ? new Date(exchange.exchangeDeadline)
    : exchange.proposedDeadline
      ? new Date(exchange.proposedDeadline)
      : null;
  const isExceeded =
    exchange.status === 'expired' ||
    (['accepted', 'in_progress'].includes(exchange.status) &&
      deadlineDateObj !== null &&
      deadlineDateObj.getTime() < nowMs);
  const daysOverdue =
    isExceeded && deadlineDateObj
      ? Math.max(1, Math.ceil((nowMs - deadlineDateObj.getTime()) / (1000 * 60 * 60 * 24)))
      : 0;
  const estimatedOverdue =
    exchange.lateChargePerDayInr > 0 ? daysOverdue * exchange.lateChargePerDayInr : 0;

  const saveOverdueCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await authFetch(`/api/exchanges/${exchange.id}/late-charge`, {
        method: 'PATCH',
        body: JSON.stringify({
          overdueChargeInr: Math.max(0, Math.round(Number(overdueChargeInput) || 0)),
          lateChargeNote: lateChargeNoteInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save charge.');
      onToast('Overdue charge saved.');
      onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save charge.', true);
    } finally {
      setBusy(false);
    }
  };

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otherUser) return;
    setBusy(true);
    try {
      const res = await authFetch('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: otherUser.id,
          exchangeId: exchange.id,
          rating,
          comment,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onToast('Review submitted.');
      setShowReview(false);
      setComment('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not submit review.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="bg-white border border-[#E6E3DC] p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#F0EDE6] pb-3">
        <div>
          <p className="font-mono text-xs text-[#5C5852] tabular-nums">
            {exchange.exchangeCode} · Status: <span className="font-medium text-[#171614] capitalize">{exchange.status.replace('_', ' ')}</span>
          </p>
          <h3 className="mt-1 font-display text-lg text-[#171614]">
            {exchange.requesterBookTitle
              ? `${exchange.requesterBookTitle} ↔ ${exchange.recipientBookTitle}`
              : `Borrow Request: ${exchange.recipientBookTitle}`}
          </h3>
          <p className="text-xs text-[#5C5852] mt-0.5">
            {exchange.requester?.fullName ?? 'Reader A'} &amp; {exchange.recipient?.fullName ?? 'Reader B'}
            {!exchange.requesterBookTitle && ' · Direct borrow (no swap book)'}
          </p>
        </div>

        {['accepted', 'in_progress'].includes(exchange.status) && (
          <div
            className={`inline-flex items-center gap-1.5 font-mono text-xs tabular-nums ${
              countdown.tone === 'urgent'
                ? 'text-[#B91C1C]'
                : countdown.tone === 'warning'
                  ? 'text-[#B45309]'
                  : 'text-[#1B4332]'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            <span>{countdown.text}</span>
          </div>
        )}
      </div>

      {/* Exact agreed dates & late charge */}
      <dl className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs">
        <div>
          <dt className="text-[#5C5852]">Accepted Date</dt>
          <dd className="mt-0.5 font-mono text-[#171614] tabular-nums">
            {formatDate(exchange.acceptedAt)}
          </dd>
        </div>
        <div>
          <dt className="text-[#5C5852]">Start Date</dt>
          <dd className="mt-0.5 font-mono text-[#171614] tabular-nums">
            {formatDate(exchange.exchangeStartDate)}
          </dd>
        </div>
        <div>
          <dt className="text-[#5C5852]">Deadline</dt>
          <dd className="mt-0.5 font-mono font-medium text-[#171614] tabular-nums">
            {formatDate(exchange.exchangeDeadline ?? exchange.proposedDeadline)}
          </dd>
        </div>
        <div>
          <dt className="text-[#5C5852]">Late Charge</dt>
          <dd className="mt-0.5 font-mono text-[#171614] tabular-nums">
            {exchange.lateChargePerDayInr > 0 ? `₹${exchange.lateChargePerDayInr}/day` : 'None'}
          </dd>
        </div>
        <div>
          <dt className="text-[#5C5852]">Confirmations</dt>
          <dd className="mt-0.5 text-[#171614]">
            {exchange.requesterConfirmed ? 'User A ✓' : 'User A —'} ·{' '}
            {exchange.recipientConfirmed ? 'User B ✓' : 'User B —'}
          </dd>
        </div>
      </dl>

      {isExceeded && (
        <form
          onSubmit={saveOverdueCharge}
          className="bg-[#FEF2F2] border border-[#FECACA] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#991B1B]">
              Exchange date exceeded ({daysOverdue} {daysOverdue === 1 ? 'day' : 'days'} overdue)
            </span>
            {estimatedOverdue > 0 && (
              <span className="font-mono text-[#991B1B] tabular-nums">
                Auto-estimate: ₹{estimatedOverdue} (₹{exchange.lateChargePerDayInr}/day)
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-medium text-[#7F1D1D] mb-1">
                Overdue Charge (₹)
              </label>
              <input
                type="number"
                min={0}
                max={100000}
                value={overdueChargeInput}
                onChange={(e) => setOverdueChargeInput(e.target.value)}
                placeholder={String(estimatedOverdue || 0)}
                className="w-full bg-white border border-[#FCA5A5] px-3 py-1.5 text-sm font-mono tabular-nums text-[#171614]"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-medium text-[#7F1D1D] mb-1">
                Charge Note / Reason
              </label>
              <input
                type="text"
                maxLength={300}
                value={lateChargeNoteInput}
                onChange={(e) => setLateChargeNoteInput(e.target.value)}
                placeholder="Reason or settlement note..."
                className="w-full bg-white border border-[#FCA5A5] px-3 py-1.5 text-xs text-[#171614]"
              />
            </div>
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={busy}
                className="w-full px-3 py-2 text-xs font-medium bg-[#B91C1C] text-white hover:bg-[#991B1B] disabled:opacity-60"
              >
                Save Charge
              </button>
            </div>
          </div>
        </form>
      )}

      {!isExceeded && exchange.overdueChargeInr > 0 && (
        <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 font-mono tabular-nums">
          Recorded overdue charge: ₹{exchange.overdueChargeInr}
          {exchange.lateChargeNote ? ` · ${exchange.lateChargeNote}` : ''}
        </p>
      )}

      {exchange.message && (
        <p className="text-xs text-[#4A4640] bg-[#FAF9F6] border border-[#F0EDE6] px-3 py-2">
          Note: {exchange.message}
        </p>
      )}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-3 pt-1">
        {exchange.status === 'pending' && isRecipient && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={acceptDeadline}
              min={new Date(Date.now() + 86400000).toISOString().split('T')[0]}
              onChange={(e) => setAcceptDeadline(e.target.value)}
              className="border border-[#E6E3DC] px-2.5 py-1.5 text-xs"
            />
            <input
              type="number"
              min={0}
              max={5000}
              value={acceptLateCharge}
              onChange={(e) => setAcceptLateCharge(e.target.value)}
              placeholder="Late ₹/day"
              aria-label="Late charge per day in INR"
              className="w-28 border border-[#E6E3DC] px-2.5 py-1.5 text-xs font-mono tabular-nums"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(
                  `/api/exchanges/${exchange.id}/accept`,
                  {
                    deadline: new Date(`${acceptDeadline}T18:00:00+05:30`).toISOString(),
                    lateChargePerDayInr: Math.max(0, Math.round(Number(acceptLateCharge) || 0)),
                  },
                  'Exchange accepted and deadline reminders armed.',
                )
              }
              className="px-4 py-1.5 text-xs font-medium bg-[#1B4332] text-white hover:bg-[#143225]"
            >
              Accept Exchange
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => act(`/api/exchanges/${exchange.id}/reject`, undefined, 'Exchange declined.')}
              className="px-4 py-1.5 text-xs font-medium border border-[#E6E3DC] text-[#B91C1C] hover:border-[#B91C1C]"
            >
              Reject
            </button>
          </div>
        )}

        {['accepted', 'in_progress'].includes(exchange.status) && !myConfirmed && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              act(
                `/api/exchanges/${exchange.id}/confirm`,
                undefined,
                'Exchange handoff confirmed.',
              )
            }
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium bg-[#1B4332] text-white hover:bg-[#143225]"
          >
            <Check className="h-3.5 w-3.5" />
            Confirm Completion
          </button>
        )}

        {['pending', 'accepted', 'in_progress'].includes(exchange.status) && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              act(
                `/api/exchanges/${exchange.id}/cancel`,
                undefined,
                'Exchange cancelled and reminders stopped.',
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs border border-[#E6E3DC] text-[#5C5852] hover:text-[#B91C1C]"
          >
            <XCircle className="h-3.5 w-3.5" />
            Cancel
          </button>
        )}

        {otherUser && (
          <button
            type="button"
            onClick={() => onChatPartner(otherUser.id, exchange.id)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs border border-[#E6E3DC] text-[#171614] hover:border-[#171614]"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Chat with {otherUser.fullName}
          </button>
        )}

        {exchange.status === 'completed' && otherUser && (
          <button
            type="button"
            onClick={() => setShowReview((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs border border-[#1B4332] text-[#1B4332]"
          >
            <Star className="h-3.5 w-3.5" />
            Review Partner
          </button>
        )}
      </div>

      {showReview && (
        <form onSubmit={submitReview} className="pt-3 border-t border-[#F0EDE6] flex flex-wrap gap-2 items-center">
          <select
            value={rating}
            onChange={(e) => setRating(Number(e.target.value))}
            className="border border-[#E6E3DC] px-2.5 py-1.5 text-xs bg-white"
          >
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n} Stars
              </option>
            ))}
          </select>
          <input
            type="text"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Share your exchange experience..."
            className="flex-1 min-w-[180px] border border-[#E6E3DC] px-3 py-1.5 text-xs bg-white"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-1.5 text-xs font-medium bg-[#1B4332] text-white"
          >
            Submit Review
          </button>
        </form>
      )}
    </article>
  );
}
