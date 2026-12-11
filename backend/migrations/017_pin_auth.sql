-- RideAssist Migration 017: Replace Driver OTP Login/Signup with 4-Digit PIN Authentication
-- Strictly additive migration preserving migrations 001–016 untouched.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS pin_hash TEXT,
  ADD COLUMN IF NOT EXISTS pin_failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (pin_failed_attempts >= 0),
  ADD COLUMN IF NOT EXISTS pin_locked_until TIMESTAMPTZ;
