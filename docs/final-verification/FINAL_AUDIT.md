# RideAssist — Final Verification Audit

Date: 2026-12-12 · Scope: Android app (RN 0.76 + Kotlin), backend (Express/PostgreSQL), website, admin dashboard.
Method: code was read directly; earlier reports in `docs/final-audit/` were **not** trusted.

Legend used throughout:
- **Code**: implemented in source and read during this audit.
- **Auto-tested**: covered by a test that was run and passed in this audit.
- **Device**: verified on a real phone with real third-party apps. **Nothing in this audit is device-verified.** No device or emulator was used.

---

## 1. Architecture and what the product actually does

| Layer | Implementation |
|---|---|
| Android | RN UI + Kotlin native: `RideNotificationListenerService` (reads notifications of enabled ride apps), `RideAssistAccessibilityService` (reads accessible text of enabled ride apps), `RideAssistForegroundService` (floating bubble via `TYPE_APPLICATION_OVERLAY`), `RideDetectionEngine` / `RideAssistFareParser` / `RideAssistOpportunityEngine` (regex extraction + filtering + scoring), TTS/haptics/voice commands. |
| Licensing | Backend signs an ES256 entitlement lease; Android verifies it with a pinned public key, binds it to boot count + `elapsedRealtime`, and fails closed. |
| Backend | Express + PostgreSQL (27 migrations, RLS), JWT HS256 auth (PIN for drivers, password for admins, guest device auth), Razorpay orders/webhooks, coupon activation codes, admin APIs. |
| Website | Vite/React marketing site + guest checkout (Razorpay) issuing an activation code. No accounts. |
| Admin | Vite/React dashboard; in-memory access token + HttpOnly refresh cookie; `admin` / `super_admin` roles. |

What RideAssist **really** is: a **read-only ride-offer filter and alerting companion**. It watches notifications (and accessible on-screen text) from enabled ride apps. It extracts the fare, and when possible the pickup, drop, distance and duration. It applies the driver's fare and route rules, then announces matching offers by voice, vibration and the floating bubble. **It does not accept rides.** The driver always accepts inside the ride app.

## 2. Genuinely implemented (Code + Auto-tested)

- Fare extraction (₹ / Rs / INR / labelled fares, phone numbers stripped, promos and earnings rejected), route extraction (labelled and arrow forms), distance and duration, minimum/maximum fare, fare/km, opportunity score.
- Duplicate suppression across notification and accessibility sources; ride-request state machine; emergency stop.
- Signed entitlement lease (server signs, device verifies, fails closed on tampering, wrong user, reboot or expired grace).
- Backend: auth (PIN, admin password, refresh rotation with reuse detection), RBAC, Razorpay signature checks (timing-safe, raw body), server-side pricing, payment re-fetch before activation, webhook dedupe, coupon redemption under row lock, refunds, admin CRUD, audit logs.
- All API contracts match: mobile (`src/services/api.ts`), website (6 calls) and admin (30 calls) were all checked against the backend routes and schemas. No mismatches were found.
- Admin dashboard: every number comes from `/admin/overview`; no mock data; every button calls a real API; route guards and role-based hiding match the backend.

## 3. Partial, non-functional or misleading

| Item | Reality |
|---|---|
| "Automatic acceptance" | **Not implemented.** The `ACCESSIBILITY_ACTION` strategy only brings the ride app to the front. No click is ever dispatched, and `verifyAcceptanceOutcome` never receives real evidence. Before this audit the voice prompt said "Say Accept" and the plan said "Dispatching accessibility click", which was misleading. **Fixed** (honest wording; dead `findClickableAcceptNode` removed). |
| Per-platform parsers | `UberNotificationParser`, `OlaNotificationParser` and the others are empty subclasses of one generic regex parser. `notificationFormatVerified` is hardcoded to `false`. No parser is based on a captured real notification. |
| Swiggy / Zomato | **Not supported at all**: no package names, parser, capability entry or `<queries>` entry. |
| Behaviour after reboot | The assistant is deliberately switched OFF on `BOOT_COMPLETED`, because the lease is bound to the boot count. The driver must open RideAssist once after every reboot. |
| Guest → registered upgrade | The backend has `/auth/upgrade-guest`, but the app never calls it. |
| Website prices | Hardcoded ₹199 / ₹1999 in `website/src/data/plans.ts`. These diverge if prices in the database change. |
| Website "Payment Successful!" | It showed even for failed or unverified orders. **Fixed.** |

## 4. Third-party app compatibility (evidence-based)

| App | Package handled | Detection path | Evidence of a working format | Verdict |
|---|---|---|---|---|
| Uber Driver | `com.ubercab.driver` | Notification + accessibility (generic regex) | None (no real notification fixtures) | **Unverified.** Plausible only if Uber's notification or screen text contains `₹`/fare text. |
| Ola Driver | `com.olacabs.oladriver` | Same | None | **Unverified.** Not enabled by default. |
| Rapido Captain | `com.rapido.rider`, `com.rapido.captain` | Same | None | **Unverified.** |
| Swiggy (delivery) | — | — | — | **Unsupported** |
| Zomato (delivery) | — | — | — | **Unsupported** |
| Namma Yatri, inDrive, Porter | listed | Same generic path | None | Unverified |

Android limits that affect every app:
- Notifications flagged `FLAG_ONGOING_EVENT` are ignored. If an app posts ride offers as ongoing or full-screen-intent notifications, they are **missed**.
- Apps drawn with Flutter, a Canvas or a WebView expose no text through accessibility. The accessibility path detects this (`CUSTOM_RENDERED`) and gives up.
- A ride request that appears **only inside the app**, with no notification, can be read only through the accessibility path, and only while that app is in the foreground.
- OEM background killers (Xiaomi, Oppo, Vivo, Realme) can unbind the listener. The app requests a rebind, but battery-optimisation exemption is not enforced.

## 5. Floating button and ride-detection reliability

Floating bubble (Code): `TYPE_APPLICATION_OVERLAY`, `FLAG_NOT_FOCUSABLE`, a `specialUse` foreground service with a notification, and a draggable, position-persisted, edge-snapping bubble. It is correctly gated on `canDrawOverlays` and a valid lease.

Defects found and fixed:
1. **Critical — the assistant shut itself off about 30 minutes into a shift.**
   - Cause: the lease's offline grace window is 1800 s (`ENTITLEMENT_OFFLINE_GRACE_SECONDS`). The app refreshed it only on user actions such as toggling. A driver working in Uber or Rapido never comes back to RideAssist.
   - Effect: after about 30 minutes, the native watchdog and listener saw an expired lease, turned the assistant OFF and removed the bubble.
   - Fix: `src/services/entitlementKeepAlive.ts` refreshes every 10 minutes while the assistant is active (`AppNavigator.tsx`).
2. **High — when no apps were selected, the accessibility service scanned every app.** An empty enabled-package set skipped the filter, so WhatsApp chats, Maps or banking screens were parsed for fares. It was also not alias-aware, unlike the notification path. Fix: `shouldInspectAccessibilityPackage` (empty selection now means no apps; alias-aware).
3. **Medium — dropped final screen state.** The accessibility debounce discarded events inside a 350 ms window with no trailing inspection, so the last, fully rendered state of a ride card could be missed. Fix: a trailing-edge inspection, plus a re-check that the inspected window still belongs to an enabled app.
4. **Medium — the bubble never returned after a process kill.** The service returned `START_NOT_STICKY`, so when Android reclaimed the process mid-shift the bubble never came back. Fix: `START_STICKY` on success paths. Permission and lease checks re-run on restart.

Screen lock: notification detection keeps working, because the listener runs while the screen is locked and lock-screen privacy masking exists. Accessibility detection does not run on a locked screen.

**Device testing is still required** for all of the above.

## 6. Automatic acceptance feasibility

- **Technically**, `AccessibilityNodeInfo.ACTION_CLICK` could tap an accessible "Accept" button on standard Android views. It cannot work on custom-rendered screens.
- **Policy and legal**:
  - Google Play's AccessibilityService policy forbids using the API to autonomously perform actions in other apps for non-accessibility purposes.
  - Uber, Ola and Rapido driver terms prohibit automated interaction. Drivers risk deactivation.
  - No platform offers a public driver-side acceptance API (all capability entries are `supportsAuthorizedAcceptance=false`).
- **Verdict:** not feasible to ship responsibly. The current design (alert, then the driver taps Accept) is the correct one. Product copy must keep saying so; the onboarding, terms and detail screens already do.

## 7. Shizuku verdict

**Unnecessary.** There is no reference to Shizuku anywhere in the repository. Nothing in the app needs ADB- or shell-level privileges: notification access, accessibility and overlay are all standard, user-granted permissions. Shizuku would only matter for privileged input injection (auto-tapping), which is ruled out in section 6.

## 8. Backend, database and frontend verification

- 27 migrations; every column the services use exists. The two `025_*` files are intentional (the PostgreSQL version plus a pg-mem compatibility version).
- No SQL injection: queries are parameterised and sorting uses a whitelist. No IDOR: driver-owned queries filter by `user_id`.
- RLS exists, but almost all service queries run as `system_auth`. Isolation between drivers therefore depends on the application's `WHERE user_id` clauses.
- **Test-infrastructure caveat:** pg-mem ignores `ROLLBACK`. Any test that relies on a rollback passes in memory but behaves differently on real PostgreSQL. This hid the critical PIN-lockout bug.

Defects found and fixed:
1. **Critical — the PIN lockout never persisted on PostgreSQL.** The failed-attempt `UPDATE` was rolled back by the `throw` inside `withTransaction` (login and change-pin), so 4-digit PINs were protected only by the per-phone rate limit. Fix: `commitThenThrow` in `config/database.ts`; persistence is covered by a contract test.
2. **High — refresh-token replay revocation was rolled back** the same way. A stolen token family stayed alive. Fixed with the same mechanism.
3. **Medium — renewing early discarded the remaining paid days.** Fix: unused *paid* time carries over.
4. **Low → user-facing — a yearly plan plus an admin extension exceeded Android's 366-day lease limit**, so paying users were locked out. Fix: only the signed lease's `remainingSeconds` is capped (365 days); the API still reports the real remaining time.
5. **Medium (mobile) — the app logged the user out on any refresh failure**, including 429 and 503 responses. Fix: tokens are cleared only on 401/403.
6. **High (data integrity) — shared fallback device IDs** (`guest-device-fallback-id`, `android-fallback-device`) merged every device that hit the fallback into one guest account. Fix: a random per-install ID in both the JS and Kotlin layers.
7. **High (admin) — Logout did nothing once the 15-minute access token had expired.** The server session stayed alive and a reload logged the user back in. Fix: refresh-and-retry once, then always clear local state.

## 9. Security and performance findings

Verified OK:
- JWT pinned to HS256 with a `tokenType` claim; secrets length-checked in production.
- Hashed, rotated refresh tokens.
- HttpOnly + Secure + SameSite=Lax admin cookie; admin token held in memory only.
- CORS uses an explicit list.
- The in-memory DB is refused in staging and production.
- Strict CSP, HSTS and X-Frame-Options DENY on both Vercel apps.
- No secrets committed; `.env` is git-ignored.
- Android: `allowBackup=false`, cleartext traffic disabled, release signing taken from the environment, pinned entitlement key.

**Open (not fixed — they need product or infrastructure decisions):**

| Sev | Finding |
|---|---|
| High | **Unlimited free trials / phone squatting**. `/auth/register` has no OTP and marks the phone as verified. `/auth/guest` trusts a client-chosen `deviceId` and grants a trial for each new ID. Needs OTP or Play Integrity attestation. |
| High (inferred) | **Shared rate-limit bucket.** Vercel proxies `/api/v1` to Render with `trust proxy 1`, so every website and admin user may share Vercel's IP for rate limiting. Confirm with `X-Forwarded-For` in the Render logs, then fix the hop count or call Render directly. |
| Medium | `GET /website/payments/orders/:orderId/status` is public and returns the plaintext activation code to anyone who holds the order ID (which appears in URLs and history). |
| Medium | The coupon limiter is keyed on the raw IP, so rotating addresses within an IPv6 /64 bypasses it. There is no per-user failure lockout for 6-digit codes. |
| Low | An admin refund can race the refund webhook (different lock keys plus the unique `razorpay_refund_id`). |
| Low | Anyone holding an order ID can call the website `failure` endpoint (the order recovers on verify). |
| Low | Unused required env vars (`ENTITLEMENT_SIGNING_SECRET`, `OTP_MODE`); `NODE_ENV` defaults to `development`. |
| Low | Website shows made-up platform names ("Yber", "Tapido", …) under "apps you already use". |
| Info | Android requests `RECORD_AUDIO` (voice commands) and fine location. Both need clear in-app justification for Play review. Accessibility use must be declared in Play Console. |

Performance (Code review only, not measured):
- Accessibility inspection is bounded (14 levels deep, 160 nodes, debounced) and is now limited to enabled ride apps, which was the main CPU and battery risk.
- The watchdog runs every 30 s.
- No wakelocks were found.
- **Real battery and CPU numbers need on-device profiling.**

## 10. Issues fixed and tests executed

Fixed in this audit:
- **Android:** lease keep-alive; accessibility package gate; trailing debounce; `START_STICKY`; honest prompts; dead code removed; per-install device ID.
- **Backend:** PIN-lockout persistence; refresh-replay revocation persistence; early-renewal carry-over; lease cap.
- **Mobile JS:** refresh error handling.
- **Admin:** logout.
- **Website:** truthful payment-result heading.

New regression tests:
- `android/.../RideAssistFinalAuditRegressionTests.kt` (7)
- `backend/tests/transactionCommitThenThrow.test.ts` (2)
- `backend/tests/subscriptionLifecycleAudit.test.ts` (2)
- `__tests__/entitlementKeepAlive.test.ts` (2)
- `admin-dashboard/src/__tests__/logout.test.tsx` (1)
- `website/tests/website.test.ts` (+1)

Results, all run in this audit:

| Suite | Command | Result |
|---|---|---|
| Backend | `npx tsc --noEmit`, `npx vitest run` | typecheck clean · **66/66 passed** |
| Mobile JS | `npx tsc --noEmit`, `npx jest` | clean · **9/9 passed** |
| Android | `gradlew :app:testDebugUnitTest`, `:app:assembleDebug` | **31/31 passed** (app Kotlin, including all edits, compiles) · **APK build FAILED locally**: `:react-native-screens:configureCMakeDebug` → `CXX1210 No compatible library found`. This is a third-party native module this audit did not touch; most likely a stale native (`.cxx`) cache or a broken local NDK/prefab setup. The previous APK (Dec 11) built on this machine. **Unresolved: rebuild in CI or after `gradlew clean`.** |
| Admin | `tsc --noEmit`, `vitest run`, `npm run build` | clean · **16/16 passed** · build OK |
| Website | `npm test`, `npm run build` (`tsc -b`) | **5/5 passed** · build OK |

Environment notes:
- Gradle on this machine needed `TMP` and `-Djdk.net.unixdomain.tmpdir` set to a path without spaces. JDK 21 cannot create its NIO pipe under `C:\Users\Yashwanth M\...`.
- The local NDK 26.1 install was an aborted stub (only `.installer`), which made AGP refuse to configure. It was moved aside for the unit-test run. Gradle then auto-installed a complete NDK 26.1 at the same path, so the stub is now parked at `%LOCALAPPDATA%\Android\Sdk\ndk-26.1-incomplete-moved-by-audit` and **can be deleted**.

## 11. Remaining unresolved issues and manual testing still required

**Requires a real device with real ride apps.** None of these have been verified:
1. For each of Uber, Ola and Rapido, capture real ride-offer notifications and screens. Check that fare, pickup, drop and distance are extracted, and turn them into parser fixtures (`notificationFormatVerified` is currently `false`).
2. Check whether ride offers arrive as ongoing or full-screen-intent notifications, which are currently ignored.
3. Run a shift longer than 30 minutes with RideAssist in the background, to confirm the keep-alive (the critical fix) on real Android power management, including Doze and OEM killers on Xiaomi, Oppo and Vivo.
4. Check that the bubble returns after the process is killed (`START_STICKY`), and the behaviour after a reboot (the assistant should be OFF until the app is opened).
5. Test on Android 8, 10, 12, 13, 14 and 15/16: overlay, notification access, accessibility, and the POST_NOTIFICATIONS runtime prompt.
6. Measure battery and CPU over a one-hour session.

Product or infrastructure decisions still open: the security items in section 9 (OTP or attestation for trials, rate-limit proxy hop, order-status code exposure, coupon limiter), adding Swiggy/Zomato (needs real captures first), the guest-upgrade UI, and loading website prices from the API.

---

## Final scorecard

| Component | Status | Issues |
|---|---|---|
| Android App | ⚠️ Kotlin compiles and unit tests pass; APK not rebuilt locally (broken NDK); **not device-verified** | Critical lease auto-shutdown fixed; still needs on-device validation |
| Floating Assistant | ✅ Code sound (overlay, FGS, gating) | Restart-after-kill fixed; OEM behaviour untested |
| Accessibility Service | ⚠️ Works only on standard-view apps | Scan-all-apps leak and dropped trailing events fixed; useless on Flutter/Canvas screens |
| Ride Detection | ⚠️ Generic regex; logic unit-tested | No real-app fixtures; ongoing notifications ignored; Swiggy/Zomato unsupported |
| Ride Information Extraction | ⚠️ Fare reliable in tests; route best-effort | Accuracy against real Uber/Ola/Rapido text unknown |
| Automatic Acceptance | ❌ Not implemented (by design) | Infeasible under Play policy and platform ToS; misleading prompts fixed |
| Backend | ✅ 66/66 tests; contracts match | PIN lockout and replay revocation fixed; trial abuse and proxy rate-limit still open |
| Database | ✅ Migrations consistent; parameterised SQL | RLS mostly bypassed via `system_auth`; pg-mem hides rollback bugs |
| Website | ✅ Builds; 5/5 tests; verified checkout | Success heading fixed; hardcoded prices; public order-status leaks code |
| Admin Dashboard | ✅ Real data; RBAC matches backend; 16/16 | Logout with expired token fixed |
| Authentication | ⚠️ Strong JWT/refresh design | Lockout and revocation fixed; registration has no OTP |
| Subscription | ✅ Server-authoritative; signed lease | Early renewal and lease cap fixed; unlimited guest trials open |
| Security | ⚠️ Good baseline | Open: trial abuse, order-status exposure, coupon limiter, proxy IP |
