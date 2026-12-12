# Gap analysis

## Executive summary

**Where FastCatcher is ahead**
1. **Speed from offer to Accept.** It taps Accept automatically. RideAssist won't do this: it breaks the ride platforms' terms, and your own rules forbid it. The legitimate part of this gap is now closed. RideAssist opens the ride app's own offer notification, so the driver lands on the offer and taps Accept once.
2. **Two extra platforms** matched by package name: Bharat Taxi and Jugnoo.
3. **Offline local history**, limited to the last 50 rides. RideAssist's history is on the server. The *data loss* side of this is fixed this session: offers are buffered while offline. An on-phone history screen is still missing.

**Where RideAssist is ahead**
- **Filters:** ₹/km, trip distance (min and max), duration, ride category, route, minimum score, quiet hours, earnings per hour.
- **Ranking:** a transparent score plus a Smart Match decision with a stated reason.
- **Duplicate suppression:** on the device and again on the server.
- **Background reliability:** a foreground service with a watchdog and listener rebind.
- **Subscriptions and payments:** server-authoritative, with a signed entitlement lease and verified Razorpay payments.
- **Admin:** dashboard and audit logs.
- **Build security:** not debuggable, no backup, no cleartext traffic, no self-installing updates.

**Both apps have**
- notification and screen reading;
- fare, distance and pickup extraction;
- min/max fare and max-pickup filters;
- an overlay;
- a ride history (local in FastCatcher, server-side in RideAssist).

## Gaps and decisions

| Gap | Decision | Status |
|---|---|---|
| Tap-free fast path to the offer | Open the ride app's own notification `contentIntent` from the overlay and the alert. Fall back to the launcher. | Implemented this session |
| Earnings per hour | Fare ÷ (pickup ETA + trip time). Only computed when both times are shown. Optional minimum filter. Missing times → "insufficient data". | Implemented this session |
| Offline offer loss | Persisted JS buffer (AsyncStorage, max 200, 24 h), flushed via the existing batch endpoint | Implemented this session |
| Filter profiles / presets | Saved named profiles in `ride_preferences` | Roadmap P2 |
| Exclusion zones | Area names matched against pickup/drop text | Roadmap P2 |
| Bharat Taxi / Jugnoo | Needs verified package names and real notification captures | Roadmap P3 |
| Local history view | Read from the buffer plus a cached last-N | Roadmap P3 |
| Automated acceptance | Not implemented. Only authorized partner integrations (architecture in place; none available). | Will not do without authorization |

## Phase 5: Automation assessment (FastCatcher's approach)

| Question | Assessment |
|---|---|
| 1. Functionality | Detects an offer, then taps the ride app's Accept control through accessibility gestures or a Shizuku shell. |
| 2. Technical requirements | An accessibility service with gesture capability, or Shizuku/ADB shell access. Per-app, per-version knowledge of screen layouts. |
| 3. Android compatibility | Fragile. Layouts change with every ride-app release. OEM accessibility restrictions apply. Android 13+ restricts accessibility for sideloaded apps. Shizuku needs wireless debugging or root. |
| 4. Consent | Driver consent is not enough. The ride **platform** has not consented. |
| 5. Platform policy | Uber, Ola and Rapido driver terms prohibit automated interaction and unauthorized third-party tools. FastCatcher's "anti-detection shield" shows its authors knew this. Risk to the driver: account suspension or permanent deactivation. |
| 6. Failure scenarios | Taps the wrong control after a layout change. Accepts a ride the driver cannot do (wrong place, unsafe). Double-accepts. Is detected and banned. |
| 7. Safety | Accepting while driving without looking. Committing to unsafe pickups. |
| 8. Test plan | Not applicable. Testing would itself breach the platforms' terms. |

**Conclusion.** RideAssist stays driver-controlled. Automatic acceptance exists only behind `AuthorizedPlatformBoundary`, which needs written authorization and sandbox evidence. There is currently none.
