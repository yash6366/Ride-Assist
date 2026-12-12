# Real-device test plan (all NOT VERIFIED)

**Prerequisites**
- An APK built with `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY`.
- The backend deployed with migrations 028 and 029 applied.
- A driver account on each ride app.
- `tools/notification-capture/capture-ride-notifications.ps1` running over USB debugging.

**Device matrix.** Fill in one row per phone:

| Device | Android | ROM | Uber | Ola | Rapido | Namma Yatri | Result |
|---|---|---|---|---|---|---|---|
| Samsung (One UI) | 13–16 | | | | | | NOT VERIFIED |
| Xiaomi / Redmi (HyperOS/MIUI) | 12–15 | | | | | | NOT VERIFIED |
| Oppo / Realme (ColorOS) | 11–15 | | | | | | NOT VERIFIED |
| Vivo (Funtouch/OriginOS) | 11–15 | | | | | | NOT VERIFIED |
| Any device | 8–9 (minSdk 24 check) | | | | | | NOT VERIFIED |

## A. Detection accuracy (per platform)
1. Capture at least 20 real offer notifications per platform. Commit them as replay fixtures and run `RideAssistRealNotificationReplayTest`. Record fare, pickup km and trip km accuracy.
2. For each capture, also record:
   - whether a ride type was found;
   - whether an expiry countdown was found;
   - whether both times (pickup ETA and trip minutes) were found, which is what earnings per hour needs.
3. Capture post-acceptance notifications (go to pickup, OTP, trip started). They must **not** alert.

## B. One-tap open offer (new)
1. With a live offer notification showing, tap the RideAssist alert. **Expected:** the ride app opens **on the offer** and RideAssist taps nothing. Record per app: offer screen / home screen / nothing.
2. Tap the overlay's "Open ride app to accept" for the same offer. Same expectation.
3. Let the offer expire or be taken, then tap again. **Expected:** the ride app's home screen opens and nothing crashes.
4. Repeat on Android 14+ with the screen locked: unlock, then tap.

## C. Filters
1. Set min ₹/hour to 400. Receive an offer showing both times. Confirm the panel shows a match or the "below your min ₹/hour" reason. Receive an offer without a pickup ETA: it should show "review needed".
2. Repeat for min/max fare, max pickup, min trip and preferred ride types.

## D. Offline buffering (new)
1. Turn on airplane mode while still logged in. Receive 3 offers (a local alert still shows).
2. Turn the network back on and bring RideAssist to the front. **Expected:** the 3 offers appear in ride history within a minute, and no alert repeats.
3. Leave an offer buffered for more than 24 h. **Expected:** it is discarded and never sent.

## E. Background reliability
1. Screen off for 30 minutes, with the battery exemption and without it. Count offers detected vs received.
2. Swipe RideAssist from recents. Confirm the foreground notification remains and detection continues.
3. Reboot. Confirm the assistant restarts only with a valid entitlement.
4. Revoke notification access. Confirm the "assistant paused" notice appears.
5. Rotate the phone, and set display size to largest. Confirm the overlay stays on screen and never covers the ride app's Accept button.

## F. Performance (measure; do not estimate)
- `adb shell dumpsys batterystats --reset`, then one hour online, then `adb shell dumpsys batterystats com.rideassist.app`
- `adb shell dumpsys meminfo com.rideassist.app` at 0, 30 and 60 minutes
- Notification-to-alert latency: `notification_delivery_logs.processing_latency_ms` (admin → Ride Activity)
