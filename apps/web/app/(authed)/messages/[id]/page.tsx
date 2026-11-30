import Link from 'next/link';
import { notFound } from 'next/navigation';
import { eq, sql } from 'drizzle-orm';
import { db, people } from '@an/db';
import { canUseMessaging } from '@/lib/admin';
import { getServerAuthOrRedirect } from '@/lib/server-auth';
import { withRlsTx } from '@/lib/api';
import { AUDIENCE_LABELS, type AudienceSource } from '@/lib/audience';
import { SendPanel } from './send-panel';

// /messages/[id] — review a built broadcast, then send it.
//
// The recipient list is shown in full before anything is dispatched. A number
// on screen is the last chance to catch a mistake that would otherwise reach
// thousands of people.
export const dynamic = 'force-dynamic';

const PAGE = 100;

export default async function BroadcastPage({
  params, searchParams,
}: { params: { id: string }; searchParams: { page?: string } }) {
  const claims = await getServerAuthOrRedirect();

  // Same gate as the index - a direct link to a broadcast must not bypass it.
  const [me] = await db
    .select({ fullName: people.fullName })
    .from(people)
    .where(eq(people.id, claims.sub))
    .limit(1);
  if (!canUseMessaging(me?.fullName)) notFound();

  const page = Math.max(1, Number(searchParams.page ?? 1) || 1);

  const data = await withRlsTx(claims, async (tx) => {
    const heads = (await tx.execute(sql`
      SELECT b.*, p.full_name AS created_by
        FROM message_broadcasts b
        LEFT JOIN people p ON p.id = b.created_by_person_id
       WHERE b.id = ${params.id}
    `)) as unknown as Record<string, unknown>[];
    if (heads.length === 0) return null;

    const recipients = (await tx.execute(sql`
      SELECT id, recipient_name, recipient_phone, ward_name, status,
             rendered_body, error_message
        FROM message_recipients
       WHERE broadcast_id = ${params.id}
       ORDER BY recipient_name NULLS LAST
       LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}
    `)) as unknown as {
      id: string; recipient_name: string | null; recipient_phone: string;
      ward_name: string | null; status: string; rendered_body: string | null;
      error_message: string | null;
    }[];

    return { head: heads[0]!, recipients };
  });

  if (!data) notFound();

  const h = data.head as {
    id: string; title: string; channel: string; status: string; body_template: string;
    audience_source: string; total_count: number; sent_count: number; failed_count: number;
    created_by: string | null; created_at: string; error_message: string | null;
  };

  const pages = Math.max(1, Math.ceil(h.total_count / PAGE));

  return (
    <div className="space-y-5 max-w-5xl">
      <div>
        <Link href="/messages" className="text-xs font-semibold text-brand-textMuted hover:text-brand-burnt">
          &larr; All messages
        </Link>
        <h1 className="text-2xl font-bold text-brand-textActive mt-1">{h.title}</h1>
        <p className="text-sm text-brand-textMuted">
          {h.channel === 'sms' ? 'SMS' : 'WhatsApp'} &middot;{' '}
          {AUDIENCE_LABELS[h.audience_source as AudienceSource] ?? h.audience_source} &middot;{' '}
          {h.total_count.toLocaleString()} recipients
          {h.created_by && <> &middot; built by {h.created_by}</>}
        </p>
      </div>

      <div className="rounded-xl border border-brand-border bg-brand-cardBg p-4">
        <div className="text-[10px] font-bold uppercase tracking-wider text-brand-textMuted mb-1">
          Message
        </div>
        <p className="text-sm text-brand-textActive whitespace-pre-wrap">{h.body_template}</p>
      </div>

      {h.error_message && (
        <div className="rounded-xl border border-brand-danger/40 bg-brand-danger/10 p-3 text-sm text-brand-danger">
          {h.error_message}
        </div>
      )}

      <SendPanel
        broadcastId={h.id}
        channel={h.channel}
        status={h.status}
        total={h.total_count}
        sent={h.sent_count}
        failed={h.failed_count}
      />

      <section className="space-y-2">
        <h2 className="text-sm font-bold uppercase tracking-wider text-brand-textMuted">
          Recipients
        </h2>
        <div className="rounded-xl border border-brand-border bg-brand-cardBg overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wider text-brand-textMuted border-b border-brand-border">
                <th className="px-3 py-2 font-bold">Name</th>
                <th className="px-3 py-2 font-bold">Number</th>
                <th className="px-3 py-2 font-bold">Ward</th>
                <th className="px-3 py-2 font-bold">Status</th>
                {h.channel === 'whatsapp' && <th className="px-3 py-2 font-bold">Send</th>}
              </tr>
            </thead>
            <tbody>
              {data.recipients.map((r) => (
                <tr key={r.id} className="border-b border-brand-border/50 last:border-0">
                  <td className="px-3 py-2 font-semibold text-brand-textActive">{r.recipient_name ?? '—'}</td>
                  <td className="px-3 py-2 font-mono text-[12px]">
                    <a href={`tel:${r.recipient_phone}`} className="hover:text-brand-burnt">{r.recipient_phone}</a>
                  </td>
                  <td className="px-3 py-2 text-[11px] text-brand-textMuted">{r.ward_name ?? '—'}</td>
                  <td className="px-3 py-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider">{r.status}</span>
                    {r.error_message && (
                      <div className="text-[10px] text-brand-danger">{r.error_message}</div>
                    )}
                  </td>
                  {h.channel === 'whatsapp' && (
                    <td className="px-3 py-2">
                      <a
                        href={`https://wa.me/${r.recipient_phone.replace(/^\+/, '')}?text=${encodeURIComponent(r.rendered_body ?? '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center min-h-[36px] rounded-lg bg-emerald-500/15 border border-emerald-500/40 px-3 text-[11px] font-bold uppercase tracking-wider text-emerald-700 hover:bg-emerald-500/25"
                      >
                        WhatsApp
                      </a>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {pages > 1 && (
          <div className="flex items-center gap-2 text-sm">
            {page > 1 && (
              <Link href={`/messages/${h.id}?page=${page - 1}`} className="rounded-md border border-brand-border px-3 py-1.5 font-semibold hover:border-brand-burnt">
                &larr; Previous
              </Link>
            )}
            <span className="text-brand-textMuted text-xs">Page {page} of {pages}</span>
            {page < pages && (
              <Link href={`/messages/${h.id}?page=${page + 1}`} className="rounded-md border border-brand-border px-3 py-1.5 font-semibold hover:border-brand-burnt">
                Next &rarr;
              </Link>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
