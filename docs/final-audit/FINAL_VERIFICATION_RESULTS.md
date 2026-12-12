# Final Verification Results

All build, typecheck, lint, and test commands below were executed against the unmodified current repository during this audit.

---

## 1. Executed Checks

| Workspace | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| **Backend (`backend/`)** | `npm run typecheck && npm run build && npm test` | **PASSED** | `tsc --noEmit` (0 errors); `tsc -p tsconfig.json` (0 errors); Vitest: **4 test files, 59 passed** (`entitlementSignature.test.ts` 21, `apiRouteContract.test.ts`, `renderReadiness.test.ts` 15, `auditRegression.test.ts`). *Note: ran on `pg-mem` with mocked Razorpay.* |
| **Admin Dashboard (`admin-dashboard/`)** | `npm run typecheck && npm run build && npm test` | **PASSED** | `tsc --noEmit` (0 errors); `vite build` succeeded; Vitest: **3 test files, 14 passed** (`apiBaseUrl.test.ts` 6, `couponsPage.test.tsx` 2, `adminDashboard.test.tsx` 6). |
| **Public Website (`website/`)** | `npm run build && npm run lint` | **PASSED** | `tsc -b && vite build` succeeded; `oxlint` passed (0 warnings, 0 errors across 28 files). **0 automated tests exist.** |
| **Android RN (root)** | `npm run typecheck && npm test` | **PASSED** | `tsc --noEmit` (0 errors); Jest: **2 test suites, 4 passed** (`apiClient.test.ts` 2, `useAppStore.test.ts` 2). |

---

## 2. Checks Blocked by Environment Limitations

| Workspace | Command | Status | Exact Reason |
| :--- | :--- | :--- | :--- |
| **Android Native (`android/`)** | `.\gradlew.bat testDebugUnitTest` / `assembleDebug` | **BLOCKED** | Sandbox blocks write/lock access to `C:\Users\Yashwanth M\.gradle\wrapper\dists\gradle-8.10.2-all\...\gradle-8.10.2-all.zip.lck (Access is denied)`. |
| **Backend + Real PostgreSQL** | `DB_ENFORCE_RLS=true` integration tests & `npm run migrate` | **NOT EXECUTED** | No live PostgreSQL/Supabase instance or `DATABASE_URL` configured in the sandbox; backend tests run against `pg-mem`, which skips RLS/trigger migrations (`002`–`027`). |
