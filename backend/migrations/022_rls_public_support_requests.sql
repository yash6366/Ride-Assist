-- RideAssist Migration 022: RLS for public website support requests
-- The existing owner policy (user_id = current user OR admin) still governs app tickets.
-- This adds a narrow INSERT-only path for the trusted backend (system_auth) to file
-- anonymous website tickets. Website visitors can never read tickets back.

DROP POLICY IF EXISTS support_tickets_website_insert_policy ON support_tickets;
CREATE POLICY support_tickets_website_insert_policy ON support_tickets
  FOR INSERT
  WITH CHECK (
    rideassist_is_system_auth()
    AND source = 'website'
    AND user_id IS NULL
    AND contact_email IS NOT NULL
  );
