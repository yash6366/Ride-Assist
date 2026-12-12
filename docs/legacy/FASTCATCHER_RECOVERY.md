# FastCatcher → RideAssist: recovered design (non-automation parts only)

Source: `FastCatcher.apk`.

| Field | Value |
|---|---|
| Package | `com.fastcatcher.app` |
| Version | 3.1.0 (versionCode 14) |
| Build | debug-signed, debuggable |
| SHA-256 | `b4c5ca6f…cad38d` |

Recovered 2026-12-12 by static disassembly (`aapt2`, `apksigner`, `dexdump`). The app was never installed or run.

**Deliberately not recovered:**
- automatic ride acceptance: Accept-button finding, gesture and `input tap` dispatch, "pre-arming" and burst scans;
- the Shizuku shell helper;
- the "anti-detection shield", "stealth" and "hide from Ola" options.

RideAssist keeps the driver in control: it only alerts.

## 1. Architecture (FastCatcher 3.1.0)
| Component | Role | RideAssist equivalent |
|---|---|---|
| `SplashActivity` | Checks the cached subscription, then routes to Login, Profile, Payment or Main. Offers to uninstall the older package `com.fastcatcher.speed` | `AppNavigator` auth gate |
| `LoginActivity` | Google Sign-In only (email as identity) plus a WhatsApp support link | Phone + 4-digit PIN, guest |
| `ProfileActivity` | 10-digit phone + vehicle number (both required) | Profile screen |
| `PaymentActivity` | Manual UPI: QR or deep link `upi://pay?...&am=299.00`, the driver uploads a payment screenshot plus UTR, an admin approves; 1-min cooldown; states `UNPAID / PENDING APPROVAL / EXPIRED` | Website Razorpay checkout → 6-digit activation code |
| `MainActivity` | Scanner switch; permission rows (accessibility, notification access, overlay, battery); filters; subscription banner with remaining days; in-app APK update download and install | Dashboard + Fare Filter + permissions screens |
| `RideHistoryActivity` + `RideDbHelper` | Local list of the last 50 rides | Backend ride history |
| `UberNotificationListenerService` | Wakes the screen and brings Uber to the front on a likely offer | `RideNotificationListenerService` (alert only) |
| `SpeedService` (accessibility) | Reads ride-app screens **and taps Accept** | `RideAssistAccessibilityService` (reads only) |

Only one accessibility service and one notification listener were declared. Supported packages (by substring):
- Uber
- Ola (`com.olacabs.oladriver`)
- Rapido (`rapido` / `captain` / `rider`)
- Namma Yatri (`in.juspay.nammayatri…`, `yatripartner`)
- **Bharat Taxi** (`bharattaxi…`)
- **Jugnoo**

RideAssist does not support Bharat Taxi or Jugnoo.

## 2. Backend API (`https://fastcatcher.store/api`)
| Method / path | Body or query | Used for |
|---|---|---|
| `POST /auth/google` | `email, name, googleId` | Login |
| `GET /user/status?email=` | email in the query string | Subscription state (`isSubscriptionActive`, `status`, `remainingDays`/`daysRemaining`, `planExpiresAt`) |
| `POST /user/profile` | `email, phone, vehicleNumber` | Profile |
| `GET /plans` | — | Plans |
| `GET /settings/payment` | — | `config.upiId`, `config.merchantName` |
| `POST /payment/submit` | `email, planId, transactionRef` | UTR submission |
| `POST /payment/proof` | `screenshotBase64, mimeType` | Screenshot upload |
| `GET /settings/app-version` | — | `latestVersionName, updateUrl, updateMessage, forceUpdate` |

Weaknesses in the old design that RideAssist already avoids:
- No auth token. The subscription state is looked up by email alone, and the email is sent in the URL.
- The client trusts a cached `cached_sub_active` flag.
- Payment approval is manual.
- The payee UPI ID and the support WhatsApp number are hardcoded in the APK.
- The APK self-updates from a URL (`REQUEST_INSTALL_PACKAGES`).

## 3. Local data
- **SharedPreferences `RideFilters`:**
  - `min_price` (default 40), `max_price` (10000), `max_pickup` (0 = off; km);
  - `user_email`, `user_name`, `user_phone`, `user_vehicle`;
  - `is_active`, `cached_sub_active`;
  - `payment_cooldown_end`, `payment_awaiting_proof`.
- **SQLite `SpeedCatcherRides.db`:**
  `CREATE TABLE rides (id INTEGER PRIMARY KEY AUTOINCREMENT, platform TEXT, price TEXT, distance TEXT, pickup TEXT, drop_loc TEXT, status TEXT, time TEXT)`.
  Only the newest 50 rows are kept.

## 4. Detection and parsing rules worth comparing
These are FastCatcher's **assumptions**. They are not verified notification formats; check them against real captures (`tools/notification-capture/`) before relying on them.

| FastCatcher rule | RideAssist today | Gap? |
|---|---|---|
| Fare: `₹/rs/inr` **before or after** the number: `(?:₹\|rs\.?\|inr)\s*N \| N\s*(?:₹\|rs\.?\|inr)` | Prefix ₹/rs/inr; suffix only for `rupees/rs/inr` | **Yes:** `150 ₹` is not read |
| Total fare = `₹A + ₹B` (base + customer-added extra); "customer added ₹X extra" text | `+` treated as a sign, not a sum | **Yes:** probably under-reads the fare (needs real samples) |
| Distance: `N (km\|k.m\|kms\|m\|meters)`; metres converted | km/kms/m; separate pickup and trip legs (Phase 2) | Minor: `k.m` and `meters` spellings |
| Non-offer states ignored: online/offline, finding trips, earnings, wallet, document, update available | Covered by `NON_RIDE_REGEX` and screen-noise lines | No |
| Post-acceptance screens ignored: arrived, go to pickup, OTP, start trip/ride, navigating, en route, picking up, drop off, call customer | Not in `NON_RIDE_REGEX` | **Yes:** an in-trip notification or screen with a fare could be read as a new offer |
| Hindi/Marathi unit words: `किमी` (km), `मिनट` (min) | English only | **Yes** |
| `isAddress`: a line is a location only if it isn't a UI label (pickup, drop, price, cash, card, auto, mini, prime, bike, upi, …) and isn't "accept in N sec" | `cleanLocationSegment` + noise regexes | Partial |
| Wake the screen on an offer (`FastCatcher::UberWake`) | Overlay + high-priority notification; no wake lock | Design choice |

## 5. Carried over (2026-12-12, `RideAssistFareParser.kt`)
1. **Done:** a ₹ after the amount (`150 ₹`) is read as the fare.
2. **Done:** base fare plus a customer-added extra (`₹120 + ₹20`) is summed (₹140), and the filters compare against the sum. Ranges (`₹210 - ₹260`) still use the lower bound.
3. **Done:** post-acceptance wording (go to pickup, arrived, OTP, start/end trip, en route, drop off the rider, …) means "not a new offer". The exception is when the same text also has request or Accept wording, so a back-to-back offer during a trip is still detected.
4. **Done:** Hindi/Marathi units: `किमी`, `कि.मी.`, `किलोमीटर`, `मीटर`, `मिनट`, `मिनिटे`, `घंटे`, `तास`.

Covered by 6 synthetic tests in `RideAssistPhase2DetectionTests` (all pass). **None are confirmed against real notifications yet.**

Product ideas to consider separately:
- Bharat Taxi and Jugnoo support (needs real package names and captures);
- a local "last 50 rides" view that works offline;
- a forced-update check, which RideAssist's `APP_RELEASE_*` settings already partly cover.
