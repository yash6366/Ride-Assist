# RideAssist codebase audit (for the FastCatcher comparison)

Date: 2026-12-12. This audit builds on four earlier audits from this session, which read the code itself rather than the READMEs:

| Report | Covers |
|---|---|
| `docs/final-verification/FINAL_AUDIT.md` | Phase 1: full repository |
| `PHASE_2_REPORT.md` | Detection, filters, security |
| `PHASE_3_REPORT.md` | Build, database, release readiness |
| `SMART_ASSIST_REPORT.md` | Floating assistant, Smart Match |

This file records only the end-to-end traces that matter for the comparison, plus the issues found today.

## 1. Components

| Area | Implementation |
|---|---|
| Mobile app | React Native 0.76 (Hermes, old architecture), zustand store (`src/store/useAppStore.ts`), API client (`src/services/api.ts`), native bridge (`src/android/RideAssistNative.ts`) |
| Native Android | `RideNotificationListenerService`, `RideAssistAccessibilityService` (read-only; `canRetrieveWindowContent`; no gestures), `RideAssistForegroundService` (`specialUse` foreground service + overlay), `RideAssistFareParser` (per-platform parsers and vocabularies), `RideAssistOpportunityEngine` (filters and scoring), `SmartMatch.kt` (decisions, authorized-only acceptance), `RideDetectionEngine` (dedupe, request state), `RideAssistConfigStore` (prefs, signed entitlement lease), `AuthorizedPlatformBoundary` |
| Backend | Express + PostgreSQL. 29 migrations. zod validation. Rate limiting. ES256 entitlement signing. Razorpay. Render. |
| Admin | Vite/React dashboard (drivers, subscriptions, payments, coupons, ride activity and diagnostics, platforms, support, admin users, audit logs) |
| Website | Vite/React marketing + Razorpay checkout → activation code |

## 2. End-to-end traces

| Feature | Trace | State |
|---|---|---|
| Ride detection (notification) | `onNotificationPosted` → package/entitlement/emergency gates → `RideAssistOpportunityEngine.evaluateOpportunity` (parser → `TripMetrics` → rules → score) → `RideDetectionEngine.processCandidate` (dedupe) → `SmartMatchDecider` → event bus → JS `AppNavigator` → `POST /rides/notifications` → `rideService.ingestRideNotification` (re-evaluates, dedupe_key, transaction) → `ride_notifications`, `ride_activity`, `ride_opportunities`, `opportunity_decision_events` | Implemented. Unit tested on synthetic fixtures only. |
| Ride detection (screen) | Accessibility event → `sanitizeScreenLines` / `isLikelyRideRequestScreen` → same engine → overlay alert | Implemented, read-only. Not device verified. |
| Filters | `FareFilterScreen` → store `saveFareFilter` → `PATCH /rides/preferences` (subscription gate) → `ride_preferences` → `syncAssistantConfig` → `RideAssistConfigStore` → engine | Implemented: min/max fare, comparison, ₹/km, max trip km, max pickup km, min trip km, max duration, categories, route, min score, quiet hours, platforms |
| Subscription | Website checkout → Razorpay verify → activation code → `redeem-coupon` → `user_subscriptions` → signed lease → native `hasValidEntitlement` | Implemented. Server-authoritative. |
| History & analytics | `GET /rides/activity`, `/rides/analytics`, `/rides/opportunities[...]`, decisions via `POST /opportunities/:id/decision` | Implemented. Server-side only. |
| Admin | `/admin/*`, role-checked (`super_admin` for admin users, audit logs, coupon reveal) | Implemented |

## 3. Issues found in this audit

| # | Issue | Evidence | Priority |
|---|---|---|---|
| A1 | **Detected offers are lost when the phone is offline.** The JS listener calls `ingestRideNotification(...).catch(() => undefined)`. A network failure drops the offer from history and analytics. The backend already has a batch endpoint (`/rides/notifications/batch`, max 25) that nothing uses. | `src/navigation/AppNavigator.tsx` | **P1** |
| A2 | **"Open ride app" opens the app's home screen, not the offer.** Both the overlay button and the alert notification use `getLaunchIntentForPackage`. The ride app's own notification carries a `contentIntent` that opens the offer directly, and it isn't used. This is the main legitimate speed gap against FastCatcher. | `RideAssistForegroundService`, `RideAssistAlertNotifier.postEligibleRideAlert` | **P1** |
| A3 | **No earnings-per-hour estimate or filter.** `TripMetrics.pickupEtaMin` and the trip duration are extracted but never combined. | `RideAssistFareParser.TripMetrics`, engine | P2 |
| A4 | No driver filter profiles/presets (only minimum-fare presets) | `FareFilterScreen` | P2 |
| A5 | No exclusion zones (only a from/to route preference) | `ride_preferences` | P2 |
| A6 | No local, offline-viewable history on the phone (history is server-only) | — | P3 (A1 covers the data loss) |
| A7 | Bharat Taxi and Jugnoo are not supported (FastCatcher matches them) | Capability registry | P3. Needs real package names and captures. |
| A8 | Mobile npm audit: 8 high / 19 moderate via React Navigation 6 | Phase 3 | P1, carried over |
| A9 | Real-PG migration run, device tests, real notification captures, entitlement-key APK | Phase 3 | P0 for release, carried over |

**Not issues** (checked again today):
- The manifest has `allowBackup=false`, `usesCleartextTraffic=false` and a network security config.
- No click or gesture code exists anywhere.
- Quiet hours already serve as "preferred operating hours", in the opposite sense: no alerts outside your hours.
