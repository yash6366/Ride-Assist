-- RideAssist Migration 009: PostgreSQL 16+ Managed Role SET Membership for rideassist_app
-- Strictly additive migration preserving migrations 001–008 untouched.
-- In PostgreSQL 16+ (including Neon, AWS RDS, Cloud SQL), a non-superuser CREATEROLE owner
-- receives ADMIN OPTION without SET OPTION on roles it creates. Granting rideassist_app to
-- CURRENT_USER enables transactional `SET LOCAL ROLE rideassist_app` while keeping
-- rideassist_app strictly NOLOGIN NOBYPASSRLS.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rideassist_app')
     AND NOT pg_has_role(current_user, 'rideassist_app', 'SET') THEN
    EXECUTE format('GRANT rideassist_app TO %I', current_user);
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO rideassist_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO rideassist_app;
