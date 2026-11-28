-- 0017_community_voter_match.sql
--
-- Cross-check community members against the IEBC voter register, so the team can
-- ask of any community member "is this person registered, and where do they
-- vote?", and of any voter "which communities is this person in?".
--
-- WHY THIS IS A VIEW WITH A CONFIDENCE TIER, NOT A STORED FLAG
-- -----------------------------------------------------------
-- Matching is INFERENCE, not fact. Two keys are available:
--
--   national_id — unique to a person. A match here is an identity match.
--   phone       — shared in practice. Households, spouses and businesses share
--                 a handset, so a phone match alone is NOT an identity match.
--
-- Checking this before building it: of 961 matchable attendees, 180 matched a
-- voter by phone and 208 by national ID. Among the phone matches was
-- "Stephen Kamala" resolving to voter "RODGERS WILLIAM MUTSAMI" — plainly a
-- different person on a shared line. Asserting that would put a wrong voter
-- number, ward and polling station against a real member.
--
-- So the view grades every match and never collapses the grades:
--
--   confirmed   national ID matches                      — same person
--   likely      phone matches AND a name token agrees    — same person, near certain
--   shared_line phone matches, no name token agrees      — SAME NUMBER, LIKELY
--                                                          A DIFFERENT PERSON
--
-- A view rather than a column because the register is re-imported: a stored
-- flag would silently go stale, while this recomputes on read.

CREATE OR REPLACE VIEW community_voter_matches AS
WITH attendee AS (
  SELECT a.id            AS attendee_id,
         a.event_id,
         e.community,
         a.full_name,
         a.phone,
         a.national_id,
         -- Name tokens of 3+ letters, lowercased, for the agreement test.
         ARRAY(
           SELECT t FROM unnest(string_to_array(lower(regexp_replace(a.full_name, '[^A-Za-z ]', ' ', 'g')), ' ')) AS t
           WHERE length(t) >= 3
         ) AS name_tokens
  FROM community_event_attendees a
  JOIN community_events e ON e.id = a.event_id AND e.deleted_at IS NULL
),
candidate AS (
  SELECT at.attendee_id,
         at.event_id,
         at.community,
         at.full_name,
         v.id            AS voter_id,
         v.voter_number,
         v.national_id   AS voter_national_id,
         v.first_name,
         v.surname,
         v.gender,
         v.ward_id,
         v.polling_station_id,
         (at.national_id IS NOT NULL AND v.national_id = at.national_id) AS id_match,
         EXISTS (
           SELECT 1
           FROM unnest(at.name_tokens) AS t
           WHERE lower(v.first_name) LIKE '%' || t || '%'
              OR lower(v.surname)    LIKE '%' || t || '%'
         ) AS name_agrees
  FROM attendee at
  JOIN voters v
    ON (at.national_id IS NOT NULL AND v.national_id = at.national_id)
    OR (at.phone       IS NOT NULL AND v.phone       = at.phone)
)
SELECT
  attendee_id,
  event_id,
  community,
  full_name,
  voter_id,
  voter_number,
  first_name,
  surname,
  gender,
  ward_id,
  polling_station_id,
  CASE
    WHEN id_match             THEN 'confirmed'
    WHEN name_agrees          THEN 'likely'
    ELSE                           'shared_line'
  END AS confidence
FROM candidate;

COMMENT ON VIEW community_voter_matches IS
  'Community members cross-referenced to the voter register. confidence: '
  'confirmed = national ID match; likely = phone match with a name token in '
  'common; shared_line = phone match only, probably a different person on the '
  'same handset. Never treat shared_line as an identity match.';

GRANT SELECT ON community_voter_matches TO app_user;
