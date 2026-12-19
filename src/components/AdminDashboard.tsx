import { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Play } from 'lucide-react';
import { authFetch } from '../lib/firebase';
import { formatDate, formatInr } from '../types';

interface AdminDashboardProps {
  onToast: (msg: string, isError?: boolean) => void;
}

type AdminTab = 'overview' | 'users' | 'books' | 'orders' | 'exchanges' | 'reports' | 'emails';

export function AdminDashboard({ onToast }: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<{
    stats: {
      totalUsers: number;
      activeUsers: number;
      totalBooks: number;
      soldBooks: number;
      totalOrders: number;
      successfulPayments: number;
      revenueInr: number;
      exchanges: { total: number; pending: number; accepted: number; completed: number; expired: number };
    };
    categories: Array<{ name: string; count: number }>;
  } | null>(null);
  const [users, setUsers] = useState<Array<{ id: number; fullName: string; email: string; role: string; isSuspended: boolean; locationLabel: string }>>([]);
  const [books, setBooks] = useState<Array<{ id: number; title: string; author: string; priceInr: number; quantity: number; status: string; sellerName: string }>>([]);
  const [orders, setOrders] = useState<Array<{ id: number; orderNumber: string; buyerName: string; buyerEmail: string; totalInr: number; status: string; createdAt: string }>>([]);
  const [exchanges, setExchanges] = useState<Array<{ id: number; exchangeCode: string; requesterBookTitle: string; recipientBookTitle: string; status: string; exchangeDeadline: string | null; lateChargePerDayInr?: number; overdueChargeInr?: number }>>([]);
  const [reports, setReports] = useState<Array<{ id: number; targetType: string; targetId: number; reason: string; status: string; reporterName: string; createdAt: string }>>([]);
  const [emailLogs, setEmailLogs] = useState<Array<{ id: number; recipientEmail: string; reminderType: string; subject: string; status: string; sentAt: string }>>([]);
  const [runningReminders, setRunningReminders] = useState(false);

  const loadAdmin = async () => {
    try {
      const responses = await Promise.all([
        authFetch('/api/admin/overview'),
        authFetch('/api/admin/users'),
        authFetch('/api/admin/books'),
        authFetch('/api/admin/orders'),
        authFetch('/api/admin/exchanges'),
        authFetch('/api/admin/reports'),
        authFetch('/api/admin/email-logs'),
      ]);
      const failed = responses.find((res) => !res.ok);
      if (failed) {
        const errData = await failed.json().catch(() => ({}));
        throw new Error(errData.error || 'Admin privileges required or unable to load console.');
      }
      const [ov, u, b, o, e, r, el] = await Promise.all(responses.map((res) => res.json()));
      if (ov.stats) setOverview(ov);
      setUsers(u.users ?? []);
      setBooks(b.books ?? []);
      setOrders(o.orders ?? []);
      setExchanges(e.exchanges ?? []);
      setReports(r.reports ?? []);
      setEmailLogs(el.logs ?? []);
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Admin privileges required or unable to load console.',
        true,
      );
    }
  };

  useEffect(() => {
    loadAdmin();
  }, []);

  const toggleSuspend = async (id: number, current: boolean) => {
    try {
      const res = await authFetch(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isSuspended: !current }),
      });
      if (res.ok) {
        onToast(!current ? 'Account suspended.' : 'Account reactivated.');
        loadAdmin();
      } else {
        const d = await res.json().catch(() => ({}));
        onToast(d.error || 'Failed to update user.', true);
      }
    } catch {
      onToast('Failed to update user.', true);
    }
  };

  const removeBook = async (id: number) => {
    try {
      const res = await authFetch(`/api/books/${id}`, { method: 'DELETE' });
      if (res.ok) {
        onToast('Listing removed.');
        loadAdmin();
      } else {
        const d = await res.json().catch(() => ({}));
        onToast(d.error || 'Failed to remove listing.', true);
      }
    } catch {
      onToast('Failed to remove listing.', true);
    }
  };

  const updateOrderStatus = async (id: number, status: string) => {
    try {
      const res = await authFetch(`/api/admin/orders/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        onToast(`Order updated to ${status}.`);
        loadAdmin();
      } else {
        const d = await res.json().catch(() => ({}));
        onToast(d.error || 'Failed to update order status.', true);
      }
    } catch {
      onToast('Failed to update order status.', true);
    }
  };

  const runReminders = async () => {
    setRunningReminders(true);
    try {
      const res = await authFetch('/api/admin/reminders/run', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to run deadline reminder job.');
      }
      onToast(
        `Checked ${data.checked} exchanges · ${data.remindersProcessed} reminders processed · ${data.expiredCount} expired.`,
      );
      loadAdmin();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to run deadline reminder job.', true);
    } finally {
      setRunningReminders(false);
    }
  };

  const stats = overview?.stats;

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 py-10">
      <div className="border-b border-[#E6E3DC] pb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#5C5852]">Administration</p>
          <h1 className="mt-1 font-display text-3xl text-[#171614]">Admin Console</h1>
        </div>
        <button
          type="button"
          onClick={runReminders}
          disabled={runningReminders}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white hover:bg-[#143225] disabled:opacity-60"
        >
          <Play className="h-3.5 w-3.5" />
          {runningReminders ? 'Running Check...' : 'Run Exchange Deadline Check'}
        </button>
      </div>

      <div className="mt-6 flex flex-wrap gap-1 border-b border-[#E6E3DC] overflow-x-auto">
        {(
          [
            ['overview', 'Overview'],
            ['users', `Users (${users.length})`],
            ['books', `Books (${books.length})`],
            ['orders', `Orders (${orders.length})`],
            ['exchanges', `Exchanges (${exchanges.length})`],
            ['reports', `Reports (${reports.length})`],
            ['emails', `Email Logs (${emailLogs.length})`],
          ] as Array<[AdminTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-4 py-2.5 text-sm whitespace-nowrap shrink-0 border-b-2 transition-colors ${
              tab === id
                ? 'border-[#1B4332] text-[#171614] font-medium'
                : 'border-transparent text-[#5C5852] hover:text-[#171614]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-8">
        {tab === 'overview' && stats && (
          <div className="space-y-8">
            <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-l border-[#E6E3DC] bg-white">
              {[
                ['Registered Users', stats.totalUsers],
                ['Active Users', stats.activeUsers],
                ['Listed Books', stats.totalBooks],
                ['Books Sold', stats.soldBooks],
                ['Total Orders', stats.totalOrders],
                ['Verified Payments', stats.successfulPayments],
                ['Verified Revenue', formatInr(stats.revenueInr)],
                ['Completed Exchanges', stats.exchanges.completed],
              ].map(([label, val]) => (
                <div key={String(label)} className="p-5 border-r border-b border-[#E6E3DC]">
                  <p className="text-xs text-[#5C5852]">{label}</p>
                  <p className="mt-2 font-mono text-2xl font-medium text-[#171614] tabular-nums">
                    {val}
                  </p>
                </div>
              ))}
            </div>

            <div className="bg-white border border-[#E6E3DC] p-6">
              <h2 className="font-display text-xl text-[#171614] mb-4">
                Available Listings by Category
              </h2>
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.categories}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E6E3DC" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#5C5852' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5C5852' }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#1B4332" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div className="overflow-x-auto bg-white border border-[#E6E3DC]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E6E3DC] text-xs text-[#5C5852]">
                <tr>
                  <th className="py-3 px-4 font-medium">Name</th>
                  <th className="py-3 px-4 font-medium">Email</th>
                  <th className="py-3 px-4 font-medium">Role</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EDE6]">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-4 font-medium">{u.fullName}</td>
                    <td className="py-3 px-4 text-xs text-[#5C5852]">{u.email}</td>
                    <td className="py-3 px-4 text-xs capitalize">{u.role}</td>
                    <td className="py-3 px-4 text-xs">
                      {u.isSuspended ? 'Suspended' : 'Active'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSuspend(u.id, u.isSuspended)}
                        className="text-xs font-medium text-[#1B4332] hover:underline"
                      >
                        {u.isSuspended ? 'Reactivate' : 'Suspend'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'books' && (
          <div className="overflow-x-auto bg-white border border-[#E6E3DC]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E6E3DC] text-xs text-[#5C5852]">
                <tr>
                  <th className="py-3 px-4 font-medium">Title</th>
                  <th className="py-3 px-4 font-medium">Seller</th>
                  <th className="py-3 px-4 font-medium text-right">Price</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EDE6]">
                {books.map((b) => (
                  <tr key={b.id}>
                    <td className="py-3 px-4">
                      <p className="font-medium">{b.title}</p>
                      <p className="text-xs text-[#5C5852]">{b.author}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#5C5852]">{b.sellerName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatInr(b.priceInr)}</td>
                    <td className="py-3 px-4 text-xs capitalize">{b.status}</td>
                    <td className="py-3 px-4 text-right">
                      {b.status !== 'removed' && (
                        <button
                          type="button"
                          onClick={() => removeBook(b.id)}
                          className="text-xs text-[#B91C1C] hover:underline"
                        >
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'orders' && (
          <div className="overflow-x-auto bg-white border border-[#E6E3DC]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E6E3DC] text-xs text-[#5C5852]">
                <tr>
                  <th className="py-3 px-4 font-medium">Order</th>
                  <th className="py-3 px-4 font-medium">Buyer</th>
                  <th className="py-3 px-4 font-medium text-right">Total</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Update</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EDE6]">
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="py-3 px-4 font-mono text-xs">{o.orderNumber}</td>
                    <td className="py-3 px-4 text-xs">{o.buyerName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatInr(o.totalInr)}</td>
                    <td className="py-3 px-4 text-xs capitalize">{o.status.replace('_', ' ')}</td>
                    <td className="py-3 px-4 text-right">
                      <select
                        value={o.status}
                        onChange={(e) => updateOrderStatus(o.id, e.target.value)}
                        className="border border-[#E6E3DC] px-2 py-1 text-xs bg-[#FAF9F6]"
                      >
                        {['confirmed', 'shipped', 'delivered', 'cancelled', 'refunded'].map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'exchanges' && (
          <div className="overflow-x-auto bg-white border border-[#E6E3DC]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E6E3DC] text-xs text-[#5C5852]">
                <tr>
                  <th className="py-3 px-4 font-medium">Exchange ID</th>
                  <th className="py-3 px-4 font-medium">Books</th>
                  <th className="py-3 px-4 font-medium">Deadline</th>
                  <th className="py-3 px-4 font-medium text-right">Late / Overdue</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EDE6]">
                {exchanges.map((e) => (
                  <tr key={e.id}>
                    <td className="py-3 px-4 font-mono text-xs">{e.exchangeCode}</td>
                    <td className="py-3 px-4 text-xs">
                      {e.requesterBookTitle
                        ? `${e.requesterBookTitle} ↔ ${e.recipientBookTitle}`
                        : `Borrow: ${e.recipientBookTitle}`}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs">{formatDate(e.exchangeDeadline)}</td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                      {e.overdueChargeInr && e.overdueChargeInr > 0
                        ? `₹${e.overdueChargeInr} due`
                        : e.lateChargePerDayInr && e.lateChargePerDayInr > 0
                          ? `₹${e.lateChargePerDayInr}/day`
                          : '—'}
                    </td>
                    <td className="py-3 px-4 text-xs capitalize">{e.status.replace('_', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'reports' && (
          <div className="overflow-x-auto bg-white border border-[#E6E3DC]">
            {reports.length === 0 ? (
              <div className="p-12 text-center text-sm text-[#5C5852]">No user reports submitted.</div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E6E3DC] text-xs text-[#5C5852]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Target</th>
                    <th className="py-3 px-4 font-medium">Reason</th>
                    <th className="py-3 px-4 font-medium">Reporter</th>
                    <th className="py-3 px-4 font-medium">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EDE6]">
                  {reports.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 px-4 text-xs capitalize">
                        {r.targetType} #{r.targetId}
                      </td>
                      <td className="py-3 px-4 text-xs">{r.reason}</td>
                      <td className="py-3 px-4 text-xs text-[#5C5852]">{r.reporterName}</td>
                      <td className="py-3 px-4 text-xs text-[#5C5852]">{formatDate(r.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'emails' && (
          <div className="overflow-x-auto bg-white border border-[#E6E3DC]">
            {emailLogs.length === 0 ? (
              <div className="p-12 text-center text-sm text-[#5C5852]">
                No automated email reminders logged yet.
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E6E3DC] text-xs text-[#5C5852]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Recipient</th>
                    <th className="py-3 px-4 font-medium">Type</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Sent At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EDE6]">
                  {emailLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-3 px-4 text-xs">{l.recipientEmail}</td>
                      <td className="py-3 px-4 font-mono text-xs">{l.reminderType}</td>
                      <td className="py-3 px-4 text-xs">{l.status}</td>
                      <td className="py-3 px-4 text-xs text-[#5C5852]">{formatDate(l.sentAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
