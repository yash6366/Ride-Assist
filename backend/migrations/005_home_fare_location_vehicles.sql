-- RideAssist Migration 005: Fare Comparison Method, Notification Delay, From/To Location Filter, and Driver Vehicles

ALTER TABLE ride_preferences
  ADD COLUMN IF NOT EXISTS fare_comparison_method VARCHAR(10) NOT NULL DEFAULT 'gte'
    CHECK (fare_comparison_method IN ('gte', 'gt', 'eq'));

ALTER TABLE ride_preferences
  ADD COLUMN IF NOT EXISTS notification_delay_seconds INT NOT NULL DEFAULT 1
    CHECK (notification_delay_seconds >= 1 AND notification_delay_seconds <= 5);

ALTER TABLE ride_preferences
  ADD COLUMN IF NOT EXISTS location_filter_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE ride_preferences
  ADD COLUMN IF NOT EXISTS from_location VARCHAR(200);

ALTER TABLE ride_preferences
  ADD COLUMN IF NOT EXISTS to_location VARCHAR(200);

ALTER TABLE ride_preferences
  ADD COLUMN IF NOT EXISTS filter_configured BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE ride_notifications
  ADD COLUMN IF NOT EXISTS applied_comparison_method VARCHAR(10) NOT NULL DEFAULT 'gte';

ALTER TABLE ride_notifications
  ADD COLUMN IF NOT EXISTS route_match_status VARCHAR(30) NOT NULL DEFAULT 'not_applicable'
    CHECK (route_match_status IN ('not_applicable', 'matched', 'mismatch', 'route_info_unavailable'));

-- Driver multi-vehicle registry (isolated per driver via user_id + RLS in Migration 006)
CREATE TABLE IF NOT EXISTS driver_vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  registration_number VARCHAR(30) NOT NULL,
  vehicle_type VARCHAR(30) NOT NULL
    CHECK (vehicle_type IN ('auto', 'bike', 'cab_mini', 'cab_sedan', 'cab_suv', 'ev', 'other')),
  vehicle_model VARCHAR(100) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'maintenance')),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, registration_number)
);

CREATE INDEX IF NOT EXISTS idx_driver_vehicles_user ON driver_vehicles (user_id, created_at DESC);
