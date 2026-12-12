# Test results (2026-12-12)

All results below come from runs in this session on the development PC. **None are from a phone.**

| Suite | Command | Result |
|---|---|---|
| Android unit tests | `gradlew :app:testDebugUnitTest` | **97/97 pass** (latest run; +7 `AccessibilityComparisonTests`: screen classifier, coverage tally/degraded signal, notification↔screen correlation). Earlier **90/90** (JUnit XML: 0 failures, 0 errors). New in this task: `RideAssistComparisonImprovementTests` (3: earnings/hour formula, ₹/hour filter with "review needed" when times are missing, offer-target store). Earlier this session: `SmartMatchAutoAcceptTests` (22) and 6 FastCatcher parser carry-overs. |
| Android build | `gradlew :app:assembleDebug` | Succeeds. `app-debug.apk` is 39,949,164 bytes (13:29:19). Built **without** the entitlement public key, so it is not usable for driver testing. |
| Backend | `tsc --noEmit`, `npm run build`, `vitest run` | tsc clean, build OK, **85/85 pass**. New in this task: ₹/hour engine rule, hourly preference persistence, late batch delivery (24 h window; live endpoint still rejects stale offers; the flag is ignored on the live endpoint; stale items rejected per item; no re-alert). |
| Mobile JS | `tsc --noEmit`, `jest` | tsc clean, **19/19 pass** (latest run; includes 4 for the on-phone list in `localOfferHistory.test.ts`). New: `offerBuffer.test.ts` (6: retry classification, per-user batches flagged late, offline keeps items, malformed batch dropped, 24 h expiry and 200 cap, concurrent writes). One run printed Jest's "worker failed to exit gracefully" warning. Three full reruns and per-file runs did not reproduce it. Recorded as intermittent. |
| Website | `tsc`, `npm test` (node --test), `npm run build` | **7/7 pass**, build OK (not changed in this task) |
| Admin dashboard | `tsc`, `vitest`, `npm run build` | **16/16 pass**, build OK |
| Migrations on real PostgreSQL | `backend/scripts/verifyRealPostgres.ts` | **NOT RUN.** The local PG password was rejected (Phase 3). Migration 029's CHECK constraints in the `pg-mem:skip` block are untested. |

## Requested Android test categories

| Category | Status |
|---|---|
| Parser / ride detection / filter tests | Unit tested (synthetic fixtures) |
| Accessibility service tests | Not unit testable (framework-bound). Covered by the device plan. NOT VERIFIED. |
| Notification listener tests | Replay harness exists with **0 real samples**. NOT VERIFIED. |
| Background recovery tests | Device plan. NOT VERIFIED. |
| Real Uber / Ola / Rapido notifications and ride cards | **NOT VERIFIED.** No device and no captures. |
