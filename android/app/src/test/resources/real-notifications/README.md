# Real notification fixtures

This folder holds ONLY notifications captured from physical phones with
`tools/notification-capture/capture-ride-notifications.ps1`. Never add hand-written or "example" rows here:
synthetic samples belong in `RideAssistPhase2DetectionTests.kt`.

Each `.tsv` row (tab-separated; `\n`, `\t` and `\\` are escaped) has these columns:

1. package
2. title
3. text
4. bigText
5. subText
6. summaryText
7. expectedFareInr — or `-` for a notification that is not a ride offer
8. expectedPickupKm
9. expectedTripKm
10. note

How the replay test uses the expected columns:
- Fill them from the ride app's own screen at capture time.
- `?` means "not checked" and is never asserted.
- `RideAssistRealNotificationReplayTest` replays every row and fails on any mismatch.

Redact rider names and phone numbers before committing.

Status: **no real captures yet** (as of 2026-12-12).
