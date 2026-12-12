-- RideAssist Migration 027: RLS privileged column & trigger hardening (PostgreSQL only)

-- Expand privileged column guard on users to include PIN, guest, verification, and soft-delete columns
CREATE OR REPLACE FUNCTION guard_users_privileged_columns()
RETURNS TRIGGER AS $$
BEGIN
  IF NOT (rideassist_is_admin() OR rideassist_is_system_auth()) THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.password_hash IS DISTINCT FROM OLD.password_hash
       OR NEW.pin_hash IS DISTINCT FROM OLD.pin_hash
       OR NEW.pin_failed_attempts IS DISTINCT FROM OLD.pin_failed_attempts
       OR NEW.pin_locked_until IS DISTINCT FROM OLD.pin_locked_until
       OR NEW.is_guest IS DISTINCT FROM OLD.is_guest
       OR NEW.guest_device_hash IS DISTINCT FROM OLD.guest_device_hash
       OR NEW.is_phone_verified IS DISTINCT FROM OLD.is_phone_verified
       OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
      RAISE EXCEPTION 'Insufficient privileges to modify protected user columns'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Ensure platform_health_metrics.updated_at is maintained on UPDATE
DROP TRIGGER IF EXISTS trg_platform_health_metrics_updated_at ON platform_health_metrics;
CREATE TRIGGER trg_platform_health_metrics_updated_at
  BEFORE UPDATE ON platform_health_metrics
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
