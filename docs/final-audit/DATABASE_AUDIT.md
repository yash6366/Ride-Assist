# RideAssist Database & Migrations Audit

---

## 1. Schema, Constraints & Cascading Summary (`001`–`027`)

- **Migrations Inspected:** All 28 SQL files (`001_initial_schema.sql` through `027_rls_audit_hardening.sql`, including `025_admin_test_coupons_inmemory_compat.sql`).
- **Referential Integrity:** Financial/audit tables (`trial_redemptions`, `user_subscriptions`, `payment_transactions`, `payment_refunds`, `admin_audit_logs`, `subscription_coupons`) use `ON DELETE RESTRICT` on `users(id)` to preserve financial records alongside soft deletion (`users.deleted_at`).
- **RLS Architecture:** All user-owned tables enforce `rideassist_current_user_id()`, `rideassist_is_admin()`, or `rideassist_is_system_auth()` policies. `DB_RLS_ROLE` is verified at startup not to have `SUPERUSER` or `BYPASSRLS`.

---

## 2. Verification of Migrations `026` and `027`

| Migration | Registration (`database.ts`) | Safety & Idempotency | Findings |
| :--- | :--- | :--- | :--- |
| **`026_audit_hardening_indexes.sql`** | Registered in both `EXPECTED_IN_MEMORY_MIGRATIONS` (`L142`) and `EXPECTED_POSTGRES_MIGRATIONS` (`L171`). | Uses `CREATE UNIQUE INDEX IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS`. | 1. `uq_payment_tx_website_idempotency` will fail if legacy production rows already contain duplicate non-null `idempotency_key`s with `source = 'website'`.<br>2. `idx_user_subscriptions_user_created` duplicates `idx_user_subscriptions_user` from `001_initial_schema.sql:233`.<br>3. Indexes are built inside the migration transaction without `CONCURRENTLY` (`SHARE` lock during build). |
| **`027_rls_audit_hardening.sql`** | Registered in `EXPECTED_POSTGRES_MIGRATIONS` (`L172`); intentionally excluded from `pg-mem`. | Uses `CREATE OR REPLACE FUNCTION` and `DROP TRIGGER IF EXISTS` + `CREATE TRIGGER`. Safe on existing data. | Protects `pin_hash`, `pin_failed_attempts`, `pin_locked_until`, `is_guest`, `guest_device_hash`, `is_phone_verified`, and `deleted_at` in `guard_users_privileged_columns()`, and adds `trg_platform_health_metrics_updated_at`. All `authService.ts` `UPDATE users` paths run as `{ role: 'system_auth' }`. |

---

## 3. Additional Database Findings

1. **`pg-mem` vs. PostgreSQL Parity Gaps (`backend/src/config/database.ts:113-121, 196-201`):**
   - `adaptSchemaSqlForPgMem` strips `uq_users_active_email` (`LOWER(email)`) and all PL/pgSQL triggers.
   - `025_admin_test_coupons_inmemory_compat.sql` drops the 3 `UNIQUE` constraints on `subscription_coupons` payment columns in `pg-mem`.
   - `pg-mem` skips all 11 RLS/trigger migrations (`002, 006, 008, 009, 012, 014, 016, 020, 022, 024, 027`).
   - **Result:** Passing tests on `pg-mem` do **not** prove PostgreSQL RLS policies, triggers, or `uq_users_active_email` / `subscription_coupons` uniqueness in production.
2. **`withTransaction` `ROLLBACK` Exception Masking (`database.ts:92-95`):** `await client.query('ROLLBACK')` lacks `.catch(() => undefined)`.
3. **Legacy Seed Discrepancy (`016_phase4_rls_and_retention.sql:123` vs `010_phase1_porter_and_defaults.sql:12`):** `016` seeds `platform_health_metrics` for `porter` with `["com.porter.driver"]` while `010` uses `com.theporter.android.driverapp`.
4. **Connection Pool (`database.ts:40-46`):** `max: 15`, `idleTimeoutMillis: 30000`, `connectionTimeoutMillis: 5000`, but no `statement_timeout` is configured.
5. **No Down/Rollback Scripts:** Migrations rely on per-file `BEGIN ... COMMIT` atomicity (`database.ts:231-242`) during forward migration.
