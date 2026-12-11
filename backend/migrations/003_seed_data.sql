-- RideAssist Migration 003: Idempotent Seed Data (Supported Platforms & Subscription Plans)

INSERT INTO supported_platforms (
  slug, name, android_package_name, integration_mode,
  notification_format_verified, integration_disclosure, brand_color, display_order
)
VALUES
  (
    'uber',
    'Uber Driver',
    'com.ubercab.driver',
    'notification_listener',
    FALSE,
    'Companion notification mode only (no official Uber dispatch API). Reads fare text only from Android notifications you permit and opens Uber Driver for manual acceptance. Real-device notification format verification pending.',
    '#111827',
    1
  ),
  (
    'rapido',
    'Rapido Captain',
    'com.rapido.rider',
    'notification_listener',
    FALSE,
    'Companion notification mode only (no official Rapido API). Evaluates permitted notifications against your minimum fare and hands off to Rapido Captain for manual confirmation. Real-device format verification pending.',
    '#F59E0B',
    2
  ),
  (
    'namma_yatri',
    'Namma Yatri Driver',
    'in.juspay.nammayatripartner',
    'notification_listener',
    FALSE,
    'Companion notification mode only (no official ONDC/Namma Yatri API integration). Never auto-accepts rides or modifies the Namma Yatri app. Real-device notification format verification pending.',
    '#16A34A',
    3
  ),
  (
    'ola',
    'Ola Driver',
    'com.olacabs.oladriver',
    'notification_listener',
    FALSE,
    'Companion notification mode only (no official Ola API). Highlights fare-eligible notifications when permitted by Android Notification Access. Real-device format verification pending.',
    '#65A30D',
    4
  ),
  (
    'indrive',
    'inDrive Driver',
    'sinet.startup.inDriver',
    'notification_listener',
    FALSE,
    'Companion notification mode only (no official inDrive API). Compares notified offers against your configured minimum fare. Real-device format verification pending.',
    '#22C55E',
    5
  )
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  android_package_name = EXCLUDED.android_package_name,
  integration_mode = EXCLUDED.integration_mode,
  integration_disclosure = EXCLUDED.integration_disclosure,
  brand_color = EXCLUDED.brand_color,
  display_order = EXCLUDED.display_order;

INSERT INTO subscription_plans (
  code, name, description, billing_cycle, price_inr, price_paise, duration_hours, features
)
VALUES
  (
    'free_trial_24h',
    '24-Hour Free Trial',
    'Full companion access for 24 hours after your first verified registration. No payment required.',
    'trial',
    0,
    0,
    24,
    '["Minimum fare filtering across enabled apps", "Floating assistant overlay", "Real-time eligible ride notifications", "24-hour full evaluation window"]'::jsonb
  ),
  (
    'monthly_199',
    'Monthly Pro',
    'Flexible 30-day driver companion subscription billed at ₹199/month.',
    'monthly',
    199,
    19900,
    720,
    '["Unlimited minimum fare filtering", "Draggable floating assistant panel", "Multi-platform notification alerts", "Daily, weekly & monthly ride opportunity analytics", "Priority support"]'::jsonb
  ),
  (
    'yearly_1999',
    'Yearly Pro',
    'Best value annual plan at ₹1,999/year — save ₹389 compared to monthly billing.',
    'yearly',
    1999,
    199900,
    8760,
    '["Everything in Monthly Pro", "Save ₹389 every year", "365 days uninterrupted companion coverage", "Priority driver support tickets"]'::jsonb
  )
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  billing_cycle = EXCLUDED.billing_cycle,
  price_inr = EXCLUDED.price_inr,
  price_paise = EXCLUDED.price_paise,
  duration_hours = EXCLUDED.duration_hours,
  features = EXCLUDED.features;
