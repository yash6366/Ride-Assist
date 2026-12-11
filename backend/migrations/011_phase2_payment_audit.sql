-- RideAssist Migration 011: Phase 2 Append-Only Payment Audit Trail
-- Strictly additive migration preserving migrations 001–010 untouched.

CREATE TABLE IF NOT EXISTS payment_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID REFERENCES payment_transactions(id) ON DELETE SET NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  razorpay_order_id VARCHAR(120),
  razorpay_payment_id VARCHAR(120),
  event_type VARCHAR(60) NOT NULL CHECK (
    event_type IN (
      'order_created',
      'signature_failed',
      'payment_captured',
      'payment_failed',
      'webhook_captured',
      'webhook_failed',
      'refund_initiated',
      'refund_processed',
      'refund_failed',
      'dispute_created'
    )
  ),
  actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('driver', 'webhook', 'admin', 'system')),
  actor_id UUID,
  previous_status VARCHAR(40),
  new_status VARCHAR(40),
  amount_paise INTEGER CHECK (amount_paise IS NULL OR amount_paise >= 0),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_audit_tx ON payment_audit_logs(transaction_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_audit_user ON payment_audit_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_audit_order ON payment_audit_logs(razorpay_order_id);
CREATE INDEX IF NOT EXISTS idx_payment_audit_event ON payment_audit_logs(event_type, created_at DESC);
