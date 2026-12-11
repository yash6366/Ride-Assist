-- RideAssist Migration 024: RLS for coupon WhatsApp delivery log
-- Contains buyer phone numbers and delivery outcomes: admins and the trusted backend only.

ALTER TABLE coupon_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE coupon_notifications FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS coupon_notifications_select_policy ON coupon_notifications;
DROP POLICY IF EXISTS coupon_notifications_insert_policy ON coupon_notifications;

CREATE POLICY coupon_notifications_select_policy ON coupon_notifications
  FOR SELECT
  USING (rideassist_is_admin() OR rideassist_is_system_auth());

CREATE POLICY coupon_notifications_insert_policy ON coupon_notifications
  FOR INSERT
  WITH CHECK (rideassist_is_system_auth());

-- Append-only audit trail: no UPDATE/DELETE for the application role
REVOKE ALL ON TABLE coupon_notifications FROM rideassist_app;
GRANT SELECT, INSERT ON TABLE coupon_notifications TO rideassist_app;
