-- RideAssist Migration 006: FORCE ROW LEVEL SECURITY & Trigger for driver_vehicles
-- Executed on PostgreSQL 15+ / Supabase (skipped in hermetic pg-mem unit tests).

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE driver_vehicles TO rideassist_app;

ALTER TABLE driver_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE driver_vehicles FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS driver_vehicles_owner_select ON driver_vehicles;
CREATE POLICY driver_vehicles_owner_select ON driver_vehicles
  FOR SELECT TO rideassist_app
  USING (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth());

DROP POLICY IF EXISTS driver_vehicles_owner_insert ON driver_vehicles;
CREATE POLICY driver_vehicles_owner_insert ON driver_vehicles
  FOR INSERT TO rideassist_app
  WITH CHECK (user_id = rideassist_current_user_id() OR rideassist_is_system_auth());

DROP POLICY IF EXISTS driver_vehicles_owner_update ON driver_vehicles;
CREATE POLICY driver_vehicles_owner_update ON driver_vehicles
  FOR UPDATE TO rideassist_app
  USING (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth())
  WITH CHECK (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth());

DROP POLICY IF EXISTS driver_vehicles_owner_delete ON driver_vehicles;
CREATE POLICY driver_vehicles_owner_delete ON driver_vehicles
  FOR DELETE TO rideassist_app
  USING (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth());

DROP TRIGGER IF EXISTS trg_driver_vehicles_updated_at ON driver_vehicles;
CREATE TRIGGER trg_driver_vehicles_updated_at
  BEFORE UPDATE ON driver_vehicles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
