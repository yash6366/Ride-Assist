# Production Readiness & Deployment Audit

**Verdict:** **CONDITIONALLY READY — BLOCKING ITEMS REMAIN**

---

## 1. Deployment Configuration Status

- **`render.yaml`:** Configures `NODE_ENV=production`, `DB_SSL=true`, `DB_ENFORCE_RLS=true`, `USE_IN_MEMORY_DB=false`, `CORS_ALLOWED_ORIGINS`, and declares all 14 mandatory secrets/env vars (`DATABASE_URL`, `REDIS_URL`, `JWT_*`, `OTP_HMAC_SECRET`, `ENTITLEMENT_SIGNING_*`, `COUPON_*`, `RAZORPAY_*`, `OTP_MODE`, `WHATSAPP_PROVIDER`) as `sync: false`.
  - **Risk:** `plan: free` (`L6`) causes 30–60s cold starts after 15 min inactivity, exceeding `adminApi`'s 20s timeout (`adminApi.ts:81`) and Vercel proxy timeouts.
- **`admin-dashboard/vercel.json` & `website/vercel.json`:** Both configure security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) and `/api/v1/:path*` proxy rewrites.
  - **Risk (`NEW-17`):** Vercel preview deployments proxy to the production Render backend (`ride-assist-dz9a.onrender.com`), and neither file defines a `Content-Security-Policy` header.
- **`.env` & Secret Hygiene:** Confirmed `.env`, `backend/.env`, `admin-dashboard/.env`, and `website/.env.local` are gitignored and untracked.

---

## 2. Production Startup, Shutdown & Resilience

- **Startup Env Validation (`backend/src/config/env.ts:263-350`):** Enforces 32+ char non-placeholder secrets, distinct JWT/coupon secrets, non-privileged `DB_RLS_ROLE`, `DB_ENFORCE_RLS=true`, ECDSA P-256 keypair match, `OTP_MODE !== 'dev'`, `WHATSAPP_PROVIDER !== 'log'`, and `https://` CORS origins.
  - **Gap (`NEW-24`):** `DB_SSL` is not enforced `true` in `production` by `env.ts`; `pg` `Pool` (`database.ts:40-46`) has no `statement_timeout`.
- **Graceful Shutdown (`backend/src/index.ts:31-43`, `NEW-07`):** `server.close()` is not awaited before `closeRateLimitStore()`, `closeDatabasePool()`, and `process.exit(0)`, risking aborted in-flight requests/DB transactions on Render restarts.
- **Health Checks (`backend/src/app.ts:66-95`):** `/health/live` and `/health` (`/health/ready`) check both PostgreSQL and Redis and return `503` when degraded.

---

## 3. Blocking Items Before Production Go-Live

1. **Resolve `RideAssistAccessibilityService` vs. Play Store Policy (`PF-01`)** before submitting the Android APK.
2. **Fix `useAppStore.bootstrap()` + `SplashScreen` offline routing (`PF-02`)** so offline drivers are not sent to `Login`.
3. **Fix `verifyAndCapturePayment` / `verifyWebsitePaymentAndIssueCoupon` lock placement (`PF-04`)** and `change-pin` rate limiting/lockout (`NEW-01`).
4. **Restrict `is_guest` accounts (`PF-06`)** from paid coupon redemption / Razorpay checkout or add a guest-to-registered upgrade flow.
5. **Replace `rideassist.example` SEO placeholders (`NEW-02`)** in `website/index.html`, `robots.txt`, and `sitemap.xml`.
6. **Run `npm run migrate` & PostgreSQL RLS verification (`026`, `027`)** against a real PostgreSQL instance and run `gradlew.bat testDebugUnitTest assembleDebug` locally.
