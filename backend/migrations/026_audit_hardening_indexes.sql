-- RideAssist Migration 026: Audit hardening indexes
-- Strictly additive & idempotent. Compatible with both PostgreSQL and pg-mem.

-- Ensure website payment idempotency keys are unique even when user_id IS NULL
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_tx_website_idempotency
  ON payment_transactions (idempotency_key)
  WHERE source = 'website' AND idempotency_key IS NOT NULL;

-- Support fast chronological admin listing and pagination
CREATE INDEX IF NOT EXISTS idx_payment_transactions_created_at_desc
  ON payment_transactions (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ride_activity_created_at_desc
  ON ride_activity (created_at DESC);
