# NexSwap: Smart Book Marketplace

NexSwap is a full-stack web app where students and readers can **buy, sell and exchange used books** in one place, instead of relying on notice boards, chat groups or personal contacts. It has nearby book discovery on a map, real-time chat, a cart with online or cash-on-delivery payment, and time-bound exchanges with deadline reminders.

**Live demo:** https://nexswap2-z788.onrender.com
(Hosted on a free tier. The first load can take about a minute while the server wakes up.)

<!-- > Developed at Rajiv Gandhi University of Knowledge Technologies (RGUKT), Basar, Department of Computer Science and Engineering.
> Team: B. Rishitha (B220528), B. Sindhu (B220208), V. Varshitha (B221619). Guide: Mrs. Sindhuja. -->

---

## Table of Contents

1. [Features](#features)
2. [Tech Stack](#tech-stack)
3. [Project Structure](#project-structure)
4. [Prerequisites](#prerequisites)
5. [Local Setup](#local-setup)
6. [Environment Variables](#environment-variables)
7. [Database](#database)
8. [Scripts](#scripts)
9. [Admin Access and First Use](#admin-access-and-first-use)
10. [How It Works](#how-it-works)
11. [API Overview](#api-overview)
12. [Location and Privacy](#location-and-privacy)
13. [Deployment](#deployment)
14. [Checking a Deployment](#checking-a-deployment)
15. [Troubleshooting](#troubleshooting)
16. [Future Scope](#future-scope)
17. [License](#license)

---

## Features

**For readers**
- Register and sign in with email and password. Password reset is available through the forgot-password flow.
- Browse books with search and filters: title, author, ISBN, category, condition, price and distance.
- List a book for **Sale**, **Exchange** or **Both**, with condition, price, quantity, description and up to 4 photos.
- Wishlist, cart, coupon codes, and checkout with Razorpay (UPI/card) or cash on delivery.
- **Exchange requests** with a fixed time limit, an optional per-day late charge, and reminders before the deadline.
- **Real-time chat** with sellers and in-app notifications.
- Ratings and reviews on listings, and reporting of wrong listings.
- **Nearby** page: books on a map and list, sorted by distance from your location.
- Dashboard with your profile, orders, exchanges, and a switch for location sharing.

**For administrators**
- Dashboard with platform statistics and a chart of listings by category.
- Manage users, books, orders, exchanges, reports, categories and email logs.
- Run the exchange deadline check manually.

**Privacy**
- Exact addresses are never shown. Public coordinates are rounded (to 2 decimal places, roughly 1 km) and only an approximate area is visible.
- Users can switch location sharing off.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, Leaflet, Recharts, Lucide icons |
| Backend | Node.js, Express 4, WebSocket (`ws`), Zod validation |
| Database | PostgreSQL with Drizzle ORM and SQL migrations |
| Auth | Email and password with signed session tokens (HMAC-SHA256) and scrypt password hashing; Firebase SDK is included for token verification |
| Payments | Razorpay and cash on delivery |
| Email | Resend |
| Deployment | Dockerfile included (written for Google Cloud Run and Cloud SQL); works on any Node host with PostgreSQL |

---

## Project Structure

```
NEXSWAP2/
├── server.ts                  # Express server: REST API, WebSocket, Vite dev middleware
├── server/
│   ├── authSession.ts         # Password hashing and signed session tokens
│   ├── realtime.ts            # WebSocket chat and notifications
│   └── services/
│       ├── emailAndReminders.ts   # Emails and exchange deadline reminders
│       └── geo.ts                 # Distance calculation and coordinate rounding
├── src/
│   ├── main.tsx               # React entry point
│   ├── App.tsx                # App shell and screens
│   ├── components/            # BookCard, BookDetailModal, SellBookForm, CartView,
│   │                          # ChatView, DashboardView, AdminDashboard, NearbyMap,
│   │                          # AuthModal, ExchangeCard, ExchangeModal, ...
│   ├── lib/
│   │   ├── firebase.ts        # Auth helpers and session token handling
│   │   └── firebase-admin.ts  # Firebase Admin SDK setup
│   ├── db/                    # schema.ts, index.ts, migrate.ts, users.ts
│   └── middleware/auth.ts     # Request authentication
├── drizzle/                   # Generated SQL migrations
├── public/                    # Static files
├── Dockerfile
├── firebase-applet-config.json
└── .env.example
```

---

## Prerequisites

- Node.js 20 or newer and npm (Bun also works; a `bun.lock` is included)
- PostgreSQL 14 or newer, local or hosted
- Optional: Razorpay keys (online payments), a Resend key (emails), your own Firebase project

---

## Local Setup

### 1. Get the code and install

```bash
git clone https://github.com/varshitha54/NEXSWAP2.git
cd NEXSWAP2
npm install
```

If npm reports an `ERESOLVE` peer dependency error, use `npm install --legacy-peer-deps`.

### 2. Create the database

```bash
sudo -u postgres psql
```

```sql
CREATE USER nexswap WITH PASSWORD 'choose-a-password';
CREATE DATABASE nexswap OWNER nexswap;
\q
```

### 3. Create the environment file

```bash
cp .env.example .env
```

Set at least these values for local development:

```env
NODE_ENV=development
DEV_PORT=4000
DATABASE_URL=postgres://nexswap:choose-a-password@localhost:5432/nexswap
DB_SSL=false
SESSION_SECRET=put-a-long-random-string-here
ADMIN_EMAILS=you@example.com
```

Generate a strong secret with:

```bash
openssl rand -hex 32
```

> `.env.example` is set up for deployment (`NODE_ENV=production`, port `8080`). For local work, set `NODE_ENV=development` and add `SESSION_SECRET` as shown above.

### 4. Create the tables

```bash
npm run build:server
npm run db:migrate
```

### 5. Start the app

```bash
npm run dev
```

Open `http://127.0.0.1:4000` (or the port in `DEV_PORT`; the default is 3000).

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `NODE_ENV` | Yes | `development` locally, `production` when deployed |
| `DEV_PORT` | No | Local port (default `3000`) |
| `PORT` | Production | Port the production server listens on (default `8080`) |
| `APP_URL` | Production | Public URL of the site, used in emails and links |
| `DATABASE_URL` | Yes* | PostgreSQL connection string |
| `SQL_HOST`, `SQL_PORT`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` | Yes* | Alternative to `DATABASE_URL` |
| `DB_SSL` | No | `true` for remote databases that need TLS (Neon, Supabase, Render external); `false` locally |
| `DB_POOL_MAX` | No | Maximum database connections (default `10`) |
| `SESSION_SECRET` | Yes in production | Secret that signs login tokens. Set it once and keep it the same across restarts and instances. |
| `ADMIN_EMAILS` | No | Comma-separated emails that receive admin access |
| `FIREBASE_PROJECT_ID` | No | Firebase project for the Admin SDK |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | No | Enables online payments. Use test keys first. |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | No | Enables reminder emails. The sender domain must be verified in Resend. |

\* Provide either `DATABASE_URL` or the `SQL_*` variables.

Never commit your `.env` file. It is listed in `.gitignore`.

---

## Database

The schema is in `src/db/schema.ts` (Drizzle ORM).

| Table | Purpose |
|---|---|
| `profiles`, `user_credentials`, `user_locations` | Accounts, hashed passwords, optional location sharing |
| `categories`, `books` | Categories and book listings |
| `wishlist`, `cart_items`, `coupons` | Saved books, cart, discount codes |
| `orders`, `order_items`, `payments` | Purchases and payment records |
| `exchange_requests`, `exchange_history` | Exchanges and their status changes |
| `conversations`, `messages` | Chat |
| `notifications`, `email_notification_logs` | In-app notifications and email log |
| `reviews`, `reports` | Ratings, reviews and reports |

Run `npm run db:migrate` once after creating a database, and again after each schema change. After the first run, sign in as admin and add book categories (see below).

### Changing the schema

```bash
npm run db:generate    # create a migration from schema.ts changes
npm run build:server
npm run db:migrate     # apply it
```

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server with Vite hot reload |
| `npm run build` | Builds the client and server for production |
| `npm run build:client` | Builds the React client into `dist/` |
| `npm run build:server` | Builds the server and migration runner into `dist-server/` |
| `npm start` | Runs the production server |
| `npm run db:generate` | Generates a SQL migration |
| `npm run db:migrate` | Applies migrations |
| `npm run db:push` | Pushes the schema directly (development only) |
| `npm run lint` | Type-checks the project (`tsc --noEmit`) |
| `npm run clean` | Deletes build output |

---

## Admin Access and First Use

1. Put your email in `ADMIN_EMAILS` **before** you register, then restart the server.
2. Register with that email. An **Admin** link appears in the top bar.
3. Open the Admin dashboard and **add categories** (for example Engineering, Medical, Fiction, School).
4. Register a second account to list books, add to cart, chat and request exchanges.

Admin tabs: Overview, Users, Books, Orders, Exchanges, Reports, Email Logs, and a button to run the exchange deadline check.

---

## How It Works

1. A user registers or signs in. The server returns a signed session token valid for 7 days.
2. The browser sends the token as an `Authorization: Bearer` header on every API call, and over the WebSocket for chat.
3. A seller lists a book. Coordinates are rounded before they are shown publicly.
4. A buyer finds it through search, filters or Nearby, then chats, adds it to the cart, or requests an exchange.
5. For online payments, the server creates a Razorpay order and verifies the payment signature before marking the order paid. Cash on delivery skips this step.
6. For exchanges, one user proposes, the other accepts with a deadline, and both confirm completion.
7. A timer inside the server checks exchanges every hour and sends reminders and overdue notices.

```
Register / Login -> List or Search a Book -> Buy / Exchange -> Chat
  -> Payment or Exchange accepted -> Deadline timer -> Reminder -> Completion -> Review
```

---

## API Overview

All endpoints are under `/api`. Protected endpoints need `Authorization: Bearer <token>`.

| Area | Endpoints |
|---|---|
| Health and config | `GET /health`, `GET /health/ready`, `GET /config/public` |
| Auth | `POST /auth/register`, `/auth/login`, `/auth/change-password`, `/auth/forgot-password`, `/auth/reset-password` |
| Profile | `GET/PATCH /me`, `POST/DELETE /me/location` |
| Books | `GET /books`, `GET /books/:id`, `GET /books/recommendations`, `POST /books`, `PATCH/DELETE /books/:id`, `GET /categories` |
| Wishlist and cart | `GET/POST /wishlist`, `DELETE /wishlist/:bookId`, `GET/POST /cart`, `PATCH/DELETE /cart/:bookId` |
| Payments and orders | `POST /payments/razorpay/create-order`, `/payments/razorpay/verify`, `/payments/cod`, `GET /orders`, `GET /orders/sales`, `POST /orders/:id/cancel`, `GET /payments` |
| Exchanges | `GET/POST /exchanges`, `POST /exchanges/:id/accept`, `/reject`, `/confirm`, `/cancel`, `/late-charge` |
| Chat | `GET/POST /conversations`, `GET/POST /conversations/:id/messages`, WebSocket at `/ws` |
| Notifications | `GET /notifications`, `POST /notifications/:id/read`, `/notifications/read-all` |
| Reviews and reports | `GET/POST /reviews`, `GET /reviews/mine`, `DELETE /reviews/:id`, `POST /reports` |
| Admin | `GET /admin/overview`, `/admin/users`, `/admin/books`, `/admin/orders`, `/admin/exchanges`, `/admin/reports`, `/admin/email-logs`, `POST /admin/categories`, `POST /admin/reminders/run` |

---

## Location and Privacy

- **Use My Location** (on Sell Books and Nearby) asks the browser for your position. If you deny permission, the app does not work around it.
- **Nearby** centres the map on your position and sorts books by distance.
- Public coordinates are rounded to 2 decimal places (about 1 km), and exact addresses are never displayed.
- Location sharing can be switched off from the dashboard.
- Browser location needs HTTPS (or localhost).

---

## Deployment

The app needs a **Node server and a PostgreSQL database**.

### Example: Render (web service) with a hosted Postgres

1. Push the code to GitHub.
2. Create a Postgres database (Neon, Supabase or Render Postgres) and copy its connection string.
3. On Render, create a **Web Service** from the repository.
   - Build command: `npm install && npm run build`
   - Start command: `npm start`
4. Add environment variables: `NODE_ENV=production`, `DATABASE_URL`, `DB_SSL=true`, `SESSION_SECRET`, `APP_URL`, `ADMIN_EMAILS`, plus any Razorpay and Resend values you want.
5. Run `npm run db:migrate` once (Render Shell, or a one-off job).
6. Register with your admin email and add categories.
7. Run through the health checks below.

### Other options

Railway, Fly.io (uses the included Dockerfile), Google Cloud Run with Cloud SQL, or a VPS with Docker and a reverse proxy for HTTPS.

---

## Checking a Deployment

Replace `BASE` with your site address.

| URL | Good result |
|---|---|
| `BASE/` | The home page |
| `BASE/api/health` | Success message (server is running) |
| `BASE/api/health/ready` | Success (database is connected) |
| `BASE/api/config/public` | JSON showing `razorpayConfigured` and `resendConfigured` |
| `BASE/api/categories` | A list of categories (empty until an admin adds some) |
| `BASE/api/me` | "Please sign in" error (correct when logged out) |

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `npm install` fails with `ERESOLVE` | Use `npm install --legacy-peer-deps` or `bun install` |
| `/api/health/ready` fails | Check `DATABASE_URL`, that the database is running, and `DB_SSL` |
| Pages or sign-up fail with "relation does not exist" | Run `npm run build:server`, then `npm run db:migrate` |
| Signed out after every restart or redeploy | Set `SESSION_SECRET` |
| Category list is empty when selling | Sign in as admin and add categories |
| No admin link | Your email was not in `ADMIN_EMAILS` when you registered. Add it, restart, and register again or update the account. |
| "Use My Location" does nothing | Allow Location for the site (lock icon in the address bar) and use HTTPS |
| Online payment unavailable | Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`, or use cash on delivery |
| No reminder emails | Set `RESEND_API_KEY` and `RESEND_FROM_EMAIL`, and verify the sender domain in Resend |

---

## Future Scope

- Mobile application
- AI-based book recommendations
- QR code tracking of exchanged books
- Smart price suggestions
- Light and dark theme
- Push notifications

---

## References

- React, Node.js, Express.js, PostgreSQL and Drizzle ORM official documentation
- R. Singh et al., "BOOKSWAP: Online Book Exchange System," IJARCCE, 2022.
- M. S. Pera and Y. K. Ng, "Recommending Books to Be Exchanged Online," JASIST, 2018.
- V. M. Salunke and S. More, "Design and Development of a Digital Platform for Peer-to-Peer Book Exchange," IJARSCT, 2025.

---

## License

Developed as an academic project at RGUKT Basar. Copyright (c) 2026 NexSwap project authors.
