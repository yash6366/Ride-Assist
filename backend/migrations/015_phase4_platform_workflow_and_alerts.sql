-- RideAssist Migration 015: Phase 4 Authorized Platform Integration, Driver Workflow & Operational Diagnostics
-- Strictly additive migration preserving migrations 001–014 untouched.
-- Privacy-minimized: never stores raw notification text or personal contact details.

ALTER TABLE ride_preferences
  ADD COLUMN IF NOT EXISTS alert_snoozed_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS alert_snooze_minutes INTEGER NOT NULL DEFAULT 15 CHECK (alert_snooze_minutes BETWEEN 1 AND 240),
  ADD COLUMN IF NOT EXISTS lockscreen_privacy_mode BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS diagnostic_mode_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE ride_opportunities
  ADD COLUMN IF NOT EXISTS driver_status VARCHAR(32) NOT NULL DEFAULT 'DETECTED' CHECK (
    driver_status IN (
      'DETECTED',
      'MATCHED',
      'ALERTED',
      'VIEWED',
      'DISMISSED',
      'SNOOZED',
      'OPENED_PARTNER_APP',
      'ACCEPTED_CONFIRMED',
      'REJECTED_CONFIRMED',
      'OUTCOME_UNKNOWN'
    )
  ),
  ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS opened_partner_app_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS outcome_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS outcome_source VARCHAR(40) CHECK (
    outcome_source IS NULL OR outcome_source IN ('driver_manual', 'official_api', 'system')
  );

CREATE INDEX IF NOT EXISTS idx_ride_opportunities_user_driver_status
  ON ride_opportunities(user_id, driver_status, detected_at DESC);

CREATE TABLE IF NOT EXISTS opportunity_decision_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID NOT NULL REFERENCES ride_opportunities(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  previous_status VARCHAR(32) NOT NULL,
  new_status VARCHAR(32) NOT NULL CHECK (
    new_status IN (
      'DETECTED',
      'MATCHED',
      'ALERTED',
      'VIEWED',
      'DISMISSED',
      'SNOOZED',
      'OPENED_PARTNER_APP',
      'ACCEPTED_CONFIRMED',
      'REJECTED_CONFIRMED',
      'OUTCOME_UNKNOWN'
    )
  ),
  action_source VARCHAR(40) NOT NULL DEFAULT 'driver_manual' CHECK (
    action_source IN ('driver_manual', 'official_api', 'system')
  ),
  notes VARCHAR(240),
  retention_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_opp_decision_events_user
  ON opportunity_decision_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_opp_decision_events_opp
  ON opportunity_decision_events(opportunity_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_opp_decision_events_retention
  ON opportunity_decision_events(retention_expires_at);

CREATE TABLE IF NOT EXISTS notification_delivery_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  opportunity_id UUID REFERENCES ride_opportunities(id) ON DELETE SET NULL,
  platform_slug VARCHAR(40) NOT NULL,
  delivery_channel VARCHAR(40) NOT NULL DEFAULT 'android_notification',
  delivery_status VARCHAR(32) NOT NULL CHECK (
    delivery_status IN ('delivered', 'suppressed_quiet_hours', 'suppressed_snoozed', 'suppressed_score', 'suppressed_permission', 'cancelled_assistant_off', 'failed')
  ),
  suppression_reason VARCHAR(120),
  processing_latency_ms INTEGER CHECK (processing_latency_ms IS NULL OR processing_latency_ms >= 0),
  retention_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notif_delivery_logs_user
  ON notification_delivery_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notif_delivery_logs_status
  ON notification_delivery_logs(delivery_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notif_delivery_logs_retention
  ON notification_delivery_logs(retention_expires_at);

CREATE TABLE IF NOT EXISTS platform_health_metrics (
  platform_slug VARCHAR(40) PRIMARY KEY,
  platform_name VARCHAR(80) NOT NULL,
  package_names JSONB NOT NULL DEFAULT '[]'::jsonb,
  integration_mode VARCHAR(40) NOT NULL DEFAULT 'notification_companion_only' CHECK (
    integration_mode IN ('notification_companion_only', 'official_partner_api', 'ondc_beckn_bpp')
  ),
  supports_notification_detection BOOLEAN NOT NULL DEFAULT TRUE,
  supports_official_api BOOLEAN NOT NULL DEFAULT FALSE,
  integration_status VARCHAR(40) NOT NULL DEFAULT 'companion_only',
  parser_version VARCHAR(32) NOT NULL DEFAULT 'phase4-v1.0.0',
  parser_status VARCHAR(32) NOT NULL DEFAULT 'unverified_live' CHECK (
    parser_status IN ('healthy', 'degraded', 'unverified_live', 'unsupported')
  ),
  supported_fields JSONB NOT NULL DEFAULT '["fare","pickup","destination"]'::jsonb,
  successful_parse_count INTEGER NOT NULL DEFAULT 0 CHECK (successful_parse_count >= 0),
  failed_parse_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_parse_count >= 0),
  unsupported_format_count INTEGER NOT NULL DEFAULT 0 CHECK (unsupported_format_count >= 0),
  last_observed_at TIMESTAMPTZ,
  last_diagnostic_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
