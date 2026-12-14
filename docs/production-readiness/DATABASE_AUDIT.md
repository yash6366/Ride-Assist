# RideAssist Database Audit

## 1. Engine, Pooling & RLS
- **Engine**: PostgreSQL (`pg.Pool`, `max: 20`, `idleTimeoutMillis: 30000`, `connectionTimeoutMillis: 10000`, `statement_timeout: 30000`).
- **SSL**: Enforced in production (`DB_SSL=true` required in `backend/src/config/env.ts`).
- **RLS**: `DB_ENFORCE_RLS=true` in staging/production; `applyTransactionRlsContext()` sets `SET LOCAL ROLE` (`rideassist_app`, verified non-superuser/non-bypassrls) and `app.current_user_id` / `app.current_user_role`.
- **In-Memory Fallback Guard**: `USE_IN_MEMORY_DB=true` is explicitly forbidden in `staging` and `production` (`parseEnv()` throws on startup).

## 2. Core Schema & Relationships
- `users`: UUID PK, `phone_number`, `phone_hash`, `email`, `pin_hash` (`scrypt$salt$hash`), `password_hash` (admins), `role`, `is_guest`, `guest_device_hash`, `pin_failed_attempts`, `pin_locked_until`, `deleted_at`.
- `user_sessions`: UUID PK, `user_id` FK → `users(id)`, `refresh_token_hash`, `replaced_by_session_id`, `revoked_at`, `expires_at`.
- `driver_profiles`: `user_id` FK → `users(id)`, `full_name`, `city`, `vehicle_type`, `vehicle_number`, `profile_completed`.
- `driver_vehicles`: `user_id` FK → `users(id)`, `registration_number`, `vehicle_type`, `vehicle_model`, `status`, `is_primary`.
- `subscription_plans` & `user_subscriptions`: `user_id` FK → `users(id)`, `plan_id` FK → `subscription_plans(id)`, `status`, `starts_at`, `expires_at` (with `expires_at > starts_at` check constraint).
- `trial_redemptions`: `phone_hash`, `device_hash`, `network_hash`, `first_user_id` — prevents trial reset via account deletion and caps trials per network/24h.
- `ride_preferences`, `user_platform_preferences`, `ride_notifications`, `ride_activity`, `payment_transactions`, `subscription_coupons`, `support_tickets`, `audit_logs`.

## 3. Migrations & Persistence Verification
- **Migrations**: 30 PostgreSQL migration files (`001`–`030`), serialized with `pg_advisory_lock(74829104)` and wrapped in per-file transactions. `ensureDatabaseReady()` verifies all expected migrations are applied before accepting traffic.
- **Live Persistence Check**: Executed `POST /auth/register` → `POST /auth/login` → `GET /auth/me` → `GET /rides/preferences` → `GET /rides/platforms` → `POST /auth/refresh` → `DELETE /auth/account` against `https://ride-assist-dz9a.onrender.com/api/v1` (all succeeded).
