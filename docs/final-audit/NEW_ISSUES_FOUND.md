# Newly Discovered Issues

Every issue below was newly identified during this independent audit and verified directly in source files.

---

### High Severity

#### NEW-01: No Rate Limiting or Lockout on `/api/v1/auth/change-pin`
- **Affected Application:** Backend
- **File & Symbol:** `backend/src/routes/authRoutes.ts:32`, `backend/src/services/authService.ts:454-485` (`changeDriverPin`)
- **Technical Explanation:** `POST /api/v1/auth/change-pin` only uses `globalRateLimiter` (300 req / 15 min per IP) and does not increment `pin_failed_attempts` or enforce `pin_locked_until` on wrong `currentPin`.
- **Steps to Reproduce:** Authenticate as a driver and send repeated `POST /api/v1/auth/change-pin` requests with `{ currentPin: "0000".."9999", newPin: "1234" }`.
- **Expected vs. Actual Behavior:** Expected: Account lockout after 5 wrong `currentPin` attempts + strict `authRateLimiter`. Actual: 300 attempts per 15 min per IP with zero account lockout.
- **Impact:** Brute-force recovery of a 4-digit PIN (10,000 combinations) from a stolen or unlocked session.
- **Recommended Fix:** Mount `authRateLimiter` + `authAccountRateLimiter` on `/change-pin` and increment `pin_failed_attempts` / `pin_locked_until` on invalid `currentPin`.
- **Status:** Confirmed.

#### NEW-02: Production SEO & Domain Placeholders (`rideassist.example`) in Website
- **Affected Application:** Public Website
- **File & Symbol:** `website/index.html:11-12`, `website/public/robots.txt:3`, `website/public/sitemap.xml:3-6`
- **Technical Explanation:** Canonical URL, `robots.txt` Sitemap directive, and `sitemap.xml` `<loc>` URLs all point to `https://rideassist.example/...` and omit `/faq`, `/privacy`, `/terms`.
- **Expected vs. Actual Behavior:** Expected: Canonical & sitemap point to `https://rideassist-theta.vercel.app` (or configured custom domain). Actual: Points to `rideassist.example`.
- **Impact:** Search engines de-index or mis-canonicalize the production marketing site.
- **Recommended Fix:** Replace `rideassist.example` with the production origin and add `/faq`, `/privacy`, `/terms` to `sitemap.xml`.
- **Status:** Confirmed.

#### NEW-03: Zero Automated Tests for Public Website
- **Affected Application:** Public Website
- **File & Symbol:** `website/package.json:6-11`, `website/src/`
- **Technical Explanation:** No test runner or test files exist in `website/`. Critical payment checkout (`CheckoutPage`), order polling (`PaymentSuccessPage`), and support submission (`ContactPage`) are untested.
- **Impact:** Regressions in checkout or coupon display can ship undetected.
- **Recommended Fix:** Add Vitest + React Testing Library tests for `CheckoutPage`, `PaymentSuccessPage`, `DownloadPage`, `ContactPage`, and `apiBaseUrl`.
- **Status:** Confirmed.

---

### Medium Severity

#### NEW-04: `createPaymentOrder` Lacks `withPaymentLock` on `idempotencyKey`
- **Affected Application:** Backend
- **File & Symbol:** `backend/src/services/paymentService.ts:147-286` (`createPaymentOrder`)
- **Technical Explanation:** Unlike `createWebsitePaymentOrder`, `createPaymentOrder` checks `pt.idempotency_key` without `withPaymentLock`, allowing concurrent in-app order requests with the same key to create duplicate Razorpay orders.
- **Recommended Fix:** Wrap `createPaymentOrder` in `withPaymentLock(\`app_idem:${userId}:${input.idempotencyKey}\`, ...)` when `idempotencyKey` is provided.
- **Status:** Confirmed.

#### NEW-05: Fractional `page` / `limit` in `listRideOpportunities` Causes 500 SQL Error
- **Affected Application:** Backend
- **File & Symbol:** `backend/src/controllers/rideController.ts:129-130`, `backend/src/services/rideService.ts:924-925`
- **Technical Explanation:** Passes `Number(req.query.page)` / `Number(req.query.limit)` without `Math.trunc(...)`. `?limit=10.5` passes a float to PostgreSQL `LIMIT $n`, throwing a 500 error.
- **Recommended Fix:** Use `Math.trunc` with `Number.isFinite` in `rideController.ts` and `rideService.ts`.
- **Status:** Confirmed.

#### NEW-06: `snoozeDriverAlerts` Silently No-Ops If `ride_preferences` Row Missing
- **Affected Application:** Backend
- **File & Symbol:** `backend/src/services/rideService.ts:1449-1467` (`snoozeDriverAlerts`)
- **Technical Explanation:** Executes `UPDATE ride_preferences` before `getRidePreferences(userId)` (which creates the row on-demand), so a first-time user calling `/rides/alerts/snooze` gets `alertSnoozedUntil: null`.
- **Recommended Fix:** Call `await getRidePreferences(userId)` before the `UPDATE`.
- **Status:** Confirmed.

#### NEW-07: Graceful Shutdown Does Not Await `server.close()`
- **Affected Application:** Backend
- **File & Symbol:** `backend/src/index.ts:31-43` (`shutdown`)
- **Technical Explanation:** `server.close(...)` is callback-based and not awaited, so `closeRateLimitStore()` and `closeDatabasePool()` run immediately while in-flight requests are still executing.
- **Recommended Fix:** Await `new Promise((resolve) => server.close(resolve))` with a re-entrancy guard before closing Redis/Postgres pools.
- **Status:** Confirmed.

#### NEW-08: `withTransaction` `ROLLBACK` Error Masks Original Exception
- **Affected Application:** Backend
- **File & Symbol:** `backend/src/config/database.ts:92-95` (`withTransaction`)
- **Technical Explanation:** `await client.query('ROLLBACK')` has no `.catch(() => undefined)`, so a dropped connection masks the original error.
- **Recommended Fix:** `await client.query('ROLLBACK').catch(() => undefined);`
- **Status:** Confirmed.

#### NEW-09: `authAccountRateLimiter` IPv6 Fallback Lacks `/64` Subnet Masking
- **Affected Application:** Backend
- **File & Symbol:** `backend/src/middleware/rateLimit.ts:129-141`
- **Technical Explanation:** Fallback `ip:${req.ip ?? 'unknown'}` does not mask IPv6 `/64` prefixes.
- **Recommended Fix:** Use `ipKeyGenerator` from `express-rate-limit` for the IP fallback.
- **Status:** Confirmed.

#### NEW-10: Incomplete PII Scrubbing in `deleteDriverAccount` & `logger.ts`
- **Affected Application:** Backend
- **File & Symbol:** `backend/src/services/authService.ts:1022-1106`, `backend/src/utils/logger.ts:1-34`
- **Technical Explanation:** `deleteDriverAccount` leaves `ride_notifications` (`pickup_info`, `drop_info`, `raw_title`), `ride_activity` (`pickup_info`, `drop_info`), and `users.phone_hash` intact. `logger.ts` `SENSITIVE_KEYS` omits `pin`, `deviceId`, `couponCode`, `fcmToken`, `customerPhone`, `customerEmail`, and provider secrets.
- **Recommended Fix:** Scrub `ride_notifications` / `ride_activity` route strings on account deletion and expand `SENSITIVE_KEYS` in `logger.ts`.
- **Status:** Confirmed.

#### NEW-11: `MainTabNavigator.tsx` Missing Bottom Safe-Area Inset
- **Affected Application:** Android App (React Native)
- **File & Symbol:** `src/navigation/MainTabNavigator.tsx:25-27`
- **Technical Explanation:** Hardcodes `tabBarStyle: { height: 68, paddingBottom: 10 }` without `useSafeAreaInsets().bottom`, risking overlap with Android 15/16 gesture/3-button navigation bars.
- **Recommended Fix:** Add `insets.bottom` from `useSafeAreaInsets()` to `height` and `paddingBottom`.
- **Status:** Confirmed.

#### NEW-12: `RideAssistBootReceiver` Subscribes to `LOCKED_BOOT_COMPLETED` Without `directBootAware`
- **Affected Application:** Android App (Kotlin)
- **File & Symbol:** `android/app/src/main/AndroidManifest.xml:88`, `android/app/src/main/java/com/rideassist/app/RideAssistBootReceiver.kt:13-24`, `RideAssistConfigStore.kt:110`
- **Technical Explanation:** Subscribes to `LOCKED_BOOT_COMPLETED` while using credential-encrypted `SharedPreferences` without `directBootAware="true"`.
- **Recommended Fix:** Remove `LOCKED_BOOT_COMPLETED` (rely on `BOOT_COMPLETED`) or migrate config prefs to device-encrypted storage for boot check.
- **Status:** Confirmed.

#### NEW-13: `RideAssistantScreen.tsx` Swallows Non-Subscription Errors
- **Affected Application:** Android App (React Native)
- **File & Symbol:** `src/screens/rides/RideAssistantScreen.tsx:43-54` (`handleToggle`, `handleTestNotification`)
- **Technical Explanation:** `handleToggle` ignores `res.error` unless it equals `'SUBSCRIPTION_REQUIRED'`, and `handleTestNotification` silently returns on invalid fare.
- **Recommended Fix:** Display `res.error` and invalid-fare feedback in an `InfoBanner`.
- **Status:** Confirmed.

#### NEW-14: Deep Links Unconfigured
- **Affected Application:** Android App (RN + Manifest)
- **File & Symbol:** `app.json`, `android/app/src/main/AndroidManifest.xml`, `src/navigation/AppNavigator.tsx:155`
- **Technical Explanation:** No URL scheme (`rideassist://`) or `NavigationContainer` `linking` config exists (e.g., to jump from website payment success directly to `RedeemCoupon`).
- **Recommended Fix:** Configure `rideassist://` intent filter and `linking` config if website-to-app deep linking is desired.
- **Status:** Confirmed.

#### NEW-15: Un-debounced Search Inputs (`DriversPage`, `RideActivityPage`) & `SupportTicketsPage` Race
- **Affected Application:** Admin Dashboard
- **File & Symbol:** `admin-dashboard/src/pages/DriversPage.tsx:104-114`, `RideActivityPage.tsx:207-217`, `SupportTicketsPage.tsx:27-47`
- **Technical Explanation:** `DriversPage` and `RideActivityPage` `searchInput` require pressing Enter (no debounce, no submit button); `SupportTicketsPage.loadTickets` lacks `loadSeqRef` race protection.
- **Recommended Fix:** Add 300ms debounce to `searchInput` and `loadSeqRef` to `SupportTicketsPage`.
- **Status:** Confirmed.

#### NEW-16: Silent Trial-to-Active Coercion in `SubscriptionsPage` & Clipboard Fallback in `CouponsPage`
- **Affected Application:** Admin Dashboard
- **File & Symbol:** `admin-dashboard/src/pages/SubscriptionsPage.tsx:62-68, 222-233`, `CouponsPage.tsx:118-123`
- **Technical Explanation:** Opening Manage modal on a `trial` subscription defaults `nextStatus` to `'active'`, converting trial to active if saved. `CouponsPage.handleCopyCoupon` shows success toast even when `navigator.clipboard.writeText` is unavailable.
- **Recommended Fix:** Support preserving `'trial'` or warn explicitly; show error toast if clipboard API is unavailable.
- **Status:** Confirmed.

#### NEW-17: Vercel Preview Proxies to Production Backend & Missing CI/CD Workflows
- **Affected Application:** Deployment
- **File & Symbol:** `admin-dashboard/vercel.json:14-17`, `website/vercel.json:14-17`, `.github/` (missing)
- **Technical Explanation:** Preview deployments rewrite `/api/v1/*` to production Render backend; no `.github/workflows` exist to gate PRs.
- **Recommended Fix:** Add GitHub Actions CI for all 4 workspaces and isolate staging/preview backend URLs.
- **Status:** Confirmed.

---

### Low Severity

| ID | App | File & Line | Summary |
| :--- | :--- | :--- | :--- |
| **NEW-18** | Backend | `rideService.ts:1469-1508` | `recordNotificationDelivery` does not verify `opportunityId` ownership/existence before insert (unhandled FK 500 on non-existent UUID). |
| **NEW-19** | Backend | `paymentService.ts:1177-1183` | Webhook `refund.processed` only revokes coupons `WHERE coupon_status = 'ACTIVE'`, unlike `initiateAdminRefund` which revokes `IN ('ACTIVE', 'REDEEMED')`. |
| **NEW-20** | Backend | `couponDeliveryService.ts:96, 112, 184-185` | `recordAttempt` slices recipient to 32 chars while `hasPriorAttempt` queries unsliced string. |
| **NEW-21** | Backend | `authRoutes.ts:41-47` | `/api/v1/auth/admin/change-password` lacks `authRateLimiter` and failed-attempt lockout. |
| **NEW-22** | Backend | `rateLimit.ts:124, 131-133` | Non-digit `phoneNumber` values collide on `"phone:"` bucket in `authAccountRateLimiter`. |
| **NEW-23** | Backend | `authService.ts:106-107` vs `010_phase1_porter_and_defaults.sql:22-23` | `seedDriverDefaults` inserts `minimum_fare_inr = 200`, overriding migration `010`'s DB default of `300`. |
| **NEW-24** | Backend | `env.ts:13-16, 32-33`, `database.ts:40-46` | `DB_SSL` not enforced `true` in `production`; `JWT_*_TTL` not validated at boot; `pg` `Pool` lacks `statement_timeout`. |
| **NEW-25** | Android / Web | `HomeDashboardScreen.tsx:413`, `ProfileScreen.tsx:69-71`, `RideAssistSpeechAndHapticManager.kt:118`, `CouponsPage.tsx:488-494`, `website/src/App.css:99` | Silent `openRideApp` `false` returns; `ProfileScreen` swallowed secondary errors; unclosed TTS singleton; missing `aria-label="Close"` on Coupon Detail modal; low contrast `.step-card > span` (`#9fc1ff` on light tint). |
