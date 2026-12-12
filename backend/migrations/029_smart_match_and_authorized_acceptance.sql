-- RideAssist Migration 029: Smart Match decisions and authorized-acceptance audit (strictly additive).
-- Extends existing tables only; no new tables. Automatic acceptance is recorded ONLY for platforms whose
-- supported_platforms.auto_accept_support = 'AUTHORIZED' (none at the time of writing).

-- Driver preferences
ALTER TABLE ride_preferences
  ADD COLUMN IF NOT EXISTS min_trip_distance_km NUMERIC(6,2)
    CHECK (min_trip_distance_km IS NULL OR (min_trip_distance_km >= 0.1 AND min_trip_distance_km <= 500)),
  ADD COLUMN IF NOT EXISTS preferred_ride_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS auto_accept_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE ride_preferences
  ADD COLUMN IF NOT EXISTS min_earnings_per_hour_inr NUMERIC(8,2)
    CHECK (min_earnings_per_hour_inr IS NULL OR (min_earnings_per_hour_inr >= 1 AND min_earnings_per_hour_inr <= 10000));

-- Detected offers: Smart Match result, extracted details and the (authorized-only) acceptance outcome
ALTER TABLE ride_opportunities
  ADD COLUMN IF NOT EXISTS match_decision VARCHAR(24);
ALTER TABLE ride_opportunities
  ADD COLUMN IF NOT EXISTS decision_reason VARCHAR(200);
ALTER TABLE ride_opportunities
  ADD COLUMN IF NOT EXISTS ride_category VARCHAR(20);
ALTER TABLE ride_opportunities
  ADD COLUMN IF NOT EXISTS pickup_distance_km NUMERIC(6,2);
ALTER TABLE ride_opportunities
  ADD COLUMN IF NOT EXISTS offer_expires_at TIMESTAMPTZ;
ALTER TABLE ride_opportunities
  ADD COLUMN IF NOT EXISTS pickup_eta_min INTEGER;
-- fare ÷ (pickup ETA + trip minutes); NULL unless both times were shown.
ALTER TABLE ride_opportunities
  ADD COLUMN IF NOT EXISTS estimated_earnings_per_hour_inr NUMERIC(8,2);
ALTER TABLE ride_opportunities
  ADD COLUMN IF NOT EXISTS auto_accept_status VARCHAR(32);
ALTER TABLE ride_opportunities
  ADD COLUMN IF NOT EXISTS auto_accept_recorded_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_ride_opportunities_match_decision
  ON ride_opportunities (match_decision, detected_at);

-- Platform support status for automatic acceptance
ALTER TABLE supported_platforms
  ADD COLUMN IF NOT EXISTS auto_accept_support VARCHAR(32) NOT NULL DEFAULT 'UNSUPPORTED_FOR_AUTO_ACCEPT'
    CHECK (auto_accept_support IN ('UNSUPPORTED_FOR_AUTO_ACCEPT', 'AUTHORIZED'));
ALTER TABLE supported_platforms
  ADD COLUMN IF NOT EXISTS auto_accept_assessed_at TIMESTAMPTZ;

UPDATE supported_platforms
   SET auto_accept_support = 'UNSUPPORTED_FOR_AUTO_ACCEPT', auto_accept_assessed_at = NOW()
 WHERE auto_accept_assessed_at IS NULL;

-- pg-mem:skip-begin  (real PostgreSQL only: pg-mem cannot add CHECKs to ride_opportunities; the API validates
-- the same enums with zod, and the in-memory test DB relies on that)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_ride_opportunities_match_decision') THEN
    ALTER TABLE ride_opportunities ADD CONSTRAINT chk_ride_opportunities_match_decision
      CHECK (match_decision IS NULL OR match_decision IN
        ('MATCHED', 'NOT_MATCHED', 'INSUFFICIENT_DATA', 'EXPIRED', 'PLATFORM_UNSUPPORTED'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_ride_opportunities_auto_accept_status') THEN
    ALTER TABLE ride_opportunities ADD CONSTRAINT chk_ride_opportunities_auto_accept_status
      CHECK (auto_accept_status IS NULL OR auto_accept_status IN
        ('NOT_ATTEMPTED', 'DISABLED_BY_DRIVER', 'EMERGENCY_STOPPED', 'NOT_MATCHED', 'NOT_ENTITLED',
         'UNSUPPORTED_FOR_AUTO_ACCEPT', 'EXPIRED', 'DUPLICATE_ATTEMPT', 'ACCEPTED_VERIFIED',
         'REJECTED_BY_PLATFORM', 'NOT_VERIFIED', 'TIMED_OUT'));
  END IF;
END $$;
-- pg-mem:skip-end
