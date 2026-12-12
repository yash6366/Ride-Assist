# RideAssist Platform Compatibility Matrix

**Audit Date:** 2026-12-12  
**Policy:** Automatic acceptance is marked **Supported** *only* when an official platform API exists, is documented, and RideAssist holds verified partner/network authorization and sandbox/production credentials. No platform is marked supported based on assumptions, private APIs, or UI automation.

## 1. Platform Capability Matrix

| Platform | Package ID(s) | Ride Detection | Manual Acceptance | Official Automatic Acceptance | Authorization / API Verification Summary |
|---|---|---|---|---|---|
| **Uber Driver** (`uber`) | `com.ubercab.driver` | Supported (Notification + Accessibility Companion) | Supported (PendingIntent / App Launch) | **Not Supported** | Uber Drivers API (`GET /v1/partners/me`, `/trips`, `/payments`) is strictly read-only. No official endpoint exists for third-party apps to accept or reject live dispatch offers. |
| **Ola Partner** (`ola`) | `com.olacabs.oladriver` | Supported (Notification + Accessibility Companion) | Supported (PendingIntent / App Launch) | **Not Supported** | Ola Developer Platform provides invite-only consumer/affiliate APIs. No driver-side dispatch or offer acceptance API is exposed to third-party apps. |
| **Rapido Captain** (`rapido`) | `com.rapido.rider`, `com.rapido.captain` | Supported (Notification + Accessibility Companion) | Supported (PendingIntent / App Launch) | **Not Supported** | Rapido does not expose a public or partner Captain API for programmatic ride acceptance. |
| **Namma Yatri Partner** (`namma_yatri`) | `in.juspay.nammayatripartner` | Supported (Notification + Accessibility Companion) | Supported (PendingIntent / App Launch) | **Not Authorized (Candidate)** | Built on ONDC/Beckn mobility specifications (`select` / `confirm` lifecycle on BPP), but RideAssist does not currently hold ONDC Network Participant onboarding or BPP partner credentials. Remains `NOTIFICATION_COMPANION_ONLY` until formally onboarded and verified. |
| **inDrive** (`indrive`) | `sinet.startup.inDriver` | Supported (Notification + Accessibility Companion) | Supported (PendingIntent / App Launch) | **Not Supported** | No official third-party driver offer acceptance API available. |
| **Porter Partner** (`porter`) | `com.theporter.android.driverapp` | Supported (Notification + Accessibility Companion) | Supported (PendingIntent / App Launch) | **Not Supported** | No official third-party driver offer acceptance API available. |
| **Swiggy / Zomato** (`swiggy`, `zomato`) | N/A | Not Supported | Not Supported | **Not Supported** | Explicitly classified as `ASSESSED_NOT_SUPPORTED` (food delivery; out of scope). |

## 2. Architectural Implications

1. **Production Default:** All 6 ride platforms operate in `NOTIFICATION_COMPANION_ONLY` mode (`supportsOfficialApi = false`, `supportsAuthorizedAcceptance = false`).
2. **Provider Selection:**
   - Platforms with no official API (`uber`, `ola`, `rapido`, `indrive`, `porter`) resolve to `UnsupportedAcceptanceProvider` (which delegates to `ManualAcceptanceProvider` when the driver taps to open the offer).
   - `namma_yatri` also resolves to `UnsupportedAcceptanceProvider` in production until an `OfficialAcceptanceProvider` is registered with verified `AuthorizationEvidence` (`documentRef`, `verifiedOnIsoDate`, `sandboxVerified = true`, and active server-side credentials).
3. **Strict Safety Boundary:** RideAssist never uses simulated accessibility taps (`ACTION_CLICK`, `dispatchGesture`), Shizuku shell commands, hidden overlays, or undocumented private APIs to accept rides.
