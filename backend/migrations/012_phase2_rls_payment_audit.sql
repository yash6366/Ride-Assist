-- RideAssist Migration 012: Phase 2 Append-Only RLS for payment_audit_logs
-- Strictly additive migration preserving migrations 001–011 untouched.

ALTER TABLE payment_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payment_audit_logs_select_own ON payment_audit_logs;
DROP POLICY IF EXISTS payment_audit_logs_insert_system ON payment_audit_logs;

-- Drivers can read audit records only for their own payments; admins/system_auth can inspect all
CREATE POLICY payment_audit_logs_select_own ON payment_audit_logs
  FOR SELECT
  USING (
    user_id = rideassist_current_user_id()
    OR rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

-- Only trusted backend system_auth / admin contexts may append audit records (never arbitrary drivers)
CREATE POLICY payment_audit_logs_insert_system ON payment_audit_logs
  FOR INSERT
  WITH CHECK (
    rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

-- Append-only privilege model: grant ONLY SELECT and INSERT (no UPDATE or DELETE) to rideassist_app
REVOKE ALL ON TABLE payment_audit_logs FROM rideassist_app;
GRANT SELECT, INSERT ON TABLE payment_audit_logs TO rideassist_app;
