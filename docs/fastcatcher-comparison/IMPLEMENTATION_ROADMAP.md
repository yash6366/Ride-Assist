# Implementation roadmap

## P0: blocks release, critical
| Item | Owner action | Status |
|---|---|---|
| Real notification captures for Uber, Ola and Rapido (`tools/notification-capture/`) | Connect a phone with the ride apps | Pending (needs a device) |
| Device matrix: Samsung, Xiaomi, Oppo, Vivo; Android 8–16 | Run `REAL_DEVICE_TEST_PLAN.md` | Pending |
| APK built with `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY` | Provide the key at build time | Pending |
| Migrations 028 and 029 on a real PostgreSQL; deploy order: migrations → backend → website | DB credentials | Pending |

## P1: essential
| Item | Status |
|---|---|
| Open the ride app's own offer notification (tap-free fast path) | **Done this session** |
| Offline buffering of detected offers + batch flush | **Done this session** |
| React Navigation 7 upgrade (npm advisories) | Pending |
| Smart Match decisions, authorized-only acceptance, server rule alignment | Done (earlier this session) |

## P2: advanced
| Item | Status |
|---|---|
| Earnings per hour + minimum hourly filter | **Done this session** |
| Saved filter profiles / presets (switchable) | Pending. Store as JSONB in `ride_preferences`; apply via the existing `PATCH /rides/preferences`. |
| Exclusion zones (area blocklist on pickup/drop) | Pending |
| On-device profiling (battery, latency) | Pending (needs a device) |

## P3: optional
| Item | Status |
|---|---|
| Bharat Taxi / Jugnoo parsers | **Skipped** (owner decision, 2026-12-12). Revisit only with exact driver-app package names and real captures. |
| On-phone history view (offline) | **Done:** last 50 detected offers per user |
| Native connectivity trigger for flushing (`NetworkCallback`) | Pending. The current triggers are app foreground and each new offer. |
| Countdown on the bubble from the stated offer expiry | Pending |

**Will not do:** automated tapping, accessibility gestures, Shizuku shell input, anti-detection. Acceptance stays behind `AuthorizedPlatformBoundary`, which requires written authorization and sandbox evidence.
