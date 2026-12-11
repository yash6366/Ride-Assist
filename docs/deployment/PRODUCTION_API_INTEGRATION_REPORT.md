# Production API Integration Report

**Date:** 2026-12-11
**Fix commit:** `5311199`: "fix: production API routing between Vercel frontends and Render backend" (pushed to `origin/main`, github.com/yash6366/Ride-Assist)

| Application | URL |
|---|---|
| Public website | https://rideassist-theta.vercel.app |
| Admin dashboard | https://rideassist-admin.vercel.app |
| Backend (Render) | https://ride-assist-dz9a.onrender.com |

## 1. Reproduction (before the fix, against the live services)

| Request | Status | Response body | Correct backend route |
|---|---|---|---|
| `POST https://ride-assist-dz9a.onrender.com/auth/admin-login` (what the deployed admin bundle called) | **404** | `{"success":false,"error":{"code":"NOT_FOUND","message":"Requested endpoint does not exist."}}` | `POST /api/v1/auth/admin-login` returned 400/401 as expected |
| `POST https://ride-assist-dz9a.onrender.com/auth/refresh` | **404** | same NOT_FOUND body | `POST /api/v1/auth/refresh` returned 401 `REFRESH_TOKEN_MISSING` |
| `POST https://ride-assist-dz9a.onrender.com/website/payments/create-order` | **404** | same NOT_FOUND body | `POST /api/v1/website/payments/create-order` returned 400 `VALIDATION_ERROR` |
| `GET https://rideassist-theta.vercel.app/pricing`, `/checkout`, `/payment-success`, `/contact` | **404** (Vercel) | Vercel NOT_FOUND page | client-side routes of the SPA |

**Frontend configuration found in the deployed bundles:**

- **Admin** (`index-DU-swbJZ.js`): `API_BASE = "https://ride-assist-dz9a.onrender.com"`, with **no `/api/v1`**. This is the Vercel `VITE_API_BASE_URL` value baked in at build time. The browser console on the fixed build still reports this value.
- **Website** (`index-DRn8mO91.js`): `https://ride-assist-dz9a.onrender.com/api/v1`, which is correct. Its 404s came from a missing SPA rewrite and an earlier build with the same unprefixed base.
- **Admin `vercel.json`:** proxied `/api/v1/*` to the **old** backend, `https://rideassist-duwl.onrender.com`. That service is still online but runs outdated code.
- **Android app** (`android/app/build.gradle`, `src/constants/config.ts`): pointed at the old backend, `rideassist-duwl`.

**Backend router registration** (`backend/src/app.ts`): every router is mounted under `/api/v1`: `/auth`, `/subscriptions`, `/payments`, `/rides`, `/support`, `/vehicles`, `/admin`, `/website/payments` and `/website`. Health checks are at `/health`, `/health/live` and `/health/ready`. The JSON 404 catch-all is registered after all routers, followed by the error handler. Both orderings are correct, and the backend needed no change.

**Render deployment:** `render.yaml` has root dir `backend`, build `npm ci --include=dev && npm run build`, pre-deploy `npm run migrate`, start `npm start` (`node dist/index.js`) and health check `/health`. The running service exposes `/health/live` and `/api/v1/admin/coupons/test`, both of which exist only from commit `9c803c0`. Its `/health` reports `database: up`, and production startup (`ensureDatabaseReady`) refuses to boot if any migration is missing, so the deployed schema is current. The exact deployed SHA can only be confirmed in the Render dashboard; I don't have access to it.

## 2. Root causes

| # | Defect | Root cause | Severity |
|---|---|---|---|
| 1 | Admin login and refresh return 404 | Vercel `VITE_API_BASE_URL` for the admin dashboard is the bare Render origin. The client appended paths like `/auth/admin-login` directly, skipping the `/api/v1` prefix every backend route uses. | P0 |
| 2 | Admin session cannot survive a reload, even once the prefix is fixed | Calling `onrender.com` directly from `vercel.app` is **cross-site**. The refresh cookie is `HttpOnly; SameSite=Lax; Path=/api/v1/auth`, so browsers won't store or send it on cross-site fetches. The same-origin proxy in `vercel.json` was designed for this, but it targeted the old backend and was bypassed by the absolute base URL. | P0 |
| 3 | Website create-order returned 404 | The same unprefixed-base problem (the current bundle had it right, but nothing in code guarded against it). | P1 (guarded now) |
| 4 | Website `/checkout`, `/payment-success`, `/pricing`, `/contact` return 404 on reload or direct link | `website/` had no `vercel.json` SPA rewrite. | P1 |
| 5 | Android app talks to an outdated backend | `API_BASE_URL` was hard-coded to `rideassist-duwl.onrender.com`. | P1 |

## 3. Changes (incorrect route → corrected route)

| Caller | Before | After |
|---|---|---|
| Admin login | `https://ride-assist-dz9a.onrender.com/auth/admin-login` | `https://rideassist-admin.vercel.app/api/v1/auth/admin-login`, proxied to `https://ride-assist-dz9a.onrender.com/api/v1/auth/admin-login` |
| Admin refresh / logout | `…onrender.com/auth/refresh`, `/auth/logout` | same-origin `/api/v1/auth/refresh` and `/api/v1/auth/logout`, proxied |
| Admin proxy target | `rideassist-duwl.onrender.com` | `ride-assist-dz9a.onrender.com` |
| Website API | `${VITE_API_BASE_URL}/website/…` | `${VITE_API_BASE_URL}` normalised to always end in `/api/v1` |
| Android app | `rideassist-duwl.onrender.com/api/v1` | `ride-assist-dz9a.onrender.com/api/v1` |

**Files modified**

- `admin-dashboard/src/services/apiBaseUrl.ts` (new): `resolveAdminApiBaseUrl()`. In production it uses the same-origin `/api/v1` proxy whenever `VITE_API_BASE_URL` is cross-origin, logs a console warning, and can be overridden with `VITE_API_DIRECT=true`. It always ensures the `/api/v1` prefix.
- `admin-dashboard/src/services/adminApi.ts`: uses the resolver.
- `admin-dashboard/src/vite-env.d.ts`: declares `VITE_API_DIRECT`.
- `admin-dashboard/vercel.json`: proxy destination changed to `ride-assist-dz9a`.
- `website/src/services/apiBaseUrl.ts` (new) and `website/src/services/api.ts`: always append `/api/v1`.
- `website/vercel.json` (new): SPA rewrite to `/index.html`.
- `android/app/build.gradle` and `src/constants/config.ts`: live Render URL.
- `.env.example`: live Render URL.
- `render.yaml`: `CORS_ALLOWED_ORIGINS` for the two Vercel origins. This matches the value already live, verified with preflight requests.
- `backend/tests/apiRouteContract.test.ts` (new) and `admin-dashboard/src/__tests__/apiBaseUrl.test.ts` (new).

**Backend:** no runtime or router change was needed, and no migrations were added. Nothing was deployed to the production database and no production data was changed.

**Security unchanged:**
- RBAC, rate limits and the CORS allow-list are unchanged.
- The refresh cookie keeps `HttpOnly`, `SameSite=Lax`, `Secure` and its path.
- Razorpay signature verification is unchanged.
- The frontends only ever receive `razorpayKeyId`; the key secret stays on the server, and a test asserts it never appears in a response.

## 4. Automated test results (local, 2026-12-11)

| Suite | Result |
|---|---|
| Backend `npx tsc --noEmit` | pass |
| Backend `npm run build` | pass (`dist/index.js`) |
| Backend `npx vitest run` (full suite) | **34 / 34 pass**: `apiRouteContract.test.ts` 19, `renderReadiness.test.ts` 15 |
| Admin `tsc`, `vitest`, `vite build` | pass; **13 / 13** tests |
| Website `tsc -b`, `vite build` | pass |
| Android app `tsc --noEmit` | pass |

`apiRouteContract.test.ts` runs against the real `createApp()` Express app with its registered routers. It covers:
- admin login, including the HttpOnly/Lax cookie with no token in the body;
- invalid credentials → 401;
- refresh with a cookie → 200, and without one → 401;
- logout clears the cookie and blocks reuse;
- `/auth/admin/me`;
- admin endpoints → 401 anonymous, 403 for a driver, 200 for a super admin;
- website create-order → 400 validation, and an order plus server-side signature verification (a forged signature is rejected, a valid one issues a code);
- in-app create-order without auth → 401;
- unprefixed and unknown paths → JSON 404;
- CORS allows both Vercel origins with credentials and denies other origins.

**Migration compatibility:** the change set has no migrations. The in-memory migration path runs in every test. The real-PostgreSQL path wasn't run locally because no Postgres credentials are available. Production's startup migration check passes (`/health` reports the database up).

## 5. Live verification after deploy (commit `5311199`)

Vercel rebuilt both frontends (admin bundle `index-BHOSbfIE.js`).

| Check | Result |
|---|---|
| Live admin bundle contains the same-origin resolver | yes |
| Browser: `https://rideassist-admin.vercel.app/login` startup refresh request | `POST https://rideassist-admin.vercel.app/api/v1/auth/refresh` → **401** `REFRESH_TOKEN_MISSING` (no session yet), **not 404** |
| `POST rideassist-admin.vercel.app/api/v1/auth/admin-login` (invalid credentials) | **401** `INVALID_CREDENTIALS` |
| `POST rideassist-admin.vercel.app/api/v1/auth/refresh` (no cookie) | **401** `REFRESH_TOKEN_MISSING` |
| `GET rideassist-admin.vercel.app/api/v1/admin/overview` (no token) | **401** `UNAUTHORIZED` |
| Proxy reaches the new backend (`POST /api/v1/admin/coupons/test`) | **401**; the route exists, so the proxy reaches the new backend, not the old one |
| Website `/`, `/pricing`, `/checkout`, `/payment-success`, `/contact`, `/download` | **200** each |
| `POST ride-assist-dz9a…/api/v1/website/payments/create-order` (invalid body) | **400** `VALIDATION_ERROR` |
| `POST …/api/v1/website/payments/verify` (forged signature) | **400** `INVALID_SIGNATURE` |
| `GET …/api/v1/website/payments/plans` | **200** |
| CORS preflight from both Vercel origins | 204 with `Access-Control-Allow-Origin` and credentials set; unknown origin → 403 |

## 6. Remaining blockers and follow-ups

1. **Real admin sign-in on production is not yet confirmed by a person.** Everything up to the credential check works. I didn't sign in with the real admin password, so the cookie round trip through the Vercel proxy (Set-Cookie on login, then refresh after a page reload) needs one manual check: sign in, reload the page, and you should stay signed in.
2. **Vercel environment variable:** the admin project's `VITE_API_BASE_URL` is still the bare Render origin. The code now ignores it (with a console warning). Set it to `/api/v1`, or delete it, to remove the warning.
3. **Rate limiting behind the proxy:** admin traffic now reaches Render from Vercel's edge IPs. With `trust proxy = 1`, the per-IP auth limiter (20 requests per 10 minutes) can be shared by all admins behind the same edge node. This is acceptable for a small admin team. Revisit with a proxy-aware key if lockouts occur.
4. **End-to-end Razorpay payment on production was not run:** it would create a real order and payment records in the production database. Run one test-mode purchase manually, or use an admin test coupon.
5. **Old backend `rideassist-duwl.onrender.com` is still live.** Nothing points to it any more; decommission it in Render.
6. **Android:** rebuild and redistribute the APK to pick up the new API URL.
7. **Exact Render deploy SHA:** confirm in the Render dashboard that the service auto-deployed `5311199`. This commit has no runtime change, so behaviour is identical to `9c803c0`.
