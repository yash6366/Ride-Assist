# Frontend–Backend Integration & Cross-Flow Audit

---

## 1. Cross-Application API Contract Summary

- **Android App (`src/services/api.ts`) <-> Backend:** All `/api/v1/auth/*`, `/subscriptions/*`, `/payments/*`, `/rides/*`, `/vehicles/*`, and `/support/*` paths, HTTP methods, and envelopes match backend routes. **Exceptions:** `RideAssistAccessibilityService` emits `receivedAt` as `Double` instead of ISO `String`; `RideAssistNative.ts` has signature mismatches on `getCurrentRideState` and `triggerEmergencyStop`.
- **Admin Dashboard (`admin-dashboard/src/services/adminApi.ts`) <-> Backend:** All `/api/v1/auth/*` and `/api/v1/admin/*` routes, `HttpOnly` refresh cookie flow, RBAC guards, and response types match. `changePassword` response now includes both `passwordUpdated` and `passwordChanged`.
- **Public Website (`website/src/services/*.ts`) <-> Backend:** All `/api/v1/website/payments/*`, `/website/release`, and `/website/support-requests` routes match. **Gap:** Website has no `login`/`register` UI (intentional: purchases are unauthenticated and issue a 6-digit coupon redeemed in-app).

---

## 2. Independent 12-Workflow Traceability Matrix

| # | Workflow | Status | Findings / Gaps |
| :--- | :--- | :--- | :--- |
| **1** | Driver Registration → Login → Dashboard | **PASS** | `registerWithPin` / `loginWithPin` → `DriverProfileSetup` → `MainTabs` works end-to-end. |
| **2** | Driver Login → Subscription Purchase → Verification → Entitlement | **PASS (Web Coupon)** / **PARTIAL (In-App)** | In-app Razorpay `/payments/create-order` & `/verify` exist on backend, while UI directs drivers to the Website + 6-digit coupon (`RedeemCouponScreen`). `verifyAndCapturePayment` has pre-lock capture race (PF-04). |
| **3** | Website Checkout → Razorpay → Verification → Activation | **PASS (with PF-04)** | `CheckoutPage` persists `idempotencyRef`; `/website/payments/verify` issues 6-digit coupon; `RedeemCouponScreen` activates subscription + ES256 lease. |
| **4** | Payment Failure → Retry → Successful Payment | **PASS** | `CheckoutPage` handles `payment.failed` and modal `ondismiss`; `idempotencyRef` replays/creates clean orders. |
| **5** | Admin Login → Payment Management → Refund | **PASS** | Unredeemed website payments now appear via `LEFT JOIN`; `initiateAdminRefund` re-queries `FOR UPDATE` and revokes redeemed coupons. |
| **6** | Ride Notification → Opportunity Detection → User Action | **PARTIAL** | `RideNotificationListenerService` + `ingestRideNotification` + `applyOpportunityDecision` work. `RideAssistAccessibilityService` `receivedAt` type mismatch & Play policy conflict (PF-01, PF-03). |
| **7** | Ride Acceptance → Ride Activity → Earnings Calculation | **PASS** | `applyOpportunityDecision('confirm_accepted')` now sets `earnings_verified = TRUE`; `getDriverAnalytics` summarizes `daily`/`weekly`/`monthly` strictly from verified completions. |
| **8** | Coupon Creation → Purchase → Redemption → Refund | **PASS (Admin)** / **PARTIAL (Webhook)** | Admin refund revokes `'ACTIVE'` and `'REDEEMED'` coupons; webhook `refund.processed` still only revokes `'ACTIVE'` (NEW-19). |
| **9** | Guest Registration → Restrictions → Account Upgrade | **FAIL** | `is_guest = TRUE` accounts are not restricted from paid/account endpoints and have **no** upgrade-to-phone+PIN endpoint (PF-06). |
| **10** | Network Failure → App Recovery → Session Preservation | **FAIL** | `bootstrap()` preserves tokens on `NETWORK_ERROR` but leaves `user: null` with `isAuthenticated: true`, causing `SplashScreen` to route to `Login` (PF-02). |
| **11** | Subscription Expiration → Entitlement Revocation | **PASS** | `RideAssistConfigStore.evaluateEntitlementSnapshot` enforces `expiresAtMs`, `remainingSeconds`, `maxOfflineGraceSeconds`, and `bootCount`. |
| **12** | Admin Changes → Backend AuthZ → DB Update → Frontend Refresh | **PARTIAL** | Works across all pages; `SubscriptionsPage` silently coerces `'trial'` to `'active'` on edit (NEW-16), and `SupportTicketsPage` lacks `loadSeqRef` (NEW-15). |
