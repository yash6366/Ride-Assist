-- RideAssist Migration 007: P0 Security Hardening, Refund Ledger, Admin Lockout & Audit Logs
-- Strictly additive migration preserving migrations 001–006 untouched.

-- 1. Admin failed-login lockout columns on users
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS admin_failed_login_attempts INT NOT NULL DEFAULT 0
    CHECK (admin_failed_login_attempts >= 0);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS admin_locked_until TIMESTAMPTZ;

-- 2. Per-refund ledger for accurate cumulative partial-refund tracking & concurrency safety
CREATE TABLE IF NOT EXISTS payment_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES payment_transactions(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  razorpay_refund_id VARCHAR(120) UNIQUE,
  idempotency_key VARCHAR(120),
  amount_paise INT NOT NULL CHECK (amount_paise > 0),
  status VARCHAR(25) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processed', 'failed')),
  reason TEXT,
  initiated_by_admin_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_refunds_tx ON payment_refunds (transaction_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_refunds_tx_idempotency
  ON payment_refunds (transaction_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 3. Immutable admin audit log for sensitive operations
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_admin_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  action VARCHAR(80) NOT NULL,
  target_type VARCHAR(40) NOT NULL,
  target_id VARCHAR(120),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON admin_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_actor ON admin_audit_logs (actor_admin_id, created_at DESC);

-- 4. Normalized ride notification parsing metadata
ALTER TABLE ride_notifications
  ADD COLUMN IF NOT EXISTS extraction_confidence NUMERIC(4, 3);

ALTER TABLE ride_notifications
  ADD COLUMN IF NOT EXISTS parsing_status VARCHAR(30) NOT NULL DEFAULT 'parsed_fare_only';
