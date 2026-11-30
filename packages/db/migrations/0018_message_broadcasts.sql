-- 0018_message_broadcasts.sql
--
-- Mass messaging: SMS and WhatsApp sent to many people at once, with a durable
-- record of exactly who was contacted, with what text, and what came back.
--
-- WHY AN OUTBOX RATHER THAN FIRE-AND-FORGET
-- -----------------------------------------
-- A campaign that texts 20,000 voters must be able to answer, months later and
-- possibly to the ODPC: who did you message, when, what did you say, and what
-- was your lawful basis. A provider's dashboard is not that record - accounts
-- lapse, providers get switched, and Africa's Talking will not keep the link
-- between a number and the reason we held it. So every recipient gets a row
-- here, written BEFORE anything is dispatched, and the provider's response is
-- written back onto that row.
--
-- It also makes sending resumable. A broadcast to 20k numbers will be
-- interrupted - rate limits, a dropped connection, a crashed worker. Rows in
-- 'queued' are simply picked up again; rows in 'sent' are never re-sent, so a
-- retry cannot double-text somebody.
--
-- PII / DPA NOTE (SRS BR-130.1, DPA 2019 s.37)
-- -------------------------------------------
-- recipient_phone is stored denormalised on purpose. If a voter later withdraws
-- consent and their phone is cleared from `voters`, we must still be able to
-- show what we sent them and when. Deleting the evidence of a message is not a
-- privacy improvement - it destroys the record that proves what was done.
--
-- audience_snapshot records the filter that produced the list. Re-running the
-- same filter tomorrow yields a different set as data changes, so the query is
-- kept alongside the result.

-- ---------------------------------------------------------------- broadcasts
CREATE TABLE IF NOT EXISTS message_broadcasts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  -- What the team called it, for the list view.
  title             text NOT NULL,

  -- 'sms' | 'whatsapp'. One channel per broadcast: the text is written for a
  -- channel (160-char SMS segments vs WhatsApp's template rules), and mixing
  -- them in one record makes per-channel cost and delivery impossible to read.
  channel           text NOT NULL CHECK (channel IN ('sms', 'whatsapp')),

  -- The message. {{name}} and {{ward}} are substituted per recipient at send
  -- time; the raw template is kept here so we can show what was composed.
  body_template     text NOT NULL,

  -- Which source the audience was drawn from and the filter applied.
  -- e.g. {"source":"community","community":"Abaluhya","ward":null}
  audience_source   text NOT NULL,
  audience_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,

  -- draft    - composed, nothing written to recipients yet
  -- ready    - recipients resolved, awaiting an explicit send
  -- sending  - dispatch in progress
  -- sent     - every recipient reached a terminal state
  -- failed   - dispatch aborted (no provider credentials, provider rejected)
  -- cancelled- stopped by a human before completion
  status            text NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft','ready','sending','sent','failed','cancelled')),

  -- Denormalised counters. Kept current as rows move state so the list view
  -- does not aggregate over millions of recipient rows on every page load.
  total_count       integer NOT NULL DEFAULT 0,
  sent_count        integer NOT NULL DEFAULT 0,
  failed_count      integer NOT NULL DEFAULT 0,

  -- Which gateway carried it ('africastalking', 'manual', ...), and what it
  -- cost, as the provider reported it. Null until a real send happens.
  provider          text,
  provider_cost     numeric(12,4),

  created_by_person_id uuid REFERENCES people(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  started_at        timestamptz,
  completed_at      timestamptz,
  error_message     text
);

CREATE INDEX IF NOT EXISTS message_broadcasts_status_idx  ON message_broadcasts (status);
CREATE INDEX IF NOT EXISTS message_broadcasts_created_idx ON message_broadcasts (created_at DESC);

-- ---------------------------------------------------------------- recipients
CREATE TABLE IF NOT EXISTS message_recipients (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_id  uuid NOT NULL REFERENCES message_broadcasts(id) ON DELETE CASCADE,

  -- Denormalised identity. See the PII note above: this must survive the
  -- source row being edited, anonymised or deleted.
  recipient_name  text,
  recipient_phone text NOT NULL,

  -- Where the number came from, so a complaint can be traced to its source.
  -- 'people' | 'community' | 'site' | 'beneficiary' | 'voter'
  source_table  text NOT NULL,
  source_id     uuid,
  ward_name     text,

  -- queued -> sent -> delivered, or failed / skipped.
  -- 'skipped' is used when the number turned out to be unusable at send time
  -- (malformed, or consent withdrawn between resolving and sending) - a
  -- deliberate non-send, which is different from a failure.
  status        text NOT NULL DEFAULT 'queued'
                CHECK (status IN ('queued','sent','delivered','failed','skipped')),

  -- The text actually sent, after {{name}} substitution. Kept per recipient
  -- because that is what the person received, which is what matters in a
  -- dispute - not the template it came from.
  rendered_body text,

  provider_message_id text,
  provider_status     text,
  error_message       text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  sent_at       timestamptz
);

CREATE INDEX IF NOT EXISTS message_recipients_broadcast_idx ON message_recipients (broadcast_id);
CREATE INDEX IF NOT EXISTS message_recipients_status_idx    ON message_recipients (broadcast_id, status);
CREATE INDEX IF NOT EXISTS message_recipients_phone_idx     ON message_recipients (recipient_phone);

-- One row per number per broadcast. This is the guard that makes a resumed or
-- double-clicked send safe: the second attempt to insert the same number into
-- the same broadcast is rejected rather than texting somebody twice.
CREATE UNIQUE INDEX IF NOT EXISTS message_recipients_unique_per_broadcast
  ON message_recipients (broadcast_id, recipient_phone);

-- ------------------------------------------------------------------ opt-outs
-- A STOP reply, or someone asking in person not to be contacted again. Checked
-- at send time against every audience, whatever source the number came from.
CREATE TABLE IF NOT EXISTS message_opt_outs (
  phone       text PRIMARY KEY,
  reason      text,
  source      text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------- RLS
ALTER TABLE message_broadcasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_opt_outs   ENABLE ROW LEVEL SECURITY;

-- Reading: anyone who can already see the contact data across the
-- constituency. A canvasser has no business reading the whole send log.
DROP POLICY IF EXISTS message_broadcasts_read ON message_broadcasts;
CREATE POLICY message_broadcasts_read ON message_broadcasts FOR SELECT
  USING (rls_can_read_all() OR rls_is_leadership());

DROP POLICY IF EXISTS message_recipients_read ON message_recipients;
CREATE POLICY message_recipients_read ON message_recipients FOR SELECT
  USING (rls_can_read_all() OR rls_is_leadership());

DROP POLICY IF EXISTS message_opt_outs_read ON message_opt_outs;
CREATE POLICY message_opt_outs_read ON message_opt_outs FOR SELECT USING (true);

-- Writing: leadership only. Sending to thousands of people is a decision with
-- a cost and a legal footprint; it is not a field action.
DROP POLICY IF EXISTS message_broadcasts_write ON message_broadcasts;
CREATE POLICY message_broadcasts_write ON message_broadcasts FOR ALL
  USING (rls_is_leadership()) WITH CHECK (rls_is_leadership());

DROP POLICY IF EXISTS message_recipients_write ON message_recipients;
CREATE POLICY message_recipients_write ON message_recipients FOR ALL
  USING (rls_is_leadership()) WITH CHECK (rls_is_leadership());

-- Anyone may record an opt-out. Honouring "stop messaging me" must never be
-- blocked by a permission check.
DROP POLICY IF EXISTS message_opt_outs_write ON message_opt_outs;
CREATE POLICY message_opt_outs_write ON message_opt_outs FOR ALL
  USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON message_broadcasts, message_recipients, message_opt_outs TO app_user;
