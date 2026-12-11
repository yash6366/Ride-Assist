-- RideAssist Migration 021: Public support requests from the marketing website
-- Strictly additive. Website visitors have no user account, so a ticket may now be
-- owned by a user (source = 'app') or identified by a contact email (source = 'website').

ALTER TABLE support_tickets ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE support_tickets
  ADD COLUMN IF NOT EXISTS source VARCHAR(20) NOT NULL DEFAULT 'app'
    CHECK (source IN ('app', 'website'));
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS contact_name VARCHAR(120);
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS contact_email VARCHAR(255);

-- Every ticket must be traceable to either a driver account or a reply-to email
ALTER TABLE support_tickets
  ADD CONSTRAINT support_tickets_requester_chk
    CHECK (user_id IS NOT NULL OR contact_email IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_support_tickets_source ON support_tickets (source, created_at DESC);
