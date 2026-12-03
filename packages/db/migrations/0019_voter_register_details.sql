-- 0019_voter_register_details.sql
--
-- Adds the three fields the fuller IEBC register extract carries that we had no
-- home for. Source: "Copy of nyali DATA.xlsx" (109,339 rows, all 5 Nyali wards),
-- imported 2026-12-03.
--
--   middle_name       -- the register's own `mname`. We already concatenate
--                        fname + mname into first_name to match how the earlier
--                        import landed, but keeping mname separately lets us
--                        match people whose records disagree about which part of
--                        a three-part Swahili/Mijikenda name is the "first" one.
--   serial_no         -- the register's `serial_no`. Distinct from national ID and
--                        from voter_number (which we key on national ID for
--                        continuity with the first import). This is the number a
--                        polling-day agent reads off the printed register, so it
--                        is what makes a row verifiable against the paper copy.
--   registration_date -- the register's `reg_date`. Tells a long-registered voter
--                        apart from a recent one, which is the single best signal
--                        for who has voted before.
--
-- All three are nullable: the 3,018 rows we hold that this extract does not
-- cover keep working untouched.

ALTER TABLE voters
  ADD COLUMN IF NOT EXISTS middle_name       text,
  ADD COLUMN IF NOT EXISTS serial_no         text,
  ADD COLUMN IF NOT EXISTS registration_date date;

-- Agents look people up by the serial printed in the register, so this gets an index.
-- NOT unique: the extract itself contains 133 repeated serials (people registered
-- twice, in two wards), and failing the import over source duplicates would be wrong.
CREATE INDEX IF NOT EXISTS voters_serial_no_idx ON voters (serial_no);
CREATE INDEX IF NOT EXISTS voters_registration_date_idx ON voters (registration_date);

-- The restricted role the app actually runs as needs to see the new columns.
-- Column privileges are not inherited by ALTER TABLE ADD COLUMN, so re-grant.
GRANT SELECT, INSERT, UPDATE ON voters TO app_user;
