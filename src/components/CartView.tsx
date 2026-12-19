import { useEffect, useState } from 'react';
import { Trash2, CheckCircle2, CreditCard, Truck } from 'lucide-react';
import type { CartSummary, PublicConfig, UserProfile } from '../types';
import { formatInr } from '../types';
import { BookCover } from './BookCover';
import { authFetch } from '../lib/firebase';

interface CartViewProps {
  cart: CartSummary;
  config: PublicConfig | null;
  profile: UserProfile | null;
  onRefreshCart: (coupon?: string) => Promise<void>;
  onNavigateBuy: () => void;
  onOrderComplete: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function CartView({
  cart,
  config,
  profile,
  onRefreshCart,
  onNavigateBuy,
  onOrderComplete,
  onToast,
}: CartViewProps) {
  const [couponInput, setCouponInput] = useState(cart.appliedCoupon);
  const [shippingName, setShippingName] = useState(profile?.fullName ?? '');
  const [shippingPhone, setShippingPhone] = useState(profile?.phone ?? '');
  const [shippingAddress, setShippingAddress] = useState('');
  const [shippingPostalCode, setShippingPostalCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmedReceipt, setConfirmedReceipt] = useState<{
    orderNumber: string;
    receiptNumber: string;
    totalInr: number;
    method: string;
  } | null>(null);

  useEffect(() => {
    if (profile?.fullName && !shippingName) {
      setShippingName(profile.fullName);
    }
    if (profile?.phone && !shippingPhone) {
      setShippingPhone(profile.phone);
    }
  }, [profile]);

  const updateQty = async (bookId: number, qty: number) => {
    try {
      const res = await authFetch(`/api/cart/${bookId}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity: qty }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await onRefreshCart(couponInput);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update quantity.', true);
    }
  };

  const removeItem = async (bookId: number) => {
    try {
      const res = await authFetch(`/api/cart/${bookId}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Could not remove item.');
      }
      await onRefreshCart(couponInput);
      onToast('Removed from cart.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not remove item.', true);
    }
  };

  const applyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    await onRefreshCart(couponInput.trim());
  };

  const placeCodOrder = async () => {
    setBusy(true);
    try {
      const res = await authFetch('/api/payments/cod', {
        method: 'POST',
        body: JSON.stringify({
          shippingName,
          shippingPhone,
          shippingAddress,
          shippingPostalCode,
          couponCode: cart.appliedCoupon,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setConfirmedReceipt({
        orderNumber: data.order.orderNumber,
        receiptNumber: data.receiptNumber,
        totalInr: data.order.totalInr,
        method: 'Cash on Delivery',
      });
      await onRefreshCart('');
      onOrderComplete();
      onToast('Order confirmed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Order failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const payWithRazorpay = async () => {
    setBusy(true);
    try {
      const res = await authFetch('/api/payments/razorpay/create-order', {
        method: 'POST',
        body: JSON.stringify({
          shippingName,
          shippingPhone,
          shippingAddress,
          shippingPostalCode,
          couponCode: cart.appliedCoupon,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error('Could not load Razorpay checkout SDK.');
      }

      const rzp = new window.Razorpay({
        key: data.keyId,
        amount: data.amount,
        currency: data.currency,
        name: 'NexSwap',
        description: `Order ${data.orderNumber}`,
        order_id: data.razorpayOrderId,
        prefill: {
          name: shippingName,
          email: profile?.email ?? '',
          contact: shippingPhone,
        },
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verifyRes = await authFetch('/api/payments/razorpay/verify', {
              method: 'POST',
              body: JSON.stringify({
                orderId: data.orderId,
                ...response,
              }),
            });
            const vData = await verifyRes.json();
            if (!verifyRes.ok) throw new Error(vData.error);
            setConfirmedReceipt({
              orderNumber: data.orderNumber,
              receiptNumber: vData.receiptNumber,
              totalInr: Math.round(data.amount / 100),
              method: 'Razorpay Verified Online',
            });
            await onRefreshCart('');
            onOrderComplete();
            onToast('Payment verified and order confirmed.');
          } catch (err) {
            onToast(err instanceof Error ? err.message : 'Verification failed.', true);
          }
        },
        theme: { color: '#1B4332' },
      });
      rzp.open();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Payment initialization failed.', true);
    } finally {
      setBusy(false);
    }
  };

  if (confirmedReceipt) {
    return (
      <div className="max-w-xl mx-auto py-16 px-4 text-center space-y-5">
        <CheckCircle2 className="h-12 w-12 text-[#1B4332] mx-auto" />
        <h2 className="font-display text-3xl text-[#171614]">Order Confirmed</h2>
        <p className="text-sm text-[#5C5852]">
          Thank you for purchasing on NexSwap. Your inventory reservation and seller notifications have been processed.
        </p>
        <div className="bg-white border border-[#E6E3DC] p-5 text-left text-sm space-y-2">
          <div className="flex justify-between">
            <span className="text-[#5C5852]">Order Number</span>
            <span className="font-mono text-[#171614]">{confirmedReceipt.orderNumber}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#5C5852]">Receipt</span>
            <span className="font-mono text-[#171614]">{confirmedReceipt.receiptNumber}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#5C5852]">Payment Method</span>
            <span className="text-[#171614]">{confirmedReceipt.method}</span>
          </div>
          <div className="flex justify-between border-t border-[#F0EDE6] pt-2 font-medium">
            <span>Total Amount</span>
            <span className="font-mono tabular-nums">{formatInr(confirmedReceipt.totalInr)}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onNavigateBuy}
          className="px-6 py-2.5 text-sm font-medium bg-[#1B4332] text-white"
        >
          Continue Browsing
        </button>
      </div>
    );
  }

  if (cart.items.length === 0) {
    return (
      <div className="max-w-xl mx-auto py-20 px-4 text-center space-y-4">
        <h2 className="font-display text-3xl text-[#171614]">Your cart is empty</h2>
        <p className="text-sm text-[#5C5852]">
          Explore books available to purchase or exchange from readers near you.
        </p>
        <button
          type="button"
          onClick={onNavigateBuy}
          className="px-6 py-2.5 text-sm font-medium bg-[#1B4332] text-white hover:bg-[#143225]"
        >
          Browse Books
        </button>
      </div>
    );
  }

  const shippingValid =
    shippingName.trim().length >= 2 &&
    shippingPhone.trim().length >= 7 &&
    shippingAddress.trim().length >= 5 &&
    shippingPostalCode.trim().length >= 4;

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-10">
      <h1 className="font-display text-3xl text-[#171614]">Shopping Cart &amp; Checkout</h1>
      <p className="mt-1 text-sm text-[#5C5852]">
        Free delivery on orders above {formatInr(config?.freeDeliveryThresholdInr ?? 999)}. Try coupons READ10, NEXSWAP15, or CAMPUS20.
      </p>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Items */}
        <div className="lg:col-span-7 divide-y divide-[#E6E3DC] bg-white border border-[#E6E3DC]">
          {cart.items.map((item) => (
            <div key={item.bookId} className="p-4 sm:p-5 flex gap-4">
              <div className="h-24 w-18 shrink-0 border border-[#E6E3DC] overflow-hidden">
                <BookCover
                  src={item.images?.[0]}
                  title={item.title}
                  author={item.author}
                  className="h-full w-full"
                />
              </div>
              <div className="flex-1 min-w-0 flex flex-col">
                <div className="flex justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-medium text-[#171614]">
                      {item.title}
                    </h3>
                    <p className="text-xs text-[#5C5852]">
                      {item.author} · {item.condition} · Seller: {item.sellerName}
                    </p>
                  </div>
                  <p className="font-mono text-sm font-medium text-[#171614] tabular-nums shrink-0">
                    {formatInr(item.priceInr * item.quantity)}
                  </p>
                </div>

                <div className="mt-auto pt-3 flex items-center justify-between">
                  <div className="inline-flex items-center border border-[#E6E3DC]">
                    <button
                      type="button"
                      onClick={() => updateQty(item.bookId, Math.max(1, item.quantity - 1))}
                      className="px-2.5 py-1 text-xs hover:bg-[#FAF9F6]"
                    >
                      −
                    </button>
                    <span className="px-3 py-1 font-mono text-xs tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateQty(item.bookId, Math.min(item.availableQuantity, item.quantity + 1))
                      }
                      className="px-2.5 py-1 text-xs hover:bg-[#FAF9F6]"
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeItem(item.bookId)}
                    className="inline-flex items-center gap-1 text-xs text-[#5C5852] hover:text-[#B91C1C]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Summary & Checkout */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-[#E6E3DC] p-6 space-y-4">
            <h2 className="font-display text-xl text-[#171614]">Order Summary</h2>
            <form onSubmit={applyCoupon} className="flex gap-2">
              <input
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                placeholder="Coupon code (e.g. READ10)"
                className="flex-1 border border-[#E6E3DC] px-3 py-2 text-xs bg-[#FAF9F6]"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium border border-[#171614] text-[#171614] hover:bg-[#171614] hover:text-white"
              >
                Apply
              </button>
            </form>
            {cart.couponError && <p className="text-xs text-[#B91C1C]">{cart.couponError}</p>}
            {cart.appliedCoupon && (
              <p className="text-xs text-[#1B4332]">Coupon {cart.appliedCoupon} applied.</p>
            )}

            <dl className="space-y-2 text-sm border-t border-[#F0EDE6] pt-4">
              <div className="flex justify-between">
                <dt className="text-[#5C5852]">Subtotal</dt>
                <dd className="font-mono tabular-nums">{formatInr(cart.subtotalInr)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#5C5852]">Delivery</dt>
                <dd className="font-mono tabular-nums">
                  {cart.deliveryInr === 0 ? 'Free' : formatInr(cart.deliveryInr)}
                </dd>
              </div>
              {cart.discountInr > 0 && (
                <div className="flex justify-between text-[#1B4332]">
                  <dt>Discount</dt>
                  <dd className="font-mono tabular-nums">−{formatInr(cart.discountInr)}</dd>
                </div>
              )}
              <div className="flex justify-between font-semibold border-t border-[#E6E3DC] pt-3 text-base">
                <dt>Total Payable</dt>
                <dd className="font-mono tabular-nums">{formatInr(cart.totalInr)}</dd>
              </div>
            </dl>
          </div>

          <div className="bg-white border border-[#E6E3DC] p-6 space-y-4">
            <h2 className="font-display text-xl text-[#171614]">Delivery Details</h2>
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Full Name"
                value={shippingName}
                onChange={(e) => setShippingName(e.target.value)}
                className="w-full border border-[#E6E3DC] px-3 py-2 text-sm bg-[#FAF9F6]"
              />
              <input
                type="tel"
                placeholder="Phone Number"
                value={shippingPhone}
                onChange={(e) => setShippingPhone(e.target.value)}
                className="w-full border border-[#E6E3DC] px-3 py-2 text-sm bg-[#FAF9F6]"
              />
              <textarea
                rows={2}
                placeholder="Street Address & Landmark"
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                className="w-full border border-[#E6E3DC] px-3 py-2 text-sm bg-[#FAF9F6]"
              />
              <input
                type="text"
                placeholder="Postal Code"
                value={shippingPostalCode}
                onChange={(e) => setShippingPostalCode(e.target.value)}
                className="w-full border border-[#E6E3DC] px-3 py-2 text-sm bg-[#FAF9F6]"
              />
            </div>

            <div className="space-y-2.5 pt-2">
              {config?.razorpayConfigured ? (
                <button
                  type="button"
                  disabled={busy || !shippingValid}
                  onClick={payWithRazorpay}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium bg-[#1B4332] text-white hover:bg-[#143225] disabled:opacity-50"
                >
                  <CreditCard className="h-4 w-4" />
                  Pay Online via Razorpay ({formatInr(cart.totalInr)})
                </button>
              ) : (
                <p className="text-xs text-[#5C5852] bg-[#FAF9F6] border border-[#E6E3DC] p-3">
                  Online UPI/Card checkout activates once Razorpay test keys are added in Settings &rarr; Secrets. You can complete your order right now with Cash on Delivery.
                </p>
              )}

              <button
                type="button"
                disabled={busy || !shippingValid}
                onClick={placeCodOrder}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium border border-[#1B4332] text-[#1B4332] hover:bg-[#EDF4F0] disabled:opacity-50"
              >
                <Truck className="h-4 w-4" />
                Place Order — Cash on Delivery ({formatInr(cart.totalInr)})
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
