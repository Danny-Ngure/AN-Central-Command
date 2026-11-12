import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { wards } from './geography';

// ANHF programme beneficiaries — bursary recipients, boda boda bursary riders,
// IYF trainees and church / KICODEP programme awards.
//
// Consolidated from the foundation's own award documents. The source files
// overlap heavily (successive drafts of the same roll), so `sourceFiles` records
// every document a person appeared in — useful both as provenance and as a
// confidence signal: a name appearing in several drafts is well attested.
//
// RESTRICTED (SRS BR-130.1 / NFR-012): identified individuals, many of them
// schoolchildren, with a guardian name and contact number. RLS mirrors
// community_leaders — ward-scoped staff see their own ward, leadership and
// oversight see all. See packages/db/migrations/0015_beneficiaries.sql.
export const beneficiaries = pgTable(
  'beneficiaries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    fullName: text('full_name').notNull(),
    /** bursary | bodaboda_bursary | iyf_training | kicodep_bursary | church_bursary */
    programme: text('programme').notNull(),
    /** The group heading the award was listed under, e.g. "LUO, FRERETOWN". */
    cohortGroup: text('cohort_group'),
    school: text('school'),
    admissionNo: text('admission_no'),
    guardianName: text('guardian_name'),
    /** E.164; canonicalised on load (see migration 0014). */
    phone: text('phone'),
    /** IYF trainees only — the course they were enrolled on. */
    course: text('course'),
    wardId: uuid('ward_id').references(() => wards.id),
    sourceFiles: text('source_files').array().notNull().default([]),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => ({
    programmeIdx: index('beneficiaries_programme_idx').on(t.programme),
    wardIdx: index('beneficiaries_ward_idx').on(t.wardId),
  }),
);

export type Beneficiary = typeof beneficiaries.$inferSelect;
export type NewBeneficiary = typeof beneficiaries.$inferInsert;
