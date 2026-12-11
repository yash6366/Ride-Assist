-- RideAssist Migration 023: WhatsApp delivery log for website coupon codes
-- Strictly additive. One row per delivery attempt target (buyer or each admin number).

CREATE TABLE IF NOT EXISTS coupon_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id UUID NOT NULL REFERENCES subscription_coupons(id) ON DELETE CASCADE,
  channel VARCHAR(20) NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp')),
  recipient_type VARCHAR(10) NOT NULL CHECK (recipient_type IN ('buyer', 'admin')),
  recipient VARCHAR(32) NOT NULL,
  status VARCHAR(10) NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
  provider VARCHAR(20) NOT NULL,
  provider_message_id VARCHAR(200),
  error_message TEXT,
  triggered_by VARCHAR(20) NOT NULL DEFAULT 'system' CHECK (triggered_by IN ('system', 'admin_resend')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coupon_notifications_coupon ON coupon_notifications (coupon_id, created_at DESC);
