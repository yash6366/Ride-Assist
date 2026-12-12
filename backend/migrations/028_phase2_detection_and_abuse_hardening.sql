-- RideAssist Migration 028: Phase 2 detection preferences and abuse hardening (strictly additive).

-- Driver preference: maximum distance to the pickup point (dead kilometres).
ALTER TABLE ride_preferences
  ADD COLUMN IF NOT EXISTS max_pickup_distance_km NUMERIC(5,2)
    CHECK (max_pickup_distance_km IS NULL OR (max_pickup_distance_km >= 0.1 AND max_pickup_distance_km <= 50));

-- Website orders: SHA-256 of a random per-order access token returned only to the buyer's browser.
-- The activation code is released by the public status endpoint only to holders of this token.
ALTER TABLE payment_transactions
  ADD COLUMN IF NOT EXISTS order_access_token_hash VARCHAR(64);

-- Free-trial quota per network (HMAC of IPv4 address or IPv6 /64). Client-chosen device IDs and unverified
-- phone numbers are free to rotate, so trials are additionally capped per network per day.
ALTER TABLE trial_redemptions
  ADD COLUMN IF NOT EXISTS network_hash VARCHAR(64);
CREATE INDEX IF NOT EXISTS idx_trial_redemptions_network_time
  ON trial_redemptions (network_hash, redeemed_at);

-- Activation-code brute-force lockout per account.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS coupon_failed_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS coupon_locked_until TIMESTAMPTZ;
