-- RideAssist Migration 019: Website Payments & Six-Digit Coupon Subscription System
-- Strictly additive migration preserving migrations 001–018 untouched.

-- 1. Allow website payment transactions & refunds before a RideAssist user account is linked
ALTER TABLE payment_transactions
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE payment_transactions
  ADD COLUMN IF NOT EXISTS source VARCHAR(20) NOT NULL DEFAULT 'app'
    CHECK (source IN ('app', 'website'));

ALTER TABLE payment_transactions
  ADD COLUMN IF NOT EXISTS customer_name VARCHAR(120);

ALTER TABLE payment_transactions
  ADD COLUMN IF NOT EXISTS customer_email VARCHAR(255);

ALTER TABLE payment_transactions
  ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(24);

ALTER TABLE payment_refunds
  ALTER COLUMN user_id DROP NOT NULL;

-- 2. Subscription Coupons table (1-to-1 with verified payment transactions)
CREATE TABLE IF NOT EXISTS subscription_coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_code_hash VARCHAR(128) NOT NULL UNIQUE,
  coupon_code_encrypted TEXT NOT NULL,
  payment_transaction_id UUID NOT NULL UNIQUE REFERENCES payment_transactions(id) ON DELETE RESTRICT,
  razorpay_order_id VARCHAR(120) NOT NULL UNIQUE,
  razorpay_payment_id VARCHAR(120) NOT NULL UNIQUE,
  user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  subscription_plan_id UUID NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
  subscription_id UUID REFERENCES user_subscriptions(id) ON DELETE SET NULL,
  coupon_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
    CHECK (coupon_status IN ('ACTIVE', 'REDEEMED', 'EXPIRED', 'REVOKED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  redeemed_at TIMESTAMPTZ,
  redeemed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  revoked_at TIMESTAMPTZ,
  revoked_by UUID REFERENCES users(id) ON DELETE SET NULL,
  revocation_reason TEXT,
  CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_subscription_coupons_status
  ON subscription_coupons (coupon_status, expires_at);

CREATE INDEX IF NOT EXISTS idx_subscription_coupons_plan
  ON subscription_coupons (subscription_plan_id);

CREATE INDEX IF NOT EXISTS idx_subscription_coupons_user
  ON subscription_coupons (user_id);

CREATE INDEX IF NOT EXISTS idx_subscription_coupons_created
  ON subscription_coupons (created_at DESC);
