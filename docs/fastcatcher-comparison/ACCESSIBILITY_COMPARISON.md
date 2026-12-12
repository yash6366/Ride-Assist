# Accessibility service comparison: FastCatcher vs RideAssist

Date: 2026-12-12. Static analysis of `FastCatcher.apk` (SHA-256 `b4c5ca6f904c7f071fd6873de1c008f8efc38bf030da1ca189e73f80a6cad38d`) against the RideAssist source tree. **Nothing is committed. No runtime or on-device behaviour was observed for either app.**

Evidence labels: **CONFIRMED** = present in the APK's manifest/config/dex at a declaration or string level, or in RideAssist source. **INFERENCE** = reasonably deduced from names/structure but not proven to work. **UNKNOWN** = cannot be determined from static analysis.

## Scope note (what this document does not do)

FastCatcher automates ride acceptance. This document **records that those capabilities exist and classifies them** (accessibility vs Shizuku) as evidence for the comparison. It does **not** document how the tapping, button-matching, success-checking or anti-detection work, and RideAssist does not reproduce any of it. Per the project's standing rule, RideAssist reads screens and keeps acceptance driver-controlled.

## Accessibility service configuration (CONFIRMED, config-level)

| Attribute | FastCatcher (`SpeedService`, `res/xml/speed_accessibility_service_config.xml`) | RideAssist (`RideAssistAccessibilityService`, `ride_assist_accessibility_service.xml` + `onServiceConnected`) |
|---|---|---|
| `accessibilityEventTypes` | `0xffffffff` (all events) | Scoped: window state/content changed, view clicked, notification state changed |
| `accessibilityFlags` | `0x43` (report view IDs, retrieve interactive windows, request enhanced web accessibility) | report view IDs, retrieve interactive windows, include-not-important-views |
| `canRetrieveWindowContent` | `true` | `true` |
| **`canPerformGestures`** | **`true`** | **not declared** (no gesture capability) |
| `notificationTimeout` | `0` | `100` ms |
| `packageNames` | not restricted | not restricted in config; RideAssist gates every event in code to driver-enabled ride apps |

**The decisive difference is `canPerformGestures`.** FastCatcher's service declares the gesture-dispatch capability; RideAssist's does not. RideAssist's service has no code path that performs, dispatches or simulates a gesture, tap or click (verified: no `dispatchGesture`, `performAction(ACTION_CLICK)`, `GestureDescription`, `performGlobalAction`, Shizuku call or `input tap` anywhere in the Kotlin sources).

## Automation references (CONFIRMED present; classified only)

Each listed reference was found in the APK. Classification is by owning class. **Presence of a name does not prove it works** (INFERENCE that they are functional, from their concentration in one service).

| Reference | Found | Owning class | Category |
|---|---|---|---|
| `findAcceptButtons` | yes | `SpeedService` | Accessibility (button identification) |
| `dispatchAccessibilityTap` | yes | `SpeedService` | Accessibility (gesture dispatch) |
| `dispatchFastTap` | yes | `SpeedService` | Accessibility (gesture dispatch) |
| `startTapJobForPkg` | yes | `SpeedService` | Accessibility (tap scheduling) |
| `checkRideSuccess` | yes | `SpeedService` | Accessibility (outcome check) |
| `checkUberSuccess` | yes | `SpeedService` | Accessibility (outcome check) |
| `ACCEPT_TEXTS` / `UBER_ACCEPT_TEXTS` | yes | `SpeedService` | Accessibility (accept-label lists) |
| `ShizukuHelper` | yes (113 refs) | `ShizukuHelper*` | Shizuku (privileged shell path) |
| `input tap` shell literal | yes (2) | — | Shizuku (shell tap command) |

**Classification result:** FastCatcher has **two** acceptance paths — an accessibility gesture path inside `SpeedService`, and a separate Shizuku shell path (`ShizukuHelper` + `input tap`). RideAssist has **neither**. RideAssist's `ACCEPT_BUTTON_REGEX` exists only to *detect* that an Accept button is on screen, so it can label the driver's alert "Accept available"; it never acts on it.

## Capability matrix

| Capability | FastCatcher Evidence | RideAssist Implementation | Gap |
|---|---|---|---|
| Accessibility service | CONFIRMED: `SpeedService`, all events, `canPerformGestures=true` | CONFIRMED: read-only, scoped events, no gestures | Different intent: automation vs read-only detection |
| Package detection | CONFIRMED: not restricted in config; INFERENCE it filters in code | CONFIRMED: every event gated in code to driver-enabled ride apps (alias-aware); empty set = no apps | RideAssist stricter (won't scan chats/maps/banking) |
| Ride-card detection | INFERENCE: via accept-label lists | CONFIRMED: `isLikelyRideRequestScreen` + line sanitisation (drops wallet/incentive figures), fare/distance/pickup parsing | Comparable detection; RideAssist's is read-only |
| Accept-button identification | CONFIRMED: `findAcceptButtons`, `ACCEPT_TEXTS` (used to tap) | CONFIRMED: `ACCEPT_BUTTON_REGEX` (used only to set a driver-visible "Accept available" label) | Same signal, opposite use |
| Notification integration | CONFIRMED: `UberNotificationListenerService` + wake lock | CONFIRMED: `RideNotificationListenerService`, watchdog rebind, foreground service | RideAssist has explicit recovery |
| UI state verification | CONFIRMED: `checkRideSuccess`/`checkUberSuccess` (post-tap outcome) | CONFIRMED: confirmation/error regex detects "ride accepted"/"expired" to update the driver's status, not to retry a tap | RideAssist reports state; does not act on it |
| Duplicate prevention | UNKNOWN (no dedup structure identified statically) | CONFIRMED: stable fingerprint + same platform+fare within 30 s merged across sources to HYBRID; alerted once; screen view enriches accept metadata | RideAssist ahead |
| Background reliability | CONFIRMED: wake lock; no app foreground service found | CONFIRMED: `specialUse` foreground service + overlay + watchdog | RideAssist ahead |
| Shizuku dependency | CONFIRMED: `ShizukuProvider` exported, `ShizukuHelper`, `input tap` | CONFIRMED: none | RideAssist has no privileged path |

## Improvements made this session (detection-only)

1. **`AccessibilityScreenClassifier`** — the inline screen-type decision (standard / custom-rendered / protected-or-empty) is now a pure, unit-tested function. No behaviour change; it makes classification testable.
2. **`AccessibilityCoverageTally`** — per-outcome counters, persisted by `RideAssistConfigStore` and exposed to the app (`accessibilityCoverage` in the permission state). `coverageDegraded()` flags when a ride app's screens become unreadable (e.g. it moves to a fully custom-rendered UI), so the driver knows to rely on notification alerts for it. This is visibility only.
3. **Driver-visible service health** — `onServiceConnected`/`onUnbind` record connected state and timestamp; when screen reading stops while the assistant is active, `postAccessibilityPausedNotice` tells the driver that on-screen detection paused and notification alerts still work. RideAssist cannot force-rebind an accessibility service (the system controls that), so this surfaces the drop rather than hiding it.

**Not done, by rule:** no gesture/tap/click dispatch, no Shizuku, no accept-label tapping, no anti-detection, no automated or simulated acceptance.

## Limitations of this static analysis

- No dex decompilation to working source; method presence is not proof of function.
- No runtime trace, so FastCatcher's tap success rate, timing and anti-detection behaviour are UNKNOWN and not analysed.
- RideAssist's own accessibility detection accuracy against **real** ride-app screens is NOT VERIFIED — see `REAL_DEVICE_TEST_PLAN.md` (section A/B).
