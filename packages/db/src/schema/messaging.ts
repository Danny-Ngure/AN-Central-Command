import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { people } from './identity';

// Mass messaging. See packages/db/migrations/0018_message_broadcasts.sql for
// why the recipient list is materialised rather than recomputed at send time,
// and why the phone and the rendered text are denormalised onto each row.

export const messageBroadcasts = pgTable(
  'message_broadcasts',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    title: text('title').notNull(),
    /** 'sms' | 'whatsapp' */
    channel: text('channel').notNull(),
    bodyTemplate: text('body_template').notNull(),
    audienceSource: text('audience_source').notNull(),
    audienceSnapshot: jsonb('audience_snapshot').notNull().default({}),
    /** draft | ready | sending | sent | failed | cancelled */
    status: text('status').notNull().default('draft'),
    totalCount: integer('total_count').notNull().default(0),
    sentCount: integer('sent_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    provider: text('provider'),
    providerCost: numeric('provider_cost', { precision: 12, scale: 4 }),
    createdByPersonId: uuid('created_by_person_id').references(() => people.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    errorMessage: text('error_message'),
  },
  (t) => ({
    statusIdx: index('message_broadcasts_status_idx').on(t.status),
    createdIdx: index('message_broadcasts_created_idx').on(t.createdAt),
  }),
);

export const messageRecipients = pgTable(
  'message_recipients',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    broadcastId: uuid('broadcast_id')
      .notNull()
      .references(() => messageBroadcasts.id, { onDelete: 'cascade' }),
    recipientName: text('recipient_name'),
    recipientPhone: text('recipient_phone').notNull(),
    /** people | community | site | beneficiary | voter */
    sourceTable: text('source_table').notNull(),
    sourceId: uuid('source_id'),
    wardName: text('ward_name'),
    /** queued | sent | delivered | failed | skipped */
    status: text('status').notNull().default('queued'),
    renderedBody: text('rendered_body'),
    providerMessageId: text('provider_message_id'),
    providerStatus: text('provider_status'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => ({
    broadcastIdx: index('message_recipients_broadcast_idx').on(t.broadcastId),
    statusIdx: index('message_recipients_status_idx').on(t.broadcastId, t.status),
    phoneIdx: index('message_recipients_phone_idx').on(t.recipientPhone),
    // The guard that makes a resumed or double-clicked send safe.
    uniquePerBroadcast: uniqueIndex('message_recipients_unique_per_broadcast').on(
      t.broadcastId,
      t.recipientPhone,
    ),
  }),
);

export const messageOptOuts = pgTable('message_opt_outs', {
  phone: text('phone').primaryKey(),
  reason: text('reason'),
  source: text('source'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
