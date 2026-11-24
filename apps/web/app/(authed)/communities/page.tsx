import Link from 'next/link';
import { and, count, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { beneficiaries, communityEventAttendees, communityEvents } from '@an/db';
import { getServerAuthOrRedirect } from '@/lib/server-auth';
import { withRlsTx } from '@/lib/api';

export const dynamic = 'force-dynamic';

// Communities the campaign engages with — the ethnic and social groupings that
// bursaries, meetings and outreach are organised around.
//
// There is no `communities` table yet. What exists today is evidence: every
// beneficiary award carries the cohort_group it was listed under, and those
// headings name the community ("LUHYA COMMUNITY", "MIJIKENDA (AMIDZI) BURSARY -
// KONGOWEA WARD"). This page rolls those up so the list is real rather than
// hand-typed, and is the place the meeting records will attach to once supplied.

/**
 * Several cohort headings describe the SAME community split across wards —
 * Mijikenda appears five times, once per ward, plus a bare "MIJIKENDA COMMUNITY".
 * Kamba appears as both "KAMBA COMMUNITY" and "AKAMBA COMMUNITY, NYALI SUB-COUNTY".
 * Folding these together keeps the list a list of communities rather than of
 * headings; the raw headings stay visible underneath each card.
 */
const CANON: Array<{ name: string; match: RegExp; note?: string }> = [
  { name: 'Mijikenda (Amidzi)', match: /mijikenda|amidzi/i, note: 'Coastal host community; bursaries run per ward' },
  { name: 'Kamba', match: /\bak?amba\b/i },
  { name: 'Luhya', match: /luhya/i },
  { name: 'Luo', match: /\bluo\b/i },
  { name: 'Kisii', match: /kisii/i },
  { name: 'Swahili', match: /swahili/i },
  { name: 'GEMA', match: /\bgema\b/i, note: 'Gikuyu, Embu, Meru and Akamba association' },
];

function canonical(heading: string): { name: string; note?: string } | null {
  for (const c of CANON) if (c.match.test(heading)) return { name: c.name, note: c.note };
  return null;
}

export default async function CommunitiesPage() {
  const claims = await getServerAuthOrRedirect();

  // Recorded engagements — the meetings actually held with each community.
  //
  // Attendee counts come from a SEPARATE GROUP BY merged in JS, not a correlated
  // subquery. A nested `sql<number>`(SELECT count(*) … ${table.col} …)`` used as a
  // column projection silently returns 0 here rather than erroring — it rendered
  // "0 attendees recorded" against an event holding 236. See CLAUDE.md,
  // "Drizzle quirk — avoid correlated subqueries".
  const { events, attendeeCounts } = await withRlsTx(claims, async (tx) => {
    const events = await tx
      .select({
        id: communityEvents.id,
        community: communityEvents.community,
        title: communityEvents.title,
        heldOn: communityEvents.heldOn,
        location: communityEvents.location,
      })
      .from(communityEvents)
      .where(isNull(communityEvents.deletedAt))
      .orderBy(desc(communityEvents.heldOn));

    const attendeeCounts = await tx
      .select({ eventId: communityEventAttendees.eventId, n: count() })
      .from(communityEventAttendees)
      .groupBy(communityEventAttendees.eventId);

    return { events, attendeeCounts };
  });

  const countByEvent = new Map(attendeeCounts.map((r) => [r.eventId, Number(r.n)]));

  const eventsByCommunity = new Map<string, typeof events>();
  for (const e of events) {
    const k = e.community.toLowerCase();
    eventsByCommunity.set(k, [...(eventsByCommunity.get(k) ?? []), e]);
  }

  const rows = await withRlsTx(claims, async (tx) =>
    tx
      .select({
        heading: beneficiaries.cohortGroup,
        n: count(),
      })
      .from(beneficiaries)
      .where(
        and(
          isNull(beneficiaries.deletedAt),
          or(
            ilike(beneficiaries.cohortGroup, '%communit%'),
            ilike(beneficiaries.cohortGroup, '%mijikenda%'),
            ilike(beneficiaries.cohortGroup, '%amidzi%'),
            ilike(beneficiaries.cohortGroup, '%swahili%'),
          ),
        ),
      )
      .groupBy(beneficiaries.cohortGroup)
      .orderBy(desc(count())),
  );

  // Fold the raw headings into canonical communities.
  const byCommunity = new Map<
    string,
    { name: string; note?: string; total: number; headings: Array<{ heading: string; n: number }> }
  >();

  for (const r of rows) {
    const heading = r.heading ?? '';
    const c = canonical(heading);
    if (!c) continue;
    const entry = byCommunity.get(c.name) ?? { name: c.name, note: c.note, total: 0, headings: [] };
    entry.total += Number(r.n);
    entry.headings.push({ heading, n: Number(r.n) });
    byCommunity.set(c.name, entry);
  }

  const communities = [...byCommunity.values()].sort((a, b) => b.total - a.total);
  const grandTotal = communities.reduce((s, c) => s + c.total, 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-brand-textActive">Communities</h1>
        <p className="text-sm text-brand-textMuted mt-1">
          {communities.length} communities evidenced across {grandTotal.toLocaleString()} programme awards.
        </p>
      </div>

      {/* RECORDED ENGAGEMENTS */}
      {events.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-brand-textActive">
            ✓ Recorded engagements ({events.length})
          </h2>
          {events.map((e) => (
            <Link
              key={e.id}
              href={`/communities/${encodeURIComponent(e.community)}`}
              className="block rounded-xl border border-brand-border border-l-4 border-l-emerald-500 bg-brand-cardBg p-4 hover:border-brand-orangeBright transition"
            >
              <div className="flex items-baseline justify-between gap-3 flex-wrap">
                <div>
                  <div className="text-base font-bold text-brand-textActive">{e.community}</div>
                  <div className="text-xs text-brand-textMuted">
                    {e.title}
                    {e.location ? ` · ${e.location}` : ''}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold text-emerald-300">
                    {new Date(`${e.heldOn}T00:00:00`).toLocaleDateString('en-GB', {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </div>
                  <div className="text-[11px] text-brand-textMuted">
                    {(countByEvent.get(e.id) ?? 0).toLocaleString()} attendees recorded
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </section>
      ) : (
        <div className="rounded-xl border border-brand-skyBlue/40 bg-brand-skyBlue/10 p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-brand-skyBlue mb-1">
            Awaiting meeting records
          </div>
          <p className="text-xs text-brand-textBody">
            These communities are derived from the group each bursary was awarded under. Meeting
            records are not held yet; once supplied they attach here.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {communities.map((c) => (
          <div key={c.name} className="rounded-xl border border-brand-border bg-brand-cardBg p-4 space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-base font-bold text-brand-textActive">{c.name}</h2>
              <span className="text-xl font-bold tabular-nums text-brand-orangeBright">{c.total}</span>
            </div>
            {c.note && <p className="text-[11px] text-brand-textMuted leading-snug">{c.note}</p>}

            <div className="pt-1 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-brand-textMuted">
                Listed under
              </div>
              {c.headings.map((h) => (
                <div key={h.heading} className="flex items-baseline justify-between gap-2 text-[11px]">
                  <span className="text-brand-textBody truncate">{h.heading}</span>
                  <span className="text-brand-textMuted tabular-nums shrink-0">{h.n}</span>
                </div>
              ))}
            </div>

            <Link
              href={`/beneficiaries?q=${encodeURIComponent(c.headings[0].heading)}`}
              className="inline-block pt-1 text-[11px] font-semibold text-brand-orangeBright hover:underline"
            >
              View beneficiaries →
            </Link>
          </div>
        ))}
      </div>

      {communities.length === 0 && (
        <div className="rounded-xl border border-brand-border bg-brand-cardBg p-6 text-sm text-brand-textMuted italic">
          No community groupings found in the programme records yet.
        </div>
      )}
    </div>
  );
}
