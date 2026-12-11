-- RideAssist Migration 016: Phase 4 FORCE ROW LEVEL SECURITY & Platform Health Seeds
-- Strictly additive migration preserving migrations 001–015 untouched.

ALTER TABLE opportunity_decision_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE opportunity_decision_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS opp_decision_events_owner_select ON opportunity_decision_events;
DROP POLICY IF EXISTS opp_decision_events_owner_insert ON opportunity_decision_events;
DROP POLICY IF EXISTS opp_decision_events_owner_delete ON opportunity_decision_events;

CREATE POLICY opp_decision_events_owner_select ON opportunity_decision_events
  FOR SELECT
  USING (
    user_id = rideassist_current_user_id()
    OR rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

CREATE POLICY opp_decision_events_owner_insert ON opportunity_decision_events
  FOR INSERT
  WITH CHECK (
    user_id = rideassist_current_user_id()
    OR rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

CREATE POLICY opp_decision_events_owner_delete ON opportunity_decision_events
  FOR DELETE
  USING (
    user_id = rideassist_current_user_id()
    OR rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

GRANT SELECT, INSERT, DELETE ON TABLE opportunity_decision_events TO rideassist_app;

ALTER TABLE notification_delivery_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_delivery_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notif_delivery_logs_owner_select ON notification_delivery_logs;
DROP POLICY IF EXISTS notif_delivery_logs_owner_insert ON notification_delivery_logs;
DROP POLICY IF EXISTS notif_delivery_logs_owner_delete ON notification_delivery_logs;

CREATE POLICY notif_delivery_logs_owner_select ON notification_delivery_logs
  FOR SELECT
  USING (
    user_id = rideassist_current_user_id()
    OR rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

CREATE POLICY notif_delivery_logs_owner_insert ON notification_delivery_logs
  FOR INSERT
  WITH CHECK (
    user_id = rideassist_current_user_id()
    OR rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

CREATE POLICY notif_delivery_logs_owner_delete ON notification_delivery_logs
  FOR DELETE
  USING (
    user_id = rideassist_current_user_id()
    OR rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

GRANT SELECT, INSERT, DELETE ON TABLE notification_delivery_logs TO rideassist_app;

ALTER TABLE platform_health_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_health_metrics FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_health_metrics_read_all ON platform_health_metrics;
DROP POLICY IF EXISTS platform_health_metrics_admin_write ON platform_health_metrics;
DROP POLICY IF EXISTS platform_health_metrics_admin_update ON platform_health_metrics;

CREATE POLICY platform_health_metrics_read_all ON platform_health_metrics
  FOR SELECT
  USING (
    rideassist_current_user_id() IS NOT NULL
    OR rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

CREATE POLICY platform_health_metrics_admin_write ON platform_health_metrics
  FOR INSERT
  WITH CHECK (
    rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

CREATE POLICY platform_health_metrics_admin_update ON platform_health_metrics
  FOR UPDATE
  USING (
    rideassist_is_admin()
    OR rideassist_is_system_auth()
  )
  WITH CHECK (
    rideassist_is_admin()
    OR rideassist_is_system_auth()
  );

GRANT SELECT, INSERT, UPDATE ON TABLE platform_health_metrics TO rideassist_app;

INSERT INTO platform_health_metrics (
  platform_slug,
  platform_name,
  package_names,
  integration_mode,
  supports_notification_detection,
  supports_official_api,
  integration_status,
  parser_version,
  parser_status,
  supported_fields
)
VALUES
  ('uber', 'Uber Driver', '["com.ubercab.driver"]'::jsonb, 'notification_companion_only', TRUE, FALSE, 'companion_only', 'phase4-v1.0.0', 'unverified_live', '["fare","pickup","destination","distance","duration"]'::jsonb),
  ('rapido', 'Rapido Captain', '["com.rapido.rider","com.rapido.captain"]'::jsonb, 'notification_companion_only', TRUE, FALSE, 'companion_only', 'phase4-v1.0.0', 'unverified_live', '["fare","pickup","destination","distance"]'::jsonb),
  ('ola', 'Ola Partner', '["com.olacabs.oladriver"]'::jsonb, 'notification_companion_only', TRUE, FALSE, 'companion_only', 'phase4-v1.0.0', 'unverified_live', '["fare","pickup","destination"]'::jsonb),
  ('namma_yatri', 'Namma Yatri Partner', '["in.juspay.nammayatripartner"]'::jsonb, 'notification_companion_only', TRUE, FALSE, 'companion_only_ondc_candidate', 'phase4-v1.0.0', 'unverified_live', '["fare","pickup","destination","distance"]'::jsonb),
  ('indrive', 'inDrive', '["sinet.startup.inDriver"]'::jsonb, 'notification_companion_only', TRUE, FALSE, 'companion_only', 'phase4-v1.0.0', 'unverified_live', '["fare","pickup","destination"]'::jsonb),
  ('porter', 'Porter Partner', '["com.porter.driver"]'::jsonb, 'notification_companion_only', TRUE, FALSE, 'companion_only', 'phase4-v1.0.0', 'unverified_live', '["fare","pickup","destination","distance"]'::jsonb)
ON CONFLICT (platform_slug) DO NOTHING;
