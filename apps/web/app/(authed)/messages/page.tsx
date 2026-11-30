import Link from 'next/link';
import { notFound } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { db, people } from '@an/db';
import { getServerAuthOrRedirect } from '@/lib/server-auth';
import { withRlsTx } from '@/lib/api';
import { canUseMessaging } from '@/lib/admin';
import { AUDIENCE_LABELS, type AudienceSource } from '@/lib/audience';
import { Composer } from './composer';

// /messages — mass SMS and WhatsApp.
//
// Always dynamic: a broadcast's counters move while you watch it send, and a
// cached page would show a stale "0 sent" against a finished send.
export const dynamic = 'force-dynamic';

interface Row {
  id: string;
  title: string;
  channel: string;
  status: string;
  audience_source: string;
  total_count: number;
  sent_count: number;
  failed_count: number;
  created_at: string;
}

export default async function MessagesPage() {
  const claims = await getServerAuthOrRedirect();

  // Access check, enforced here and not merely by hiding the menu entry.
  // notFound() rather than a redirect or an "access denied" page: someone who
  // is not allowed to use this should not learn that it exists.
  const [me] = await db
    .select({ fullName: people.fullName })
    .from(people)
    .where(eq(people.id, claims.sub))
    .limit(1);
  if (!canUseMessaging(me?.fullName)) notFound();

  const data = await withRlsTx(claims, async (tx) => {
    const broadcasts = (await tx.execute(sql`
      SELECT id, title, channel, status, audience_source,
             total_count, sent_count, failed_count, created_at
        FROM message_broadcasts
       ORDER BY created_at DESC
       LIMIT 50
    `)) as unknown as Row[];

    // Reachable counts per source, so the audience picker shows real numbers
    // before anything is chosen. Separate counts rather than one query with
    // correlated subqueries — see the Drizzle note in CLAUDE.md.
    const counts = (await tx.execute(sql`
      SELECT 'team' AS src, count(DISTINCT phone)::int AS n FROM people
        WHERE active AND deleted_at IS NULL AND phone ~ '^\\+254[71][0-9]{8}$'
      UNION ALL
      SELECT 'community', count(DISTINCT phone)::int FROM community_event_attendees
        WHERE phone ~ '^\\+254[71][0-9]{8}$'
      UNION ALL
      SELECT 'site_contacts', count(DISTINCT contact_phone)::int FROM community_sites
        WHERE contact_phone ~ '^\\+254[71][0-9]{8}$'
      UNION ALL
      SELECT 'beneficiaries', count(DISTINCT phone)::int FROM beneficiaries
        WHERE phone ~ '^\\+254[71][0-9]{8}$'
      UNION ALL
      SELECT 'voters', count(DISTINCT phone)::int FROM voters
        WHERE phone ~ '^\\+254[71][0-9]{8}$' AND consent_withdrawn_at IS NULL
    `)) as unknown as { src: string; n: number }[];

    const wards = (await tx.execute(sql`
      SELECT name FROM wards ORDER BY name
    `)) as unknown as { name: string }[];

    const communities = (await tx.execute(sql`
      SELECT DISTINCT community FROM community_events ORDER BY community
    `)) as unknown as { community: string }[];

    const siteTypes = (await tx.execute(sql`
      SELECT DISTINCT type::text AS type FROM community_sites
       WHERE contact_phone ~ '^\\+254[71][0-9]{8}$' ORDER BY 1
    `)) as unknown as { type: string }[];

    const optOuts = (await tx.execute(sql`
      SELECT count(*)::int AS n FROM message_opt_outs
    `)) as unknown as { n: number }[];

    return {
      broadcasts,
      counts: Object.fromEntries(counts.map((c) => [c.src, c.n])) as Record<string, number>,
      wards: wards.map((w) => w.name),
      communities: communities.map((c) => c.community),
      siteTypes: siteTypes.map((s) => s.type),
      optOuts: optOuts[0]?.n ?? 0,
    };
  });

  const reachable = Object.values(data.counts).reduce((a, b) => a + b, 0);
  const smsReady = Boolean(process.env.AT_API_KEY && process.env.AT_USERNAME);

  return (
    <div className="space-y-6 max-w-6xl">
      <header className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold text-brand-textActive">Messages</h1>
        <p className="text-sm text-brand-textMuted">
          Send one message to a whole audience by SMS, or open WhatsApp chats one at a time.
          Every send is recorded against the people it reached.
        </p>
      </header>

      {/* Reach at a glance */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {(Object.keys(AUDIENCE_LABELS) as AudienceSource[]).map((k) => (
          <div key={k} className="rounded-xl border border-brand-border bg-brand-cardBg p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-brand-textMuted">
              {AUDIENCE_LABELS[k]}
            </div>
            <div className="text-2xl font-black text-brand-burnt tabular-nums">
              {(data.counts[k] ?? 0).toLocaleString()}
            </div>
            <div className="text-[10px] text-brand-textMuted">reachable numbers</div>
          </div>
        ))}
      </div>

      {!smsReady && (
        <div className="rounded-xl border border-brand-gold/50 bg-brand-gold/10 p-4 text-sm">
          <div className="font-bold text-brand-textActive mb-1">No SMS gateway connected yet</div>
          <p className="text-brand-textBody leading-relaxed">
            You can compose a broadcast and build the recipient list now, but nothing can be
            dispatched until an Africa&rsquo;s Talking account is connected. Add{' '}
            <code className="font-mono text-xs bg-black/5 px-1 rounded">AT_API_KEY</code>,{' '}
            <code className="font-mono text-xs bg-black/5 px-1 rounded">AT_USERNAME</code> and{' '}
            <code className="font-mono text-xs bg-black/5 px-1 rounded">AT_SENDER_ID</code> to{' '}
            <code className="font-mono text-xs bg-black/5 px-1 rounded">apps/web/.env.local</code>,
            then restart. Until then the app refuses to dispatch rather than pretending to send.
          </p>
        </div>
      )}

      <Composer
        wards={data.wards}
        communities={data.communities}
        siteTypes={data.siteTypes}
        counts={data.counts}
        smsReady={smsReady}
      />

      {/* History */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider text-brand-textMuted">
            Sent &amp; drafted
          </h2>
          {data.optOuts > 0 && (
            <span className="text-[11px] text-brand-textMuted">
              {data.optOuts} number{data.optOuts === 1 ? '' : 's'} opted out &mdash; excluded from every audience
            </span>
          )}
        </div>

        {data.broadcasts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-brand-border p-8 text-center text-sm text-brand-textMuted">
            Nothing sent yet. Compose one above &mdash; it is built and reviewed before anything goes out.
          </div>
        ) : (
          <div className="rounded-xl border border-brand-border bg-brand-cardBg overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-wider text-brand-textMuted border-b border-brand-border">
                  <th className="px-3 py-2 font-bold">Broadcast</th>
                  <th className="px-3 py-2 font-bold">Channel</th>
                  <th className="px-3 py-2 font-bold">Audience</th>
                  <th className="px-3 py-2 font-bold text-right">People</th>
                  <th className="px-3 py-2 font-bold text-right">Sent</th>
                  <th className="px-3 py-2 font-bold text-right">Failed</th>
                  <th className="px-3 py-2 font-bold">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.broadcasts.map((b) => (
                  <tr key={b.id} className="border-b border-brand-border/50 last:border-0 hover:bg-brand-cardBgHeavy/50">
                    <td className="px-3 py-2">
                      <Link href={`/messages/${b.id}`} className="font-semibold text-brand-textActive hover:text-brand-burnt">
                        {b.title}
                      </Link>
                      <div className="text-[10px] text-brand-textMuted">
                        {new Date(b.created_at).toLocaleString('en-KE')}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-[11px] uppercase font-bold text-brand-textMuted">{b.channel}</td>
                    <td className="px-3 py-2 text-[11px] text-brand-textMuted">
                      {AUDIENCE_LABELS[b.audience_source as AudienceSource] ?? b.audience_source}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{b.total_count.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-600 font-semibold">{b.sent_count.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-rose-600">{b.failed_count ? b.failed_count.toLocaleString() : '—'}</td>
                    <td className="px-3 py-2"><StatusChip status={b.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="text-[11px] text-brand-textMuted leading-relaxed border-t border-brand-border pt-3">
        {reachable.toLocaleString()} numbers are reachable across all registers. Numbers that are
        malformed, or that have opted out, are excluded automatically &mdash; and voters who withdrew
        consent are never included, whichever audience is chosen.
      </p>
    </div>
  );
}

function StatusChip({ status }: { status: string }) {
  const map: Record<string, string> = {
    draft: 'bg-brand-textMuted/15 text-brand-textMuted border-brand-border',
    ready: 'bg-brand-gold/20 text-brand-brown border-brand-gold/40',
    sending: 'bg-brand-teal/15 text-brand-teal border-brand-teal/40',
    sent: 'bg-emerald-500/15 text-emerald-600 border-emerald-500/40',
    failed: 'bg-rose-500/15 text-rose-600 border-rose-500/40',
    cancelled: 'bg-brand-textMuted/15 text-brand-textMuted border-brand-border',
  };
  return (
    <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${map[status] ?? map.draft}`}>
      {status}
    </span>
  );
}
