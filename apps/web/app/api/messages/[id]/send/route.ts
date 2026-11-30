import { NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { sql } from 'drizzle-orm';
import { withRlsTx, ok, err } from '@/lib/api';
import { getServerAuth } from '@/lib/server-auth';
import { assertCanMessage } from '@/lib/messaging-guard';
import { getSmsProvider } from '@/lib/sms-provider';

// POST /api/messages/[id]/send
//
// Dispatch the queued recipients of one broadcast.
//
// Only rows still in 'queued' are picked up, and each is moved out of 'queued'
// as its result comes back. That is what makes this safe to call again after a
// timeout or a crash: the second run sees only what the first never finished,
// so nobody is texted twice.
//
// BATCH_LIMIT caps one invocation. A serverless request will not stay alive
// for 20,000 sends, and pretending otherwise produces a half-finished
// broadcast with no record of where it stopped. Instead the caller is told how
// many remain and calls again - the UI does this automatically.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const BATCH_LIMIT = 200;

export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const claims = await getServerAuth();
  if (!claims) return err('AUTH_REQUIRED', 'Sign in first.', 401);

  // Mass messaging is restricted to named people - see lib/admin.ts.
  if (!(await assertCanMessage(claims.sub))) {
    return err('MSG_FORBIDDEN', 'You do not have access to mass messaging.', 403);
  }
  const broadcastId = params.id;
  if (!broadcastId) return err('MSG_NO_ID', 'Which broadcast?', 400);

  const provider = getSmsProvider();

  const head = await withRlsTx(claims, async (tx) => {
    const rows = (await tx.execute(sql`
      SELECT id, channel, status, total_count FROM message_broadcasts WHERE id = ${broadcastId}
    `)) as unknown as { id: string; channel: string; status: string; total_count: number }[];
    return rows[0] ?? null;
  });

  if (!head) return err('MSG_NOT_FOUND', 'That broadcast no longer exists.', 404);
  if (head.status === 'sent') return err('MSG_ALREADY_SENT', 'This broadcast has already finished.', 409);
  if (head.status === 'cancelled') return err('MSG_CANCELLED', 'This broadcast was cancelled.', 409);

  // WhatsApp has no gateway here. Say so plainly rather than queue work that
  // will never run - see WHATSAPP_BULK_NOTE in lib/sms-provider.ts.
  if (head.channel === 'whatsapp') {
    return err(
      'MSG_WHATSAPP_MANUAL',
      'WhatsApp broadcasts are sent one chat at a time from this page until a WhatsApp Business account is connected. Open the recipient list to send them.',
      409,
    );
  }

  if (!provider.isConfigured()) {
    await withRlsTx(claims, async (tx) => {
      await tx.execute(sql`
        UPDATE message_broadcasts
           SET status = 'failed',
               error_message = ${'SMS gateway not configured: ' + provider.configHint()}
         WHERE id = ${broadcastId}
      `);
    });
    return err(
      'MSG_NO_PROVIDER',
      `No SMS gateway is connected yet. Add ${provider.configHint()} to apps/web/.env.local and restart. Nothing was sent.`,
      503,
    );
  }

  const batch = await withRlsTx(claims, async (tx) => {
    await tx.execute(sql`
      UPDATE message_broadcasts
         SET status = 'sending', started_at = coalesce(started_at, now()), provider = ${provider.name}
       WHERE id = ${broadcastId}
    `);
    const rows = (await tx.execute(sql`
      SELECT id, recipient_phone, rendered_body
        FROM message_recipients
       WHERE broadcast_id = ${broadcastId} AND status = 'queued'
       ORDER BY created_at
       LIMIT ${BATCH_LIMIT}
    `)) as unknown as { id: string; recipient_phone: string; rendered_body: string | null }[];
    return rows;
  });

  if (batch.length === 0) {
    // finish() supplies the authoritative `remaining`, so don't shadow it.
    const done = await finish(claims, broadcastId);
    return ok({ dispatched: 0, ...done });
  }

  const results = await provider.send(
    batch.map((r) => ({ phone: r.recipient_phone, body: r.rendered_body ?? '' })),
  );
  const byPhone = new Map(results.map((r) => [r.phone, r]));

  await withRlsTx(claims, async (tx) => {
    for (const r of batch) {
      const res = byPhone.get(r.recipient_phone);
      // A number the gateway said nothing about stays a failure, not a
      // success - we cannot claim delivery we were not told about.
      const okSend = res?.ok === true;
      await tx.execute(sql`
        UPDATE message_recipients
           SET status = ${okSend ? 'sent' : 'failed'},
               provider_message_id = ${res?.providerMessageId ?? null},
               provider_status = ${res?.providerStatus ?? null},
               error_message = ${okSend ? null : (res?.error ?? 'No response from gateway')},
               sent_at = ${okSend ? sql`now()` : null}
         WHERE id = ${r.id}
      `);
    }
  });

  const done = await finish(claims, broadcastId);
  revalidatePath('/messages');
  revalidatePath(`/messages/${broadcastId}`);

  return ok({ dispatched: batch.length, ...done });
}

/** Refresh the counters and close the broadcast once nothing is queued. */
async function finish(claims: Parameters<typeof withRlsTx>[0], broadcastId: string) {
  return withRlsTx(claims, async (tx) => {
    const rows = (await tx.execute(sql`
      UPDATE message_broadcasts b
         SET sent_count   = c.sent,
             failed_count = c.failed,
             status       = CASE WHEN c.queued = 0 THEN 'sent' ELSE 'sending' END,
             completed_at = CASE WHEN c.queued = 0 THEN now() ELSE NULL END
        FROM (
          SELECT count(*) FILTER (WHERE status IN ('sent','delivered'))::int AS sent,
                 count(*) FILTER (WHERE status = 'failed')::int              AS failed,
                 count(*) FILTER (WHERE status = 'queued')::int              AS queued
            FROM message_recipients WHERE broadcast_id = ${broadcastId}
        ) AS c
       WHERE b.id = ${broadcastId}
      RETURNING b.sent_count, b.failed_count, b.status
    `)) as unknown as { sent_count: number; failed_count: number; status: string }[];

    const remaining = (await tx.execute(sql`
      SELECT count(*)::int AS n FROM message_recipients
       WHERE broadcast_id = ${broadcastId} AND status = 'queued'
    `)) as unknown as { n: number }[];

    return {
      sent: rows[0]?.sent_count ?? 0,
      failed: rows[0]?.failed_count ?? 0,
      status: rows[0]?.status ?? 'sending',
      remaining: remaining[0]?.n ?? 0,
    };
  });
}
