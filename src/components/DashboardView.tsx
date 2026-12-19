import { useEffect, useState } from 'react';
import { Bell, MapPin, Star, CheckCheck } from 'lucide-react';
import type {
  BookItem,
  Category,
  ExchangeRecord,
  NotificationItem,
  OrderRecord,
  PaymentRecord,
  ReviewItem,
  UserLocation,
  UserProfile,
} from '../types';
import { formatDate, formatInr } from '../types';
import { authFetch, changeAccountPassword, getAuthErrorMessage } from '../lib/firebase';
import { ExchangeCard } from './ExchangeCard';

interface DashboardViewProps {
  profile: UserProfile;
  location: UserLocation | null;
  categories: Category[];
  initialTab?: string;
  onProfileUpdated: () => void;
  onChatPartner: (otherUserId: number, exchangeId: number) => void;
  onEnableLocation: () => void;
  onDisableLocation: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type TabKey =
  | 'exchanges'
  | 'listings'
  | 'orders'
  | 'sales'
  | 'payments'
  | 'reviews'
  | 'notifications'
  | 'profile';

export function DashboardView({
  profile,
  location,
  initialTab,
  onProfileUpdated,
  onChatPartner,
  onEnableLocation,
  onDisableLocation,
  onToast,
}: DashboardViewProps) {
  const [tab, setTab] = useState<TabKey>((initialTab as TabKey) || 'exchanges');
  const [myBooks, setMyBooks] = useState<BookItem[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [sales, setSales] = useState<
    Array<{
      orderItemId: number;
      orderNumber: string;
      orderStatus: string;
      buyerName: string;
      title: string;
      priceInr: number;
      quantity: number;
      createdAt: string;
    }>
  >([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [exchanges, setExchanges] = useState<ExchangeRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [writtenReviews, setWrittenReviews] = useState<ReviewItem[]>([]);
  const [receivedReviews, setReceivedReviews] = useState<ReviewItem[]>([]);

  const [fullName, setFullName] = useState(profile.fullName);
  const [phone, setPhone] = useState(profile.phone);
  const [bio, setBio] = useState(profile.bio);
  const [locationLabel, setLocationLabel] = useState(profile.locationLabel);
  const [reviewOrder, setReviewOrder] = useState<OrderRecord | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      onToast('New password must be at least 6 characters long.', true);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      onToast('New passwords do not match.', true);
      return;
    }
    setChangingPassword(true);
    try {
      await changeAccountPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onToast('Password updated successfully.');
    } catch (err) {
      onToast(getAuthErrorMessage(err), true);
    } finally {
      setChangingPassword(false);
    }
  };

  const loadAll = async () => {
    try {
      const responses = await Promise.all([
        authFetch('/api/books?mine=true'),
        authFetch('/api/orders'),
        authFetch('/api/orders/sales'),
        authFetch('/api/payments'),
        authFetch('/api/exchanges'),
        authFetch('/api/notifications'),
        authFetch('/api/reviews/mine'),
      ]);
      const failed = responses.find((res) => !res.ok);
      if (failed) {
        const errBody = await failed.json().catch(() => ({}));
        throw new Error(errBody.error || 'Could not load dashboard records.');
      }
      const [b, o, s, p, e, n, r] = await Promise.all(
        responses.map((res) => res.json()),
      );
      setMyBooks(b.books ?? []);
      setOrders(o.orders ?? []);
      setSales(s.sales ?? []);
      setPayments(p.payments ?? []);
      setExchanges(e.exchanges ?? []);
      setNotifications(n.notifications ?? []);
      setWrittenReviews(r.written ?? []);
      setReceivedReviews(r.received ?? []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not load dashboard records.', true);
    }
  };

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab as TabKey);
    }
  }, [initialTab]);

  useEffect(() => {
    loadAll();
  }, []);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, phone, bio, locationLabel }),
      });
      if (!res.ok) throw new Error('Update failed');
      onToast('Profile updated.');
      onProfileUpdated();
    } catch {
      onToast('Could not update profile.', true);
    }
  };

  const cancelOrder = async (orderId: number) => {
    try {
      const res = await authFetch(`/api/orders/${orderId}/cancel`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onToast('Order cancelled and stock restored.');
      loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not cancel order.', true);
    }
  };

  const markAllRead = async () => {
    await authFetch('/api/notifications/read-all', { method: 'POST' });
    loadAll();
    onProfileUpdated();
  };

  const submitOrderReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewOrder || !reviewOrder.items[0]?.sellerId) return;
    try {
      const res = await authFetch('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: reviewOrder.items[0].sellerId,
          orderId: reviewOrder.id,
          rating,
          comment,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onToast('Seller review saved.');
      setReviewOrder(null);
      setComment('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not submit review.', true);
    }
  };

  const tabs: Array<{ id: TabKey; label: string }> = [
    { id: 'exchanges', label: `Exchanges (${exchanges.length})` },
    { id: 'listings', label: `My Listings (${myBooks.length})` },
    { id: 'orders', label: `My Orders (${orders.length})` },
    { id: 'sales', label: `My Sales (${sales.length})` },
    { id: 'payments', label: 'Payments & Receipts' },
    { id: 'reviews', label: `My Reviews (${writtenReviews.length + receivedReviews.length})` },
    {
      id: 'notifications',
      label: `Notifications (${notifications.filter((n) => !n.isRead).length})`,
    },
    { id: 'profile', label: 'Profile & Location' },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 py-10">
      <div className="border-b border-[#E6E3DC] pb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#5C5852]">Reader Workspace</p>
          <h1 className="mt-1 font-display text-3xl text-[#171614]">
            Welcome, {profile.fullName}
          </h1>
        </div>
        <p className="text-xs text-[#5C5852]">
          Role: <span className="text-[#171614] font-medium capitalize">{profile.role}</span> ·{' '}
          {location?.sharingEnabled ? `Location sharing on (${location.approximateArea})` : 'Location sharing off'}
        </p>
      </div>

      {/* Horizontal segmented tab bar */}
      <div className="mt-6 flex flex-wrap gap-1 border-b border-[#E6E3DC] overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
            }}
            className={`px-4 py-2.5 text-sm whitespace-nowrap shrink-0 border-b-2 transition-colors ${
              tab === t.id
                ? 'border-[#1B4332] text-[#171614] font-medium'
                : 'border-transparent text-[#5C5852] hover:text-[#171614]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-8">
        {tab === 'exchanges' && (
          <div className="space-y-4">
            {exchanges.length === 0 ? (
              <div className="bg-white border border-[#E6E3DC] p-12 text-center text-sm text-[#5C5852]">
                No exchange requests yet. Open any book marked for exchange to send a swap proposal with an agreed deadline.
              </div>
            ) : (
              exchanges.map((ex) => (
                <ExchangeCard
                  key={ex.id}
                  exchange={ex}
                  currentUserId={profile.id}
                  onUpdated={loadAll}
                  onChatPartner={onChatPartner}
                  onToast={onToast}
                />
              ))
            )}
          </div>
        )}

        {tab === 'listings' && (
          <div className="space-y-6">
            {myBooks.length === 0 ? (
              <div className="bg-white border border-[#E6E3DC] p-12 text-center text-sm text-[#5C5852]">
                You have not listed any books yet. Use &ldquo;Sell&rdquo; in the top navigation to list a book for sale or exchange.
              </div>
            ) : (
              <div className="overflow-x-auto bg-white border border-[#E6E3DC]">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#E6E3DC] text-xs text-[#5C5852]">
                    <tr>
                      <th className="py-3 px-4 font-medium">Title</th>
                      <th className="py-3 px-4 font-medium">Mode</th>
                      <th className="py-3 px-4 font-medium text-right">Price</th>
                      <th className="py-3 px-4 font-medium text-right">Stock</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EDE6]">
                    {myBooks.map((b) => (
                      <tr key={b.id} className="hover:bg-[#FAF9F6]">
                        <td className="py-3 px-4">
                          <p className="font-medium text-[#171614]">{b.title}</p>
                          <p className="text-xs text-[#5C5852]">{b.author}</p>
                        </td>
                        <td className="py-3 px-4 text-xs capitalize">{b.listingType}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {b.listingType === 'exchange' ? '—' : formatInr(b.priceInr)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{b.quantity}</td>
                        <td className="py-3 px-4 text-xs capitalize">{b.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'orders' && (
          <div className="space-y-4">
            {orders.length === 0 ? (
              <div className="bg-white border border-[#E6E3DC] p-12 text-center text-sm text-[#5C5852]">
                You have not placed any orders yet.
              </div>
            ) : (
              orders.map((o) => (
                <div key={o.id} className="bg-white border border-[#E6E3DC] p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F0EDE6] pb-3">
                    <div>
                      <p className="font-mono text-xs text-[#5C5852]">
                        {o.orderNumber} · {formatDate(o.createdAt)} · Status: <span className="text-[#171614] font-medium capitalize">{o.status.replace('_', ' ')}</span>
                      </p>
                      <p className="mt-1 text-sm text-[#171614]">
                        {o.items.map((i) => `${i.quantity}× ${i.title}`).join(', ')}
                      </p>
                    </div>
                    <p className="font-mono text-base font-medium tabular-nums">
                      {formatInr(o.totalInr)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#5C5852]">
                    <span>
                      Receipt: {o.payment?.receiptNumber ?? 'Pending'} · Payment: {o.payment?.status ?? '—'}
                    </span>
                    <div className="flex gap-3">
                      {['pending_payment', 'confirmed', 'paid'].includes(o.status) && (
                        <button
                          type="button"
                          onClick={() => cancelOrder(o.id)}
                          className="text-[#B91C1C] hover:underline"
                        >
                          Cancel Order
                        </button>
                      )}
                      {['paid', 'confirmed', 'delivered'].includes(o.status) && (
                        <button
                          type="button"
                          onClick={() => setReviewOrder(o)}
                          className="inline-flex items-center gap-1 text-[#1B4332] hover:underline"
                        >
                          <Star className="h-3.5 w-3.5" />
                          Leave Review
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
            {reviewOrder && (
              <form
                onSubmit={submitOrderReview}
                className="bg-white border border-[#1B4332] p-5 space-y-3"
              >
                <p className="text-sm font-medium text-[#171614]">
                  Review seller for order {reviewOrder.orderNumber}
                </p>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={rating}
                    onChange={(e) => setRating(Number(e.target.value))}
                    className="border border-[#E6E3DC] px-3 py-2 text-xs bg-[#FAF9F6]"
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
                    placeholder="Comment on book condition and handoff..."
                    className="flex-1 min-w-[200px] border border-[#E6E3DC] px-3 py-2 text-xs bg-[#FAF9F6]"
                  />
                  <button type="submit" className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-white">
                    Submit
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewOrder(null)}
                    className="px-3 py-2 text-xs border border-[#E6E3DC]"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {tab === 'sales' && (
          <div className="overflow-x-auto bg-white border border-[#E6E3DC]">
            {sales.length === 0 ? (
              <div className="p-12 text-center text-sm text-[#5C5852]">No sales recorded yet.</div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E6E3DC] text-xs text-[#5C5852]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Order</th>
                    <th className="py-3 px-4 font-medium">Book</th>
                    <th className="py-3 px-4 font-medium">Buyer</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EDE6]">
                  {sales.map((s) => (
                    <tr key={s.orderItemId}>
                      <td className="py-3 px-4 font-mono text-xs">{s.orderNumber}</td>
                      <td className="py-3 px-4">{s.quantity}× {s.title}</td>
                      <td className="py-3 px-4 text-[#5C5852]">{s.buyerName}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatInr(s.priceInr * s.quantity)}
                      </td>
                      <td className="py-3 px-4 text-xs capitalize">{s.orderStatus.replace('_', ' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'payments' && (
          <div className="overflow-x-auto bg-white border border-[#E6E3DC]">
            {payments.length === 0 ? (
              <div className="p-12 text-center text-sm text-[#5C5852]">No payment records yet.</div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E6E3DC] text-xs text-[#5C5852]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Receipt</th>
                    <th className="py-3 px-4 font-medium">Order</th>
                    <th className="py-3 px-4 font-medium">Method</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EDE6]">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 px-4 font-mono text-xs">{p.receiptNumber}</td>
                      <td className="py-3 px-4 font-mono text-xs">{p.orderNumber ?? '—'}</td>
                      <td className="py-3 px-4 text-xs capitalize">{p.provider}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatInr(p.amountInr)}
                      </td>
                      <td className="py-3 px-4 text-xs capitalize">{p.status}</td>
                      <td className="py-3 px-4 text-xs text-[#5C5852]">{formatDate(p.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'reviews' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="space-y-3">
              <h2 className="font-display text-xl text-[#171614]">
                Reviews You Wrote ({writtenReviews.length})
              </h2>
              <div className="bg-white border border-[#E6E3DC] divide-y divide-[#E6E3DC]">
                {writtenReviews.length === 0 ? (
                  <p className="p-8 text-sm text-[#5C5852] text-center">
                    You have not written any reviews yet.
                  </p>
                ) : (
                  writtenReviews.map((r) => (
                    <div key={r.id} className="p-4 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#171614]">
                          {r.bookTitle ? r.bookTitle : `Seller: ${r.targetUserName ?? 'Member'}`}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-0.5 text-[#B45309]">
                            <Star className="h-3.5 w-3.5" fill="currentColor" />
                            <span className="font-mono text-[#171614] tabular-nums">{r.rating}/5</span>
                          </span>
                          <span className="text-[#5C5852]">{formatDate(r.createdAt)}</span>
                        </div>
                      </div>
                      {r.comment && <p className="text-sm text-[#3B3834]">{r.comment}</p>}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="font-display text-xl text-[#171614]">
                Reviews Received ({receivedReviews.length})
              </h2>
              <div className="bg-white border border-[#E6E3DC] divide-y divide-[#E6E3DC]">
                {receivedReviews.length === 0 ? (
                  <p className="p-8 text-sm text-[#5C5852] text-center">
                    No reviews received on your books or account yet.
                  </p>
                ) : (
                  receivedReviews.map((r) => (
                    <div key={r.id} className="p-4 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#171614]">
                          {r.reviewerName}
                          {r.bookTitle ? ` · ${r.bookTitle}` : ''}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-0.5 text-[#B45309]">
                            <Star className="h-3.5 w-3.5" fill="currentColor" />
                            <span className="font-mono text-[#171614] tabular-nums">{r.rating}/5</span>
                          </span>
                          <span className="text-[#5C5852]">{formatDate(r.createdAt)}</span>
                        </div>
                      </div>
                      {r.comment && <p className="text-sm text-[#3B3834]">{r.comment}</p>}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'notifications' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-[#5C5852]">
                Automatic alerts for exchanges, deadlines, orders, chat messages, and wishlist price updates.
              </p>
              {notifications.some((n) => !n.isRead) && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B4332] hover:underline"
                >
                  <CheckCheck className="h-4 w-4" />
                  Mark all as read
                </button>
              )}
            </div>
            <div className="divide-y divide-[#E6E3DC] bg-white border border-[#E6E3DC]">
              {notifications.length === 0 ? (
                <div className="p-12 text-center text-sm text-[#5C5852]">No notifications yet.</div>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-4 flex items-start justify-between gap-4 ${
                      n.isRead ? 'bg-white' : 'bg-[#EDF4F0]/50'
                    }`}
                  >
                    <div className="flex gap-3">
                      <Bell className="h-4 w-4 mt-0.5 text-[#1B4332] shrink-0" />
                      <div>
                        <p className="text-sm font-medium text-[#171614]">{n.title}</p>
                        <p className="text-xs text-[#5C5852] mt-0.5">{n.message}</p>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-[#5C5852] whitespace-nowrap shrink-0">
                      {formatDate(n.createdAt)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'profile' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <form
              onSubmit={saveProfile}
              className="lg:col-span-7 bg-white border border-[#E6E3DC] p-6 space-y-4"
            >
              <h2 className="font-display text-xl text-[#171614]">Profile Details</h2>
              <div>
                <label className="block text-xs font-medium mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full border border-[#E6E3DC] px-3 py-2 text-sm bg-[#FAF9F6]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Account Email</label>
                <input
                  type="email"
                  disabled
                  value={profile.email}
                  className="w-full border border-[#E6E3DC] px-3 py-2 text-sm bg-[#F0EDE6] text-[#5C5852]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Phone</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full border border-[#E6E3DC] px-3 py-2 text-sm bg-[#FAF9F6]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Neighborhood / City</label>
                <input
                  type="text"
                  value={locationLabel}
                  onChange={(e) => setLocationLabel(e.target.value)}
                  className="w-full border border-[#E6E3DC] px-3 py-2 text-sm bg-[#FAF9F6]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Short Bio</label>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full border border-[#E6E3DC] px-3 py-2 text-sm bg-[#FAF9F6]"
                />
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 text-sm font-medium bg-[#1B4332] text-white hover:bg-[#143225]"
              >
                Save Profile
              </button>
            </form>

            <div className="lg:col-span-5 space-y-6 h-fit">
              <div className="bg-white border border-[#E6E3DC] p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-[#1B4332]" />
                  <h2 className="font-display text-xl text-[#171614]">Location Privacy</h2>
                </div>
                <p className="text-sm text-[#5C5852] leading-relaxed">
                  Location sharing is strictly voluntary. When enabled, other users only see your approximate neighborhood and rounded distance—never your exact home coordinates.
                </p>
                <p className="text-xs font-medium text-[#171614]">
                  Current status: {location?.sharingEnabled ? 'Sharing enabled' : 'Sharing disabled'}
                </p>
                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onEnableLocation}
                    className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-white hover:bg-[#143225]"
                  >
                    Update Shared Location
                  </button>
                  {location?.sharingEnabled && (
                    <button
                      type="button"
                      onClick={onDisableLocation}
                      className="px-4 py-2 text-xs font-medium border border-[#E6E3DC] text-[#B91C1C]"
                    >
                      Stop Sharing
                    </button>
                  )}
                </div>
              </div>

              <form
                onSubmit={handlePasswordChange}
                className="bg-white border border-[#E6E3DC] p-6 space-y-4"
              >
                <h2 className="font-display text-xl text-[#171614]">Change Password</h2>
                <div>
                  <label className="block text-xs font-medium mb-1">Current Password</label>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full border border-[#E6E3DC] px-3 py-2 text-sm bg-[#FAF9F6]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">New Password</label>
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    placeholder="At least 6 characters"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full border border-[#E6E3DC] px-3 py-2 text-sm bg-[#FAF9F6]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Confirm New Password</label>
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    className="w-full border border-[#E6E3DC] px-3 py-2 text-sm bg-[#FAF9F6]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={changingPassword}
                  className="px-5 py-2 text-xs font-medium bg-[#1B4332] text-white hover:bg-[#143225] disabled:opacity-60"
                >
                  {changingPassword ? 'Updating...' : 'Update Password'}
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
