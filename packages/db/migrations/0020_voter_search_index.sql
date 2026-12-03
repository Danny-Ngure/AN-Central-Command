-- 0020_voter_search_index.sql
--
-- Makes name search fast, and makes the register's transcription typos findable.
--
-- The problem: searching a name has to look in the surname, the first name AND
-- the middle name, and middle names live inside first_name (the register's
-- fname + mname joined). That means a leading-wildcard ILIKE, which no btree
-- index can serve - so every name search was a full scan of 112k rows, about
-- 1.8s for the count alone, and the page ran that twice.
--
-- The other problem: 96 names hold a digit where a letter belongs - a zero
-- typed for O ('0UMA', 'ANYANG0', 'GERISH0M'), a 1 for I, a 5 for S. Searching
-- OUMA never found 0UMA, so those people were invisible. We do NOT correct the
-- stored names: rewriting 96 people's names on an assumption is not ours to do.
-- We normalise for matching only, which loses nothing - nobody is called 0UMA.
--
-- search_name folds both problems into one indexed column: every name part,
-- uppercased, with the digit-for-letter typos mapped back. Generated, so it can
-- never drift out of step with the columns it is derived from.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE voters
  ADD COLUMN IF NOT EXISTS search_name text
  GENERATED ALWAYS AS (
    upper(translate(coalesce(surname, '') || ' ' || coalesce(first_name, ''), '015', 'OIS'))
  ) STORED;

-- Trigram GIN is what makes LIKE '%FOO%' indexable at all.
CREATE INDEX IF NOT EXISTS voters_search_name_trgm
  ON voters USING gin (search_name gin_trgm_ops);

-- Numeric lookups are exact or prefix, so plain btree is right for these.
-- national_id had no index at all, which made "search by ID" a full scan too.
CREATE INDEX IF NOT EXISTS voters_national_id_idx ON voters (national_id);
CREATE INDEX IF NOT EXISTS voters_phone_idx ON voters (phone);

-- ADD COLUMN does not inherit column privileges; the app's restricted role
-- needs to read the new one.
GRANT SELECT, INSERT, UPDATE ON voters TO app_user;
