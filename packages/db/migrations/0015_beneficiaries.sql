-- 0015_beneficiaries.sql
--
-- ANHF programme beneficiaries: bursary recipients, boda boda bursary riders,
-- IYF trainees and church/KICODEP programme awards.
--
-- Consolidated from 27 foundation PDFs supplied by the Patron's office. The
-- source documents overlap heavily (FINAL LIST, FINAL LIST REFRESHED, "added",
-- "totalllll" are successive drafts of the same roll), so records are keyed on
-- name + school and `source_files` records every document a person appeared in.
--
-- PII NOTE (SRS BR-130.1 / NFR-012)
-- --------------------------------
-- These are identified individuals, many of them schoolchildren, together with a
-- guardian name and contact number. The table carries the same RLS posture as
-- community_leaders: ward-scoped staff see their own ward, leadership and
-- oversight see everything. It is NOT exposed to canvassers.

CREATE TABLE IF NOT EXISTS beneficiaries (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name      text NOT NULL,
  programme      text NOT NULL,              -- bursary | bodaboda_bursary | iyf_training | kicodep_bursary | church_bursary
  cohort_group   text,                       -- the group heading the award was listed under
  school         text,
  admission_no   text,
  guardian_name  text,
  phone          text,                       -- E.164, canonicalised on load (see 0014)
  course         text,                       -- IYF trainees only
  ward_id        uuid REFERENCES wards(id),
  source_files   text[] NOT NULL DEFAULT '{}',
  notes          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  deleted_at     timestamptz
);

CREATE INDEX IF NOT EXISTS beneficiaries_programme_idx ON beneficiaries (programme);
CREATE INDEX IF NOT EXISTS beneficiaries_ward_idx      ON beneficiaries (ward_id);
CREATE INDEX IF NOT EXISTS beneficiaries_name_idx      ON beneficiaries (lower(full_name));

-- Same name in the same school is the same award — keeps re-running the loader
-- idempotent across the overlapping source drafts.
CREATE UNIQUE INDEX IF NOT EXISTS beneficiaries_identity_idx
  ON beneficiaries (lower(full_name), lower(coalesce(school, programme)))
  WHERE deleted_at IS NULL;

ALTER TABLE beneficiaries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS beneficiaries_read_all_app    ON beneficiaries;
DROP POLICY IF EXISTS beneficiaries_read_viewall    ON beneficiaries;
DROP POLICY IF EXISTS beneficiaries_read_leadership ON beneficiaries;
DROP POLICY IF EXISTS beneficiaries_read_ward       ON beneficiaries;
DROP POLICY IF EXISTS beneficiaries_write_leadership ON beneficiaries;

CREATE POLICY beneficiaries_read_all_app    ON beneficiaries FOR SELECT USING (rls_can_read_all());
CREATE POLICY beneficiaries_read_viewall    ON beneficiaries FOR SELECT USING (rls_can_view_all());
CREATE POLICY beneficiaries_read_leadership ON beneficiaries FOR SELECT USING (rls_is_leadership() OR rls_is_oversight());
CREATE POLICY beneficiaries_read_ward       ON beneficiaries FOR SELECT USING (rls_is_ward_scoped() AND ward_id = rls_ward_id());
CREATE POLICY beneficiaries_write_leadership ON beneficiaries FOR ALL
  USING (rls_is_leadership()) WITH CHECK (rls_is_leadership());

GRANT SELECT, INSERT, UPDATE, DELETE ON beneficiaries TO app_user;
