# Regression Test & Build Verification Results

**Date:** 2026-12-12

---

## 1. Automated Verification Summary

| Application | Commands Run | Result |
| :--- | :--- | :--- |
| **Backend (`backend/`)** | `npm run typecheck; npm run build; npm test` | **PASSED** — `4` test files, `62/62` tests passed (Vitest + `pg-mem`) |
| **Admin Dashboard (`admin-dashboard/`)** | `npm run typecheck; npm run build; npm test` | **PASSED** — `3` test files, `15/15` tests passed (Vitest + React Testing Library) |
| **Website (`website/`)** | `npm run build; npm run lint; npm test` | **PASSED** — `tsc -b && vite build`, `oxlint` (0 warnings, 0 errors), `4/4` Node tests passed |
| **React Native (`./`)** | `npm run typecheck; npm test` | **PASSED** — `tsc --noEmit`, `2` suites, `7/7` Jest tests passed |
| **Android Gradle (`android/`)** | `.\gradlew.bat testDebugUnitTest --no-daemon` | **BLOCKED IN SANDBOX** — `Access is denied` on `C:\Users\Yashwanth M\.gradle\wrapper\dists\...` |
| **Live PostgreSQL + RLS** | `Test-Path env:DATABASE_URL` | **BLOCKED IN SANDBOX** — `DATABASE_URL` and `psql` unavailable |

---

## 2. Regression Tests Added During Remediation

1. **Backend (`backend/tests/auditRegression.test.ts`):**
   - `PF-07`: Duplicate `dedupeKey` notification ingestion returns `duplicate: true` cleanly without PostgreSQL `23505` 500 error.
   - `NEW-05`: Float pagination query parameters (`page=1.5&limit=10.5`) on `/api/v1/rides/opportunities` return `200`.
   - `NEW-18`: Unknown/foreign `opportunityId` on `/api/v1/rides/notifications/delivery` returns `404`.
   - `PF-06`: Guest accounts receive `403` on `/subscriptions/redeem-coupon`, `/payments/create-order`, `/vehicles`, and `/support/tickets`, and upgrade via `POST /api/v1/auth/upgrade-guest`.
   - `NEW-06`: `/api/v1/rides/alerts/snooze` succeeds (`200`) on a fresh account before manual preferences exist.
   - `NEW-01`: `POST /api/v1/auth/change-pin` triggers atomic lockout (`423`/`429`) after repeated invalid `currentPin` attempts.
   - `PF-09`: `POST /api/v1/auth/refresh` rejects mixed cookie + body `refreshToken` requests with `400`.
   - `PF-05`: `GET /api/v1/admin/drivers?subscriptionStatus=active` filters via SQL subquery (`200`).
2. **React Native (`__tests__/useAppStore.test.ts`):**
   - `PF-02`: Offline startup with `@rideassist/ui/cached_session_v1` preserves `isAuthenticated: true` and non-null `user`; offline startup without cache leaves `isAuthenticated: false, user: null`; `401` clears cached session; `ingestRideNotification` rejects when logged out.
   - `PF-03`: Verifies `RideAssistNative.triggerEmergencyStop` and `RideAssistNative.getCurrentRideState` bridge exports and return shape.
3. **Admin Dashboard (`admin-dashboard/src/__tests__/adminDashboard.test.tsx`):**
   - `NEW-16`: Verifies `SubscriptionsPage` renders `trial` subscriptions under `?status=trial` without coercing `trial` to `active`.
4. **Website (`website/tests/website.test.ts`):**
   - `NEW-03`: Verifies `resolveWebsiteApiBaseUrl`, `plans` / `findPlan` / `formatRupees`, zero `rideassist.example` placeholders across `index.html`, `robots.txt`, and `sitemap.xml`, and checkout/payment/legal/support contracts.
