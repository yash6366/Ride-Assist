-- RideAssist Migration 030: Remove the Smart Opportunity Filters & ride-scoring feature.
-- Reverts detection to a plain minimum-fare alert. Keeps minimum_fare_inr, fare_comparison_method,
-- route/location filter, alert-delivery prefs, ride_activity history and verified earnings.
-- Strictly additive/removal migration; separate ALTERs keep it compatible with the in-memory test DB.

-- 1. Drop scoring tables (decision events first: it references ride_opportunities).
DROP TABLE IF EXISTS opportunity_decision_events CASCADE;

-- notification_delivery_logs.opportunity_id references ride_opportunities; drop the link first.
ALTER TABLE notification_delivery_logs DROP COLUMN IF EXISTS opportunity_id;

-- CASCADE clears any remaining dependent constraint (e.g. the delivery-log FK) across engines.
DROP TABLE IF EXISTS ride_opportunities CASCADE;

-- 2. Drop scoring result columns from ride_notifications (keep fare, dedupe, route, parsing_status).
ALTER TABLE ride_notifications DROP COLUMN IF EXISTS opportunity_score;
ALTER TABLE ride_notifications DROP COLUMN IF EXISTS classification;
ALTER TABLE ride_notifications DROP COLUMN IF EXISTS algorithm_version;
ALTER TABLE ride_notifications DROP COLUMN IF EXISTS scoring_explanation;
ALTER TABLE ride_notifications DROP COLUMN IF EXISTS fare_per_km_inr;
ALTER TABLE ride_notifications DROP COLUMN IF EXISTS extraction_confidence;
ALTER TABLE ride_notifications DROP COLUMN IF EXISTS processing_status;

-- 3. Drop the Smart Opportunity Filter preferences (keep minimum_fare_inr + fare_comparison_method).
ALTER TABLE ride_preferences DROP COLUMN IF EXISTS maximum_fare_inr;
ALTER TABLE ride_preferences DROP COLUMN IF EXISTS min_fare_per_km_inr;
ALTER TABLE ride_preferences DROP COLUMN IF EXISTS max_distance_km;
ALTER TABLE ride_preferences DROP COLUMN IF EXISTS max_duration_min;
ALTER TABLE ride_preferences DROP COLUMN IF EXISTS min_opportunity_score;
ALTER TABLE ride_preferences DROP COLUMN IF EXISTS scoring_weights;
ALTER TABLE ride_preferences DROP COLUMN IF EXISTS max_pickup_distance_km;
ALTER TABLE ride_preferences DROP COLUMN IF EXISTS min_trip_distance_km;
ALTER TABLE ride_preferences DROP COLUMN IF EXISTS preferred_ride_categories;
ALTER TABLE ride_preferences DROP COLUMN IF EXISTS min_earnings_per_hour_inr;
ALTER TABLE ride_preferences DROP COLUMN IF EXISTS auto_accept_enabled;
