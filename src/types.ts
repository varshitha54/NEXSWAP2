export interface PublicConfig {
  razorpayConfigured: boolean;
  razorpayKeyId: string;
  resendConfigured: boolean;
  deliveryFlatInr: number;
  freeDeliveryThresholdInr: number;
  timezone: string;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string;
  bio: string;
  avatarUrl: string;
  role: 'user' | 'admin' | string;
  isSuspended: boolean;
  locationLabel: string;
  shareLocation: boolean;
  createdAt: string;
}

export interface UserLocation {
  latitude: number;
  longitude: number;
  approximateArea: string;
  sharingEnabled: boolean;
  updatedAt: string;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string;
}

export interface BookItem {
  id: number;
  sellerId: number;
  sellerName?: string;
  sellerBio?: string;
  sellerAvatar?: string;
  sellerLocation?: string;
  sellerRating?: number | null;
  sellerReviewCount?: number;
  avgRating?: number | null;
  reviewCount?: number;
  categoryId: number | null;
  categoryName?: string | null;
  categorySlug?: string | null;
  title: string;
  author: string;
  isbn?: string;
  description?: string;
  condition: 'New' | 'Like New' | 'Good' | 'Fair' | string;
  priceInr: number;
  quantity: number;
  listingType: 'sell' | 'exchange' | 'both' | string;
  status: string;
  images: string[];
  locationLabel: string;
  latitude: number | null;
  longitude: number | null;
  distanceKm?: number | null;
  createdAt?: string;
}

export interface CartItem {
  cartItemId: number;
  bookId: number;
  quantity: number;
  title: string;
  author: string;
  priceInr: number;
  availableQuantity: number;
  status: string;
  listingType: string;
  condition: string;
  images: string[];
  sellerId: number;
  sellerName: string;
}

export interface CartSummary {
  items: CartItem[];
  subtotalInr: number;
  deliveryInr: number;
  discountInr: number;
  appliedCoupon: string;
  couponError: string;
  totalInr: number;
}

export interface WishlistItem {
  wishlistId: number;
  savedPriceInr: number;
  savedAt: string;
  id: number;
  title: string;
  author: string;
  priceInr: number;
  condition: string;
  quantity: number;
  status: string;
  listingType: string;
  images: string[];
  locationLabel: string;
  sellerId: number;
  sellerName: string;
}

export interface OrderRecord {
  id: number;
  orderNumber: string;
  buyerId: number;
  subtotalInr: number;
  deliveryInr: number;
  discountInr: number;
  totalInr: number;
  couponCode: string;
  shippingName: string;
  shippingPhone: string;
  shippingAddress: string;
  shippingPostalCode: string;
  status: string;
  createdAt: string;
  items: Array<{
    id: number;
    bookId: number | null;
    sellerId: number | null;
    title: string;
    priceInr: number;
    quantity: number;
  }>;
  payment: PaymentRecord | null;
}

export interface PaymentRecord {
  id: number;
  orderId: number;
  orderNumber?: string;
  provider: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  amountInr: number;
  status: string;
  paymentMethod: string;
  receiptNumber: string;
  createdAt: string;
}

export interface ExchangeRecord {
  id: number;
  exchangeCode: string;
  requesterId: number;
  recipientId: number;
  requesterBookId: number | null;
  recipientBookId: number | null;
  requesterBookTitle: string;
  recipientBookTitle: string;
  message: string;
  status: string;
  proposedDeadline: string | null;
  acceptedAt: string | null;
  exchangeStartDate: string | null;
  exchangeDeadline: string | null;
  lateChargePerDayInr: number;
  overdueChargeInr: number;
  lateChargeNote: string;
  requesterConfirmed: boolean;
  recipientConfirmed: boolean;
  completedAt: string | null;
  createdAt: string;
  requester: { id: number; fullName: string; email: string; locationLabel: string } | null;
  recipient: { id: number; fullName: string; email: string; locationLabel: string } | null;
  history: Array<{ id: number; event: string; note: string; createdAt: string }>;
}

export interface ConversationItem {
  id: number;
  participantAId: number;
  participantBId: number;
  bookId: number | null;
  exchangeId: number | null;
  updatedAt: string;
  otherUser: { id: number; fullName: string; avatarUrl: string; locationLabel: string } | null;
  lastMessage: { id: number; body: string; createdAt: string; senderId: number } | null;
  unreadCount: number;
}

export interface ChatMessage {
  id: number;
  conversationId: number;
  senderId: number;
  senderName: string;
  body: string;
  sharedBookId: number | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  userId: number;
  type: string;
  title: string;
  message: string;
  linkType: string;
  linkId: number | null;
  isRead: boolean;
  createdAt: string;
}

export interface ReviewItem {
  id: number;
  reviewerId?: number;
  targetUserId?: number;
  bookId?: number | null;
  bookTitle?: string | null;
  orderId?: number | null;
  exchangeId?: number | null;
  rating: number;
  comment: string;
  createdAt: string;
  reviewerName: string;
  targetUserName?: string;
}

export type AppView =
  | 'home'
  | 'buy'
  | 'exchange'
  | 'nearby'
  | 'sell'
  | 'wishlist'
  | 'cart'
  | 'messages'
  | 'dashboard'
  | 'admin';

export const HERO_IMAGE = '/src/assets/images/hero_nexswap_bookshelf_1797660117004.jpg';

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDate(input: string | null | undefined): string {
  if (!input) return '—';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(d);
}
