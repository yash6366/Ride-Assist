-- RideAssist Migration 025: Admin-generated test coupons
-- Strictly additive. During the Razorpay test phase a super admin can issue a coupon without a
-- payment so the in-app redemption flow can be tested end to end. Such coupons carry
-- issue_source = 'admin_test' and are the ONLY coupons allowed to have no payment link.

ALTER TABLE subscription_coupons ALTER COLUMN payment_transaction_id DROP NOT NULL;
ALTER TABLE subscription_coupons ALTER COLUMN razorpay_order_id DROP NOT NULL;
ALTER TABLE subscription_coupons ALTER COLUMN razorpay_payment_id DROP NOT NULL;

ALTER TABLE subscription_coupons
  ADD COLUMN IF NOT EXISTS issue_source VARCHAR(20) NOT NULL DEFAULT 'payment'
    CHECK (issue_source IN ('payment', 'admin_test'));
ALTER TABLE subscription_coupons ADD COLUMN IF NOT EXISTS issued_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE subscription_coupons ADD COLUMN IF NOT EXISTS issue_note VARCHAR(200);

-- Paid coupons must always stay linked to their verified Razorpay payment
ALTER TABLE subscription_coupons
  ADD CONSTRAINT subscription_coupons_payment_link_chk
    CHECK (
      issue_source = 'admin_test'
      OR (payment_transaction_id IS NOT NULL AND razorpay_order_id IS NOT NULL AND razorpay_payment_id IS NOT NULL)
    );
