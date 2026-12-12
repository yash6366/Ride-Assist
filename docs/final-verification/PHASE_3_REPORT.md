# RideAssist — Phase 3 Report (real-world test readiness)

Date: 2026-12-12. Builds on `FINAL_AUDIT.md` and `PHASE_2_REPORT.md`. Nothing is committed.

Every result below was produced in this session on the development PC.

**Labels:**
- **NOT VERIFIED:** could not be executed here. Nothing was fabricated.

## 1. Fixed issues
| # | Issue | Root cause | Fix |
|---|---|---|---|
| 1 | `assembleDebug` failed: `:react-native-screens:configureCMakeDebug[arm64-v8a]` CXX1210 "No compatible library found" | **Machine-local, not the app.** The Gradle workaround on this PC set `JAVA_TOOL_OPTIONS`, so every child JVM printed `Picked up JAVA_TOOL_OPTIONS…` to stderr. AGP treats any Prefab stderr as failure and reports CXX1210. Evidence: `prefab_stderr.txt` contained only that banner | Pass the temp-dir flags through `GRADLE_OPTS` and `-Dorg.gradle.jvmargs` instead (§3). **No dependency or app change.** `react-native-screens` 3.34.0 stays: with `newArchEnabled=false` it links only `ReactAndroid::jsi`, which RN 0.76.6 provides. A 3.35.0 upgrade was tried and reverted as unnecessary |
| 2 | `gradlew clean assembleDebug` always failed with "Release build blocked: set RIDEASSIST_UPLOAD_…" | The signing guard in `android/app/build.gradle` matched any task name containing "release", and `clean` schedules `externalNativeBuildCleanRelease` | Clean tasks are excluded. Real release builds are still blocked without signing keys |
| 3 | A Render Blueprint deploy would not start | `env.ts` requires `ENTITLEMENT_SIGNING_SECRET` in production, but `render.yaml` did not declare it | Added it to `render.yaml` (`sync: false`), plus a note on the conditional WhatsApp provider variables |
| 4 | Parser gaps found in the legacy FastCatcher APK (`docs/legacy/FASTCATCHER_RECOVERY.md`) | — | ₹ after the amount; base + customer extra summed; post-acceptance trip states ignored (except when request/Accept wording is present); Hindi/Marathi km/min. 6 synthetic tests |
| 5 | No way to compare real notifications with the parsers | — | `tools/notification-capture/capture-ride-notifications.ps1` (adb capture into a fixture file) plus `RideAssistRealNotificationReplayTest` (replays every fixture and fails on mismatches) |
| 6 | No real-PostgreSQL verification possible in vitest (pg-mem ignores ROLLBACK) | — | `backend/scripts/verifyRealPostgres.ts` (§4) |

## 2. Tests executed (actual results)
| Suite | Command | Result |
|---|---|---|
| Android unit tests | `:app:testDebugUnitTest` | **65/65 pass** (12:42:59). Detection: 32, including 6 new. Real-notification replay: **0 real samples** |
| Android build | `clean :app:assembleDebug` | **BUILD SUCCESSFUL** (§3) |
| Backend | `tsc --noEmit`, `vitest run` | clean; **72/72 pass**. Includes the security regressions: order access token, trial cap, coupon lockout, `X-Forwarded-For` spoofing, IPv6 /64 |
| Mobile JS | `tsc --noEmit`, `jest` | clean; **9/9 pass** |
| Website | `npm test`, `npm run build` | **7/7 pass**; build OK |
| Admin dashboard | `tsc`, `vitest run`, `npm run build` | clean; **16/16 pass**; build OK |
| Dependency audit (production deps) | `npm audit --omit=dev` | backend, website, admin: 0 issues. **Mobile app: 8 high, 19 moderate.** The highs are `decode-uri-component` and `query-string` via React Navigation 6, plus `image-size`. The fix needs a React Navigation 7 major upgrade, which was not done |
| Live production (read-only) | `GET /health`, CORS preflights | see §5 |

## 3. Android APK build result
- **File:** `android/app/build/outputs/apk/debug/app-debug.apk`, 39,848,608 bytes, built 2026-12-12 12:26:17 +05:30 from a clean build.
- **Identity:** `com.rideassist.app` 1.2.0 (versionCode 3); minSdk 24, targetSdk 35; debug-signed.
- **Contents:**
  - ABIs: arm64-v8a, armeabi-v7a, x86, x86_64;
  - `libreactnative.so`, `libhermes.so`, `librnscreens.so`;
  - JS bundle **embedded** (`assets/index.android.bundle`, runs without Metro).
- **Manifest:**
  - foreground service `specialUse`;
  - notification listener (`BIND_NOTIFICATION_LISTENER_SERVICE`);
  - accessibility service (`BIND_ACCESSIBILITY_SERVICE`);
  - boot receiver.

  Microphone and location permissions are present; both are used (voice confirmation, location filter).
- **Blocker for driver testing: this APK cannot verify subscriptions.** It was built without `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY` (the Gradle build warns about this), so activation will fail. Rebuild with production's `ENTITLEMENT_SIGNING_PUBLIC_KEY` (it's a public value):

  ```powershell
  $env:TMP='D:\gtmp'; $env:TEMP='D:\gtmp'; $env:GRADLE_OPTS='-Djdk.net.unixdomain.tmpdir=D:\gtmp -Djava.io.tmpdir=D:\gtmp'; $env:RIDEASSIST_ENTITLEMENT_PUBLIC_KEY='<production SPKI base64>'
  .\gradlew.bat clean :app:assembleDebug "-Dorg.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=512m -Djdk.net.unixdomain.tmpdir=D:\gtmp -Djava.io.tmpdir=D:\gtmp"
  ```

  (Run from `android\`. Do **not** set `JAVA_TOOL_OPTIONS`, which brings CXX1210 back.)
- **Release APK:** not built. It needs the `RIDEASSIST_UPLOAD_*` signing variables.

## 4. Database verification result — **NOT VERIFIED on real PostgreSQL**
- **The local PostgreSQL 18 service is running, but the password in `backend/.env` is rejected.** Other passwords were not tried.
- **Docker Desktop's engine did not start** (WSL distro `docker-desktop` is Stopped). It needs your attention in Docker Desktop.
- **Ready to run:** `backend/scripts/verifyRealPostgres.ts`. It creates and drops its own throwaway database, applies all migrations **with RLS enforced**, and checks:
  - migration 028 columns and the CHECK constraint;
  - idempotent re-run;
  - plain throw → ROLLBACK, `commitThenThrow` → COMMIT;
  - 5 wrong codes → 400, 6th → 429, with the counter and lock committed;
  - per-network trial cap;
  - **an 8-hour session**: 48 × (subscription lease + refresh rotation);
  - refresh-token reuse rejected and the session family revoked.

  ```powershell
  cd backend; $env:VERIFY_PG_ADMIN_URL='postgresql://postgres:<password>@localhost:5432/postgres'; npx tsx scripts/verifyRealPostgres.ts
  ```

  The script exits 1 if any check fails. Note: migrations create the cluster-wide NOLOGIN role `rideassist_app` if it is missing.
- **Already proven with pg-mem only:** migration 028 applies, plus the lockout, trial cap and token logic. Real commit-versus-rollback behaviour is still unproven.

## 5. Production configuration (read-only checks against the live API)
- **Health:** `GET https://ride-assist-dz9a.onrender.com/health` returned 200 (about 18 s cold start): database `up`, rate-limit store `mode: memory`.
  - **In-memory rate limiting in production:** limits reset whenever Render restarts the service. Set `REDIS_URL` to a real Redis.
- **CORS:**
  - `rideassist-theta.vercel.app` → 204, allowed;
  - `rideassist-admin.vercel.app` → 204, allowed;
  - `evil.example` → 403.
- **The live allowed headers lack `X-Order-Access-Token`.** Production is still running pre-Phase-2 code.
- **API targets:**
  - mobile (`src/constants/config.ts`, Android `BuildConfig`), website and admin (Vercel rewrites and CSP) all point to `ride-assist-dz9a.onrender.com`;
  - the root `.env` names `rideassist-duwl.onrender.com`, but nothing reads that file (no `react-native-config`). It's stale; delete or fix it to avoid confusion.
- **Required production variables** (startup fails without them):
  - `DATABASE_URL` (SSL), `REDIS_URL`;
  - `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` (distinct, ≥32 chars);
  - `OTP_HMAC_SECRET`, `ENTITLEMENT_SIGNING_SECRET`;
  - `ENTITLEMENT_SIGNING_PRIVATE_KEY` / `ENTITLEMENT_SIGNING_PUBLIC_KEY` (matching P-256 pair);
  - `COUPON_HMAC_SECRET` / `COUPON_ENCRYPTION_KEY` (distinct);
  - `RAZORPAY_KEY_ID` (live, not `rzp_test_`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`;
  - `CORS_ALLOWED_ORIGINS` (https only), `WHATSAPP_PROVIDER` (not `log`) plus its provider variables, `DB_ENFORCE_RLS=true`.

  Whether the live Render service has these set could **not** be inspected from here. It is healthy, which implies the startup checks passed for its current code.

## 6. Real notification validation — **NOT VERIFIED**
- No phone was connected (`adb devices` was empty), and no real Uber, Ola or Rapido notification exists in the repo.
- **0 real samples were compared.** All parser tests remain **synthetic**.
- **Procedure:**
  1. Connect a phone with the ride app logged in and USB debugging on.
  2. Run `tools/notification-capture/capture-ride-notifications.ps1 -Device "<brand-model-androidN>" -Minutes 120`.
  3. Fill the expected fare, pickup km and trip km from the app's screen.
  4. Run `:app:testDebugUnitTest`. `RideAssistRealNotificationReplayTest` reports each mismatch.
  5. Fix the parsers from that evidence only.
- The capture script passes a PowerShell syntax check only. Its `dumpsys` parsing has **not been run against a real device**.

## 7. Physical-device testing — **NOT VERIFIED**
No devices were available, so nothing was tested on Samsung, Xiaomi, Oppo or Vivo, or on any Android version 8–16. The exact procedure, OEM matrix and pass criteria are in `MANUAL_TEST_PLAN.md` §3–5:
- background execution;
- screen lock;
- battery optimisation;
- listener recovery;
- floating assistant persistence.

## 8. Remaining blockers (in order)
1. **Test APK with the production entitlement public key** (§3). Without it, no driver can activate.
2. **Deploy:** migration 028, then the backend, **then** the website. The website now sends `X-Order-Access-Token`; with the current production CORS that request is blocked, so deploying the website first breaks the payment success page.
3. **Real notification captures** for Uber, Ola and Rapido, and confirmation of the Ola and Rapido package names.
4. **Device matrix runs** (Samsung, Xiaomi, Oppo, Vivo; Android 8–16).
5. **Real-PostgreSQL run** of `verifyRealPostgres.ts`.
6. Production `REDIS_URL` for persistent, shared rate limits.
7. Mobile dependency advisories (React Navigation 7 upgrade).
8. Release signing keys for a release build.

## 9. Final release recommendation
**Not ready for public release.**

**Ready for a small, controlled internal field test** (a few drivers, debug APK, closely monitored) once:
- blockers 1–2 are done;
- the first real captures (blocker 3) have been replayed through the parsers.

Code-level quality is good: every automated suite passes, the build is reproducible, and the security fixes have regression tests. But nothing has been verified on a real device, against real notifications or on real PostgreSQL. RideAssist never accepts or taps rides for the driver.
