-- RideAssist Migration 020: Row-Level Security for Subscription Coupons
-- Strictly additive migration preserving migrations 001–019 untouched.

ALTER TABLE subscription_coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_coupons FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS subscription_coupons_select_policy ON subscription_coupons;
DROP POLICY IF EXISTS subscription_coupons_insert_policy ON subscription_coupons;
DROP POLICY IF EXISTS subscription_coupons_update_policy ON subscription_coupons;

-- Only admins and trusted backend system_auth contexts can read coupon records;
-- drivers can never query subscription_coupons directly.
CREATE POLICY subscription_coupons_select_policy ON subscription_coupons
  FOR SELECT
  USING (
    rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

-- Only trusted backend system_auth may issue coupons after payment verification
CREATE POLICY subscription_coupons_insert_policy ON subscription_coupons
  FOR INSERT
  WITH CHECK (
    rideassist_is_system_auth()
  );

-- Only trusted backend system_auth (redemption) or admins (revocation) may update coupon state
CREATE POLICY subscription_coupons_update_policy ON subscription_coupons
  FOR UPDATE
  USING (
    rideassist_is_admin()
    OR rideassist_is_system_auth()
  )
  WITH CHECK (
    rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

-- Restrict rideassist_app privileges: no DELETE allowed on financial/coupon records
REVOKE ALL ON TABLE subscription_coupons FROM rideassist_app;
GRANT SELECT, INSERT, UPDATE ON TABLE subscription_coupons TO rideassist_app;
