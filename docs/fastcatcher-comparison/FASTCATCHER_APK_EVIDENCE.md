# FastCatcher APK evidence

**APK**

| Field | Value |
|---|---|
| File | `D:\Downloads\FastCatcher.apk` (7,497,463 bytes) |
| SHA-256 | `b4c5ca6f904c7f071fd6873de1c008f8efc38bf030da1ca189e73f80a6cad38d` |
| Package | `com.fastcatcher.app` 3.1.0 (versionCode 14) |
| SDK levels | minSdk 24, targetSdk 35 |

**Method:** static analysis only, using `aapt2 dump badging/xmltree` and `dexdump`. The APK was never installed or run. The same file was examined earlier on 2026-12-12 (`docs/legacy/FASTCATCHER_RECOVERY.md`), and today's manifest dump re-confirmed it.

**Evidence levels used below:**
- **CONFIRMED**: seen in the manifest, or as a call or field inside a named app class.
- **STRING ONLY**: only a string or name was seen.
- **NOT VERIFIED**: no evidence either way.

**Not analysed, by decision:** how FastCatcher finds and taps the ride app's Accept button, its Shizuku shell helper, its "pre-arm"/burst scanning, and its "anti-detection shield". This report records only that these exist. It does not describe how they work. RideAssist will not rebuild them.

## 1. Manifest (CONFIRMED, re-checked today)

| Item | Value | Note |
|---|---|---|
| `android:debuggable` | **true** | Debug build distributed to users |
| `allowBackup` | **true** | App data, including the email and cached subscription flag, can be pulled via `adb backup` on older Android |
| `usesCleartextTraffic` | **true** | HTTP allowed |
| Permissions | INTERNET, ACCESS_NETWORK_STATE, SYSTEM_ALERT_WINDOW, REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, **REQUEST_INSTALL_PACKAGES**, WAKE_LOCK, read/write external storage (≤ API 28), **Shizuku API_V23** | Can self-install APK updates. Uses Shizuku. |
| Activities | Splash (launcher), **Login (exported=true)**, Profile, Payment, Main, RideHistory | |
| Services | `SpeedService` (AccessibilityService), `UberNotificationListenerService` | **No foreground service of its own.** `startForeground` appears only in the androidx library. |
| Providers | `rikka.shizuku.ShizukuProvider` (exported), FileProvider, androidx startup | |

## 2. Components

| Class | Evidence | Role |
|---|---|---|
| `SplashActivity` | CONFIRMED | Routes on the cached subscription flag |
| `LoginActivity` | CONFIRMED | Google Sign-In only |
| `ProfileActivity` | CONFIRMED | Phone + vehicle number |
| `PaymentActivity` | CONFIRMED | Manual UPI + screenshot/UTR upload, admin approval |
| `MainActivity` | CONFIRMED | Scanner switch, permission rows, filters (min price, max price, max pickup), in-app update |
| `RideHistoryActivity`, `RideAdapter`, `RideItem`, `RideDbHelper` | CONFIRMED | Local SQLite `rides` table, newest 50 rows |
| `ApiClient` | CONFIRMED | `https://fastcatcher.store/api` (endpoints in the recovery doc §2) |
| `UberNotificationListenerService` | CONFIRMED | Reads offers. Acquires a **wake lock** (`PowerManager.newWakeLock`) and brings the ride app forward. |
| `SpeedService` | CONFIRMED | Accessibility service. Reads ride screens and performs automated acceptance (not analysed). It is the only app class that calls `WindowManager.addView`, so its overlay window lives inside the automation service. |
| `ShizukuHelper` | CONFIRMED (exists) | Shell-command helper (not analysed) |

## 3. Capabilities

| Capability | Status | Evidence |
|---|---|---|
| Notification-based detection | CONFIRMED | Listener service + parsing rules (recovery doc §4) |
| Accessibility-based detection | CONFIRMED | `SpeedService` reads window content |
| Platform matching | CONFIRMED | Package substrings: Uber, Ola, Rapido, Namma Yatri, Bharat Taxi, Jugnoo |
| Fare extraction | CONFIRMED | ₹/rs/inr before or after the amount; `₹A + ₹B` summed |
| Distance extraction | CONFIRMED | km/kms/k.m/m/meters; metres converted |
| Pickup / drop extraction | CONFIRMED (heuristic) | `isAddress` label filter |
| Hindi/Marathi units | CONFIRMED | किमी, मिनट |
| Post-acceptance screens ignored | CONFIRMED | arrived, OTP, start trip, … |
| Min fare / max fare / max pickup filters | CONFIRMED | Prefs `min_price` (40), `max_price` (10000), `max_pickup` (0 = off) |
| Min/max **trip** distance filter | **MISSING** | No pref key found |
| ₹/km, duration, route, category filters | **MISSING** | No pref keys found |
| Best-fare ranking | **NOT VERIFIED** | No scoring code identified |
| Duplicate-offer suppression | **NOT VERIFIED** | Not established from the bytecode reviewed |
| Acceptance outcome verification | NOT VERIFIED | Lives in the automation path (not analysed) |
| Ride history | CONFIRMED | Local only; 50 rows; text columns for price and distance |
| Background keep-alive | CONFIRMED (partial) | Battery-optimisation request + wake lock. No foreground service, no network callback, no app-level JobScheduler or WorkManager. |
| Subscription | CONFIRMED | Server looks up status by email in the query string, with no auth token. The client caches `cached_sub_active`. |
| Payments | CONFIRMED | Manual UPI with admin approval |
| App updates | CONFIRMED | Downloads and installs an APK from a server URL |
| Automated acceptance | CONFIRMED (exists) | Not analysed. Not reproduced. |

## 4. Limits of this evidence
- No runtime observation. Whether any of this works on current Uber/Ola/Rapido builds is **NOT VERIFIED**.
- The parsing rules are FastCatcher's assumptions, not verified notification formats.
- No credentials, personal data or proprietary code were copied into RideAssist. The UPI ID, WhatsApp number and Google client ID found in the APK are deliberately left out of every document.
