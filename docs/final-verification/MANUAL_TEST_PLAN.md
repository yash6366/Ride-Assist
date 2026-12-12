# RideAssist — Manual Real-Device Test Plan (Uber / Ola / Rapido)

Nothing in this plan has been executed yet. Automated tests use **synthetic** notification text; real formats
are unknown until captured with §2. RideAssist never taps Accept: every case below expects the driver to accept
in the ride app themselves.

## 1. Setup (each device)
1. Install the release APK, sign in, start a trial or redeem a code.
2. Grant notification access, accessibility (only after reading the consent screen), overlay ("Display over other
   apps"), notifications (Android 13+), and battery "Unrestricted".
3. Enable only the ride apps under test. Set the filters: min fare ₹150, min ₹/km 15, max trip 20 km, max pickup 3 km.
4. Turn on Diagnostic mode (Settings) so detections are written to the diagnostics log.

## 2. Capturing real notification formats (do this first)
For each app, with Diagnostic mode on, receive at least 5 real requests and export the diagnostics. Record:

- the package name actually installed (unverified today: `com.ubercab.driver`, `com.olacabs.oladriver`,
  `com.rapido.rider` / `com.rapido.captain`);
- the notification title, body and big text, verbatim;
- whether the fare is shown as a single amount or a range;
- the order of pickup and trip distance, the units used (km/m) and the labels;
- whether the request is a heads-up notification, a full-screen intent, or only in-app UI.

Redact rider names and phone numbers, then add each sample as a fixture to
`android/app/src/test/.../RideAssistPhase2DetectionTests.kt`.

## 3. Functional cases (per ride app)
| # | Case | Expected |
|---|---|---|
| F1 | Request above every filter | One alert (overlay + notification). Fare, pickup and trip km match the app's screen |
| F2 | Fare below the minimum | No alert |
| F3 | ₹/km below the minimum (long trip, low fare) | No alert. Check ₹/km uses the **trip** km, not the pickup km |
| F4 | Pickup farther than the max pickup km | No alert |
| F5 | Request with no pickup distance shown, while max pickup is set | No alert; the diagnostics show "incomplete" |
| F6 | Same request visible as both a notification and an on-screen card | **Exactly one** alert |
| F7 | Two different requests within 30 s | Two alerts |
| F8 | Cancellation, "rider waiting", earnings, tip or promo notifications | No alert |
| F9 | Alert shown → tap the overlay | The ride app opens; nothing is accepted automatically |
| F10 | Request expires in the app | The overlay clears within about 45 s |

## 4. Background reliability
| # | Case | Expected |
|---|---|---|
| B1 | Screen off, 4 h online, phone on mobile data | Still alerting at the end. No "RideAssist paused" notice |
| B2 | Swipe RideAssist away from recents | The overlay service restarts (START_STICKY), or a "paused" notice appears within about 1 min of the lease running out |
| B3 | Airplane mode for 35 min | Alerts stop after about 30 min and the "RideAssist paused" notice appears; opening the app resumes |
| B4 | Reboot | No alerts until RideAssist is opened (the lease is bound to the boot). This is by design |
| B5 | Revoke notification access | The app shows "listener disconnected". Re-granting restores alerts without a reinstall |
| B6 | 8-hour shift | Battery drain attributed to RideAssist in Settings → Battery. Record the % per hour |

## 5. Device / Android matrix (minimum)
| OEM / skin | Android | Extra steps to verify |
|---|---|---|
| Samsung / One UI | 13, 14, 15 | Battery → "Unrestricted"; remove the app from "Sleeping apps"; check the overlay on the lock screen |
| Xiaomi / HyperOS (MIUI) | 13, 14 | Autostart ON; Battery saver "No restrictions"; lock the app in recents; "Display pop-up windows while running in background" |
| Oppo / ColorOS (also Realme) | 12, 13, 14 | Auto-launch ON; "Allow background activity"; floating windows permission |
| Vivo / FuntouchOS / OriginOS | 12, 13, 14 | Background power consumption "Allow"; Autostart; floating window permission |
| Stock-like (Pixel / Motorola) | 14, 15, 16 | Baseline; Android 15+ restricted-settings prompt for accessibility on sideloaded APKs |
| Older device | 8–10 | No POST_NOTIFICATIONS; check the overlay permission flow and foreground service start |

Run F1, F6, F8 and B1–B5 on every row, and the full table on at least one device per OEM.

## 6. Unsupported or known-limited scenarios
- Ride offers shown **only** inside the app, with no notification and a custom-drawn (non-accessible) screen: not detectable.
- Accessibility reading while the screen is locked: Android does not deliver window content, so detection relies on notifications.
- Food and parcel apps (Swiggy, Zomato), and ride apps not enabled in settings: ignored by design.
- After a reboot, RideAssist must be opened once before alerts resume.
- Fare ranges: the **lower** bound is used for the filters.
- Multiple simultaneous offers on one screen: only the first fare is read.
- Non-English (Hindi or Kannada) notification text: not supported by the parser.
