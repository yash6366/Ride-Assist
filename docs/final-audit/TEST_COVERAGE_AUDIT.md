# Test Coverage Audit

---

## 1. Current Test Inventory

| Workspace | Files | Tests | DB / Environment |
| :--- | :--- | :--- | :--- |
| **Backend (`backend/tests/`)** | 4 (`entitlementSignature`, `apiRouteContract`, `renderReadiness`, `auditRegression`) | 59 | `pg-mem` (in-memory) + mocked Razorpay |
| **Admin Dashboard (`admin-dashboard/src/__tests__/`)** | 3 (`apiBaseUrl`, `couponsPage`, `adminDashboard`) | 14 | Vitest + JSDOM + mocked `adminApi` |
| **Android RN (`__tests__/`)** | 2 (`apiClient`, `useAppStore`) | 4 | Jest + mocked `fetch` / `AsyncStorage` |
| **Android Kotlin (`android/app/src/test/`)** | 5 (`RideAssistNativeTests`, `Phase2`, `Phase3`, `Phase4`, `AccessibilityUpgrade`) | N/A (blocked in sandbox) | JUnit / Robolectric |
| **Website (`website/`)** | **0** | **0** | No test runner configured |

---

## 2. Critical Coverage Gaps

1. **Website (`website/`) — Zero Tests (`NEW-03`):**
   - No unit or component tests for `CheckoutPage` (Razorpay order creation, `idempotencyRef` reuse, `payment.failed` reporting), `PaymentSuccessPage` (polling while `couponCode === null` or `whatsappDelivery === 'pending'`), `DownloadPage`, `ContactPage`, or `apiBaseUrl`.
2. **Real PostgreSQL + RLS Verification Missing:**
   - All 59 backend tests run on `pg-mem`, which skips all 11 RLS/trigger migrations (`002`–`027`). Neither `guard_users_privileged_columns()` (`027`), `trg_platform_health_metrics_updated_at` (`027`), nor `uq_payment_tx_website_idempotency` (`026`) is exercised against real PostgreSQL.
3. **Admin Dashboard Untested Paths:**
   - `adminApi.ts` Axios 401 refresh/retry interceptor and `inFlightRefreshPromise` deduplication.
   - `AuthContext.restoreSession()` and forced logout.
   - 8 of 11 pages (`DriversPage`, `DriverDetailPage`, `SubscriptionsPage`, `PaymentsPage`, `PaymentDetailPage`, `RideActivityPage`, `PlatformsPage`, `SupportTicketsPage`, `AdminUsersPage`, `SettingsPage`).
4. **Backend Untested Workflows:**
   - `POST /api/v1/webhooks/razorpay` valid `payment.captured` / `refund.processed` state transitions (only invalid-signature 4xx is tested).
   - Concurrent coupon redemption (`redeemCouponForUser`) and concurrent `/verify` calls.
   - `authAccountRateLimiter` and lockout expiry reset across multiple failed attempts.
5. **Android RN & Native Untested Workflows:**
   - `RideAssistNative` bridge contract tests, `FareFilterScreen` validation, `RedeemCouponScreen` submission, and `SplashScreen` offline routing.
6. **No CI/CD Pipeline (`NEW-17`):** No `.github/workflows` exist to run typechecks, builds, and tests automatically on pull requests.
