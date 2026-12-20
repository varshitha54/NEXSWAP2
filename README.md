# NexSwap: Smart Book Marketplace

NexSwap is a web platform where students and readers can **buy, sell and exchange used books** in one place, instead of relying on notice boards, chat groups or personal contacts. It supports nearby book discovery on a map, real-time chat, a cart with online or cash-on-delivery payment, and time-bound exchanges with automatic deadline reminders.

<!-- > Developed at Rajiv Gandhi University of Knowledge Technologies (RGUKT), Basar, Department of Computer Science and Engineering.
> Team: B. Rishitha (B220528), B. Sindhu (B220208), V. Varshitha (B221619). Guide: Mrs. Sindhuja. -->

---

## Table of Contents

1. [Features](#features)
2. [Tech Stack](#tech-stack)
3. [Project Structure](#project-structure)
4. [Prerequisites](#prerequisites)
5. [Getting Started](#getting-started)
6. [Environment Variables](#environment-variables)
7. [Database](#database)
8. [Available Scripts](#available-scripts)
9. [Admin Access](#admin-access)
10. [How It Works](#how-it-works)
11. [API Overview](#api-overview)
12. [Theme (Black and White, Light and Dark)](#theme)
13. [Location and Privacy](#location-and-privacy)
14. [Production Build and Deployment](#production-build-and-deployment)
15. [Troubleshooting](#troubleshooting)
16. [Limitations and Future Scope](#limitations-and-future-scope)

---

## Features

**For readers**
- Create an account, sign in and stay signed in after a page refresh.
- Browse books with search and filters by title, author, ISBN, category, condition, price and distance.
- List a book for **Sale**, **Exchange** or **Both**, with condition, price, quantity, description and up to 4 photos.
- Add books to a **wishlist** and a **cart**, apply coupon codes, and pay online or with cash on delivery.
- **Request an exchange** with another user. Each exchange has a fixed time limit, and reminders are sent before the deadline.
- **Chat with the seller** in real time and receive in-app notifications.
- Read and write **ratings and reviews** on book listings.
- **Report** a listing that looks wrong.
- Use **Nearby** to see books on a map around your location.

**For administrators**
- Admin console with platform statistics and a chart of available listings by category.
- Manage users, books, orders, exchanges, reports and email logs.
- Run the **exchange deadline check** manually.

**General**
- Browser Back, Forward and Refresh work on every page (for example `/buy`, `/sell`, `/dashboard`).
- Black and white theme with a **Light / Dark** toggle button.
- Exact home addresses are never shown publicly. Only an approximate neighbourhood is visible.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, Lucide icons, Recharts, Leaflet (maps) |
| Backend | Node.js, Express 4, WebSocket (`ws`), Zod validation |
| Database | PostgreSQL with Drizzle ORM and Drizzle migrations |
| Authentication | Signed session tokens (HMAC) with scrypt password hashing; Firebase client and Admin SDK are also included |
| Payments | Razorpay (online) and cash on delivery |
| Email | Resend (exchange deadline reminders) |

---

## Project Structure

```
nexswap/
├── server.ts                 # Express server: all REST APIs, WebSocket, Vite dev middleware
├── server/
│   ├── authSession.ts        # Password hashing and signed session tokens
│   ├── realtime.ts           # WebSocket chat and notification delivery
│   └── services/
│       ├── emailAndReminders.ts   # Email sending and exchange deadline reminders
│       └── geo.ts                 # Distance calculation and coordinate rounding
├── src/
│   ├── main.tsx              # React entry point
│   ├── App.tsx               # App shell, routing, header, pages, session restore
│   ├── index.css             # Tailwind setup and theme colours
│   ├── types.ts              # Shared TypeScript types
│   ├── components/           # BookCard, BookDetailModal, SellBookForm, CartView,
│   │                         # ChatView, DashboardView, AdminDashboard, NearbyMap, ...
│   ├── lib/
│   │   ├── firebase.ts       # Auth helpers, session token storage, authFetch
│   │   └── location.ts       # Device location and area-name lookup
│   ├── db/
│   │   ├── schema.ts         # Database tables (Drizzle)
│   │   ├── index.ts          # Database connection
│   │   ├── migrate.ts        # Migration runner
│   │   └── drizzle.config.ts
│   └── middleware/auth.ts    # Request authentication middleware
├── drizzle/                  # Generated SQL migrations
├── public/                   # Static files
├── index.html
├── vite.config.ts
├── package.json
└── .env.example
```

---

## Prerequisites

- **Node.js 20 or newer** (and npm; Bun also works because a `bun.lock` is included)
- **PostgreSQL 14 or newer**, running locally or hosted
- A modern browser (Firefox or Chrome)
- Optional: Razorpay keys (online payments), a Resend key (emails), a Firebase project (Firebase auth features)

---

## Getting Started

### 1. Get the code

```bash
cd nexswap
```

### 2. Install dependencies

```bash
npm install
```

If npm reports a peer dependency conflict (`ERESOLVE`), use:

```bash
npm install --legacy-peer-deps
```

Or, if you use Bun:

```bash
bun install
```

### 3. Create the PostgreSQL database

```bash
sudo -u postgres psql
```

Then inside `psql`:

```sql
CREATE USER nexswap WITH PASSWORD 'choose-a-password';
CREATE DATABASE nexswap OWNER nexswap;
\q
```

### 4. Create the environment file

```bash
cp .env.example .env
```

Open `.env` and set at least the following for local development:

```env
NODE_ENV=development
DEV_PORT=4000
DATABASE_URL=postgres://nexswap:choose-a-password@localhost:5432/nexswap
DB_SSL=false
SESSION_SECRET=put-a-long-random-string-here
ADMIN_EMAILS=you@example.com
```

Generate a good `SESSION_SECRET` with:

```bash
openssl rand -hex 32
```

> Do not leave `NODE_ENV=production` in your local `.env`. The example file ships with `production` and port `8080`, which is meant for deployment.

### 5. Create the database tables

```bash
npm run build:server
npm run db:migrate
```

Alternatively, push the schema directly during development:

```bash
npm run db:push
```

### 6. Start the app

```bash
npm run dev
```

Open **http://127.0.0.1:4000** (or the port you set in `DEV_PORT`; the default is 3000).

### 7. First use

1. Click **Sign In**, choose **Create account** and register.
2. If your email is listed in `ADMIN_EMAILS`, you will see **Admin Dashboard** in the top bar.
3. Open **Sell Books** and list your first book.

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `NODE_ENV` | Yes | `development` locally, `production` when deployed |
| `DEV_PORT` | No | Local port (default `3000`) |
| `PORT` | Production | Port used in production (default `8080`) |
| `APP_URL` | Production | Public URL of the site (used in emails and links) |
| `DATABASE_URL` | Yes* | PostgreSQL connection string |
| `SQL_HOST`, `SQL_PORT`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` | Yes* | Alternative to `DATABASE_URL` |
| `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` | No | Admin database credentials for migrations |
| `DB_SSL` | No | `true` or `require` for remote PostgreSQL that needs TLS; `false` for local |
| `DB_POOL_MAX` | No | Maximum database connections (default `10`) |
| `SESSION_SECRET` | Recommended | Secret used to sign login tokens. If unset in development, a stable one is created in a local `.session-secret` file |
| `ADMIN_EMAILS` | No | Comma-separated emails that get admin access |
| `FIREBASE_PROJECT_ID` | No | Firebase project for the Admin SDK |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | No | Enables online UPI and card payments |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | No | Enables reminder emails |
| `GEMINI_API_KEY` | No | Only needed if AI features are used |

\* Provide either `DATABASE_URL` or the `SQL_*` variables.

Never commit your `.env` file. It is already listed in `.gitignore`.

---

## Database

The schema is defined in `src/db/schema.ts` using Drizzle ORM.

| Table | Purpose |
|---|---|
| `profiles` | User accounts and roles |
| `user_credentials` | Hashed passwords |
| `user_locations` | Optional, user-controlled location sharing |
| `categories` | Book categories |
| `books` | Book listings (price, condition, quantity, approximate location) |
| `wishlist`, `cart_items` | Saved and in-cart books |
| `coupons` | Discount codes |
| `orders`, `order_items`, `payments` | Purchases and payment records |
| `exchange_requests`, `exchange_history` | Time-bound exchanges and their status changes |
| `conversations`, `messages` | Chat |
| `notifications`, `email_notification_logs` | In-app notifications and email log |
| `reviews`, `reports` | Ratings, reviews and listing reports |

### Changing the schema

```bash
npm run db:generate   # create a new migration from schema.ts changes
npm run build:server
npm run db:migrate    # apply migrations
```

---

## Available Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server with the Vite dev middleware (hot reload) |
| `npm run build` | Builds the client and the server for production |
| `npm run build:client` | Builds only the React client into `dist/` |
| `npm run build:server` | Builds the server and migration runner into `dist-server/` |
| `npm start` | Runs the production server (`dist-server/server.js`) |
| `npm run db:generate` | Generates a SQL migration from the schema |
| `npm run db:migrate` | Applies migrations |
| `npm run db:push` | Pushes the schema straight to the database (development) |
| `npm run lint` | Type-checks the project with `tsc --noEmit` |
| `npm run clean` | Deletes build output |

---

## Admin Access

Add your email to `ADMIN_EMAILS` in `.env`, restart the server and sign in with that email. An **Admin Dashboard** link appears in the top bar.

The console has these tabs:

- **Overview:** registered users, listed books, orders, payments, revenue, completed exchanges and a chart of listings by category.
- **Users, Books, Orders, Exchanges, Reports, Email Logs:** review and manage each area.
- **Run Exchange Deadline Check:** immediately checks active exchanges and sends reminders or marks overdue ones.

---

## How It Works

1. A user registers or signs in and a signed session token is created.
2. A seller lists a book as **Sale**, **Exchange** or **Both**, with price, condition, photos and an approximate neighbourhood.
3. A buyer finds the book through search, filters or the Nearby map, and opens its details.
4. The buyer can chat with the seller, add the book to the cart or wishlist, buy it, or request an exchange.
5. For exchanges, both users confirm and a countdown starts for the agreed period (for example 7 days).
6. Reminders and deadline alerts are sent before the return date. Late exchanges are flagged.
7. After completion, users can rate and review the book and the transaction.

```
Register / Login -> Search or List a Book -> Choose Buy / Sell / Exchange
  -> View Details -> Confirm Transaction -> Payment / Exchange Initiated
  -> Exchange Timer Starts -> Reminder / Deadline Alert -> Return and Rating
```

---

## API Overview

All endpoints are under `/api`. Endpoints that need a signed-in user expect an `Authorization: Bearer <token>` header (the app adds this automatically).

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `/auth/login`, `/auth/change-password`, `/auth/forgot-password`, `/auth/reset-password` |
| Profile | `GET/PATCH /me`, `POST/DELETE /me/location` |
| Books | `GET /books`, `GET /books/:id`, `GET /books/recommendations`, `POST /books`, `PATCH/DELETE /books/:id`, `GET /categories` |
| Wishlist and cart | `GET/POST /wishlist`, `DELETE /wishlist/:bookId`, `GET/POST /cart`, `PATCH/DELETE /cart/:bookId` |
| Payments and orders | `POST /payments/razorpay/create-order`, `/payments/razorpay/verify`, `/payments/cod`, `GET /orders`, `/orders/sales`, `POST /orders/:id/cancel`, `GET /payments` |
| Exchanges | `GET/POST /exchanges`, `POST /exchanges/:id/accept`, `/reject`, `/confirm`, `/cancel`, `/late-charge` |
| Chat | `GET/POST /conversations`, `GET/POST /conversations/:id/messages` (plus WebSocket at `/ws`) |
| Notifications | `GET /notifications`, `POST /notifications/:id/read`, `/notifications/read-all` |
| Reviews and reports | `GET/POST /reviews`, `GET /reviews/mine`, `DELETE /reviews/:id`, `POST /reports` |
| Admin | `GET /admin/overview`, `/admin/users`, `/admin/books`, `/admin/orders`, `/admin/exchanges`, `/admin/reports`, `/admin/email-logs`, `POST /admin/reminders/run`, and related update routes |

---

## Theme

The site uses a **black and white** palette. A **Dark / Light** button in the header switches between black-on-white and white-on-black, and the choice is remembered in the browser.

- Colour values live in the `@theme` block at the top of `src/index.css`.
- Most components also use the same colours directly as hex codes (for example `#000000`, `#595959`, `#D9D9D9`), so to recolour the whole site use find and replace across `src/`.
- Photos and map tiles are shown in greyscale through CSS filters at the bottom of `src/index.css`.

---

## Location and Privacy

- **Sell Books -> Use My Location** detects where you are and fills in the neighbourhood (for example "Koramangala, Bengaluru"). You can edit it.
- **Nearby** centres the map on your position and sorts by distance.
- If your browser cannot provide a location, the app uses an approximate city-level location from your network and tells you so. If you deny permission, it does not work around the denial.
- Area names are looked up from OpenStreetMap, so an internet connection is needed.
- Public coordinates are **rounded to about 1 km**, and exact addresses are never displayed. Users can switch location sharing off at any time from the dashboard.

---

## Production Build and Deployment

```bash
npm run build
npm run db:migrate
NODE_ENV=production npm start
```

Before deploying:

- Set `NODE_ENV=production`, `PORT`, `APP_URL`, your database variables and **`SESSION_SECRET`**. Use the same `SESSION_SECRET` on every server instance so logins stay valid.
- Use TLS for the database if it is remote (`DB_SSL=true`).
- Serve the site over HTTPS so browser location and secure features work.
- Add Razorpay and Resend keys if you want online payments and reminder emails.

The repository includes settings suited to Google Cloud Run with Cloud SQL (Unix socket) as described in `.env.example`, but any Node host with PostgreSQL works.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `npm install` fails with `ERESOLVE` | Run `npm install --legacy-peer-deps`, or use `bun install` |
| App starts on the wrong port | Set `DEV_PORT` in `.env` (and make sure `NODE_ENV` is not `production`) |
| Database connection error | Check `DATABASE_URL`, that PostgreSQL is running, and `DB_SSL` |
| Tables are missing | Run `npm run build:server` then `npm run db:migrate` |
| Logged out after every server restart | Set `SESSION_SECRET` in `.env` |
| Logged out after refresh | Make sure you are on the latest code; the session is stored in the browser's `localStorage` |
| Changes do not show in the browser | Hard refresh with `Ctrl + Shift + R` |
| "Use My Location" does nothing | Allow Location for the site (lock icon in the address bar), then try again |
| No pins on the Nearby map | Listings need saved coordinates. Add listings using **Use My Location** |
| Online payment fails | Add `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`; otherwise use cash on delivery |
| No reminder emails | Add `RESEND_API_KEY` and `RESEND_FROM_EMAIL` |

---

## Limitations and Future Scope

**Current limitations**
- Limited number of registered users.
- Depends on internet connectivity.
- Book condition is verified manually by users and admins.
- Limited delivery and location support.

**Future scope**
- Mobile application.
- AI-based book recommendations.
- QR code tracking of exchanged books.
- Improved security and user verification.
- Smart price suggestions.

---

## References

- React, Node.js, Express.js, PostgreSQL and Drizzle ORM official documentation
- R. Singh et al., "BOOKSWAP: Online Book Exchange System," IJARCCE, 2022.
- M. S. Pera and Y. K. Ng, "Recommending Books to Be Exchanged Online," JASIST, 2018.
- V. M. Salunke and S. More, "Design and Development of a Digital Platform for Peer-to-Peer Book Exchange," IJARSCT, 2025.

---

## License

This project was created for academic purposes at RGUKT Basar.
