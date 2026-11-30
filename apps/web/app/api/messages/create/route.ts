import { NextRequest } from 'next/server';
import { sql } from 'drizzle-orm';
import { withAuth, withRlsTx, ok, err } from '@/lib/api';
import { assertCanMessage } from '@/lib/messaging-guard';
import { audienceQuery, type AudienceFilter } from '@/lib/audience';

// POST /api/messages/create
//
// Resolve the audience into message_recipients rows and leave the broadcast in
// 'ready'. Dispatch is a SEPARATE, explicit step - composing and sending are
// not the same decision, and a mis-click while writing should never put 20,000
// texts on the wire.
//
// The whole thing runs in one transaction: a broadcast with half its
// recipients is worse than no broadcast, because the team cannot tell which
// half is missing.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAuth(async (req: NextRequest, { claims }) => {
  // Mass messaging is restricted to named people - see lib/admin.ts.
  if (!(await assertCanMessage(claims.sub))) {
    return err('MSG_FORBIDDEN', 'You do not have access to mass messaging.', 403);
  }
  const body = (await req.json()) as {
    title?: string;
    channel?: string;
    template?: string;
    filter?: AudienceFilter;
  };

  const title = (body.title ?? '').trim();
  const template = (body.template ?? '').trim();
  const channel = body.channel === 'whatsapp' ? 'whatsapp' : 'sms';

  if (!title) return err('MSG_NO_TITLE', 'Give the broadcast a name so you can find it later.', 400);
  if (!template) return err('MSG_NO_BODY', 'Write the message first.', 400);
  if (!body.filter?.source) return err('MSG_BAD_AUDIENCE', 'Pick an audience first.', 400);

  const filter = body.filter;

  const data = await withRlsTx(claims, async (tx) => {
    const [b] = (await tx.execute(sql`
      INSERT INTO message_broadcasts
        (title, channel, body_template, audience_source, audience_snapshot,
         status, created_by_person_id)
      VALUES
        (${title}, ${channel}, ${template}, ${filter.source},
         ${JSON.stringify(filter)}::jsonb, 'ready', ${claims.sub})
      RETURNING id
    `)) as unknown as { id: string }[];

    const broadcastId = b!.id;

    // Rendering happens here, not at send time, so what each person will
    // receive is fixed and inspectable before anything leaves the building.
    // ON CONFLICT DO NOTHING covers the unique index on (broadcast, phone):
    // a number that appears twice in the source data is messaged once.
    const inserted = (await tx.execute(sql`
      INSERT INTO message_recipients
        (broadcast_id, recipient_name, recipient_phone, source_table, source_id,
         ward_name, status, rendered_body)
      SELECT ${broadcastId}, a.name, a.phone, a.source_table, a.source_id,
             a.ward_name, 'queued',
             replace(
               replace(${template}, '{{name}}',
                       coalesce(nullif(split_part(btrim(coalesce(a.name,'')), ' ', 1), ''), 'Mwananchi')),
               '{{ward}}', coalesce(a.ward_name, 'Nyali')
             )
      FROM (${audienceQuery(filter)}) AS a
      ON CONFLICT (broadcast_id, recipient_phone) DO NOTHING
      RETURNING 1
    `)) as unknown as unknown[];

    const total = inserted.length;

    await tx.execute(sql`
      UPDATE message_broadcasts SET total_count = ${total} WHERE id = ${broadcastId}
    `);

    return { broadcastId, total, channel };
  });

  if (data.total === 0) {
    return err(
      'MSG_EMPTY_AUDIENCE',
      'Nobody in that audience has a usable phone number. Nothing was created.',
      400,
    );
  }

  return ok(data);
});
