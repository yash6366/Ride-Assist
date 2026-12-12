# PostgreSQL & RLS Verification Report

**Date:** 2026-12-12  
**Status:** **BLOCKED BY ENVIRONMENT** (Real PostgreSQL server / `DATABASE_URL` / `psql` unavailable in sandbox)

---

## 1. Environment Check Results

- `Test-Path env:DATABASE_URL` -> `False`
- `psql` CLI -> Not installed / not available in sandbox
- **Impact:** Live PostgreSQL execution of `backend/migrations/` (`001` through `026_audit_hardening_indexes.sql` / `027`) and live `DB_ENFORCE_RLS=true` enforcement tests could not be run in this environment.

---

## 2. Verified on Hermetic `pg-mem` (In-Process PostgreSQL Emulation)

All 4 backend Vitest suites (`62` tests) run migrations sequentially against `pg-mem`, including `026_audit_hardening_indexes.sql`.

### Migration & SQL Changes Made During Remediation
1. **`backend/migrations/026_audit_hardening_indexes.sql`:**
   - Removed redundant `idx_user_subscriptions_user_created` (which overlapped existing `idx_user_subscriptions_user_status_created` / user subscription lookup indexes).
2. **`backend/src/config/database.ts`:**
   - Added `statement_timeout: 30000` on the PostgreSQL `Pool` configuration to prevent runaway queries (`NEW-08`).
   - Added `.catch(() => undefined)` on `ROLLBACK` in `withTransaction` so original errors are never masked by rollback failures (`NEW-08`).
3. **`backend/src/config/env.ts`:**
   - Enforced `DB_SSL=true` in `production` (`NEW-24`).
4. **`backend/src/services/adminService.ts`:**
   - Replaced full-table scans in `getAdminOverview` with SQL `COUNT`, `SUM`, `GROUP BY`, and bounded date windows (`PF-05`).
   - Moved `listDriversForAdmin` `subscriptionStatus` filter into SQL `EXISTS` using `us.created_at = (SELECT MAX(us2.created_at) FROM user_subscriptions us2 WHERE us2.user_id = us.user_id)` (`PF-05`).
5. **`backend/src/services/rideService.ts`:**
   - Added PostgreSQL `23505` unique-constraint race handling in `ingestRideNotification` (`PF-07`).
   - Ensured `getRidePreferences` runs before `UPDATE` in `snoozeDriverAlerts` (`NEW-06`).

---

## 3. Required Manual Verification Against Real PostgreSQL

Before deploying to production, run the following against a real PostgreSQL instance (with `DB_ENFORCE_RLS=true`):

```powershell
cd backend
$env:DATABASE_URL="postgresql://<user>:<pass>@<host>:5432/<db>?sslmode=require"
$env:DB_SSL="true"
$env:DB_ENFORCE_RLS="true"
npm run migrate
npm test
```

Verify specifically:
- All migrations `001`–`027` apply idempotently without errors.
- `DB_ENFORCE_RLS=true` blocks cross-driver reads/writes on `users`, `driver_profiles`, `user_subscriptions`, `payment_transactions`, `ride_notifications`, `ride_opportunities`, and `ride_activity`.
- Privileged columns (`role`, `is_active`, `is_guest`, `pin_hash`) cannot be modified by driver-scoped RLS sessions.
