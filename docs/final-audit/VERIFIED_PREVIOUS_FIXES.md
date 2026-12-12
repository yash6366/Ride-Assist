# Independent Verification of Previously Implemented Fixes

Every fix from the prior pass was independently re-audited against the actual source files.

---

## 1. Passed Verification (16)

| Area | File & Line | Verification Evidence |
| :--- | :--- | :--- |
| **Android Local 24h & Blank-Key Bypass Removal** | `android/app/src/main/java/com/rideassist/app/RideAssistConfigStore.kt:643-691`, `android/app/build.gradle:131-135` | `hasValidEntitlement` requires `pinnedPublicKeySpkiBase64.isNotBlank()` and full ECDSA P-256 + HMAC verification; release builds fail if `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY` is blank. |
| **Porter Package ID Standardization** | `AuthorizedPlatformBoundary.kt:119`, `OpportunityDetailScreen.tsx:19`, `config.ts:70`, `AndroidManifest.xml:22` | All layers consistently use `com.theporter.android.driverapp`. |
| **Android `deviceEntitlement` & Overlay Sync** | `src/store/useAppStore.ts:307, 676, 725, 1102-1123` | `refreshAll()` updates `deviceEntitlement`; `syncOverlayStateFromNative` updates Zustand and persists best-effort to `/rides/preferences`. |
| **Android `RideActivityScreen` Error Handling** | `src/screens/rides/RideActivityScreen.tsx:96` | `handleMark` catches errors and renders `actionError` in `InfoBanner`. |
| **Refund Stale Snapshot Fix** | `backend/src/services/paymentService.ts:730-823` | `initiateAdminRefund` re-queries `user_id, subscription_id, refunded_amount_paise, status` with `FOR UPDATE` inside `finalized` and revokes `'ACTIVE'` and `'REDEEMED'` coupons. |
| **Admin Payments `LEFT JOIN users`** | `backend/src/services/adminService.ts:861-864, 936-939` | `listPaymentsForAdmin` and `getPaymentDetailForAdmin` use `LEFT JOIN users` with `customer_phone`/`customer_name` fallbacks. |
| **Admin Ride Activity SQL Filtering** | `backend/src/services/adminService.ts:978-1116` | Filters, `COUNT(*)`, and `LIMIT`/`OFFSET` execute in SQL without the prior `LIMIT 1000` in-memory cap. |
| **Opportunity Decision Post-Commit & Earnings** | `backend/src/services/rideService.ts:1326-1401` | `await withTransaction(...)` completes before `getRideOpportunityDetail` runs; `confirm_accepted` sets `earnings_verified = TRUE`. |
| **Driver Defaults N+1 Reduction** | `backend/src/services/authService.ts:112-132` | `seedDriverDefaults` fetches existing `platform_id`s in a single `SELECT` before inserting missing defaults. |
| **Admin Password Response Alignment** | `backend/src/services/authService.ts:1170`, `admin-dashboard/src/services/adminApi.ts:214-219` | Returns `{ passwordUpdated: true, passwordChanged: true, otherSessionsRevoked: true }`. |
| **Pagination `NaN` Guards (Partial)** | `paymentController.ts:48-50`, `rideController.ts:80-81`, `adminController.ts:17-279`, `couponService.ts:355-358` | `Number.isFinite` + `Math.trunc` applied on these endpoints (see `listRideOpportunities` in Failed/New). |
| **Migrations `026` & `027` Registration** | `backend/src/config/database.ts:142, 171-172` | `026` is in both `EXPECTED_IN_MEMORY_MIGRATIONS` and `EXPECTED_POSTGRES_MIGRATIONS`; `027` is in `EXPECTED_POSTGRES_MIGRATIONS`. |
| **Admin `RideActivityPage` & `CouponsPage` Debounce** | `admin-dashboard/src/pages/CouponsPage.tsx:55-101`, `RideActivityPage.tsx:66-100, 166-174` | 300ms debounce, `loadSeqRef` sequence guards, modal `role="dialog"` / `Escape`, and dynamic auto-accept label. |
| **Admin `AdminLayout`, `apiBaseUrl`, `format`** | `AdminLayout.tsx:65`, `admin-dashboard/src/services/apiBaseUrl.ts:34-38`, `format.ts:68-69` | `backdrop-blur-sm`, `try/catch` around `new URL(raw)`, and `'other'` vehicle label fixed. |
| **Website Checkout Idempotency & Success Polling** | `website/src/pages/CheckoutPage.tsx:21-87`, `PaymentSuccessPage.tsx:25-46` | Per-attempt `idempotencyRef`, `payment.failed` listener, and 4x 3s polling when `couponCode` or `whatsappDelivery` is pending. |
| **Website Legal Pages & Deployment Headers** | `website/src/pages/LegalPage.tsx`, `Footer.tsx`, `render.yaml`, `admin-dashboard/vercel.json`, `website/vercel.json` | `/privacy`, `/terms`, `/faq` wired; `vercel.json` security headers & `/api/v1` rewrites; `render.yaml` declares `sync: false` secrets. |

---

## 2. Failed or Partial Verification (9)

| ID | Status | Issue & Evidence |
| :--- | :--- | :--- |
| **PF-01** | **FAILED (Critical)** | **`RideAssistAccessibilityService` vs. Disclosures & Play Policy:** `AndroidManifest.xml:70-80` and `RideAssistAccessibilityService.kt:198, 288, 365` still declare a system-wide `AccessibilityService` (`packageNames = null`) with `ACTION_CLICK` automation, contradicting `FloatingAssistantScreen.tsx:199-200`, `TermsConditionsScreen.tsx:24-25`, and `AuthorizedPlatformBoundary.kt:6-9`. |
| **PF-02** | **FAILED (High)** | **Offline Startup Auth Bug (`useAppStore.ts:483-495` + `SplashScreen.tsx:28`):** `bootstrap()` sets `isAuthenticated: true` with `user: null` when `refreshAll()` catches a network error, causing `SplashScreen` (`if (isAuthenticated && user)`) to route offline drivers to `Login`. Also uncancelled `setTimeout`s (`L924-928, L1071-1088`) and unguarded `ingestRideNotification` background `Promise.all` (`L1162-1172`). |
| **PF-03** | **FAILED (High)** | **Native <-> RN Bridge Signature & `receivedAt` Mismatches:** `RideAssistNative.ts:63, 270` types `getCurrentRideState()` as `string | null` while `RideAssistModule.kt:448-467` returns a `WritableMap`; `triggerEmergencyStop(reason)` passes 1 arg while `RideAssistModule.kt:430` takes 0; `RideNotificationListenerService.kt:261` emits `receivedAt` as ISO `String` while `RideAssistAccessibilityService.kt:559` emits `Double`. |
| **PF-04** | **FAILED (High)** | **`verifyAndCapturePayment` & `verifyWebsitePaymentAndIssueCoupon` Lock Placement:** `paymentService.ts:362-468` and `1543-1642` still execute `gateway.fetchPayment` and `gateway.capturePayment` *outside* `withPaymentLock`, allowing concurrent `/verify` calls to double-capture. |
| **PF-05** | **FAILED (High)** | **`listDriversForAdmin` (`hasSubFilter`) & `getAdminOverview` Full-Table Scans:** `adminService.ts:36-175` and `309-388` still load entire tables into Node memory when `subscriptionStatus` filter is active or on overview load. |
| **PF-06** | **FAILED (High)** | **Unrestricted `is_guest` Accounts:** `authService.ts:487-577` and `middleware/auth.ts` still allow `is_guest = TRUE` accounts to redeem paid coupons, initiate Razorpay payments, and create vehicles/tickets with no upgrade path. |
| **PF-07** | **FAILED (Medium)** | **`ingestRideNotification` `23505` Race:** `rideService.ts:437-516` checks duplicate with `SELECT` before `INSERT` with no `ON CONFLICT` or `23505` catch, turning concurrent duplicate requests into `409 CONFLICT` errors. |
| **PF-08** | **PARTIAL (Medium)** | **`FareFilterScreen.tsx`, `SettingsScreen.tsx`, `UIKit.tsx`:** Only `amountInput` syncs in `FareFilterScreen.tsx:80-82` (10 other fields stay stale); `SettingsScreen.tsx:45-49` silently ignores invalid API URLs; `UIKit.tsx:48` `edges={['top', 'bottom']}` adds extra bottom padding inside `MainTabNavigator`. |
| **PF-09** | **PARTIAL (Medium)** | **`refreshSession` CSRF & `authAccountRateLimiter` Coverage:** `authController.ts:88` skips `Origin` check when `body.refreshToken` is supplied alongside a cookie (allowing cookie overwrite); `authAccountRateLimiter` is missing on `/change-pin` and `/admin/change-password`. |
