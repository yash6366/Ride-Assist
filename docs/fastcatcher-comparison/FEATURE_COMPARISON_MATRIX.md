# Feature comparison matrix: FastCatcher 3.1.0 vs RideAssist

FastCatcher evidence comes from `FASTCATCHER_APK_EVIDENCE.md`; it is static only. RideAssist status reflects the code after this session's changes. "NOT VERIFIED" means there is no real-device evidence; **none of either app's detection has been verified on a real device in this project.**

| Feature | FastCatcher evidence | RideAssist implementation | Gap | Recommended improvement | Priority |
|---|---|---|---|---|---|
| Floating assistant | One window, added by the accessibility automation service | IMPLEMENTED: overlay in a foreground service with drag, edge snap, saved position, rotation clamp, expand/collapse, status, pause, emergency stop | None. RideAssist is richer. | Countdown on bubble (roadmap) | P3 |
| Accessibility monitoring | IMPLEMENTED (reads and taps) | IMPLEMENTED, read-only | Intentional: no taps | — | — |
| Notification detection | IMPLEMENTED | IMPLEMENTED: per-platform parsers, sanitisation, confidence | — | Real captures | P0 (verification) |
| Uber integration | Package match + generic rules | Parser + vocabulary; synthetic fixtures | NOT VERIFIED on both sides | Capture real notifications | P0 |
| Ola integration | Package match | Parser; synthetic | NOT VERIFIED | Same | P0 |
| Rapido integration | Package match | Parser; synthetic | NOT VERIFIED | Same | P0 |
| Namma Yatri integration | Package match | Capability entry + generic parser | NOT VERIFIED | Same | P1 |
| Bharat Taxi / Jugnoo | Substring match only (`bharattaxi`, `bharattaxidriver`, `jugnoo`); no exact package names in the APK | NOT APPLICABLE: **skipped by owner decision** (2026-12-12). RideAssist matches exact packages, and none are known for these apps. | Accepted gap | Revisit only with exact package names and real captures | — |
| Ride card detection | Accessibility heuristics | `isLikelyRideRequestScreen` + screen-noise filtering | — | — | — |
| Fare extraction | ₹ before/after, A+B sum | IMPLEMENTED (both carried over), plus ranges and invalid-fare guard | — | — | — |
| Distance extraction | km/m/meters, Hindi | IMPLEMENTED, with pickup vs trip legs separated and Hindi/Marathi units | RideAssist ahead (leg separation) | — | — |
| Pickup distance | Extracted | IMPLEMENTED (`pickupDistanceKm`, `pickupEtaMin`) | — | — | — |
| Destination extraction | `isAddress` heuristic | IMPLEMENTED (`extractRoute`, noise filters) | — | — | — |
| Duplicate detection | NOT VERIFIED | IMPLEMENTED: device fingerprint + server `dedupe_key` + one-attempt guard | RideAssist ahead | — | — |
| Minimum fare filter | IMPLEMENTED | IMPLEMENTED (gte/gt/eq) | — | — | — |
| Maximum fare filter | IMPLEMENTED | IMPLEMENTED | — | — | — |
| Pickup distance filter | IMPLEMENTED | IMPLEMENTED on device and server | — | — | — |
| Trip distance min/max | MISSING | IMPLEMENTED | RideAssist ahead | — | — |
| ₹/km filter | MISSING | IMPLEMENTED | RideAssist ahead | — | — |
| Earnings per hour | MISSING | **IMPLEMENTED this session** (estimate + optional minimum) | — | — | P2 |
| Ride type / category filter | MISSING | IMPLEMENTED | RideAssist ahead | — | — |
| Operating hours | MISSING | IMPLEMENTED as quiet hours | — | — | — |
| Filter profiles / presets | MISSING | MISSING (min-fare presets only) | Both lack it | Saved profiles | P2 |
| Exclusion zones | MISSING | MISSING | Both lack it | Area blocklist | P2 |
| Best ride ranking | NOT VERIFIED | IMPLEMENTED: transparent score (fare/route/confidence/detail weights, configurable) + classification + Smart Match reason | RideAssist ahead | — | — |
| Open the offer quickly | Brings the ride app forward (+ automated tap) | **IMPLEMENTED this session:** opens the ride app's own offer notification; falls back to the app launcher | No automated tap, by design | — | P1 |
| Automated acceptance | IMPLEMENTED (unauthorized) | NOT APPLICABLE: only via authorized partner APIs (none exist) | Intentional | — | — |
| Ride history | Local SQLite, 50 rows, text values | IMPLEMENTED server-side with decisions, outcomes and analytics. Offline loss fixed (buffer). **On-phone last-50 list added** (Ride Activity → "On This Phone"): per user, works offline, includes the Smart Match decision and reason. | None | — | — |
| Background reliability | Wake lock + battery request; no foreground service | Foreground service + watchdog, listener rebind, paused notice, boot restart with entitlement check | RideAssist ahead (static). NOT VERIFIED on OEM ROMs. | Device matrix | P0 (verification) |
| Network recovery | MISSING | **PARTIALLY IMPLEMENTED this session:** offline buffer retried on app foreground and on each new offer. No `NetworkCallback`. | — | Native connectivity trigger | P3 |
| Subscription system | Email lookup with no auth; cached client flag | Server-authoritative; signed, boot-bound lease; refresh-token family revocation | RideAssist ahead | — | — |
| Payments | Manual UPI + screenshot | Razorpay verified server-side + access-token-protected activation code | RideAssist ahead | — | — |
| Admin management | Implied by manual payment approval (server not inspected) | IMPLEMENTED: dashboard with roles, audit logs, coupons, diagnostics, Smart Match stats | — | — | — |
| App updates | Self-install APK from URL | Release-version settings; no self-install | Intentional (safer) | — | — |
| Security | debuggable, allowBackup, cleartext, exported Login, unauthenticated API | allowBackup=false, no cleartext, JWT + rate limits + RLS + zod | RideAssist ahead | See security audit | — |
| Performance | NOT VERIFIED | NOT VERIFIED (no profiling run) | No measurements for either | Profile on device | P2 |
