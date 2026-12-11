-- RideAssist Migration 002: Strict PostgreSQL & Supabase Row Level Security (RLS)
-- Enforces FORCE ROW LEVEL SECURITY across all 16 application tables with defense-in-depth triggers.

-- Dedicated non-bypass application role for transaction-scoped RLS enforcement
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rideassist_app') THEN
    CREATE ROLE rideassist_app NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO rideassist_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO rideassist_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO rideassist_app;

-- Revoke broad public privileges on sensitive internal tables
REVOKE ALL ON TABLE otp_verifications FROM PUBLIC;
REVOKE ALL ON TABLE user_sessions FROM PUBLIC;
REVOKE ALL ON TABLE razorpay_webhook_events FROM PUBLIC;
REVOKE ALL ON TABLE trial_redemptions FROM PUBLIC;
REVOKE ALL ON TABLE schema_migrations FROM PUBLIC;

-- Enable AND Force RLS on every domain table
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;

ALTER TABLE otp_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE otp_verifications FORCE ROW LEVEL SECURITY;

ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions FORCE ROW LEVEL SECURITY;

ALTER TABLE driver_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE driver_profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE supported_platforms ENABLE ROW LEVEL SECURITY;
ALTER TABLE supported_platforms FORCE ROW LEVEL SECURITY;

ALTER TABLE user_platform_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_platform_preferences FORCE ROW LEVEL SECURITY;

ALTER TABLE ride_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE ride_preferences FORCE ROW LEVEL SECURITY;

ALTER TABLE ride_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE ride_notifications FORCE ROW LEVEL SECURITY;

ALTER TABLE ride_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE ride_activity FORCE ROW LEVEL SECURITY;

ALTER TABLE subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_plans FORCE ROW LEVEL SECURITY;

ALTER TABLE trial_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE trial_redemptions FORCE ROW LEVEL SECURITY;

ALTER TABLE user_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_subscriptions FORCE ROW LEVEL SECURITY;

ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_transactions FORCE ROW LEVEL SECURITY;

ALTER TABLE razorpay_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE razorpay_webhook_events FORCE ROW LEVEL SECURITY;

ALTER TABLE notification_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_logs FORCE ROW LEVEL SECURITY;

ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets FORCE ROW LEVEL SECURITY;

-- Exception-safe identity helper supporting Express SET LOCAL context and Supabase JWT claims
CREATE OR REPLACE FUNCTION rideassist_current_user_id()
RETURNS UUID AS $$
DECLARE
  v_uid TEXT;
  v_claims JSONB;
BEGIN
  v_uid := NULLIF(current_setting('app.current_user_id', true), '');
  IF v_uid IS NOT NULL THEN
    RETURN v_uid::UUID;
  END IF;

  v_claims := NULLIF(current_setting('request.jwt.claims', true), '')::JSONB;
  IF v_claims IS NOT NULL AND v_claims ? 'sub' THEN
    RETURN (v_claims ->> 'sub')::UUID;
  END IF;

  RETURN NULL;
EXCEPTION WHEN others THEN
  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION rideassist_current_role()
RETURNS TEXT AS $$
BEGIN
  RETURN COALESCE(NULLIF(current_setting('app.current_user_role', true), ''), 'anonymous');
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION rideassist_is_admin()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN rideassist_current_role() IN ('admin', 'super_admin');
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION rideassist_is_system_auth()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN rideassist_current_role() IN ('system_auth', 'super_admin');
END;
$$ LANGUAGE plpgsql STABLE;

-- Privilege escalation guard trigger on users table
CREATE OR REPLACE FUNCTION guard_users_privileged_columns()
RETURNS TRIGGER AS $$
BEGIN
  IF NOT (rideassist_is_admin() OR rideassist_is_system_auth()) THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.password_hash IS DISTINCT FROM OLD.password_hash THEN
      RAISE EXCEPTION 'Insufficient privileges to modify protected user columns'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_guard_privileged_columns ON users;
CREATE TRIGGER trg_users_guard_privileged_columns
  BEFORE UPDATE ON users
  FOR EACH ROW
  EXECUTE FUNCTION guard_users_privileged_columns();

-- 1. users policies
DROP POLICY IF EXISTS users_select_policy ON users;
CREATE POLICY users_select_policy ON users
  FOR SELECT USING (
    id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth()
  );

DROP POLICY IF EXISTS users_insert_policy ON users;
CREATE POLICY users_insert_policy ON users
  FOR INSERT WITH CHECK (rideassist_is_system_auth() OR rideassist_is_admin());

DROP POLICY IF EXISTS users_update_policy ON users;
CREATE POLICY users_update_policy ON users
  FOR UPDATE
  USING (id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth())
  WITH CHECK (id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth());

DROP POLICY IF EXISTS users_delete_policy ON users;
CREATE POLICY users_delete_policy ON users
  FOR DELETE USING (rideassist_is_admin());

-- 2. otp_verifications policies (system_auth / super_admin only)
DROP POLICY IF EXISTS otp_system_only ON otp_verifications;
CREATE POLICY otp_system_only ON otp_verifications
  FOR ALL
  USING (rideassist_is_system_auth())
  WITH CHECK (rideassist_is_system_auth());

-- 3. user_sessions policies (owner read/revoke; system_auth full lifecycle)
DROP POLICY IF EXISTS sessions_select_policy ON user_sessions;
CREATE POLICY sessions_select_policy ON user_sessions
  FOR SELECT USING (
    user_id = rideassist_current_user_id() OR rideassist_is_system_auth() OR rideassist_is_admin()
  );

DROP POLICY IF EXISTS sessions_write_policy ON user_sessions;
CREATE POLICY sessions_write_policy ON user_sessions
  FOR ALL
  USING (user_id = rideassist_current_user_id() OR rideassist_is_system_auth() OR rideassist_is_admin())
  WITH CHECK (user_id = rideassist_current_user_id() OR rideassist_is_system_auth() OR rideassist_is_admin());

-- 4. driver_profiles policies
DROP POLICY IF EXISTS driver_profiles_owner_policy ON driver_profiles;
CREATE POLICY driver_profiles_owner_policy ON driver_profiles
  FOR ALL
  USING (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth())
  WITH CHECK (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth());

-- 5. supported_platforms policies (public read; admin write)
DROP POLICY IF EXISTS supported_platforms_read_policy ON supported_platforms;
CREATE POLICY supported_platforms_read_policy ON supported_platforms
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS supported_platforms_admin_write ON supported_platforms;
CREATE POLICY supported_platforms_admin_write ON supported_platforms
  FOR ALL
  USING (rideassist_is_admin())
  WITH CHECK (rideassist_is_admin());

-- 6. user_platform_preferences policies
DROP POLICY IF EXISTS user_platform_prefs_owner_policy ON user_platform_preferences;
CREATE POLICY user_platform_prefs_owner_policy ON user_platform_preferences
  FOR ALL
  USING (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth())
  WITH CHECK (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth());

-- 7. ride_preferences policies
DROP POLICY IF EXISTS ride_preferences_owner_policy ON ride_preferences;
CREATE POLICY ride_preferences_owner_policy ON ride_preferences
  FOR ALL
  USING (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth())
  WITH CHECK (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth());

-- 8. ride_notifications policies
DROP POLICY IF EXISTS ride_notifications_owner_policy ON ride_notifications;
CREATE POLICY ride_notifications_owner_policy ON ride_notifications
  FOR ALL
  USING (user_id = rideassist_current_user_id() OR rideassist_is_admin())
  WITH CHECK (user_id = rideassist_current_user_id() OR rideassist_is_admin());

-- 9. ride_activity policies
DROP POLICY IF EXISTS ride_activity_owner_policy ON ride_activity;
CREATE POLICY ride_activity_owner_policy ON ride_activity
  FOR ALL
  USING (user_id = rideassist_current_user_id() OR rideassist_is_admin())
  WITH CHECK (user_id = rideassist_current_user_id() OR rideassist_is_admin());

-- 10. subscription_plans policies
DROP POLICY IF EXISTS subscription_plans_read_policy ON subscription_plans;
CREATE POLICY subscription_plans_read_policy ON subscription_plans
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS subscription_plans_admin_write ON subscription_plans;
CREATE POLICY subscription_plans_admin_write ON subscription_plans
  FOR ALL
  USING (rideassist_is_admin())
  WITH CHECK (rideassist_is_admin());

-- 11. trial_redemptions policies (system_auth / admin only)
DROP POLICY IF EXISTS trial_redemptions_system_policy ON trial_redemptions;
CREATE POLICY trial_redemptions_system_policy ON trial_redemptions
  FOR ALL
  USING (rideassist_is_system_auth() OR rideassist_is_admin())
  WITH CHECK (rideassist_is_system_auth() OR rideassist_is_admin());

-- 12. user_subscriptions policies (drivers SELECT-only; mutations restricted to backend/admin)
DROP POLICY IF EXISTS user_subscriptions_select_policy ON user_subscriptions;
CREATE POLICY user_subscriptions_select_policy ON user_subscriptions
  FOR SELECT USING (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth());

DROP POLICY IF EXISTS user_subscriptions_admin_write ON user_subscriptions;
CREATE POLICY user_subscriptions_admin_write ON user_subscriptions
  FOR ALL
  USING (rideassist_is_admin() OR rideassist_is_system_auth())
  WITH CHECK (rideassist_is_admin() OR rideassist_is_system_auth());

-- 13. payment_transactions policies (drivers SELECT-only; mutations restricted to backend/admin)
DROP POLICY IF EXISTS payment_tx_select_policy ON payment_transactions;
CREATE POLICY payment_tx_select_policy ON payment_transactions
  FOR SELECT USING (user_id = rideassist_current_user_id() OR rideassist_is_admin() OR rideassist_is_system_auth());

DROP POLICY IF EXISTS payment_tx_admin_write ON payment_transactions;
CREATE POLICY payment_tx_admin_write ON payment_transactions
  FOR ALL
  USING (rideassist_is_admin() OR rideassist_is_system_auth())
  WITH CHECK (rideassist_is_admin() OR rideassist_is_system_auth());

-- 14. razorpay_webhook_events policies (system_auth / admin only)
DROP POLICY IF EXISTS webhook_events_system_policy ON razorpay_webhook_events;
CREATE POLICY webhook_events_system_policy ON razorpay_webhook_events
  FOR ALL
  USING (rideassist_is_system_auth() OR rideassist_is_admin())
  WITH CHECK (rideassist_is_system_auth() OR rideassist_is_admin());

-- 15. notification_logs policies (drivers SELECT-only)
DROP POLICY IF EXISTS notification_logs_select_policy ON notification_logs;
CREATE POLICY notification_logs_select_policy ON notification_logs
  FOR SELECT USING (user_id = rideassist_current_user_id() OR rideassist_is_admin());

DROP POLICY IF EXISTS notification_logs_write_policy ON notification_logs;
CREATE POLICY notification_logs_write_policy ON notification_logs
  FOR INSERT WITH CHECK (rideassist_is_admin() OR rideassist_is_system_auth() OR user_id = rideassist_current_user_id());

-- 16. support_tickets policies
DROP POLICY IF EXISTS support_tickets_owner_policy ON support_tickets;
CREATE POLICY support_tickets_owner_policy ON support_tickets
  FOR ALL
  USING (user_id = rideassist_current_user_id() OR rideassist_is_admin())
  WITH CHECK (user_id = rideassist_current_user_id() OR rideassist_is_admin());
