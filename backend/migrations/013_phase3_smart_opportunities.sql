-- RideAssist Migration 013: Phase 3 Smart Ride Opportunities, Scoring & Intelligent Preferences
-- Strictly additive migration preserving migrations 001–012 untouched.
-- Privacy-minimized: ride_opportunities NEVER stores raw notification body/title or personal contact details.

ALTER TABLE ride_preferences
  ADD COLUMN IF NOT EXISTS maximum_fare_inr INTEGER CHECK (maximum_fare_inr IS NULL OR (maximum_fare_inr >= 1 AND maximum_fare_inr <= 50000)),
  ADD COLUMN IF NOT EXISTS min_fare_per_km_inr NUMERIC(8,2) CHECK (min_fare_per_km_inr IS NULL OR (min_fare_per_km_inr >= 1 AND min_fare_per_km_inr <= 500)),
  ADD COLUMN IF NOT EXISTS max_distance_km NUMERIC(6,2) CHECK (max_distance_km IS NULL OR (max_distance_km >= 0.5 AND max_distance_km <= 500)),
  ADD COLUMN IF NOT EXISTS max_duration_min INTEGER CHECK (max_duration_min IS NULL OR (max_duration_min >= 1 AND max_duration_min <= 720)),
  ADD COLUMN IF NOT EXISTS min_opportunity_score INTEGER NOT NULL DEFAULT 0 CHECK (min_opportunity_score BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS scoring_weights JSONB NOT NULL DEFAULT '{"fareWeight":45,"routeWeight":25,"confidenceWeight":15,"detailWeight":15}'::jsonb;

ALTER TABLE ride_notifications
  ADD COLUMN IF NOT EXISTS detected_fare_paise INTEGER CHECK (detected_fare_paise IS NULL OR detected_fare_paise >= 0),
  ADD COLUMN IF NOT EXISTS fare_per_km_inr NUMERIC(8,2),
  ADD COLUMN IF NOT EXISTS opportunity_score INTEGER CHECK (opportunity_score IS NULL OR opportunity_score BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS classification VARCHAR(30) CHECK (
    classification IS NULL OR classification IN (
      'STRONG_MATCH',
      'GOOD_MATCH',
      'LOW_MATCH',
      'REJECTED',
      'NEEDS_REVIEW',
      'INCOMPLETE_DATA',
      'DUPLICATE'
    )
  ),
  ADD COLUMN IF NOT EXISTS algorithm_version VARCHAR(40),
  ADD COLUMN IF NOT EXISTS scoring_explanation JSONB,
  ADD COLUMN IF NOT EXISTS processing_status VARCHAR(30);

CREATE TABLE IF NOT EXISTS ride_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notification_id UUID REFERENCES ride_notifications(id) ON DELETE SET NULL,
  activity_id UUID REFERENCES ride_activity(id) ON DELETE SET NULL,
  platform_id UUID REFERENCES supported_platforms(id) ON DELETE SET NULL,
  platform_slug VARCHAR(40) NOT NULL,
  platform_name VARCHAR(80) NOT NULL,
  dedupe_fingerprint VARCHAR(128) NOT NULL,
  detected_fare_paise INTEGER NOT NULL CHECK (detected_fare_paise > 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  pickup_area VARCHAR(120),
  destination_area VARCHAR(120),
  distance_km NUMERIC(6,2) CHECK (distance_km IS NULL OR distance_km >= 0),
  duration_min INTEGER CHECK (duration_min IS NULL OR duration_min >= 0),
  fare_per_km_inr NUMERIC(8,2) CHECK (fare_per_km_inr IS NULL OR fare_per_km_inr >= 0),
  extraction_confidence NUMERIC(4,2) NOT NULL DEFAULT 0.00 CHECK (extraction_confidence >= 0 AND extraction_confidence <= 1),
  parsing_status VARCHAR(40) NOT NULL,
  route_match_status VARCHAR(40) NOT NULL DEFAULT 'not_applicable',
  opportunity_score INTEGER NOT NULL DEFAULT 0 CHECK (opportunity_score BETWEEN 0 AND 100),
  classification VARCHAR(30) NOT NULL CHECK (
    classification IN (
      'STRONG_MATCH',
      'GOOD_MATCH',
      'LOW_MATCH',
      'REJECTED',
      'NEEDS_REVIEW',
      'INCOMPLETE_DATA',
      'DUPLICATE'
    )
  ),
  is_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  processing_status VARCHAR(30) NOT NULL DEFAULT 'filtered' CHECK (
    processing_status IN ('alerted', 'filtered', 'incomplete', 'needs_review', 'duplicate')
  ),
  algorithm_version VARCHAR(40) NOT NULL DEFAULT 'phase3-v1.0.0',
  scoring_explanation JSONB NOT NULL DEFAULT '{}'::jsonb,
  notification_timestamp TIMESTAMPTZ NOT NULL,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  retention_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ride_opportunities_user_detected
  ON ride_opportunities(user_id, detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_ride_opportunities_user_class
  ON ride_opportunities(user_id, classification, detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_ride_opportunities_user_score
  ON ride_opportunities(user_id, opportunity_score DESC, detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_ride_opportunities_platform
  ON ride_opportunities(platform_slug, detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_ride_opportunities_fingerprint
  ON ride_opportunities(user_id, dedupe_fingerprint);
CREATE INDEX IF NOT EXISTS idx_ride_opportunities_retention
  ON ride_opportunities(retention_expires_at);
