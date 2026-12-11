# RideAssist Website

Standalone React + TypeScript + Vite website for RideAssist.

## Setup

```bash
cd website
npm install
cp .env.example .env
npm run dev
```

| Variable | Required | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | Yes | Backend API base including `/api/v1`, no trailing slash (dev: `http://localhost:4000/api/v1`). |
| `VITE_SUPPORT_EMAIL` | No | Public support address shown on the Contact page. |

## Build

```bash
npm run build   # type-check + production bundle in dist/
npm run lint
npm run preview
```

## Project layout

```
src/
  App.tsx              routes
  pages/               one file per route
  components/          Header, Footer, ScrollManager, …
  services/            every backend call goes through here
    api.ts             fetch wrapper: base URL, JSON, errors
  data/                plans and marketing copy
  lib/razorpay.ts      Razorpay Checkout loader
```

## Backend contract

All requests go through `apiRequest` in `src/services/api.ts`, which unwraps the
backend's `{ success, data }` envelope and shows `error.message` on failure.
The dev server runs on port **5174** (5173 is the admin dashboard); the backend's
default `CORS_ALLOWED_ORIGINS` includes it.

| Service file | Method & path (under `/api/v1`) | Notes |
|---|---|---|
| `payment.service.ts` | `POST /website/payments/create-order` | `{ planCode: monthly_199 \| yearly_1999, customerName, customerEmail, customerPhone, idempotencyKey }` → Razorpay order |
| `payment.service.ts` | `POST /website/payments/verify` | camelCase Razorpay fields → verified payment + `couponCode` |
| `payment.service.ts` | `POST /website/payments/failure` | sent when checkout is closed without paying |
| `coupon.service.ts` | `GET /website/payments/orders/:orderId/status` | success page; returns the coupon only once payment is verified |
| `download.service.ts` | `GET /website/release` | driven by `APP_RELEASE_*` in `backend/.env`; 404 until set |
| `support.service.ts` | `POST /website/support-requests` | `{ name, email, topic, message (10+ chars) }` → `{ ticketId }`; 5 per 15 min per IP; lands in the admin Support queue |

Prices in `src/data/plans.ts` are display-only and match the backend's `subscription_plans`.

## Deployment

- This is a single-page app: the host must serve `index.html` for every unknown path (e.g. Netlify `_redirects`, Vercel rewrites, nginx `try_files $uri /index.html`).
- Replace `rideassist.example` in `index.html`, `public/robots.txt` and `public/sitemap.xml` with the production domain.
- Privacy Policy and Terms of Service in the footer are plain text until those pages are published.

## Integration boundaries

- The existing Android app, backend, database and admin files are not modified.
- The frontend never generates coupon codes or trusts checkout success without verification.
