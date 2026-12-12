# RideAssist: Floating Assistant, Smart Match and Smart Auto-Accept report

Date: 2026-12-12. Scope: the "Floating Hover Button & Smart Auto-Accept" request. Nothing is committed.

## Status key

| Label | Meaning |
|---|---|
| **Implemented** | The code exists and compiles. |
| **Unit tested** | Covered by automated tests that passed in this session. These tests use synthetic offers and mock adapters only. |
| **Sandbox verified** | Tested end-to-end against a platform's authorized sandbox. **The count is zero**: no platform provides one to RideAssist. |
| **Real-device verified** | Tested on a physical phone with real ride-app notifications. **Nothing is real-device verified**: no phone was connected (`adb devices` was empty in Phase 3). |
| **Unsupported** | Deliberately not provided. |

## Summary

- **Smart Match** sorts every detected offer into one of five decisions: MATCHED, NOT_MATCHED, INSUFFICIENT_DATA, EXPIRED or PLATFORM_UNSUPPORTED. Each decision comes with a reason.
  - The floating assistant shows the latest result.
  - The backend stores it, and the admin dashboard reports on it.
- **Smart Auto-Accept** is wired as an *authorized-integration-only* path.
  - **No platform has an official acceptance API, SDK or written authorization for RideAssist**, so every platform resolves to `UNSUPPORTED_FOR_AUTO_ACCEPT`.
  - The driver still gets Smart Match alerts and a one-tap "Open ride app to accept".
- **Nothing in RideAssist taps, clicks or performs gestures in another app.** I searched for `performAction`, `dispatchGesture`, `ACTION_CLICK` and shell input: none exist.
- The accessibility service is read-only. Its config sets `canRetrieveWindowContent`, and it does not request gesture capability.

## 1. Architecture audit (what already existed and was reused)

| Need | Existing piece reused | Change made |
|---|---|---|
| Floating button | `RideAssistForegroundService` overlay. It already had: drag with touch slop, edge snap, position saved in `RideAssistConfigStore.saveOverlayPosition`, expand/collapse, `onConfigurationChanged` → `clampWindowInsideScreen`, emergency stop and Turn ON/OFF. | Added a Smart Match / Auto-Accept status line, a Pause/Resume button, and the latest fare on the collapsed bubble. Renamed the misleading accept buttons. |
| Pause | `RideAssistConfigStore.snoozeAlerts / clearSnooze / isAlertsSnoozed`, which the listener already respects. | Wired it to the overlay button. |
| Automation switch | `RideAssistConfigStore.isAutoAcceptAuthorized`. Emergency stop already clears it. | It is now synced from the backend `autoAcceptEnabled` preference. |
| Settings | `SmartFilterConfig`. Min/max fare, ₹/km, max trip distance and max pickup distance already existed (Phase 2). Supported platforms are the existing per-platform enable toggles. | Added `minTripDistanceKm` and `preferredRideCategories`. |
| Detection | `RideAssistFareParser` and `RideAssistOpportunityEngine`. | Added `extractRideCategory` and `extractOfferExpirySeconds`. Both return null when the text does not state a value. |
| Authorization boundary | `AuthorizedPlatformBoundary` (`AuthorizedPlatformDispatchAdapter`, `DispatchIntegrationMode`). Every platform was already `supportsAuthorizedAcceptance=false`. | Added an evidence-gated adapter registry, `confirmAcceptance()` read-back, `autoAcceptSupport()`, and Swiggy/Zomato as "assessed, not supported". |
| Acceptance state machine | `RideAcceptanceEngine` (`OFFICIAL_PARTNER_API` strategy). | The official path now goes through the new `AutoAcceptCoordinator`. Corrected the stale "ACTION_CLICK" KDoc. |
| Backend tables | `ride_preferences`, `ride_opportunities`, `supported_platforms`, `opportunity_decision_events`. | Migration 029 adds columns only. **No new tables or APIs.** |
| Backend APIs | `PATCH /rides/preferences`, `POST /rides/notifications`, `GET /admin/diagnostics`, `GET /admin/platforms`. | Extended the request/response fields. |

## 2. Android implementation

**New file: `SmartMatch.kt`**

- **`SmartMatchDecider`** maps the engine's evaluation to the five decisions.
  - EXPIRED is used only when the notification states a countdown ("Accept in 12 sec") and that time has passed.
  - Missing or uncertain values give INSUFFICIENT_DATA ("review in the ride app"). Values are never guessed.
- **`AutoAcceptCoordinator`** runs these gates in order: emergency stop → automation enabled → not expired → MATCHED only → entitlement → authorized adapter present → platform offer ID present → deadline.
  - It allows only one attempt per offer.
  - It enforces a timeout bounded by the offer deadline.
  - Success requires both an accepted response and a separate `confirmAcceptance` read-back. A request that was only sent is reported as NOT_VERIFIED or TIMED_OUT, never as success.
- **`SmartMatchState`** holds the latest result in memory for the overlay. It is never persisted.

**`AuthorizedPlatformBoundary.registerAuthorizedAdapter`** refuses any adapter unless all of these hold:
- the mode is not `NOTIFICATION_COMPANION_ONLY`;
- the adapter claims authorized acceptance;
- `AuthorizationEvidence` has a document reference and a date, and `sandboxVerified=true`.

The production registry is **empty**.

**Other changes:**
- **Listener:** computes the decision and the auto-accept outcome. Alerts only on MATCHED. Sends `matchDecision`, `decisionReason`, `autoAcceptStatus`, `rideCategory`, `pickupDistanceKm` and `offerExpiresInSec` to JS and then to the backend.
- **Config store:** `min_trip_distance_km` and `preferred_ride_categories` prefs, synced through `RideAssistModule.syncAssistantConfig`. `getPermissionState` exposes `autoAcceptAuthorizedPlatforms` (empty) and the last decision.

## 3. Floating assistant UI

| Requirement | Status |
|---|---|
| Persistent, draggable, compact bubble | Implemented (pre-existing). Not real-device verified. |
| Expand / collapse | Implemented (pre-existing). |
| Monitoring status | Implemented: bubble shows ACTIVE fare / PAUSED / OFF / STOPPED, with badge. |
| Smart Auto-Accept status | Implemented. Line 1 of the panel: "Auto-accept: OFF…" or "ON, but no platform offers an authorized integration — accept manually". |
| Latest fare and decision | Implemented. The bubble shows the last fare. Line 2 shows `Last: ₹240 Uber — MATCHED: …`. |
| Immediate pause | Implemented: "Pause alerts (N min)" / "Resume alerts". It also cancels pending alerts. |
| Immediate stop | Implemented (pre-existing): EMERGENCY STOP and Turn OFF. |
| Position restore, rotation, screen sizes | Implemented (pre-existing): saved X/Y, clamp on configuration change. Not real-device verified. |
| Never used to bypass restrictions | The accept buttons now read "Open ride app to accept" / "Open ride app — tap 'Accept' yourself". They only launch the ride app. |

## 4. Smart Match

| Rule | Behaviour when value missing | Status |
|---|---|---|
| Min / max fare | No fare → INSUFFICIENT_DATA | Unit tested |
| Min ₹/km | No distance → INSUFFICIENT_DATA | Unit tested |
| Max pickup distance | No pickup distance → INSUFFICIENT_DATA | Unit tested |
| Min trip distance (new) | No distance → INSUFFICIENT_DATA | Unit tested |
| Preferred categories (new) | Category not shown → INSUFFICIENT_DATA | Unit tested |
| Expiry | Only when stated in the text | Unit tested |
| Unknown or disabled platform | PLATFORM_UNSUPPORTED | Unit tested |
| Low confidence or score below minimum | INSUFFICIENT_DATA (driver review) | Unit tested |
| Duplicates | Existing `RideDetectionEngine` dedupe plus the coordinator's one-attempt-per-offer guard | Unit tested |

**Your example config** (₹150 minimum, 5 km pickup, ₹12/km) is covered by four tests: matched, fare too low, pickup too far, ₹/km too low.

**Caveats:**
- Category and expiry wording is synthetic. No real captures exist yet (see Phase 3), so these extractors are **not verified against live notifications**.
- **OCR:** none was added. Detection uses notification text and read-only accessibility text. Screenshots are not taken.

## 5. Backend and database changes

**Migration `029_smart_match_and_authorized_acceptance.sql`** (additive; listed in both migration lists):
- `ride_preferences`: `min_trip_distance_km`, `preferred_ride_categories` (JSONB), `auto_accept_enabled`.
- `ride_opportunities`: `match_decision`, `decision_reason`, `ride_category`, `pickup_distance_km`, `offer_expires_at`, `auto_accept_status`, `auto_accept_recorded_at`, plus an index on `(match_decision, detected_at)`.
- `supported_platforms`: `auto_accept_support` (`UNSUPPORTED_FOR_AUTO_ACCEPT` | `AUTHORIZED`, default unsupported) and `auto_accept_assessed_at`.
- The enum CHECK constraints on `ride_opportunities` run on real PostgreSQL only. They sit in a `pg-mem:skip` block because pg-mem cannot add them. zod validates the same enums at the API.

**API:**
- `PATCH /rides/preferences` accepts `minTripDistanceKm`, `preferredRideCategories` (enum list) and `autoAcceptEnabled`. All three need an active subscription.
- `POST /rides/notifications` accepts the Smart Match fields (enum-validated). The server's own evaluator (`utils/opportunityEngine.ts`) applies min trip distance, max pickup distance and preferred categories to decide `is_eligible`.
- **Integrity rule:** a client-reported status that claims a platform was contacted is stored as `UNSUPPORTED_FOR_AUTO_ACCEPT` unless that platform is `AUTHORIZED` in the database. Those statuses are ACCEPTED_VERIFIED, REJECTED_BY_PLATFORM, NOT_VERIFIED, TIMED_OUT and DUPLICATE_ATTEMPT. A modified app therefore cannot inflate verified-acceptance numbers.

**Admin:**
- `GET /admin/diagnostics` now includes `smartMatch`:
  - decision counts;
  - matching accuracy: device decision vs. the outcome the driver recorded, and `null` until drivers record outcomes;
  - verified acceptances and authorized attempts;
  - offers on unsupported platforms.
- `GET /admin/platforms` shows `autoAcceptSupport`.
- In the admin dashboard, the Ride Activity page shows a Smart Match panel and the Platforms page shows an Auto-Accept row.

**Not verified:** migration 029 on a real PostgreSQL. The Phase 3 blocker still applies: the local PG password was rejected. Run `backend/scripts/verifyRealPostgres.ts` once credentials are available.

## 6. Platform integration status

| Platform | Notification detection | Official acceptance API / written authorization | Auto-accept |
|---|---|---|---|
| Uber Driver | Yes (synthetic fixtures only) | None known to RideAssist | **UNSUPPORTED_FOR_AUTO_ACCEPT** |
| Ola Driver | Yes (synthetic) | None | **UNSUPPORTED_FOR_AUTO_ACCEPT** |
| Rapido Captain | Yes (synthetic) | None | **UNSUPPORTED_FOR_AUTO_ACCEPT** |
| Namma Yatri, inDrive, Porter | Yes (synthetic) | None | **UNSUPPORTED_FOR_AUTO_ACCEPT** |
| Swiggy, Zomato (delivery partner) | **No.** These are food orders, not ride offers, and there is no parser. | None | **UNSUPPORTED_FOR_AUTO_ACCEPT** |

**Adding a real integration:**
1. Obtain the platform's partner API or written authorization.
2. Implement `AuthorizedPlatformDispatchAdapter`, including `confirmAcceptance`.
3. Pass sandbox tests against the platform's environment.
4. Register the adapter with `AuthorizationEvidence(sandboxVerified=true)`.
5. Set `supported_platforms.auto_accept_support='AUTHORIZED'` for that slug.

## 7. Permissions

| Permission | Why | If revoked |
|---|---|---|
| Notification access (NotificationListenerService) | Reads ride-offer notifications | No detection. The existing watchdog posts an "assistant paused" notice and the listener requests a rebind. |
| Display over other apps (`SYSTEM_ALERT_WINDOW`) | Floating assistant | The overlay is not shown. Alerts still arrive as notifications. |
| Accessibility service (optional, read-only) | Reads the on-screen offer when the ride app is open | Notification-only detection. **It is never used to tap or click.** |
| `POST_NOTIFICATIONS` (Android 13+) | Ride alerts, paused notices | Alerts are not delivered. The app reports the delivery status. |
| `FOREGROUND_SERVICE` / `SPECIAL_USE` | Keeps the assistant running | — |
| `RECEIVE_BOOT_COMPLETED` | Restart after reboot (entitlement is checked first) | Must reopen the app after a reboot. |
| Location (optional) | Route filter "use current location" | Type locations manually. |
| Microphone (optional) | Voice confirmation | Use touch. |
| Battery optimisation exemption (guidance only, not a permission) | Prevents OEM task killers (Xiaomi, Oppo, Vivo, Samsung) | Detection may stop in the background. See the Phase 2 manual test plan. |

RideAssist does not use Shizuku, root, ADB input or gesture dispatch.

## 8. Test results (this session, 2026-12-12)

| Suite | Result |
|---|---|
| Android unit tests | **87/87 pass** (was 65). Includes 22 new in `SmartMatchAutoAcceptTests`; the JUnit XML for that class has 22 tests. |
| Android `assembleDebug` | Succeeds. `app-debug.apk` is 40,021,814 bytes, built 13:13:25. Still built **without** the entitlement public key, so it is not usable for a driver field test (Phase 3 blocker 1). |
| Backend (vitest, pg-mem) | `tsc` clean, **82/82 pass** (was 72). 10 new tests in `tests/smartMatch.test.ts`, including the server-evaluator rules and ingest eligibility. |
| Mobile JS | `tsc` clean, **9/9 pass**. No new JS tests; the settings screen is not unit tested. |
| Admin dashboard | `tsc` clean, **16/16 pass**, build OK. |
| Website | Not touched; not re-run. Last result was 7/7 (Phase 3). |

**Coverage against your requested test list:**

| Requested test | Coverage |
|---|---|
| Fare matching; min/max fare; pickup distance; ₹/km; missing fare; uncertainty (low confidence); expired offers; unsupported platforms | Unit tested |
| Duplicates | Unit tested: the coordinator guard, plus existing detection-dedupe tests. |
| Authorized adapter and acceptance verification | Unit tested with **mock adapters only**. These are not platform integrations. |
| OCR uncertainty | N/A (no OCR) |
| Floating button lifecycle, permission revocation, background operation | **Not unit tested.** They depend on the Android framework (WindowManager, services). They are in the device checklist below and are NOT VERIFIED. |

## 9. Physical-device checklist (all NOT VERIFIED)

Use a phone with an entitlement-key build. Run each step on Samsung, Xiaomi, Oppo and Vivo if available.

1. Grant notification access and overlay. Start the assistant. Confirm the bubble appears, drags, snaps to an edge, and returns to the same spot after the app is killed and reopened.
2. Rotate the phone with the bubble near the bottom-right edge. Confirm it stays fully on screen. Repeat with the system font size and display size at their largest settings.
3. Expand the panel. Confirm both lines show: "Auto-accept: OFF…" and "Last: no offers yet".
4. Enable Smart Auto-Accept in Fare Filter. Confirm the panel says "ON, but no platform offers an authorized integration — accept manually".
5. Receive a real ride offer that meets your rules. Confirm:
   - an alert, with the bubble showing the fare and MATCHED;
   - "Open ride app to accept" opens the ride app **without tapping anything**;
   - the backend row has `match_decision='MATCHED'` and `auto_accept_status='UNSUPPORTED_FOR_AUTO_ACCEPT'`.
6. Receive an offer below the minimum fare. Confirm there is no alert and the panel shows NOT_MATCHED with a reason.
7. Set a preferred category. Receive an offer whose notification shows no ride type. Confirm the panel shows "INSUFFICIENT DATA… cannot verify your preferred categories".
8. Tap "Pause alerts". Confirm offers produce no alert until "Resume alerts" or the timer ends.
9. Tap EMERGENCY STOP. Confirm alerts stop and Smart Auto-Accept is switched off.
10. Revoke notification access in Settings. Confirm the "assistant paused" notice appears and the app's permission screen shows the revocation.
11. Leave the phone locked with the screen off for 30 minutes with the battery optimisation exemption granted, and again without it. Record whether offers are still detected.
12. Reboot. Confirm the assistant restarts only with a valid entitlement.
13. With `capture-ride-notifications.ps1` running, record real offers. Add them as replay fixtures to verify category and expiry extraction.

## 10. Limitations

- **No automatic acceptance is possible today.** No ride platform provides RideAssist an authorized acceptance API, so this feature resolves to UNSUPPORTED on every platform. I did not and will not implement acceptance through accessibility clicks, gestures, Shizuku or simulated taps. Those breach platform terms and the Phase 2 rule.
- **Category and expiry extraction** use synthetic wording. Without real captures, some real notifications will yield "category not shown" or no expiry. This errs toward driver review, not wrong matches.
- **Matching accuracy** is only meaningful once drivers record outcomes. Until then it reports `null`.
- **The backend evaluator now applies the same rules** (min trip, max pickup, preferred categories; max pickup had been stored but never applied server-side). The server never receives raw notification text, so for pickup distance and category it uses the device-extracted values, which the API validates by enum and range. Missing values give INCOMPLETE_DATA, never a guess.
- **Not done:** real-PostgreSQL migration run, device tests, real notification captures, and the entitlement-key APK. These are the same blockers as Phase 3.
