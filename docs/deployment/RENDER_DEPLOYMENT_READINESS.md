# RideAssist Backend — Render Deployment Readiness

## 1. Architecture

- **Runtime:** Node.js + Express + TypeScript (`backend/dist/index.js`)
- **Database:** PostgreSQL / Supabase with Row-Level Security (`FORCE ROW LEVEL SECURITY`) enforced via transaction-scoped `SET LOCAL ROLE rideassist_app` and `app.current_user_id` / `app.current_user_role`
- **Cache / Rate Limiting:** Redis (`ioredis` + `rate-limit-redis`) with fail-closed behavior in `staging` and `production`
- **Payments:** Razorpay Orders + Checkout verification + Raw-body HMAC webhook verification (`/api/v1/webhooks/razorpay`)
- **Authentication:** Driver 4-digit PIN auth + Admin email/password auth with stateful `user_sessions` and refresh-token rotation

## 2. Render Settings (`render.yaml`)

Deployment strategy: **Native Node Runtime** (no `Dockerfile`; single source of truth in `render.yaml`).

| Setting | Value |
| --- | --- |
| **Runtime** | `node` |
| **Root Directory** | `backend` |
| **Build Command** | `npm ci --include=dev && npm run build` |
| **Pre-Deploy Command** | `npm run migrate` |
| **Start Command** | `npm start` |
| **Health Check Path** | `/health` |

> **Important:** If an existing Render Web Service was created with Docker runtime, either deploy via Render Blueprint (`render.yaml`) or recreate the Web Service using **Node** runtime with Root Directory `backend`.

## 3. Environment Variable Checklist

Set these in the Render Dashboard (**Environment** tab) before deploying:

| Variable | Requirement in `production` |
| --- | --- |
| `NODE_ENV` | `production` |
| `PORT` | Provided automatically by Render (bound on `0.0.0.0`) |
| `DATABASE_URL` | `postgresql://...` or `postgres://...` connection string |
| `DB_SSL` | `true` |
| `DB_SSL_REJECT_UNAUTHORIZED` | `true` |
| `DB_ENFORCE_RLS` | `true` (cannot be disabled in staging/production) |
| `DB_RLS_ROLE` | `rideassist_app` (cannot be `postgres`, `supabase_admin`, `service_role`, or any `SUPERUSER`/`BYPASSRLS` role) |
| `USE_IN_MEMORY_DB` | `false` |
| `REDIS_URL` | `rediss://...` (TLS recommended) or `redis://...` |
| `CORS_ALLOWED_ORIGINS` | Comma-separated `https://` origins (e.g., `https://admin.rideassist.in,https://rideassist.in`) |
| `JWT_ACCESS_SECRET` | ≥ 32 chars, non-placeholder, distinct from `JWT_REFRESH_SECRET` & `ENTITLEMENT_SIGNING_SECRET` |
| `JWT_REFRESH_SECRET` | ≥ 32 chars, non-placeholder, distinct from `JWT_ACCESS_SECRET` & `ENTITLEMENT_SIGNING_SECRET` |
| `OTP_HMAC_SECRET` | ≥ 32 chars, non-placeholder (used for phone/device HMAC hashing) |
| `ENTITLEMENT_SIGNING_SECRET` | ≥ 32 chars, non-placeholder, distinct from JWT secrets |
| `ENTITLEMENT_SIGNING_PRIVATE_KEY` | Valid ECDSA P-256 (`prime256v1`) PKCS8 PEM or base64-encoded PEM |
| `ENTITLEMENT_SIGNING_PUBLIC_KEY` | Optional; if set, validated as ECDSA P-256 SPKI matching the private key |
| `COUPON_HMAC_SECRET` | ≥ 32 chars, non-placeholder, distinct from `COUPON_ENCRYPTION_KEY` |
| `COUPON_ENCRYPTION_KEY` | ≥ 32 chars, non-placeholder, distinct from `COUPON_HMAC_SECRET` |
| `RAZORPAY_KEY_ID` | Live key (`rzp_live_*`; `rzp_test_*` is rejected in `production`) |
| `RAZORPAY_KEY_SECRET` | Live Razorpay secret |
| `RAZORPAY_WEBHOOK_SECRET` | Razorpay webhook HMAC secret |
| `OTP_MODE` | Non-`dev` value (e.g. `supabase`) |
| `WHATSAPP_PROVIDER` | `disabled`, `meta` (with token/phone ID/buyer template), or `twilio` (with SID/token/from) |

## 4. Database Configuration & RLS

1. Migrations `002_rls_policies.sql`, `006`, `008`, `009`, `012`, `014`, `016`, `020`, `022`, and `024` create and grant permissions to the non-privileged role `rideassist_app` and enable `FORCE ROW LEVEL SECURITY`.
2. On startup (`ensureDatabaseReady`), the backend verifies:
   - `SELECT 1` connectivity.
   - All 25 expected PostgreSQL migrations are recorded in `schema_migrations`.
   - `DB_RLS_ROLE` exists in `pg_roles` and has neither `rolsuper` nor `rolbypassrls`.
3. Every transaction/query under RLS runs `SET LOCAL ROLE rideassist_app` and sets `app.current_user_id` and `app.current_user_role`.

## 5. Migration Procedure

- Migrations are executed **once per deploy** via Render's `preDeployCommand: npm run migrate` (`tsx src/config/migrate.ts`) **before** new replicas accept traffic.
- `runMigrations()` acquires a PostgreSQL session advisory lock (`pg_advisory_lock(74829104)`), executes each unapplied migration inside `BEGIN ... COMMIT` (rolling back on any failure), and records it in `schema_migrations`.
- API replicas **never** run migrations on startup; they verify `verifyMigrationsApplied()` and fail fast if any migration is missing.

## 6. Redis Configuration

- `initializeRateLimitStore()` connects to `REDIS_URL` with `enableReadyCheck: true`, `connectTimeout: 5000`, and exponential reconnection backoff (`Math.min(times * 500, 10000)`).
- In `staging` and `production`, missing or unreachable Redis fails startup immediately (no silent fallback to `MemoryStore`), and runtime store errors return `503 RATE_LIMIT_STORE_UNAVAILABLE`.
- All Redis URLs in error logs are sanitized via `sanitizeRedisLogText()` to redact credentials.

## 7. Initial Admin Creation

- Legacy hardcoded `admin@rideassist.in` / `Admin@123` credentials and startup auto-reset logic have been removed.
- To create the first `super_admin` on a clean database:
  1. Temporarily set `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PHONE`, and a strong `INITIAL_ADMIN_PASSWORD` (≥ 12 chars with uppercase, lowercase, digit, and special character) in Render before the first deploy.
  2. `npm run migrate` (`preDeployCommand`) creates the initial `super_admin` **only if no `super_admin` exists** and never overwrites an existing user.
  3. **Remove `INITIAL_ADMIN_PASSWORD`** from Render environment variables immediately after the first successful deploy.

## 8. Health-Check Endpoints

- **`GET /health/live`:** Fast liveness probe (`200 { status: "live" }`).
- **`GET /health` & `GET /health/ready`:** Readiness probe verifying PostgreSQL (`SELECT 1`) and Redis (`PING`). Returns `200 { status: "healthy" }` when ready or `503 { status: "degraded" }` when DB or Redis is down.
- Graceful `SIGTERM` / `SIGINT` closes the HTTP server, Redis connection, and PostgreSQL pool.

## 9. Rollback Procedure

1. In Render Dashboard, trigger **Rollback** to the previous successful deploy.
2. Because migrations are forward-only and additive, verify `schema_migrations` compatibility before rolling back across major schema changes; restore from a Supabase/PostgreSQL point-in-time snapshot if a destructive rollback is required.

## 10. Security Verification & Test Evidence

- **TypeScript & Build:** `npm --prefix backend run typecheck` and `npm --prefix backend run build` passed (`0` errors).
- **Automated Suite (`npm --prefix backend test`):** `15/15` tests passed in `tests/renderReadiness.test.ts` (using hermetic `pg-mem` + `supertest`), covering legacy default-admin rejection, one-time bootstrap & non-overwrite, admin RBAC, migration idempotency, strict `parseEnv` validation (including ECDSA P-256 keypair and privileged `DB_RLS_ROLE` rejection), Redis fail-closed & log redaction, `/health` & `/health/live`, CORS allowlist, PIN auth + logout revocation, and Razorpay webhook signature rejection.
- **Not Executed Locally:** Live PostgreSQL/Supabase RLS execution, live Redis cluster connection, and live Render deployment were not run from this local workstation (no live production DB/Redis credentials configured locally).
