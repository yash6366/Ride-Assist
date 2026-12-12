# RideAssist — Phase 2 Report

Date: 2026-12-12. Builds on `FINAL_AUDIT.md`. Nothing is committed yet.

**Status key:**
- **Impl**: the code is written.
- **Auto**: covered by an automated test that passed in this run.
- **Device**: verified on a physical phone.

**No Phase 2 item is Device-verified:** no phone was available. All ride-notification fixtures are **synthetic**, not
captured from real Uber/Ola/Rapido notifications. The real-device workflow is in `MANUAL_TEST_PLAN.md`.

## Test runs (this session)
| Suite | Result |
|---|---|
| Android unit tests (`:app:testDebugUnitTest`) | 57/57 pass (26 new in `RideAssistPhase2DetectionTests`) |
| Backend `tsc` + `vitest` | clean; 72/72 pass (6 new in `phase2Security.test.ts`) |
| Mobile `tsc` + `jest` | clean; 9/9 pass |
| Website `node --test` + build | 7/7 pass (2 new); build OK |
| Admin dashboard | not re-run (untouched in Phase 2; 16/16 in Phase 1) |
| `assembleDebug` | not re-run; still blocked by the CXX1210 environment issue from Phase 1 |

## 1. Ride detection accuracy
| Change | Impl | Auto | Device |
|---|---|---|---|
| Separate `UberNotificationParser` / `OlaNotificationParser` / `RapidoNotificationParser`, each with its own distance-label vocabulary | ✅ | ✅ | ❌ |
| **Bug fixed:** the trip distance took the *first* km mention, usually the pickup distance, which skewed ₹/km and the max-distance check. Trip and pickup are now classified by nearby labels and "away"; unlabelled distances fall back to longest = trip | ✅ | ✅ | ❌ |
| Pickup ETA and trip duration are separated, including "1 hr 5 min"; distances in metres are supported | ✅ | ✅ | ❌ |
| Fare ranges such as "₹210 – ₹260" use the lower bound; phone numbers are never read as fares | ✅ | ✅ | ❌ |
| False positives blocked: cancellations, rider waiting, rate your rider, online/offline, expired/missed requests, tips, earnings | ✅ | ✅ | ❌ |
| **Bug fixed:** accessibility screens could take earnings, wallet or "Today ₹…" figures as the fare. Those lines are now stripped, and the screen must show request wording or an Accept button | ✅ | ✅ | ❌ |
| **Bug fixed:** the same ride seen by both the notification and the screen reader alerted twice. Enrichment of an alerted ride now returns `alreadyAlerted`, and both services skip it | ✅ | ✅ | ❌ |
| Missing or empty fare, distance or text → incomplete, never alerted, no crash | ✅ | ✅ | ❌ |

The backend analytics (`backend/src/utils/opportunityEngine.ts`) still use first-match distance extraction when the
device sends no distance. This affects analytics only and does not drive alerts; it is not changed.

## 2. Driver fare filtering
| Rule | Impl | Auto | Device |
|---|---|---|---|
| Minimum fare, including the exact boundary with `gte` | existing | ✅ | ❌ |
| Fare per km uses the **trip** leg (for example ₹150 for 10 km = ₹15/km, previously computed against the 1 km pickup) | ✅ | ✅ | ❌ |
| **New:** max pickup distance. JS UI → store → native config → engine, plus backend persistence (migration 028, schema, premium-field gate). Farther than the limit → rejected; pickup distance not shown → held back, not alerted | ✅ | ✅ (engine) | ❌ |
| Max trip distance | existing | ✅ | ❌ |
| A rejected offer is never eligible, so the listener never alerts | ✅ | ✅ | ❌ |

## 3. Background reliability
| Change | Impl | Auto | Device |
|---|---|---|---|
| 8-hour shift with the 10-min JS keep-alive (Phase 1) stays entitled every minute; without a refresh, access ends at the 30-min grace; a reboot invalidates the lease | ✅ | ✅ | ❌ |
| Entitlement verdict cache: ECDSA ran on every accessibility event and notification. A positive result is now reused for ≤30 s and never past the lease deadline; a new lease, user or boot forces re-verification | ✅ | ✅ | ❌ (battery gain not measured) |
| Listener rebind: `onListenerDisconnected` → `requestRebind`. Covers OEM unbinds on HyperOS, ColorOS and FuntouchOS | ✅ | ❌ (framework call) | ❌ |
| "RideAssist paused — open the app" notice when the overlay stops because the lease expired. Previously it stopped silently mid-shift | ✅ | ❌ | ❌ |
| Overlay service `START_STICKY` (Phase 1) | ✅ | ❌ | ❌ |

Native token refresh was deliberately **not** added. It would race the JS refresh-token rotation and trigger
reuse revocation. After the app process is killed, alerts therefore continue for at most the 30-min grace, then the
paused notice appears.

## 4. Security
| Fix | Impl | Auto | Device/Prod |
|---|---|---|---|
| **Activation codes:** `GET /website/payments/orders/:id/status` returned the code to anyone with the order ID, which appears in the URL, history and receipts. Create-order now issues a random per-order token (only its SHA-256 is stored; a replay issues a new one). The code is returned only when the `X-Order-Access-Token` header matches (timing-safe comparison). The website keeps the token in `sessionStorage` | ✅ | ✅ | ❌ |
| The failure endpoint also requires the token, so a stranger can no longer mark someone's pending order as failed | ✅ | ✅ | ❌ |
| **Free-trial abuse:** device IDs and unverified phone numbers can be rotated freely. Trials are now also capped per network (IPv4 address or IPv6 /64) per 24 h; `TRIAL_GRANTS_PER_NETWORK_PER_DAY`, default 5. Over the cap, the account is still created but without a trial | ✅ | ✅ | ❌ |
| **Code attempts:** per-account lockout after `COUPON_MAX_FAILED_ATTEMPTS` (5) wrong codes for `COUPON_LOCKOUT_MINUTES` (60), returning 429. Failures are persisted with `commitThenThrow` and reset on success. The coupon rate limiter is now keyed per user, not per IP | ✅ | ✅ | ❌ |
| **Rate limiting behind proxies:** all limiters now key on the IPv4 address or IPv6 /64; previously only one did, so rotating IPv6 addresses bypassed them. Test proves that with `trust proxy 1` a spoofed leftmost `X-Forwarded-For` entry is ignored | ✅ | ✅ | ❌ |
| **Vercel:** through the `/api/v1` rewrite, every website visitor reached Render from Vercel's egress IPs and shared one rate-limit bucket. The website production default now calls Render directly (CSP already allowed it). The admin dashboard stays proxied because its refresh cookie needs same-origin. `trust proxy` was **not** raised, because the mobile app hits Render directly and a larger value would make the IP spoofable | ✅ | ✅ (resolver) | ❌ |

Limits:
- **pg-mem ignores ROLLBACK.** The lockout test therefore proves the counting and lock logic, but not commit-versus-rollback. That part is covered by the Phase 1 `commitThenThrow` test and still needs one check on real Postgres.
- **The network trial cap is a speed bump.** Carrier CGNAT shares IPv4 addresses (hence the high default), and a VPN bypasses it. The real fix is OTP or Play Integrity.
- **6-digit codes are still a 10⁶ space.** The per-account lockout plus the per-network trial cap limit how fast many accounts can guess.

## Deploy checklist (required before release)
1. Run migration `028_phase2_detection_and_abuse_hardening.sql` before deploying the backend.
2. Backend `CORS_ALLOWED_ORIGINS` must include the production website origin. CORS now allows the `X-Order-Access-Token` header.
3. Vercel preview deployments whose origin is not in CORS: set `VITE_API_BASE_URL=/api/v1`.
4. Orders still pending at deploy time have no token. Their codes are not shown on the success page, but are still delivered by WhatsApp.
5. Optionally tune `TRIAL_GRANTS_PER_NETWORK_PER_DAY`, `COUPON_MAX_FAILED_ATTEMPTS` and `COUPON_LOCKOUT_MINUTES`.

## 5. Real-world test preparation
See `MANUAL_TEST_PLAN.md`. It covers:
- capturing real notification formats;
- functional and background cases per app;
- the OEM / Android-version matrix (Samsung, Xiaomi, Oppo, Vivo, Pixel, Android 8–16);
- unsupported scenarios.

The package names for Ola and Rapido are **unverified**.

Driver control is unchanged: there is no automatic acceptance and no automated taps. Alerts and the overlay only
open the ride app.
