# Entitlement Verification: Keys, Build Variables and Rebuild Procedure

**Status (2026-12-11):** the signing/verification contract is fixed and covered by tests. **This is NOT yet confirmed fixed in production.** It still needs one real production Android build to verify a backend-issued entitlement on a phone (section 6).

## 1. Who signs and who verifies

| Component | Role | Key it needs |
|---|---|---|
| Backend (Render) `subscriptionService.signEntitlementLease` | **Signs** every entitlement it returns (`/subscriptions/current`, coupon redemption) | `ENTITLEMENT_SIGNING_PRIVATE_KEY` (secret) and `ENTITLEMENT_SIGNING_PUBLIC_KEY` |
| Android app (Kotlin `RideAssistConfigStore` + `RideAssistSecureKeyManager`) | **Verifies** the signature before ride assistance is unlocked on the device | `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY`, embedded when the APK is built |
| Public website (Vercel, Vite) | Never sees entitlements | **none** |
| Admin dashboard (Vercel, Vite) | Never verifies entitlements | **none** |

**Neither Vite app reads or needs `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY`.** Neither has any entitlement or signature-verification code, and neither `vite.config.ts` uses `envPrefix` or `define`. Vite only exposes `VITE_*` variables, so adding this variable to a Vercel project would have no effect.

- **Do not add it to either Vercel project.**
- **Never add `ENTITLEMENT_SIGNING_PRIVATE_KEY` to Vercel, to any `VITE_*` variable, to the Android build, or to git.**

## 2. Algorithm (identical on both sides)

- ECDSA on curve P-256 (`prime256v1` / `secp256r1`) with SHA-256. The label is `algorithm: "ES256"` and `version: 2`.
- The signature is **DER (ASN.1) encoded**, then Base64. This is what Node's `crypto.sign('sha256', …)` produces and what Java/Android `Signature("SHA256withECDSA")` expects.
- The public key the app uses is a **Base64 DER SubjectPublicKeyInfo** (91 bytes for P-256).
- The signed string is UTF-8, with fields joined by `|`:
  `v{version}|{leaseId}|{userId}|{subscriptionId or "none"}|{planCode}|{status}|{1 or 0 for hasAccess}|{issuedAtMs}|{serverNowMs}|{expiresAtMs}|{remainingSeconds}|{maxOfflineGraceSeconds}`.
  All numbers are integers.
- **Device-side limits:**
  - status must be `trial` or `active`, with `hasAccess` true;
  - `remainingSeconds` ≤ 366 days, which covers the 365-day Yearly plan;
  - `maxOfflineGraceSeconds` ≤ 7,200, matching the backend's cap of 7,200;
  - the lease must be issued to the signed-in user;
  - the lease is re-checked after a reboot.

## 3. Render (backend) variables

| Variable | Value |
|---|---|
| `ENTITLEMENT_SIGNING_PRIVATE_KEY` | EC P-256 private key: PEM, or Base64 of the PEM. **Secret.** |
| `ENTITLEMENT_SIGNING_PUBLIC_KEY` | The matching public key (PEM, Base64 PEM or Base64 DER). Not secret. |
| `ENTITLEMENT_OFFLINE_GRACE_SECONDS` | 60–7200, default 1800 |

**Key pairing is enforced.** In staging and production the backend refuses to start if:
- the private key is missing;
- either key is not P-256;
- the public key does not match the private key.

The live service is running, so these checks passed there. The checks are covered by `backend/tests/renderReadiness.test.ts`.

To generate a new pair (on a trusted machine; store the private key only in Render):

```powershell
node -e "const c=require('crypto');const k=c.generateKeyPairSync('ec',{namedCurve:'prime256v1'});console.log('PRIVATE (Render only):\n'+k.privateKey.export({type:'pkcs8',format:'pem'}));console.log('PUBLIC:\n'+k.publicKey.export({type:'spki',format:'pem'}))"
```

Rotating the pair invalidates every APK built with the old public key, so rebuild and redistribute the app at the same time.

## 4. Android build variable

`android/app/build.gradle` reads `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY` from the environment, or else from a Gradle property. Set it once in `%USERPROFILE%\.gradle\gradle.properties`, which keeps it out of the repo:

```
RIDEASSIST_ENTITLEMENT_PUBLIC_KEY=<paste Render's ENTITLEMENT_SIGNING_PUBLIC_KEY exactly>
```

PEM, Base64 PEM and Base64 DER are all converted to the Base64 DER the app needs. The conversion is verified with Gradle against real keys.

- **Release builds fail** if the key is missing.
- **Debug builds** print a warning. They still build, but every subscription will show as "not verified" on the device.

## 5. Rebuild procedure

1. In Render, confirm that `ENTITLEMENT_SIGNING_PRIVATE_KEY` and `ENTITLEMENT_SIGNING_PUBLIC_KEY` are set. The service only starts when they match.
2. Copy `ENTITLEMENT_SIGNING_PUBLIC_KEY` into `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY`, as in section 4.
3. Make sure the Android NDK is installed correctly. On the current dev PC, `ndk/26.1.10909125` is incomplete; reinstall it in Android Studio → SDK Tools.
4. Set the release signing variables `RIDEASSIST_UPLOAD_STORE_FILE`, `…_STORE_PASSWORD`, `…_KEY_ALIAS` and `…_KEY_PASSWORD`, then build:
   ```powershell
   cd D:\Projects\Rideassist\android; .\gradlew testDebugUnitTest assembleRelease
   ```
   `testDebugUnitTest` runs `backendIssuedEntitlementVectorVerifiesWithAppCode`, among other tests.
5. **No Vercel change or rebuild is needed** for entitlements.

## 6. Production acceptance test (still to do)

On a phone with the new release APK:
1. In the admin dashboard, go to **Subscription Coupons → Generate Test Coupon**.
2. In the app, sign in, then go to **Redeem Coupon**, enter the code and tap **VERIFY & ACTIVATE**.
3. **Pass:** the success screen shows **This device: VERIFIED**, and ride assistance unlocks.
   **Fail:** "Subscription Activated on Your Account" with **NOT VERIFIED**. This means the APK's key does not match Render's public key; repeat sections 4 and 5.

## 7. Server activation vs. device verification

Coupon redemption reports two facts separately (`useAppStore.redeemCoupon` returns `deviceEntitlement`):
- **Server rejects the code:** an error is shown, and nothing is marked active.
- **Server activates the plan, and the device verifies the signature:** the app shows "Subscription Activated Successfully!" with **VERIFIED**.
- **Server activates the plan, but the device rejects or lacks a signature:** the app shows "Subscription Activated on Your Account" with **NOT VERIFIED**, a warning, and a **Retry verification** button. The device lease is cleared, so ride assistance stays locked. The driver is never told "activation failed" for a code that was actually used.

## 8. Automated tests

| Test | Covers |
|---|---|
| `backend/tests/entitlementSignature.test.ts` (21 tests) | cross-platform vector; the canonical format; P-256 with DER encoding; the export holding only the public key; valid lease; wrong key; corrupted signature; modified `planCode`, `status`, `remainingSeconds`, `expiresAtMs`, grace, `subscriptionId`, `leaseId` and `hasAccess`; wrong account; expired; time used up offline; grace exceeded; no-access lease; wrong algorithm label |
| `backend/tests/renderReadiness.test.ts` | the backend refuses to start with an invalid, RSA or mismatched key pair |
| `android/app/src/test/.../RideAssistNativeTests.kt` → `backendIssuedEntitlementVectorVerifiesWithAppCode` | the **same backend-signed vector** verified by the real app functions; tampered, corrupted, wrong-key and empty-key cases all fail. *Not run on the dev PC because the NDK is broken. The same checks were run in a plain Java (JDK 21) harness: all passed.* |
| `__tests__/redeemCouponEntitlement.test.ts` (6 tests) | the verified, failed, missing-signature, native-error, server-rejected and non-Android outcomes of redemption |
