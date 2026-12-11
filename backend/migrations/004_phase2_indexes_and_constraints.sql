-- RideAssist Migration 004: Phase 2 Idempotency, Subscription Revocation Metadata & Analytics Indexes
-- Strictly additive migration preserving all 16 Phase 1 tables, FORCE ROW LEVEL SECURITY, and ON DELETE RESTRICT.

-- Add order idempotency support to payment_transactions
ALTER TABLE payment_transactions
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(120);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_tx_user_idempotency
  ON payment_transactions (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Add revocation reason audit column to user_subscriptions
ALTER TABLE user_subscriptions
  ADD COLUMN IF NOT EXISTS revoked_reason TEXT;

-- Add IST date-filter and platform lookup indexes on ride_activity
CREATE INDEX IF NOT EXISTS idx_ride_activity_user_date
  ON ride_activity (user_id, activity_date DESC);

CREATE INDEX IF NOT EXISTS idx_ride_activity_user_platform
  ON ride_activity (user_id, platform_name);

-- Add index on razorpay_webhook_events for auditing
CREATE INDEX IF NOT EXISTS idx_webhook_events_type_created
  ON razorpay_webhook_events (event_type, created_at DESC);
