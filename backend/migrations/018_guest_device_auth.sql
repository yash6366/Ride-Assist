-- RideAssist Migration 018: Device-Based Guest Login (24-Hour One-Time Device Trial)
-- Strictly additive migration preserving migrations 001–017 untouched.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_guest BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS guest_device_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_guest_device_hash
  ON users(guest_device_hash)
  WHERE guest_device_hash IS NOT NULL AND deleted_at IS NULL;

ALTER TABLE trial_redemptions
  ADD COLUMN IF NOT EXISTS device_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_trial_redemptions_device_hash
  ON trial_redemptions(device_hash)
  WHERE device_hash IS NOT NULL;
