import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  doublePrecision,
  timestamp,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

export const profiles = pgTable('profiles', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull().default('Reader'),
  phone: text('phone').notNull().default(''),
  bio: text('bio').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  role: text('role').notNull().default('user'), // 'user' | 'admin'
  isSuspended: boolean('is_suspended').notNull().default(false),
  locationLabel: text('location_label').notNull().default(''),
  shareLocation: boolean('share_location').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  slug: text('slug').notNull().unique(),
  description: text('description').notNull().default(''),
});

export const books = pgTable(
  'books',
  {
    id: serial('id').primaryKey(),
    sellerId: integer('seller_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    categoryId: integer('category_id').references(() => categories.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    author: text('author').notNull(),
    isbn: text('isbn').notNull().default(''),
    description: text('description').notNull().default(''),
    condition: text('condition').notNull().default('Good'), // 'New' | 'Like New' | 'Good' | 'Fair'
    priceInr: integer('price_inr').notNull().default(0),
    quantity: integer('quantity').notNull().default(1),
    listingType: text('listing_type').notNull().default('both'), // 'sell' | 'exchange' | 'both'
    status: text('status').notNull().default('available'), // 'available' | 'reserved' | 'sold' | 'removed'
    images: text('images').array().notNull().default([]),
    locationLabel: text('location_label').notNull().default(''),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('books_status_idx').on(table.status),
    index('books_category_idx').on(table.categoryId),
    index('books_seller_idx').on(table.sellerId),
    index('books_geo_idx').on(table.latitude, table.longitude),
  ],
);

export const userLocations = pgTable('user_locations', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  approximateArea: text('approximate_area').notNull().default(''),
  sharingEnabled: boolean('sharing_enabled').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const wishlist = pgTable(
  'wishlist',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    bookId: integer('book_id')
      .references(() => books.id, { onDelete: 'cascade' })
      .notNull(),
    savedPriceInr: integer('saved_price_inr').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('wishlist_user_book_unique').on(table.userId, table.bookId),
  ],
);

export const cartItems = pgTable(
  'cart_items',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    bookId: integer('book_id')
      .references(() => books.id, { onDelete: 'cascade' })
      .notNull(),
    quantity: integer('quantity').notNull().default(1),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('cart_user_book_unique').on(table.userId, table.bookId),
  ],
);

export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  discountPercent: integer('discount_percent').notNull(),
  maxDiscountInr: integer('max_discount_inr').notNull().default(500),
  minOrderInr: integer('min_order_inr').notNull().default(0),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    buyerId: integer('buyer_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    subtotalInr: integer('subtotal_inr').notNull(),
    deliveryInr: integer('delivery_inr').notNull().default(0),
    discountInr: integer('discount_inr').notNull().default(0),
    totalInr: integer('total_inr').notNull(),
    couponCode: text('coupon_code').notNull().default(''),
    shippingName: text('shipping_name').notNull(),
    shippingPhone: text('shipping_phone').notNull(),
    shippingAddress: text('shipping_address').notNull(),
    shippingPostalCode: text('shipping_postal_code').notNull(),
    status: text('status').notNull().default('pending_payment'),
    // 'pending_payment' | 'paid' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled' | 'refunded'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('orders_buyer_idx').on(table.buyerId)],
);

export const orderItems = pgTable('order_items', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  bookId: integer('book_id')
    .references(() => books.id, { onDelete: 'set null' }),
  sellerId: integer('seller_id')
    .references(() => profiles.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  priceInr: integer('price_inr').notNull(),
  quantity: integer('quantity').notNull(),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull(),
  provider: text('provider').notNull(), // 'razorpay' | 'cod'
  razorpayOrderId: text('razorpay_order_id').notNull().default(''),
  razorpayPaymentId: text('razorpay_payment_id').notNull().default(''),
  razorpaySignature: text('razorpay_signature').notNull().default(''),
  amountInr: integer('amount_inr').notNull(),
  status: text('status').notNull().default('created'), // 'created' | 'verified' | 'failed' | 'refunded'
  paymentMethod: text('payment_method').notNull().default(''),
  receiptNumber: text('receipt_number').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const exchangeRequests = pgTable(
  'exchange_requests',
  {
    id: serial('id').primaryKey(),
    exchangeCode: text('exchange_code').notNull().unique(),
    requesterId: integer('requester_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    recipientId: integer('recipient_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    requesterBookId: integer('requester_book_id')
      .references(() => books.id, { onDelete: 'set null' }),
    recipientBookId: integer('recipient_book_id')
      .references(() => books.id, { onDelete: 'set null' }),
    requesterBookTitle: text('requester_book_title').notNull().default(''),
    recipientBookTitle: text('recipient_book_title').notNull().default(''),
    message: text('message').notNull().default(''),
    status: text('status').notNull().default('pending'),
    // 'pending' | 'accepted' | 'in_progress' | 'completed' | 'rejected' | 'cancelled' | 'expired'
    proposedDeadline: timestamp('proposed_deadline'),
    acceptedAt: timestamp('accepted_at'),
    exchangeStartDate: timestamp('exchange_start_date'),
    exchangeDeadline: timestamp('exchange_deadline'),
    lateChargePerDayInr: integer('late_charge_per_day_inr').notNull().default(0),
    overdueChargeInr: integer('overdue_charge_inr').notNull().default(0),
    lateChargeNote: text('late_charge_note').notNull().default(''),
    requesterConfirmed: boolean('requester_confirmed').notNull().default(false),
    recipientConfirmed: boolean('recipient_confirmed').notNull().default(false),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('exchange_requester_idx').on(table.requesterId),
    index('exchange_recipient_idx').on(table.recipientId),
    index('exchange_status_idx').on(table.status),
  ],
);

export const exchangeHistory = pgTable('exchange_history', {
  id: serial('id').primaryKey(),
  exchangeId: integer('exchange_id')
    .references(() => exchangeRequests.id, { onDelete: 'cascade' })
    .notNull(),
  actorId: integer('actor_id').references(() => profiles.id, {
    onDelete: 'set null',
  }),
  event: text('event').notNull(),
  note: text('note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  participantAId: integer('participant_a_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull(),
  participantBId: integer('participant_b_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull(),
  bookId: integer('book_id').references(() => books.id, {
    onDelete: 'set null',
  }),
  exchangeId: integer('exchange_id').references(() => exchangeRequests.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const messages = pgTable(
  'messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    senderId: integer('sender_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    body: text('body').notNull(),
    sharedBookId: integer('shared_book_id').references(() => books.id, {
      onDelete: 'set null',
    }),
    readAt: timestamp('read_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('messages_conversation_idx').on(table.conversationId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    linkType: text('link_type').notNull().default(''),
    linkId: integer('link_id'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_user_idx').on(table.userId, table.isRead)],
);

export const emailNotificationLogs = pgTable(
  'email_notification_logs',
  {
    id: serial('id').primaryKey(),
    exchangeId: integer('exchange_id').references(() => exchangeRequests.id, {
      onDelete: 'cascade',
    }),
    recipientUserId: integer('recipient_user_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    recipientEmail: text('recipient_email').notNull(),
    reminderType: text('reminder_type').notNull(),
    // 'deadline_3d' | 'deadline_1d' | 'deadline_0d' | 'exchange_accepted' | 'order_confirmed'
    subject: text('subject').notNull(),
    status: text('status').notNull().default('logged_no_key'),
    // 'sent' | 'logged_no_key' | 'failed'
    providerMessageId: text('provider_message_id').notNull().default(''),
    sentAt: timestamp('sent_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('email_reminder_dedupe_unique').on(
      table.exchangeId,
      table.recipientUserId,
      table.reminderType,
    ),
  ],
);

export const reviews = pgTable(
  'reviews',
  {
    id: serial('id').primaryKey(),
    reviewerId: integer('reviewer_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    targetUserId: integer('target_user_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    bookId: integer('book_id').references(() => books.id, {
      onDelete: 'set null',
    }),
    orderId: integer('order_id').references(() => orders.id, {
      onDelete: 'set null',
    }),
    exchangeId: integer('exchange_id').references(() => exchangeRequests.id, {
      onDelete: 'set null',
    }),
    rating: integer('rating').notNull(),
    comment: text('comment').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('reviews_book_idx').on(table.bookId),
    index('reviews_target_user_idx').on(table.targetUserId),
  ],
);

export const reports = pgTable('reports', {
  id: serial('id').primaryKey(),
  reporterId: integer('reporter_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull(),
  targetType: text('target_type').notNull(), // 'book' | 'user' | 'exchange'
  targetId: integer('target_id').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('open'), // 'open' | 'resolved' | 'dismissed'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userCredentials = pgTable('user_credentials', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  resetTokenHash: text('reset_token_hash'),
  resetTokenExpiresAt: timestamp('reset_token_expires_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

