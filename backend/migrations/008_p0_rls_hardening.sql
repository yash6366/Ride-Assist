-- RideAssist Migration 008: P0 FORCE ROW LEVEL SECURITY for payment_refunds, admin_audit_logs & driver_vehicles alignment
-- Executed on PostgreSQL 15+ / Supabase (skipped in hermetic pg-mem unit tests).

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE payment_refunds TO rideassist_app;
GRANT SELECT, INSERT ON TABLE admin_audit_logs TO rideassist_app;

-- 1. payment_refunds: drivers SELECT own refunds only; mutations strictly admin/system_auth
ALTER TABLE payment_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_refunds FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payment_refunds_select_policy ON payment_refunds;
CREATE POLICY payment_refunds_select_policy ON payment_refunds
  FOR SELECT USING (
    user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth()
  );

DROP POLICY IF EXISTS payment_refunds_admin_write ON payment_refunds;
CREATE POLICY payment_refunds_admin_write ON payment_refunds
  FOR ALL
  USING (rideassist_is_admin() OR rideassist_is_system_auth())
  WITH CHECK (rideassist_is_admin() OR rideassist_is_system_auth());

DROP TRIGGER IF EXISTS trg_payment_refunds_updated_at ON payment_refunds;
CREATE TRIGGER trg_payment_refunds_updated_at
  BEFORE UPDATE ON payment_refunds
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 2. admin_audit_logs: strictly admin/system_auth read & insert; append-only (no update/delete)
ALTER TABLE admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_audit_logs_select_policy ON admin_audit_logs;
CREATE POLICY admin_audit_logs_select_policy ON admin_audit_logs
  FOR SELECT USING (rideassist_is_admin() OR rideassist_is_system_auth());

DROP POLICY IF EXISTS admin_audit_logs_insert_policy ON admin_audit_logs;
CREATE POLICY admin_audit_logs_insert_policy ON admin_audit_logs
  FOR INSERT WITH CHECK (rideassist_is_admin() OR rideassist_is_system_auth());

-- 3. Align driver_vehicles policies with Migration 002 (PUBLIC scope + admin INSERT)
DROP POLICY IF EXISTS driver_vehicles_owner_select ON driver_vehicles;
CREATE POLICY driver_vehicles_owner_select ON driver_vehicles
  FOR SELECT USING (
    user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth()
  );

DROP POLICY IF EXISTS driver_vehicles_owner_insert ON driver_vehicles;
CREATE POLICY driver_vehicles_owner_insert ON driver_vehicles
  FOR INSERT WITH CHECK (
    user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth()
  );

DROP POLICY IF EXISTS driver_vehicles_owner_update ON driver_vehicles;
CREATE POLICY driver_vehicles_owner_update ON driver_vehicles
  FOR UPDATE
  USING (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth())
  WITH CHECK (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth());

DROP POLICY IF EXISTS driver_vehicles_owner_delete ON driver_vehicles;
CREATE POLICY driver_vehicles_owner_delete ON driver_vehicles
  FOR DELETE USING (
    user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth()
  );

-- 4. Guard against invalid comparison methods in ride_notifications
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_ride_notifications_comparison_method'
  ) THEN
    ALTER TABLE ride_notifications
      ADD CONSTRAINT chk_ride_notifications_comparison_method
      CHECK (applied_comparison_method IN ('gte', 'gt', 'eq'));
  END IF;
END
$$;
