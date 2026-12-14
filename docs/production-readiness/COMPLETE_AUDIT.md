# RideAssist Complete Technical Audit

## 1. Architecture Overview

RideAssist is a multi-component monorepo:
- **Mobile Application**: React Native 0.76.6 (TypeScript) in `src/` with Zustand state management (`src/store/useAppStore.ts`), React Navigation (`src/navigation/AppNavigator.tsx`), and native Android Kotlin modules in `android/app/src/main/java/com/rideassist/app/`.
- **Native Android Layer**: `RideAssistModule.kt`, `RideAssistSecureKeyManager.kt` (AndroidKeyStore AES-256-GCM token vault + ECDSA P-256 signature verification), `RideNotificationListenerService.kt`, `RideAssistAccessibilityService.kt`, `RideAssistForegroundService.kt`, and `RideDetectionEngine.kt`.
- **Backend API**: Node.js + Express + TypeScript (`backend/src/index.ts`, `backend/src/app.ts`) using Zod request validation (`backend/src/models/`), `scrypt` password/PIN hashing, HS256 JWT access/refresh tokens (`backend/src/utils/jwt.ts`), and stateful session revocation (`user_sessions`).
- **Database**: PostgreSQL with 30 SQL migrations (`backend/migrations/001_initial_schema.sql` through `030_remove_smart_opportunity_scoring.sql`), Row-Level Security (`DB_ENFORCE_RLS`), connection pooling (`pg.Pool`, `max: 20`), and advisory-lock serialized migrations.
- **Web Clients**: `website/` (public marketing & Razorpay checkout) and `admin-dashboard/` (React + Vite admin portal).
- **Hosting**: Render Web Service (`render.yaml`) targeting `backend/` at `https://ride-assist-dz9a.onrender.com`.

### Dependency Map
`React Native UI (src/screens/*)` → `Zustand Store (src/store/useAppStore.ts)` → `API Client (src/services/api.ts)` + `SecureTokenVault (src/storage/secureVault.ts → RideAssistSecureKeyManager.kt)` → `Express Routes (backend/src/routes/*.ts)` → `Middleware (requireAuth, requireRole, requireActiveSubscription, validateBody, rateLimit)` → `Controllers (backend/src/controllers/*.ts)` → `Services (backend/src/services/*.ts)` → `PostgreSQL (pg.Pool + RLS)`.

---

## 2. Backend Audit

- **Routes & Middleware**: All 9 route groups (`/auth`, `/subscriptions`, `/payments`, `/rides`, `/support`, `/vehicles`, `/admin`, `/website/payments`, `/website`) are registered in `backend/src/app.ts` with `helmet()`, strict `CORS_ALLOWED_ORIGINS`, `express.json({ limit: '1mb' })`, and `globalRateLimiter`.
- **Auth & RBAC**: `requireAuth` performs stateful verification against `user_sessions` and `users` (`revoked_at`, `expires_at`, `deleted_at`, `is_active`). Admin routes enforce `requireRole('admin', 'super_admin')`; super-admin-only routes enforce `requireRole('super_admin')`.
- **Issue Found & Fixed**: `upsertDriverProfile` in `backend/src/services/authService.ts` previously rejected profile updates with `403 SUBSCRIPTION_REQUIRED` whenever `preferredPlatformSlugs` was included after initial setup, even if the user only edited their name, city, or vehicle number without changing platforms. Fixed to compare requested slugs against existing `user_platform_preferences` and only require an active subscription when platforms actually change.

---

## 3. Android & React Native Audit

- **Production Base URL**: `DEFAULT_API_BASE_URL` in `src/constants/config.ts` and `BuildConfig.API_BASE_URL` in `android/app/build.gradle` both point to `https://ride-assist-dz9a.onrender.com/api/v1`. Release `network_security_config.xml` forbids cleartext HTTP.
- **Native Services Preserved**: `RideAssistAccessibilityService`, `RideNotificationListenerService`, `RideAssistForegroundService`, and `RideDetectionEngine` remain intact and pass all Kotlin unit tests (`testDebugUnitTest`).
- **Issues Found & Fixed**:
  1. **Missing Jest Test Setup**: `jest.config.js` referenced `<rootDir>/__tests__/setup.ts`, which did not exist, causing `npm test` to fail. Created `__tests__/setup.ts` and `__tests__/authFlow.test.ts`.
  2. **Dashboard Shown Before Token Validation**: `useAppStore.ts` `bootstrap()` previously set `isAuthenticated: true` from `cached_session_v1` and only refreshed in the background, allowing the dashboard to render before verifying the token with the backend. Updated `bootstrap()` to validate with `refreshAll()` first and only fall back to the cached snapshot on network/timeout errors.
  3. **Missing Access Token Recovery**: `refreshAll()` previously aborted if `cachedAccessToken` was null, even when a valid `cachedRefreshToken` was stored in `SecureTokenVault`. Added `ensureValidAccessToken()` in `src/services/api.ts` and invoked it at the start of `refreshAll()`.
  4. **Unrecoverable 401 Handling**: `request()` in `src/services/api.ts` now clears `cachedAccessToken` and triggers `sessionExpiredListener` if a 401 occurs when no refresh token is available.
  5. **Profile Edit Payload**: `src/screens/auth/DriverProfileSetupScreen.tsx` now omits `preferredPlatformSlugs` during edits unless the user actually changed platform selections.

---

## 4. Database Audit

- Schema uses PostgreSQL UUID primary keys, foreign keys with `ON DELETE CASCADE` / `RESTRICT`, unique constraints, and `trial_redemptions` anti-abuse tracking.
- Real PostgreSQL migrations use `pg_advisory_lock` and per-file transactions.

---

## 5. Authentication Audit

- **Password / PIN Hashing**: `scrypt` with 16-byte random salt and `crypto.timingSafeEqual` (`backend/src/utils/crypto.ts`).
- **Brute-Force Protection**: 5 failed PIN attempts trigger a 15-minute lockout (`PIN_LOCKOUT_SECONDS = 900`), persisted via `commitThenThrow`.
- **Token Lifecycle**: Short-lived access tokens (`15m`) + rotating refresh tokens (`30d`) with reuse detection (`replaced_by_session_id` revokes the entire session family).
- **Secure Storage**: `SecureTokenVault` stores JWTs exclusively in AndroidKeyStore AES-256-GCM encrypted `SharedPreferences` (`RideAssistSecureKeyManager.kt`).

---

## 6. Render Deployment Audit

- `render.yaml` is properly configured (`rootDir: backend`, `buildCommand: npm ci --include=dev && npm run build`, `preDeployCommand: npm run migrate`, `startCommand: npm start`, `healthCheckPath: /health`).
- **Live Finding**: Live `GET https://ride-assist-dz9a.onrender.com/health` returned `200 OK` with `database: up`, `redis: { status: "up", mode: "memory" }`. Because `mode: "memory"` is only permitted outside `staging`/`production` in `backend/src/middleware/rateLimit.ts`, the live Render service is currently running without `NODE_ENV=production` and `REDIS_URL` configured in the Render dashboard.
