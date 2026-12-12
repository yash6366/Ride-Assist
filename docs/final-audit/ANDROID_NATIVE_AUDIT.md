# Android Native & React Native Audit

---

## 1. Entitlement & Offline Security (`RideAssistConfigStore.kt`, `RideAssistSecureKeyManager.kt`, `build.gradle`)
- **Verified Fixed:** `hasValidEntitlement` (`RideAssistConfigStore.kt:643-691`) no longer falls back to `isWithinFirst24Hours` or blank `ENTITLEMENT_PUBLIC_KEY`.
- **Cryptographic Verification:** `evaluateEntitlementSnapshot` (`L574-626`) validates `version == 2`, `algorithm == "ES256"`, `expectedUserId == snapshot.userId`, `bootCount`, `expiresAtMs > serverNowMs`, `maxOfflineGraceSeconds`, ECDSA P-256 server signature, and local Android Keystore HMAC tag.
- **Release Signing & Key Pinning (`android/app/build.gradle:95-136`):** Release builds throw `GradleException` if `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY` is blank or release signing properties are missing.

---

## 2. Accessibility Service, Policy & Bridge Issues

1. **CRITICAL — `RideAssistAccessibilityService` vs. Legal/UI Copy (`PF-01`):**
   - `AndroidManifest.xml:70-80` & `ride_assist_accessibility_service.xml:6` declare a system-wide `AccessibilityService` (`packageNames = null`, `canRetrieveWindowContent="true"`).
   - `RideAssistAccessibilityService.kt:288, 365` calls `acceptNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)` on third-party ride apps, and `strings.xml:5` describes automated ride acceptance.
   - Contradicts `FloatingAssistantScreen.tsx:199-200`, `TermsConditionsScreen.tsx:24-25`, and `AuthorizedPlatformBoundary.kt:6-9` ("never uses Accessibility Services or simulated taps").
2. **HIGH — Bridge Signature & Event Type Mismatches (`PF-03`):**
   - `RideAssistNative.ts:63, 270` types `getCurrentRideState(): Promise<string | null>`, whereas `RideAssistModule.kt:448-467` resolves a `WritableMap`.
   - `RideAssistNative.ts:60, 255` passes `reason?: string` to `triggerEmergencyStop`, whereas `RideAssistModule.kt:430` takes 0 arguments.
   - `RideNotificationListenerService.kt:261` emits `receivedAt` as ISO `String`, whereas `RideAssistAccessibilityService.kt:559` emits `receivedAt` as `Double`.
3. **MEDIUM — Direct Boot Crash Risk (`NEW-12`):**
   - `AndroidManifest.xml:88` registers `LOCKED_BOOT_COMPLETED` on `RideAssistBootReceiver` without `android:directBootAware="true"`, while `RideAssistConfigStore.prefs()` (`L110`) uses credential-encrypted `SharedPreferences` (throws `IllegalStateException` before first unlock).
4. **MEDIUM — Android 12–16 Safe Areas & Navigation (`NEW-11`, `PF-08`):**
   - `MainTabNavigator.tsx:25-27` hardcodes `height: 68, paddingBottom: 10` without `useSafeAreaInsets().bottom`.
   - `UIKit.tsx:48` `ScreenContainer` hardcodes `edges={['top', 'bottom']}`, adding extra bottom padding inside `MainTabNavigator`.
   - `FareFilterScreen.tsx:80-82` only syncs `amountInput` after mount; 10 other form fields stay stale if `preferences` updates asynchronously.
5. **MEDIUM — Deep Links (`NEW-14`):** No URL scheme or `NavigationContainer` `linking` config exists.
6. **LOW — Lifecycle & Error Handling (`NEW-25`):** `RideAssistSpeechAndHapticManager.kt:118` `shutdown()` is never called; `openRideApp` `false` return is ignored on 4 screens; `ProfileScreen.tsx:69-71` swallows secondary load errors.
