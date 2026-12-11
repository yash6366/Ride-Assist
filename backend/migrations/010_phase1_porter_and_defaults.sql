-- RideAssist Migration 010: Phase 1 — Add Porter Partner Platform & Align Minimum Fare Default (₹300)
-- Strictly additive migration preserving migrations 001–009 untouched.

INSERT INTO supported_platforms (
  slug, name, android_package_name, integration_mode,
  notification_format_verified, integration_disclosure, brand_color, display_order
)
VALUES
  (
    'porter',
    'Porter Partner',
    'com.theporter.android.driverapp',
    'notification_listener',
    FALSE,
    'Companion notification mode only (no official Porter driver-dispatch acceptance API). Reads fare text only from permitted Android notifications and opens Porter Partner for manual review. Real-device notification format verification pending.',
    '#1D4ED8',
    6
  )
ON CONFLICT (slug) DO NOTHING;

-- Align database default minimum fare with Mobile & Android default (₹300)
ALTER TABLE ride_preferences
  ALTER COLUMN minimum_fare_inr SET DEFAULT 300;
