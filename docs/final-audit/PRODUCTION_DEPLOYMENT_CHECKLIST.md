# Production Deployment Checklist

**Last Updated:** 2026-12-12

---

## 1. Hosting & Infrastructure (`render.yaml` & `vercel.json`)

- [x] **Security Headers (`admin-dashboard/vercel.json`, `website/vercel.json`):** Added `Strict-Transport-Security`, `Content-Security-Policy` (allowing Razorpay Checkout/API origins on `website`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.
- [x] **CI/CD Workflow (`.github/workflows/ci.yml`):** Added automated checks for `backend`, `admin-dashboard`, `website`, `react-native`, and `android-native` on `push`/`pull_request` to `main`.
- [ ] **Render Cold-Start Strategy:** Free-tier Render instances sleep after 15 minutes of inactivity and can exceed the 20-second client/proxy timeout on cold start. Upgrade the production Render backend service to an always-on tier (Starter+) before public launch.
- [ ] **Vercel Preview Isolation:** `vercel.json` rewrites `/api/v1/:path*` to `https://ride-assist-dz9a.onrender.com/api/v1/:path*`. Ensure Vercel Preview deployments set `VITE_API_BASE_URL` to a staging backend URL (and avoid pointing previews at production Razorpay/DB).

---

## 2. Required Production Environment Variables

Validate without logging values:
- **Database & Redis:** `DATABASE_URL`, `DB_SSL=true` (now enforced in `backend/src/config/env.ts` for `production`), `DB_ENFORCE_RLS=true`, `REDIS_URL` (required for multi-instance distributed locks in `backend/src/utils/distributedLock.ts` and shared rate limits).
- **Auth & Entitlement Signing:** `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENTITLEMENT_PRIVATE_KEY` (ECDSA P-256), `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`.
- **Payments & Messaging:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, WhatsApp/SMS provider credentials.
- **Android Release Build:** `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY` (matching backend ECDSA P-256 public key) and release keystore signing config.

---

## 3. Pre-Launch Verification Gates

- [ ] Run `npm run migrate` and `DB_ENFORCE_RLS=true npm test` against a real PostgreSQL instance (see [POSTGRESQL_RLS_VERIFICATION.md](./POSTGRESQL_RLS_VERIFICATION.md)).
- [ ] Run `.\gradlew.bat testDebugUnitTest assembleDebug` outside sandbox / in CI and smoke-test on a physical Android 12–16 device (see [ANDROID_BUILD_VERIFICATION.md](./ANDROID_BUILD_VERIFICATION.md)).
- [ ] Verify Razorpay live webhook delivery & refund flow in staging before switching to live keys.
