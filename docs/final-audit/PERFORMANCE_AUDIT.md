# Performance & Scalability Audit

---

## 1. Confirmed Performance Bottlenecks

| ID | Severity | Location | Technical Cause & Scalability Impact |
| :--- | :--- | :--- | :--- |
| **PF-05a** | **High** | `backend/src/services/adminService.ts:36-175` (`getAdminOverview`) | Loads **all** `users` (`role='driver'`), **all** `user_subscriptions`, **all** `payment_transactions`, and **all** `ride_notifications` into Node memory and aggregates in JS loops instead of SQL `COUNT`/`SUM`/`GROUP BY`. |
| **PF-05b** | **High** | `backend/src/services/adminService.ts:309-388` (`listDriversForAdmin`) | When `subscriptionStatus` filter is active (`hasSubFilter === true`), loads **all** matching drivers without `LIMIT`/`OFFSET`, passes all `userIds` into `IN (...)` placeholders (risking PG's 65,535 bind-param limit), and slices in JS. |
| **PF-02b** | **Medium** | `src/store/useAppStore.ts:924-928, 1071-1088, 682-763` | Uncancelled `setTimeout`s for `refreshPermissions()`; `refreshAll()` lacks an in-flight deduplication guard. |
| **NEW-15** | **Medium** | `admin-dashboard/src/pages/DriversPage.tsx:104-114`, `RideActivityPage.tsx:207-217`, `SupportTicketsPage.tsx:27-47` | `searchInput` lacks debounce; `SupportTicketsPage.loadTickets` lacks `loadSeqRef` race protection. |
| **NEW-04** | **Medium** | `backend/src/services/paymentService.ts:147-286` | `createPaymentOrder` lacks `withPaymentLock` on `idempotencyKey`. |
| **PF-04** | **High** | `backend/src/services/paymentService.ts:362-468, 1543-1642` | `verifyAndCapturePayment` and `verifyWebsitePaymentAndIssueCoupon` perform Razorpay network calls outside `withPaymentLock`. |

---

## 2. Verified Healthy / Improved Areas

- **`adminService.ts` (`listPaymentsForAdmin`, `listSubscriptionsForAdmin`, `listRideActivityForAdmin`):** Now execute filtering, `COUNT(*)`, and `LIMIT`/`OFFSET` in SQL.
- **`useAppStore.ts` (`ingestRideNotification`):** No longer calls `refreshAll()` (7 endpoints) per notification; refreshes only `rideActivity`, `analytics`, and `opportunities`.
- **Redis Rate Limiting (`rateLimit.ts`):** `RedisStore` manages TTL expiration via atomic Lua scripts; no unbounded Redis key leaks found.
- **Website `PaymentSuccessPage.tsx`:** Polling is bounded to 4 retries at 3s intervals with `AbortController` and `clearTimeout` cleanup.
- **In-Process Locks Note:** `paymentLocks`, `couponLocks`, and `inProcessLocks` (`authService.ts`) are single-process `Map`s; for horizontal multi-replica scaling on Render, move locks to Redis (`SET NX PX`) or rely on PostgreSQL `FOR UPDATE` + unique constraints.
