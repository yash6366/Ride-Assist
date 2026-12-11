-- RideAssist Migration 014: Phase 3 FORCE ROW LEVEL SECURITY for ride_opportunities
-- Strictly additive migration preserving migrations 001–013 untouched.

ALTER TABLE ride_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE ride_opportunities FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ride_opportunities_owner_select ON ride_opportunities;
DROP POLICY IF EXISTS ride_opportunities_owner_insert ON ride_opportunities;
DROP POLICY IF EXISTS ride_opportunities_owner_update ON ride_opportunities;
DROP POLICY IF EXISTS ride_opportunities_owner_delete ON ride_opportunities;

CREATE POLICY ride_opportunities_owner_select ON ride_opportunities
  FOR SELECT
  USING (
    user_id = rideassist_current_user_id()
    OR rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

CREATE POLICY ride_opportunities_owner_insert ON ride_opportunities
  FOR INSERT
  WITH CHECK (
    user_id = rideassist_current_user_id()
    OR rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

CREATE POLICY ride_opportunities_owner_update ON ride_opportunities
  FOR UPDATE
  USING (
    user_id = rideassist_current_user_id()
    OR rideassist_is_admin()
    OR rideassist_is_system_auth()
  )
  WITH CHECK (
    user_id = rideassist_current_user_id()
    OR rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

CREATE POLICY ride_opportunities_owner_delete ON ride_opportunities
  FOR DELETE
  USING (
    user_id = rideassist_current_user_id()
    OR rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ride_opportunities TO rideassist_app;
