# Implementation report: FastCatcher comparison

Date: 2026-12-12. **Nothing is committed.** Status labels: Implemented / Unit tested / Real-device verified. **Nothing here is real-device verified.**

## Executive summary

| | |
|---|---|
| **FastCatcher ahead** | It taps Accept automatically. RideAssist won't: it is unauthorized and breaches the platforms' terms. FastCatcher also matches Bharat Taxi and Jugnoo, and has an offline last-50 history list. |
| **RideAssist ahead** | Far richer filters (₹/km, trip min/max, duration, category, route, minimum score, quiet hours, ₹/hour). Transparent scoring with a decision and a reason. Duplicate suppression on device and server. Foreground-service reliability. Server-authoritative subscriptions with signed leases. Verified payments. Admin dashboard and audit logs. Safer build (not debuggable, no backup, no cleartext, no self-installing updates). |
| **Both have** | Notification and screen reading; fare, distance and pickup extraction; min/max fare and max-pickup filters; an overlay; ride history. |
| **Still missing in RideAssist** | Filter profiles/presets, exclusion zones, a native connectivity trigger. Bharat Taxi/Jugnoo were skipped by owner decision. |
| **Implemented now** | (1) one-tap open of the actual offer; (2) earnings per hour + minimum ₹/hour filter (device + server); (3) offline buffering of detected offers with late batch delivery; (4) fix: the screen-reading path now applies all filters |
| **Security differences** | See `SECURITY_AND_PERFORMANCE_AUDIT.md`. FastCatcher: debuggable, allowBackup, cleartext, exported login, unauthenticated email-based subscription lookup, self-updating APK. |
| **Performance** | Not measured for either app. No numbers are claimed. |
| **Testing limits** | No phone, no real ride-app notifications, no real PostgreSQL run |

**Comparison score:** none given. There is no measurable evidence (no device runs, no captures) to support one.

## 1. One-tap open of the actual offer (P1)

**Why:** "Open ride app" launched the ride app's *home* screen, so the driver had to find the offer. This was the legitimate part of FastCatcher's speed advantage.

**What changed:**
- **New `RideOfferLauncher.kt`.** `OfferTargetStore` is a pure, unit-tested store. It holds one live target per ride app, expires it after 2 minutes, and drops it when the offer's notification is removed. `RideOfferLauncher.openOffer` sends the ride app's **own** notification `contentIntent`, which is exactly what tapping that notification does. On Android 14+ it opts in to the background-activity start required for a driver-initiated send. If the target was cancelled or expired, it falls back to the app's launcher screen.
- **Wired into:**
  - the overlay's "Open ride app to accept" and "Open Ride App" buttons;
  - the alert notification, whose tap target is now the offer itself;
  - the accessibility service's manual-confirm path;
  - JS `RideAssistNative.openRideApp`.
- **Not done:** no tap, click or accept is ever performed. The driver taps Accept in the ride app. Targets live in memory only and are never persisted or sent anywhere.

**Unit tested:** expiry, per-app isolation, per-offer removal.
**Not verified:** whether each ride app's `contentIntent` opens its offer screen. That depends on the app; it is in the device plan.

## 2. Earnings per hour (P2)

- **Formula:** ₹/hour = fare × 60 ÷ (minutes to pickup + trip minutes). It is computed **only when both times are shown**: a missing pickup ETA would overstate it.
- **Android:**
  - `RideAssistOpportunityEngine.estimateEarningsPerHourInr`;
  - `SmartFilterConfig.minEarningsPerHourInr` (when a time is missing the offer is marked "review needed"; when the rate is below the minimum it is rejected with a reason);
  - `pickupEtaMin` and `estimatedEarningsPerHourInr` are added to the event.
- **Backend:**
  - the same formula in `utils/opportunityEngine.ts`, using the device-extracted `pickupEtaMin` (validated 0–240);
  - migration 029 adds `ride_preferences.min_earnings_per_hour_inr`, `ride_opportunities.pickup_eta_min` and `estimated_earnings_per_hour_inr`. Migration 029 is not deployed anywhere, so it was amended rather than adding a new 030.
- **Mobile:** a "MIN ₹ PER HOUR" field on Fare Filter, with validation, store and native sync.

## 3. Offline buffering of detected offers (P1)

**Why:** an offer detected without network was dropped (`.catch(() => undefined)`), so it disappeared from history and analytics.

**What changed:**
- **New `src/services/offerBuffer.ts`:**
  - per-user AsyncStorage buffer (max 200 entries, 24 h);
  - only retryable failures are buffered: network, 401, 408, 429, 5xx;
  - serialised writes;
  - batches of 25 via the **existing** `/rides/notifications/batch` endpoint, flagged `deliveredLate`;
  - a batch the server rejects as malformed is dropped, so it can't block the rest.
- **Flush triggers:** the app returning to the foreground, and every successful live ingest.
- **Backend:**
  - the batch accepts `deliveredLate` items up to 24 h old (the live endpoint keeps the 10-minute rule and ignores the flag);
  - late items are stored for history but return `shouldAlertDriver=false`;
  - one bad item no longer fails the whole batch.
  - No client used the batch endpoint before this change, so its new per-item error handling breaks no caller.

## 4. Fix: the screen-reading path missed filters

The accessibility path built its own filter config and didn't apply min trip distance or preferred categories (added earlier this session). Both detection paths now use `RideAssistConfigStore.buildSmartFilterConfig`, the single source, which also includes ₹/hour.

## 5. On-phone last-50 offers list

- **New `src/services/localOfferHistory.ts`:** keeps the newest 50 detected offers per user, on the device only (AsyncStorage, never uploaded). Repeats of the same offer are ignored.
- **Where:** each native detection event is recorded in `AppNavigator`. Ride Activity has a new tab, "On This Phone (N)", that works offline.
- **What it shows:** fare, platform, time, the Smart Match decision and reason, category, pickup and trip km, ₹/km, ~₹/hr, and pickup → drop. Only values the offer showed are displayed; nothing is filled in.
- **Labelling:** entries are labelled as detected offers, not accepted or completed rides.
- **Tests:** unit tested (`__tests__/localOfferHistory.test.ts`, 4 tests).

**Requested but not added:**
- **Automatic Accept tapping:** declined. It breaches the ride platforms' terms and the project's own driver-control rule.
- **Bharat Taxi and Jugnoo:** skipped by owner decision (no exact driver-app package names available).

## Not implemented (see `IMPLEMENTATION_ROADMAP.md`)

- Filter profiles/presets and exclusion zones (P2)
- Bharat Taxi/Jugnoo (P3; needs real captures)
- On-phone history view (P3)
- `NetworkCallback` flush trigger (P3)
- Automated acceptance: **will not implement** without platform authorization
