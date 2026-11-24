-- 0016_community_events.sql
--
-- Community engagements: the meetings and barazas held with the ethnic and
-- social communities of Nyali (Waswahili, Abaluhya, Mijikenda, Kamba, …) and the
-- people who attended them.
--
-- WHY A SEPARATE TABLE
-- --------------------
-- `meetings` models the campaign's own diary — an owner, invitees drawn from
-- `people`, a scheduled time. A community engagement is a different shape: it is
-- held on a date, it belongs to a community rather than a ward, and the
-- attendees are residents who are NOT campaign staff and have no `people` row.
-- Forcing those into meetings.invitee_person_ids would mean inventing a staff
-- record for every resident who turned up.
--
-- PII NOTE (SRS BR-130.1 / NFR-012)
-- --------------------------------
-- Attendees are identified residents with a national ID and phone number. Same
-- RLS posture as beneficiaries: ward-scoped staff see their own ward, leadership
-- and oversight see all. Not exposed to canvassers.

CREATE TABLE IF NOT EXISTS community_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community     text NOT NULL,               -- 'Waswahili', 'Abaluhya', 'Mijikenda', …
  title         text NOT NULL,
  held_on       date NOT NULL,
  location      text,
  ward_id       uuid REFERENCES wards(id),   -- null when the event spans wards
  notes         text,
  source_files  text[] NOT NULL DEFAULT '{}',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE INDEX IF NOT EXISTS community_events_community_idx ON community_events (lower(community));
CREATE INDEX IF NOT EXISTS community_events_held_on_idx   ON community_events (held_on DESC);

-- One engagement per community per day.
CREATE UNIQUE INDEX IF NOT EXISTS community_events_identity_idx
  ON community_events (lower(community), held_on) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS community_event_attendees (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     uuid NOT NULL REFERENCES community_events(id) ON DELETE CASCADE,
  full_name    text NOT NULL,
  area         text,                         -- the village / estate given on the list
  national_id  text,
  phone        text,                         -- E.164, canonicalised on load (see 0014)
  ward_id      uuid REFERENCES wards(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cea_event_idx ON community_event_attendees (event_id);
CREATE INDEX IF NOT EXISTS cea_ward_idx  ON community_event_attendees (ward_id);
CREATE INDEX IF NOT EXISTS cea_name_idx  ON community_event_attendees (lower(full_name));

-- National ID is the reliable key; where a list gives none, fall back to
-- name + ward so re-running a load cannot duplicate the same attendee.
CREATE UNIQUE INDEX IF NOT EXISTS cea_identity_id_idx
  ON community_event_attendees (event_id, national_id) WHERE national_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS cea_identity_name_idx
  ON community_event_attendees (event_id, lower(full_name), coalesce(ward_id::text, ''))
  WHERE national_id IS NULL;

ALTER TABLE community_events          ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_event_attendees ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ce_read_all_app    ON community_events;
DROP POLICY IF EXISTS ce_read_viewall    ON community_events;
DROP POLICY IF EXISTS ce_read_leadership ON community_events;
DROP POLICY IF EXISTS ce_read_ward       ON community_events;
DROP POLICY IF EXISTS ce_write           ON community_events;

CREATE POLICY ce_read_all_app    ON community_events FOR SELECT USING (rls_can_read_all());
CREATE POLICY ce_read_viewall    ON community_events FOR SELECT USING (rls_can_view_all());
CREATE POLICY ce_read_leadership ON community_events FOR SELECT USING (rls_is_leadership() OR rls_is_oversight());
CREATE POLICY ce_read_ward       ON community_events FOR SELECT USING (rls_is_ward_scoped() AND (ward_id IS NULL OR ward_id = rls_ward_id()));
CREATE POLICY ce_write           ON community_events FOR ALL USING (rls_is_leadership()) WITH CHECK (rls_is_leadership());

DROP POLICY IF EXISTS cea_read_all_app    ON community_event_attendees;
DROP POLICY IF EXISTS cea_read_viewall    ON community_event_attendees;
DROP POLICY IF EXISTS cea_read_leadership ON community_event_attendees;
DROP POLICY IF EXISTS cea_read_ward       ON community_event_attendees;
DROP POLICY IF EXISTS cea_write           ON community_event_attendees;

CREATE POLICY cea_read_all_app    ON community_event_attendees FOR SELECT USING (rls_can_read_all());
CREATE POLICY cea_read_viewall    ON community_event_attendees FOR SELECT USING (rls_can_view_all());
CREATE POLICY cea_read_leadership ON community_event_attendees FOR SELECT USING (rls_is_leadership() OR rls_is_oversight());
CREATE POLICY cea_read_ward       ON community_event_attendees FOR SELECT USING (rls_is_ward_scoped() AND ward_id = rls_ward_id());
CREATE POLICY cea_write           ON community_event_attendees FOR ALL USING (rls_is_leadership()) WITH CHECK (rls_is_leadership());

GRANT SELECT, INSERT, UPDATE, DELETE ON community_events          TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON community_event_attendees TO app_user;
