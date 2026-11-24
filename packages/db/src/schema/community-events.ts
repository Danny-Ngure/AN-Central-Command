import { date, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { wards } from './geography';

// Community engagements — meetings and barazas held with the ethnic and social
// communities of Nyali, and the residents who attended.
//
// Kept apart from `meetings` on purpose: a meeting is the campaign's own diary
// entry, with an owner and invitees drawn from `people`. An engagement belongs
// to a community rather than a ward, and its attendees are residents with no
// `people` row — putting them in meetings.invitee_person_ids would mean
// inventing a staff record for every resident who turned up.
//
// RESTRICTED (SRS BR-130.1): attendees carry a national ID and phone number.
// See packages/db/migrations/0016_community_events.sql for the RLS policies.
export const communityEvents = pgTable(
  'community_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** 'Waswahili', 'Abaluhya', 'Mijikenda', 'Kamba', … */
    community: text('community').notNull(),
    title: text('title').notNull(),
    heldOn: date('held_on').notNull(),
    location: text('location'),
    /** Null when the engagement spans more than one ward. */
    wardId: uuid('ward_id').references(() => wards.id),
    notes: text('notes'),
    sourceFiles: text('source_files').array().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => ({
    communityIdx: index('community_events_community_idx').on(t.community),
    heldOnIdx: index('community_events_held_on_idx').on(t.heldOn),
  }),
);

export const communityEventAttendees = pgTable(
  'community_event_attendees',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => communityEvents.id, { onDelete: 'cascade' }),
    fullName: text('full_name').notNull(),
    /** The village or estate as given on the attendance list. */
    area: text('area'),
    nationalId: text('national_id'),
    /** E.164; canonicalised on load (see migration 0014). */
    phone: text('phone'),
    wardId: uuid('ward_id').references(() => wards.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    eventIdx: index('cea_event_idx').on(t.eventId),
    wardIdx: index('cea_ward_idx').on(t.wardId),
  }),
);

export type CommunityEvent = typeof communityEvents.$inferSelect;
export type CommunityEventAttendee = typeof communityEventAttendees.$inferSelect;
