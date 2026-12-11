-- RideAssist Migration 001: Complete Initial PostgreSQL Schema
-- Written from scratch for PostgreSQL 15+ and Supabase compatibility.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Migration tracking table
CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(80) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1. users (soft-delete aware with partial unique indexes so deleted accounts can re-register cleanly)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_uid UUID UNIQUE,
  phone_number VARCHAR(24) NOT NULL,
  phone_hash VARCHAR(64) NOT NULL,
  email VARCHAR(255),
  password_hash TEXT,
  role VARCHAR(20) NOT NULL DEFAULT 'driver' CHECK (role IN ('driver', 'admin', 'super_admin')),
  is_phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  fcm_token TEXT,
  last_login_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_active_phone
  ON users (phone_number) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_active_email
  ON users (LOWER(email)) WHERE email IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_users_phone_hash ON users (phone_hash);
CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);

-- 2. otp_verifications (hashed OTPs with purpose binding, attempt limits, expiry, and lockout tracking)
CREATE TABLE IF NOT EXISTS otp_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_number VARCHAR(24) NOT NULL,
  purpose VARCHAR(20) NOT NULL CHECK (purpose IN ('login', 'register')),
  otp_hash VARCHAR(128) NOT NULL,
  attempts INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INT NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_otp_phone_purpose_created
  ON otp_verifications (phone_number, purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_expires_at ON otp_verifications (expires_at);

-- 3. user_sessions (stateful refresh-token rotation + immediate access-token revocation via sid)
CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash VARCHAR(128) NOT NULL UNIQUE,
  device_label VARCHAR(120),
  user_agent VARCHAR(255),
  ip_address VARCHAR(64),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  replaced_by_session_id UUID REFERENCES user_sessions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_sessions_active ON user_sessions (id, user_id) WHERE revoked_at IS NULL;

-- 4. driver_profiles
CREATE TABLE IF NOT EXISTS driver_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  full_name VARCHAR(120) NOT NULL,
  city VARCHAR(80) NOT NULL,
  vehicle_type VARCHAR(30) NOT NULL
    CHECK (vehicle_type IN ('auto', 'bike', 'cab_mini', 'cab_sedan', 'cab_suv', 'ev', 'other')),
  vehicle_number VARCHAR(30),
  preferred_language VARCHAR(16) NOT NULL DEFAULT 'en',
  profile_completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_driver_profiles_city ON driver_profiles (city);

-- 5. supported_platforms (transparent companion disclosure & explicit notification verification flag)
CREATE TABLE IF NOT EXISTS supported_platforms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  android_package_name VARCHAR(160) NOT NULL,
  integration_mode VARCHAR(30) NOT NULL DEFAULT 'notification_listener'
    CHECK (integration_mode IN ('notification_listener', 'official_api', 'manual_companion')),
  notification_format_verified BOOLEAN NOT NULL DEFAULT FALSE,
  integration_disclosure TEXT NOT NULL,
  brand_color VARCHAR(16) NOT NULL DEFAULT '#2563EB',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. user_platform_preferences
CREATE TABLE IF NOT EXISTS user_platform_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform_id UUID NOT NULL REFERENCES supported_platforms(id) ON DELETE CASCADE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  notification_permission_granted BOOLEAN NOT NULL DEFAULT FALSE,
  connection_status VARCHAR(30) NOT NULL DEFAULT 'not_connected'
    CHECK (connection_status IN ('not_connected', 'notification_ready', 'authorized_api', 'disabled')),
  last_event_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, platform_id)
);

CREATE INDEX IF NOT EXISTS idx_user_platform_prefs_user ON user_platform_preferences (user_id);

-- 7. ride_preferences
CREATE TABLE IF NOT EXISTS ride_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  minimum_fare_inr INT NOT NULL DEFAULT 200 CHECK (minimum_fare_inr >= 0 AND minimum_fare_inr <= 50000),
  assistant_active BOOLEAN NOT NULL DEFAULT FALSE,
  floating_overlay_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  sound_alerts_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  vibration_alerts_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  quiet_hours_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  quiet_hours_start VARCHAR(5),
  quiet_hours_end VARCHAR(5),
  theme_mode VARCHAR(12) NOT NULL DEFAULT 'system' CHECK (theme_mode IN ('light', 'dark', 'system')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. ride_notifications
CREATE TABLE IF NOT EXISTS ride_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform_id UUID REFERENCES supported_platforms(id) ON DELETE SET NULL,
  platform_name VARCHAR(80) NOT NULL,
  source_type VARCHAR(30) NOT NULL DEFAULT 'notification_listener'
    CHECK (source_type IN ('notification_listener', 'official_api', 'manual_entry')),
  dedupe_key VARCHAR(128),
  detected_fare_inr NUMERIC(10, 2) NOT NULL CHECK (detected_fare_inr >= 0),
  applied_min_fare_inr INT NOT NULL CHECK (applied_min_fare_inr >= 0),
  is_eligible BOOLEAN NOT NULL,
  pickup_info TEXT,
  drop_info TEXT,
  estimated_distance_km NUMERIC(8, 2),
  estimated_duration_min INT,
  raw_title TEXT,
  notification_timestamp TIMESTAMPTZ,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ride_notifications_user_received
  ON ride_notifications (user_id, received_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ride_notifications_dedupe
  ON ride_notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- 9. ride_activity
CREATE TABLE IF NOT EXISTS ride_activity (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notification_id UUID REFERENCES ride_notifications(id) ON DELETE SET NULL,
  platform_id UUID REFERENCES supported_platforms(id) ON DELETE SET NULL,
  platform_name VARCHAR(80) NOT NULL,
  fare_inr NUMERIC(10, 2) NOT NULL CHECK (fare_inr >= 0),
  status VARCHAR(30) NOT NULL
    CHECK (status IN ('eligible_alerted', 'filtered_below_min', 'opened_in_app', 'driver_marked_completed', 'driver_dismissed')),
  pickup_info TEXT,
  drop_info TEXT,
  estimated_distance_km NUMERIC(8, 2),
  estimated_duration_min INT,
  earnings_verified BOOLEAN NOT NULL DEFAULT FALSE,
  activity_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ride_activity_user_created ON ride_activity (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ride_activity_user_status ON ride_activity (user_id, status);

-- 10. subscription_plans
CREATE TABLE IF NOT EXISTS subscription_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  billing_cycle VARCHAR(20) NOT NULL CHECK (billing_cycle IN ('trial', 'monthly', 'yearly')),
  price_inr INT NOT NULL CHECK (price_inr >= 0),
  price_paise INT NOT NULL CHECK (price_paise >= 0),
  duration_hours INT NOT NULL CHECK (duration_hours > 0),
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. trial_redemptions (prevents free-trial abuse across soft-delete/re-registration)
CREATE TABLE IF NOT EXISTS trial_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_hash VARCHAR(64) NOT NULL UNIQUE,
  first_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. user_subscriptions (ON DELETE RESTRICT preserves financial/entitlement audit history)
CREATE TABLE IF NOT EXISTS user_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  plan_id UUID NOT NULL REFERENCES subscription_plans(id),
  plan_code VARCHAR(40) NOT NULL,
  status VARCHAR(25) NOT NULL
    CHECK (status IN ('trial', 'active', 'expired', 'cancelled', 'refunded', 'pending_payment')),
  starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  cancelled_at TIMESTAMPTZ,
  auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
  renewal_consent_granted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (expires_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user ON user_subscriptions (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_subscriptions_single_active
  ON user_subscriptions (user_id) WHERE status = 'active';

-- 13. payment_transactions (ON DELETE RESTRICT preserves tax & payment records)
CREATE TABLE IF NOT EXISTS payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  subscription_id UUID REFERENCES user_subscriptions(id) ON DELETE SET NULL,
  plan_id UUID NOT NULL REFERENCES subscription_plans(id),
  razorpay_order_id VARCHAR(120) NOT NULL UNIQUE,
  razorpay_payment_id VARCHAR(120) UNIQUE,
  razorpay_signature TEXT,
  amount_paise INT NOT NULL CHECK (amount_paise > 0),
  refunded_amount_paise INT NOT NULL DEFAULT 0 CHECK (refunded_amount_paise >= 0 AND refunded_amount_paise <= amount_paise),
  currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  status VARCHAR(25) NOT NULL DEFAULT 'created'
    CHECK (status IN ('created', 'authorized', 'captured', 'failed', 'refunded', 'partially_refunded')),
  refund_status VARCHAR(25) NOT NULL DEFAULT 'none'
    CHECK (refund_status IN ('none', 'pending', 'processed', 'failed')),
  refund_id VARCHAR(120),
  failure_reason TEXT,
  verified_server_side BOOLEAN NOT NULL DEFAULT FALSE,
  webhook_verified BOOLEAN NOT NULL DEFAULT FALSE,
  paid_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_tx_user ON payment_transactions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_tx_status ON payment_transactions (status, paid_at DESC);

-- 14. razorpay_webhook_events (deduplication & idempotency log)
CREATE TABLE IF NOT EXISTS razorpay_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id VARCHAR(160) NOT NULL UNIQUE,
  event_type VARCHAR(80) NOT NULL,
  payload_hash VARCHAR(64) NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. notification_logs
CREATE TABLE IF NOT EXISTS notification_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel VARCHAR(30) NOT NULL
    CHECK (channel IN ('fcm_push', 'local_eligible_alert', 'subscription_reminder', 'system')),
  title VARCHAR(180) NOT NULL,
  body TEXT NOT NULL,
  delivery_status VARCHAR(25) NOT NULL DEFAULT 'queued'
    CHECK (delivery_status IN ('queued', 'sent', 'delivered', 'failed')),
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_logs_user ON notification_logs (user_id, created_at DESC);

-- 16. support_tickets
CREATE TABLE IF NOT EXISTS support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category VARCHAR(40) NOT NULL
    CHECK (category IN ('billing', 'permissions', 'platforms', 'bug_report', 'account', 'general')),
  subject VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(25) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  priority VARCHAR(20) NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  admin_response TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets (status);

-- Updated-at trigger function (PL/pgSQL — executed on PostgreSQL / Supabase)
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_user_sessions_updated_at ON user_sessions;
CREATE TRIGGER trg_user_sessions_updated_at BEFORE UPDATE ON user_sessions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_driver_profiles_updated_at ON driver_profiles;
CREATE TRIGGER trg_driver_profiles_updated_at BEFORE UPDATE ON driver_profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_supported_platforms_updated_at ON supported_platforms;
CREATE TRIGGER trg_supported_platforms_updated_at BEFORE UPDATE ON supported_platforms FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_user_platform_prefs_updated_at ON user_platform_preferences;
CREATE TRIGGER trg_user_platform_prefs_updated_at BEFORE UPDATE ON user_platform_preferences FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_ride_preferences_updated_at ON ride_preferences;
CREATE TRIGGER trg_ride_preferences_updated_at BEFORE UPDATE ON ride_preferences FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_ride_activity_updated_at ON ride_activity;
CREATE TRIGGER trg_ride_activity_updated_at BEFORE UPDATE ON ride_activity FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_subscription_plans_updated_at ON subscription_plans;
CREATE TRIGGER trg_subscription_plans_updated_at BEFORE UPDATE ON subscription_plans FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_user_subscriptions_updated_at ON user_subscriptions;
CREATE TRIGGER trg_user_subscriptions_updated_at BEFORE UPDATE ON user_subscriptions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_payment_transactions_updated_at ON payment_transactions;
CREATE TRIGGER trg_payment_transactions_updated_at BEFORE UPDATE ON payment_transactions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_support_tickets_updated_at ON support_tickets;
CREATE TRIGGER trg_support_tickets_updated_at BEFORE UPDATE ON support_tickets FOR EACH ROW EXECUTE FUNCTION set_updated_at();
