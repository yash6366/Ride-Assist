# Security and performance audit

## Security: FastCatcher (static evidence)

| Finding | Risk |
|---|---|
| `android:debuggable=true` in the distributed APK | Anyone with USB access can attach a debugger and read app memory and data |
| `allowBackup=true` | Email and the cached subscription flag can be extracted |
| `usesCleartextTraffic=true` | Allows unencrypted HTTP |
| Exported `LoginActivity` and `ShizukuProvider` | Larger attack surface |
| Subscription looked up by email, with the email in the URL; no auth token | Anyone who knows an email can query its status. Activation trusts a cached client flag. |
| Manual UPI + screenshot payments | Screenshots can be forged; approval depends on an admin |
| `REQUEST_INSTALL_PACKAGES` + self-update from a server URL | A compromised server could push any APK |
| Payee UPI ID and support number hardcoded | Cannot be rotated without a new APK |
| Automated tapping + anti-detection | Breaches ride-platform terms and puts the driver's account at risk |

## Security: RideAssist (code checked; details in FINAL_AUDIT, Phase 2 and Phase 3)

| Area | State |
|---|---|
| API auth | JWT access tokens, refresh-token rotation with family revocation on reuse (verified in tests) |
| Authorization | Ownership taken from the token, never from request ids. Admin routes role-checked. Tested this session: a driver gets 401/403 on `/admin/diagnostics`. |
| Rate limiting | express-rate-limit, keyed on the proxy-appended IP (IPv6 /64), per-user coupon limiter, coupon lockout |
| Entitlement | ES256-signed lease, bound to the boot count and `elapsedRealtime`. Server authoritative. |
| Payments | Razorpay signature verified server-side. Activation code released only with an order access token. |
| Android manifest | `allowBackup=false`, `usesCleartextTraffic=false`, network security config, release build not debuggable |
| Exported components | Only those Android requires: launcher, notification listener and accessibility service (each protected by its system `BIND_*` permission) |
| Sensitive logging | Phone numbers masked in logs (visible in test output: `+91•••••11111`). No raw notification text sent to the server. |
| Auto-accept integrity | **New this session:** the server refuses to record a client-claimed acceptance for a platform that is not authorized |
| Open-offer intent | **New this session:** RideAssist only *sends* the ride app's own PendingIntent, the same action as the driver tapping that notification. It is held in memory for a single offer, never persisted, and dropped when it expires or is cancelled. |

Open security items (carried over):
- **P1:** mobile npm advisories (React Navigation 6 → 7).
- **P1:** production backend is not yet on the Phase 2 code (no `X-Order-Access-Token` in CORS).
- **P0 for release:** entitlement public key missing from the debug APK.

## Performance

**No profiling was done on a device for either app.** Battery, CPU, memory and latency figures are **NOT VERIFIED**. Static observations only:

| Topic | FastCatcher | RideAssist |
|---|---|---|
| Wake-ups | Takes a wake lock on likely offers | No wake lock. Event-driven listener. No polling loops in detection. |
| Background keep-alive | Battery exemption only | Foreground service (visible notification). Watchdog uses a `Handler`, not a busy loop. |
| Parsing cost | Regex on each event | Regex on each event. Screen events are filtered by package before parsing. |
| Network | One request per event; no retry | One request per event. **Now buffered and retried in batches of ≤25** when offline. |
| Server | Not inspected | Indexed `ride_opportunities` queries; the new index `(match_decision, detected_at)`. Admin diagnostics reads the newest 5,000 rows (bounded). |

**How to measure it** (part of `REAL_DEVICE_TEST_PLAN.md`):
- `adb shell dumpsys batterystats --charged com.rideassist.app` over one hour online;
- `dumpsys meminfo`;
- notification-to-alert latency from `notification_delivery_logs.processing_latency_ms`.
