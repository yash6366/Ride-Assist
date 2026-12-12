# Accessibility comparison — final report

Date: 2026-12-12. Companion to `ACCESSIBILITY_COMPARISON.md`. **Nothing committed. No on-device runtime observed.**

## 1. Verified FastCatcher evidence
- `SpeedService` accessibility service with **`canPerformGestures=true`**, all event types, `canRetrieveWindowContent=true` (CONFIRMED, config-level).
- Two acceptance paths: an accessibility gesture path (`findAcceptButtons`, `dispatchAccessibilityTap`, `dispatchFastTap`, `startTapJobForPkg`, `checkRideSuccess`/`checkUberSuccess`, `ACCEPT_TEXTS`) inside `SpeedService`, and a Shizuku shell path (`ShizukuHelper`, `input tap`, exported `ShizukuProvider`). Presence is CONFIRMED; that they function is INFERENCE.
- `UberNotificationListenerService` with a wake lock; no app-level foreground service found.

## 2. RideAssist's existing implementation
- Read-only accessibility service: scoped events, **no gesture capability**, every event gated in code to driver-enabled ride apps.
- Ride-card detection via `isLikelyRideRequestScreen` + line sanitisation + fare/distance/pickup parsing.
- Cross-source dedup: stable fingerprint, same platform+fare within 30 s merged to HYBRID, alerted once, screen view enriches the "Accept available" label.
- Foreground service + watchdog rebind for the notification listener.

## 3. Technical differences
See the capability matrix in `ACCESSIBILITY_COMPARISON.md`. The decisive one: FastCatcher taps (accessibility gestures and/or Shizuku); RideAssist does not and declares no capability to. RideAssist is stricter on package scoping, has explicit duplicate prevention and background recovery, and has no privileged path.

## 4. Improvements implemented this session (detection-only)
- `AccessibilityScreenClassifier` — pure, unit-tested screen-type classification (no behaviour change).
- `AccessibilityCoverageTally` — per-outcome counters persisted by `RideAssistConfigStore`, exposed as `accessibilityCoverage` in the app's permission state, with a `coverageDegraded()` signal for ride apps whose screens become unreadable.
- Driver-visible service health — connected state + timestamp recorded; `postAccessibilityPausedNotice` tells the driver when on-screen reading stops (notification alerts continue).

## 5. Remaining gaps
- RideAssist cannot force-rebind an accessibility service (system-controlled); it surfaces the drop instead.
- Per-platform screen parsing is validated only on synthetic fixtures (no real captures).
- Automated acceptance is intentionally absent and will stay so without an officially authorized platform integration.

## 6. Tests and results
- Android unit tests: **97/97 pass** (`gradlew :app:testDebugUnitTest`, JUnit XML: 0 failures, 0 errors). New this turn: `AccessibilityComparisonTests` (7) — screen classifier (3), coverage tally incl. degraded signal (2), notification↔screen correlation alerting once and merging to HYBRID, and a different fare treated as a distinct offer (2).
- Backend, mobile JS, website, admin: unchanged this turn (only Kotlin and docs changed). Their last green runs stand (backend 85/85, mobile 19/19, website 7/7, admin 16/16).

## 7. Limitations of static APK analysis
Method/string presence is not proof of function. No dex-to-source decompilation, no runtime trace. FastCatcher's tap timing, success rate and anti-detection behaviour are UNKNOWN and were not analysed.

## 8. Real-device verification requirements
Covered in `REAL_DEVICE_TEST_PLAN.md`, section A (detection accuracy per platform) and section B (one-tap open offer). `adb devices` showed **no device attached** at the time of writing, so all on-device checks remain NOT VERIFIED.
