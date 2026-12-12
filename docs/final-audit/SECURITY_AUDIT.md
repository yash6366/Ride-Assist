# RideAssist Security Audit

---

## 1. Controls Verified as Strong

- **JWT & Stateful Sessions (`utils/jwt.ts`, `middleware/auth.ts`, `authService.ts`):**
  - HS256 algorithm explicitly pinned on `jwt.verify`.
  - Distinct `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (>= 32 chars, non-placeholder) enforced in `staging`/`production`.
  - Every authenticated request checks `user_sessions` (`revoked_at IS NULL`, `expires_at > NOW()`) and `users` (`deleted_at IS NULL`, `is_active = TRUE`).
  - Refresh token rotation uses `withKeyLock` + `FOR UPDATE OF s` and revokes **all** user sessions upon token replay (`replaced_by_session_id IS NOT NULL`).
- **Password, PIN, OTP & Coupon Cryptography (`utils/crypto.ts`):**
  - `crypto.scrypt` with 16-byte random salt and `crypto.timingSafeEqual`.
  - Timing-safe dummy `scrypt` check on missing/locked accounts in `loginWithPin` and `adminLogin`.
  - Coupon codes encrypted with AES-256-GCM (`v1:iv:tag:data`) and indexed via HMAC-SHA256.
  - Entitlement leases signed with ECDSA P-256 (`ES256`) and verified on Android against pinned `BuildConfig.ENTITLEMENT_PUBLIC_KEY`.
- **SQL Injection & RLS (`config/database.ts`, `migrations/*`):**
  - All inspected queries use parameterized `$1, $2...` placeholders.
  - `DB_RLS_ROLE` is validated against `rolsuper`/`rolbypassrls` at startup; `DB_ENFORCE_RLS` cannot be disabled in `staging`/`production`.
- **Razorpay Webhook (`webhooks/razorpayWebhook.ts`, `paymentService.ts`):**
  - Raw `Buffer` preserved via `express.json` `verify` hook; HMAC-SHA256 verified with `timingSafeEqualHex`.
- **Secret Hygiene:** `.env`, `backend/.env`, `admin-dashboard/.env`, and `website/.env.local` are untracked and gitignored.

---

## 2. Security Vulnerabilities & Risks

| ID | Severity | Area | File & Line | Summary & Recommended Fix |
| :--- | :--- | :--- | :--- | :--- |
| **PF-01** | **Critical** | Android Accessibility / Policy | `AndroidManifest.xml:70-80`, `RideAssistAccessibilityService.kt:198, 288, 365` | System-wide `AccessibilityService` (`packageNames = null`) with `ACTION_CLICK` contradicts UI/legal disclosures. Remove or strictly gate with full disclosure. |
| **NEW-01** | **High** | PIN Brute Force | `authRoutes.ts:32`, `authService.ts:454-485` | `/auth/change-pin` has no `authRateLimiter` and no `pin_failed_attempts` lockout, allowing 300 guesses/15m per IP against a 4-digit PIN. Add rate limiter + lockout. |
| **PF-06** | **High** | Guest Access Control | `authService.ts:487-577`, `middleware/auth.ts`, `subscriptionRoutes.ts`, `paymentRoutes.ts` | `is_guest = TRUE` users have `role = 'driver'` and can redeem paid coupons or pay via Razorpay onto an unrecoverable device-bound account, plus mint 24h trials per fabricated `deviceId`. Restrict guest endpoints and add phone+PIN upgrade flow. |
| **PF-09** | **Medium** | CSRF / Cookie Overwrite | `authController.ts:83-115` | `Origin` check in `refreshSession` is bypassed if `body.refreshToken` is sent alongside an admin cookie, overwriting the cookie; errors unconditionally clear the cookie. Reject mixed `cookieToken + body.refreshToken` or enforce `Origin`/`X-Requested-With`. |
| **NEW-09** | **Medium** | IPv6 Rate-Limit Bypass | `rateLimit.ts:129-141` | `authAccountRateLimiter` IP fallback does not mask IPv6 `/64` subnets (`ipKeyGenerator`). |
| **NEW-10** | **Medium** | PII Retention & Logging | `authService.ts:1022-1106`, `logger.ts:1-34` | `deleteDriverAccount` leaves `ride_notifications`/`ride_activity` route strings and `phone_hash` intact; `logger.ts` `SENSITIVE_KEYS` misses `pin`, `deviceId`, `couponCode`, `fcmToken`, `customerPhone`, `customerEmail`, and SMS/WhatsApp secrets. |
| **NEW-21** | **Low** | Admin Password Change | `authRoutes.ts:41-47` | `/auth/admin/change-password` lacks `authRateLimiter` and failed-attempt lockout. |
| **NEW-22** | **Low** | Rate-Limit Bucket Collision | `rateLimit.ts:124, 131-133` | Non-digit `phoneNumber` values collapse to `"phone:"` in `authAccountRateLimiter`. |
| **NEW-24** | **Low** | Prod DB SSL | `env.ts:13-16, 294-301` | `DB_SSL` is not enforced `true` when `NODE_ENV=production`. |
