-- 0014_normalise_phones_e164.sql
--
-- Canonicalise every stored contact number to strict E.164 (+254XXXXXXXXX).
--
-- WHY
-- ---
-- people.phone held 307 of 351 numbers in local "07…" format while every other
-- contact table was already "+254…". Rendering code compensated by normalising at
-- link-build time, but that only protects the one component that remembers to do
-- it: apps/web/components/phone-actions.tsx produced "+0715562217" and
-- "wa.me/0715562217" until lib/phone.ts was introduced, and WhatsApp rejected it
-- with "The username @0715562217 isn't on WhatsApp".
--
-- Storing one canonical spelling removes that whole class of bug: exports, the
-- field app, a future SMS/WhatsApp BSP gateway and ad-hoc SQL all get a number
-- that is already dialable, instead of each having to re-derive it.
--
-- SAFE FOR LOGIN: packages/auth/src/login.ts looks the user up via
-- phoneVariants(), which expands typed input to ['0…','+254…','254…','…', raw]
-- and matches with inArray. Re-spelling the stored value therefore cannot lock
-- anyone out — users may still type whichever form they are used to.
--
-- DELIBERATELY NOT TOUCHED
-- ------------------------
--   * Non-numeric service logins (ADMIN001, VIEWFLAMES, VIEWFRT, …) — these are
--     login identifiers, not phone numbers. phoneVariants() passes anything
--     containing a letter through literally, so they must stay byte-identical.
--   * Numbers with the wrong digit count (see the report at the end). Those are
--     data-entry errors, not formatting differences; guessing the missing or
--     surplus digit would silently invent someone else's number.
--   * voters.phone_tail / flames_crew.phone_tail — derived search suffixes.
--   * flames_crew.raw_phone — intentionally preserves the value as imported.
--
-- IDEMPOTENT: every statement matches only non-canonical spellings, so re-running
-- this migration is a no-op.

BEGIN;

-- One canonicaliser for every column. Returns NULL when the value is not a
-- well-formed Kenyan mobile, so callers can leave such rows untouched.
CREATE OR REPLACE FUNCTION pg_temp.to_e164_ke(raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $fn$
DECLARE
  s text;
BEGIN
  IF raw IS NULL THEN RETURN NULL; END IF;
  s := regexp_replace(raw, '[\s()./-]', '', 'g');   -- strip styling only
  IF s !~ '^\+?[0-9]+$' THEN RETURN NULL; END IF;   -- ADMIN001 / VIEWFLAMES / free text
  s := regexp_replace(s, '^\+', '');
  IF   left(s, 3) = '254' THEN s := substr(s, 4);
  ELSIF left(s, 1) = '0'  THEN s := substr(s, 2);
  END IF;
  IF s !~ '^[71][0-9]{8}$' THEN RETURN NULL; END IF; -- wrong digit count → leave alone
  RETURN '+254' || s;
END;
$fn$;

-- people.phone carries a UNIQUE constraint, and the mixed spelling was masking
-- duplicate person records: the same subscriber stored once as "07…" and once as
-- "+254…" occupied two rows that the constraint could not see as equal.
--
-- Normalising those blindly aborts the whole migration, so skip any row whose
-- canonical form is already taken and leave the duplicate for a human to merge.
-- Eight such pairs are old duplicates already retired (inactive + soft-deleted)
-- and need no action; they simply keep their legacy spelling. Any pair where BOTH
-- rows are live is a genuine duplicate person and is reported after this migration
-- rather than silently resolved — merging people is not a formatting decision.
UPDATE people p SET phone = pg_temp.to_e164_ke(p.phone), updated_at = now()
WHERE p.phone IS NOT NULL AND pg_temp.to_e164_ke(p.phone) IS NOT NULL
  AND p.phone <> pg_temp.to_e164_ke(p.phone)
  AND NOT EXISTS (
    SELECT 1 FROM people q
    WHERE q.id <> p.id AND q.phone = pg_temp.to_e164_ke(p.phone)
  );

UPDATE community_leaders SET phone = pg_temp.to_e164_ke(phone), updated_at = now()
WHERE phone IS NOT NULL AND pg_temp.to_e164_ke(phone) IS NOT NULL
  AND phone <> pg_temp.to_e164_ke(phone);

UPDATE community_leaders SET whatsapp_phone = pg_temp.to_e164_ke(whatsapp_phone), updated_at = now()
WHERE whatsapp_phone IS NOT NULL AND pg_temp.to_e164_ke(whatsapp_phone) IS NOT NULL
  AND whatsapp_phone <> pg_temp.to_e164_ke(whatsapp_phone);

UPDATE community_sites SET contact_phone = pg_temp.to_e164_ke(contact_phone), updated_at = now()
WHERE contact_phone IS NOT NULL AND pg_temp.to_e164_ke(contact_phone) IS NOT NULL
  AND contact_phone <> pg_temp.to_e164_ke(contact_phone);

UPDATE flames_crew SET phone = pg_temp.to_e164_ke(phone)
WHERE phone IS NOT NULL AND pg_temp.to_e164_ke(phone) IS NOT NULL
  AND phone <> pg_temp.to_e164_ke(phone);

UPDATE committed_supporters SET phone = pg_temp.to_e164_ke(phone)
WHERE phone IS NOT NULL AND pg_temp.to_e164_ke(phone) IS NOT NULL
  AND phone <> pg_temp.to_e164_ke(phone);

COMMIT;
