import { useEffect, useState } from 'react';
import { X, Repeat } from 'lucide-react';
import type { BookItem } from '../types';
import { authFetch } from '../lib/firebase';

interface ExchangeModalProps {
  targetBook: BookItem;
  onClose: () => void;
  onSuccess: () => void;
  onNavigateSell: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function ExchangeModal({
  targetBook,
  onClose,
  onSuccess,
  onNavigateSell,
  onToast,
}: ExchangeModalProps) {
  const [myBooks, setMyBooks] = useState<BookItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'swap' | 'borrow'>('swap');
  const [selectedBookId, setSelectedBookId] = useState<number | ''>('');
  const [deadline, setDeadline] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().split('T')[0];
  });
  const [lateChargePerDay, setLateChargePerDay] = useState('25');
  const [lateChargeNote, setLateChargeNote] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    authFetch('/api/books?mine=true')
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || 'Could not load your listed books.');
        const list = (data.books ?? []).filter(
          (b: BookItem) => b.status === 'available' && b.id !== targetBook.id,
        );
        setMyBooks(list);
        if (list[0]) {
          setSelectedBookId(list[0].id);
        } else {
          setMode('borrow');
        }
      })
      .catch((err) => {
        setMode('borrow');
        onToast(err instanceof Error ? err.message : 'Could not load your listed books.', true);
      })
      .finally(() => setLoading(false));
  }, [targetBook.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'swap' && !selectedBookId) {
      onToast('Please select one of your books to offer, or switch to Borrow Without Swap.', true);
      return;
    }
    setSubmitting(true);
    try {
      const res = await authFetch('/api/exchanges', {
        method: 'POST',
        body: JSON.stringify({
          requesterBookId: mode === 'swap' ? Number(selectedBookId) : null,
          recipientBookId: targetBook.id,
          proposedDeadline: new Date(`${deadline}T18:00:00+05:30`).toISOString(),
          lateChargePerDayInr: Math.max(0, Math.round(Number(lateChargePerDay) || 0)),
          lateChargeNote: lateChargeNote.trim(),
          message,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed');
      onToast(
        mode === 'swap'
          ? `Exchange request ${data.exchange?.exchangeCode ?? ''} sent.`
          : `Borrow request ${data.exchange?.exchangeCode ?? ''} sent.`,
      );
      onSuccess();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Request failed.', true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-[#FAF9F6] border border-[#E6E3DC] p-6 md:p-8 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E6E3DC] pb-4">
          <div>
            <p className="text-xs text-[#5C5852]">
              {mode === 'swap' ? 'Propose Book Swap' : 'Direct Borrow Request'}
            </p>
            <h2 className="mt-1 font-display text-2xl text-[#171614]">
              {mode === 'swap' ? 'Request Exchange' : 'Request Book'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#5C5852] hover:text-[#171614]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 p-4 bg-white border border-[#E6E3DC]">
          <p className="text-xs text-[#5C5852]">You are requesting</p>
          <p className="mt-0.5 font-display text-base font-medium text-[#171614]">
            {targetBook.title}
          </p>
          <p className="text-xs text-[#5C5852]">
            {targetBook.author} · Owner: {targetBook.sellerName}
          </p>
        </div>

        {loading ? (
          <p className="py-8 text-center text-sm text-[#5C5852]">Loading your books...</p>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div className="grid grid-cols-2 border border-[#E6E3DC] bg-white">
              <button
                type="button"
                onClick={() => setMode('borrow')}
                className={`py-2.5 text-xs font-medium transition-colors ${
                  mode === 'borrow'
                    ? 'bg-[#1B4332] text-white'
                    : 'text-[#5C5852] hover:text-[#171614]'
                }`}
              >
                Borrow Without Swap
              </button>
              <button
                type="button"
                onClick={() => setMode('swap')}
                className={`py-2.5 text-xs font-medium transition-colors ${
                  mode === 'swap'
                    ? 'bg-[#1B4332] text-white'
                    : 'text-[#5C5852] hover:text-[#171614]'
                }`}
              >
                Swap a Book
              </button>
            </div>

            {mode === 'borrow' ? (
              <div className="p-3.5 bg-[#EDF4F0] border border-[#CFE0D6] text-xs text-[#1B4332]">
                No book needed in return — send a direct request to borrow{' '}
                <span className="font-medium">{targetBook.title}</span> with an agreed return deadline.
              </div>
            ) : myBooks.length === 0 ? (
              <div className="p-4 bg-white border border-[#E6E3DC] text-center space-y-2.5">
                <p className="text-xs text-[#5C5852]">
                  You don&apos;t have any books listed yet. Switch to{' '}
                  <button
                    type="button"
                    onClick={() => setMode('borrow')}
                    className="text-[#1B4332] font-medium underline"
                  >
                    Borrow Without Swap
                  </button>{' '}
                  or list a book first.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateSell();
                  }}
                  className="px-4 py-2 text-xs font-medium border border-[#1B4332] text-[#1B4332] hover:bg-[#EDF4F0]"
                >
                  List a Book Now
                </button>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-[#171614] mb-1.5">
                  Offer one of your books
                </label>
                <select
                  value={selectedBookId}
                  onChange={(e) => setSelectedBookId(Number(e.target.value))}
                  className="w-full bg-white border border-[#E6E3DC] px-3 py-2.5 text-sm"
                  required
                >
                  {myBooks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} ({b.condition})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#171614] mb-1.5">
                {mode === 'swap' ? 'Proposed exchange deadline' : 'Proposed return deadline'}
              </label>
              <input
                type="date"
                value={deadline}
                min={new Date(Date.now() + 86400000).toISOString().split('T')[0]}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full bg-white border border-[#E6E3DC] px-3 py-2.5 text-sm"
                required
              />
              <p className="mt-1 text-xs text-[#5C5852]">
                Automatic email &amp; in-app reminders trigger 3 days before, 1 day before, and on the deadline day.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#171614] mb-1.5">
                  Late charge if date exceeds (₹ / day)
                </label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={lateChargePerDay}
                  onChange={(e) => setLateChargePerDay(e.target.value)}
                  placeholder="0"
                  className="w-full bg-white border border-[#E6E3DC] px-3 py-2.5 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#171614] mb-1.5">
                  Late charge note (optional)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={lateChargeNote}
                  onChange={(e) => setLateChargeNote(e.target.value)}
                  placeholder="e.g., Charged after grace day"
                  className="w-full bg-white border border-[#E6E3DC] px-3 py-2.5 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#171614] mb-1.5">
                Note for {targetBook.sellerName} (optional)
              </label>
              <textarea
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={
                  mode === 'borrow'
                    ? 'Explain when you can pick it up and return it...'
                    : 'Share a convenient meetup spot or book condition notes...'
                }
                className="w-full bg-white border border-[#E6E3DC] px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm border border-[#E6E3DC] text-[#5C5852] hover:text-[#171614]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || (mode === 'swap' && myBooks.length === 0)}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium bg-[#1B4332] text-white hover:bg-[#143225] disabled:opacity-60"
              >
                <Repeat className="h-4 w-4" />
                {submitting
                  ? 'Sending...'
                  : mode === 'swap'
                    ? 'Send Exchange Request'
                    : 'Send Borrow Request'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
