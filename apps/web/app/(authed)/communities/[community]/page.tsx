import Link from 'next/link';
import { notFound } from 'next/navigation';
import { asc, count, desc, eq, ilike, isNull, sql } from 'drizzle-orm';
import { communityEventAttendees, communityEvents, wards } from '@an/db';
import { getServerAuthOrRedirect } from '@/lib/server-auth';
import { withRlsTx } from '@/lib/api';
import { PhoneActions } from '@/components/phone-actions';

export const dynamic = 'force-dynamic';

// One community's full record: every engagement held with it, and everyone who
// attended, grouped by ward. Reached by clicking a community on /communities.
//
// RESTRICTED (SRS BR-130.1): attendees are identified residents with a phone
// number. RLS on community_event_attendees keeps ward-scoped staff to their own
// ward; leadership and oversight see all.

export default async function CommunityDetail({
  params,
  searchParams,
}: {
  params: { community: string };
  searchParams: { q?: string };
}) {
  const claims = await getServerAuthOrRedirect();
  const slug = decodeURIComponent(params.community);
  const q = (searchParams.q ?? '').trim();

  const data = await withRlsTx(claims, async (tx) => {
    const events = await tx
      .select({
        id: communityEvents.id,
        community: communityEvents.community,
        title: communityEvents.title,
        heldOn: communityEvents.heldOn,
        location: communityEvents.location,
        notes: communityEvents.notes,
        sourceFiles: communityEvents.sourceFiles,
      })
      .from(communityEvents)
      .where(ilike(communityEvents.community, slug))
      .orderBy(desc(communityEvents.heldOn));

    if (events.length === 0) return { events: [], attendees: [], byWard: [] };

    const ids = events.map((e) => e.id);

    const attendees = await tx
      .select({
        id: communityEventAttendees.id,
        eventId: communityEventAttendees.eventId,
        fullName: communityEventAttendees.fullName,
        area: communityEventAttendees.area,
        nationalId: communityEventAttendees.nationalId,
        phone: communityEventAttendees.phone,
        wardName: wards.name,
      })
      .from(communityEventAttendees)
      .leftJoin(wards, eq(wards.id, communityEventAttendees.wardId))
      .where(sql`${communityEventAttendees.eventId} IN ${ids}`)
      .orderBy(asc(communityEventAttendees.fullName));

    // Separate GROUP BY, merged in JS — a correlated subquery silently returns 0
    // here (CLAUDE.md, "Drizzle quirk").
    const byWard = await tx
      .select({ wardName: wards.name, n: count() })
      .from(communityEventAttendees)
      .leftJoin(wards, eq(wards.id, communityEventAttendees.wardId))
      .where(sql`${communityEventAttendees.eventId} IN ${ids}`)
      .groupBy(wards.name);

    return { events, attendees, byWard };
  });

  if (data.events.length === 0) notFound();

  const communityName = data.events[0].community;
  const filtered = q
    ? data.attendees.filter(
        (a) =>
          a.fullName.toLowerCase().includes(q.toLowerCase()) ||
          (a.area ?? '').toLowerCase().includes(q.toLowerCase()) ||
          (a.nationalId ?? '').includes(q),
      )
    : data.attendees;

  // Group the (possibly filtered) attendees by ward for display.
  const groups = new Map<string, typeof filtered>();
  for (const a of filtered) {
    const k = a.wardName ?? 'Other / group list';
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  const ordered = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);

  const fmtDate = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <div>
          <Link href="/communities" className="text-xs text-brand-orangeBright hover:underline">
            ← All communities
          </Link>
          <h1 className="text-2xl font-bold text-brand-textActive mt-1">{communityName}</h1>
          <p className="text-sm text-brand-textMuted">
            {data.attendees.length.toLocaleString()} people recorded across{' '}
            {data.events.length} engagement{data.events.length === 1 ? '' : 's'}.
          </p>
        </div>
      </div>

      {/* ENGAGEMENTS */}
      <div className="space-y-2">
        {data.events.map((e) => (
          <div
            key={e.id}
            className="rounded-xl border border-brand-border border-l-4 border-l-emerald-500 bg-brand-cardBg p-4 space-y-2"
          >
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <div>
                <div className="text-sm font-bold text-brand-textActive">{e.title}</div>
                {e.location && (
                  <div className="text-xs text-brand-orangeBright font-semibold">{e.location}</div>
                )}
              </div>
              <div className="text-xs font-bold text-emerald-300">{fmtDate(e.heldOn)}</div>
            </div>
            {e.notes && <p className="text-[11px] text-brand-textMuted leading-snug">{e.notes}</p>}
            {e.sourceFiles?.length > 0 && (
              <div className="text-[10px] text-brand-textMuted">
                Source: {e.sourceFiles.join(', ')}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* WARD SUMMARY */}
      <div className="flex flex-wrap gap-1.5">
        {data.byWard
          .sort((a, b) => Number(b.n) - Number(a.n))
          .map((w) => (
            <span
              key={w.wardName ?? 'none'}
              className="rounded-full border border-brand-border bg-brand-cardBg px-3 py-1 text-[11px] font-semibold text-brand-textMuted"
            >
              {w.wardName ?? 'Other / group list'} · {Number(w.n)}
            </span>
          ))}
      </div>

      {/* SEARCH */}
      <form method="GET" className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search name, area or ID within this community"
          className="flex-1 min-w-[260px] rounded-lg border border-brand-border bg-brand-cardBg px-3 py-2 text-sm text-brand-textActive placeholder:text-brand-textMuted focus:border-brand-orangeBright outline-none"
        />
        <button
          type="submit"
          className="rounded-lg bg-brand-orangeBright px-4 py-2 text-sm font-bold text-white hover:opacity-90 transition"
        >
          Search
        </button>
        {q && (
          <Link
            href={`/communities/${encodeURIComponent(slug)}`}
            className="text-xs text-brand-textMuted hover:text-brand-orangeBright underline"
          >
            Clear
          </Link>
        )}
      </form>

      {q && (
        <div className="text-xs text-brand-textMuted">
          {filtered.length.toLocaleString()} of {data.attendees.length.toLocaleString()} match “{q}”.
        </div>
      )}

      {/* ATTENDEES BY WARD */}
      {ordered.map(([wardName, list]) => (
        <section key={wardName} className="rounded-xl border border-brand-border bg-brand-cardBg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-brand-border flex items-baseline justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-brand-textActive">{wardName}</span>
            <span className="text-[11px] text-brand-textMuted">{list.length} people</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-wider text-brand-textMuted border-b border-brand-border">
                  <th className="px-4 py-2 font-bold w-10">#</th>
                  <th className="px-3 py-2 font-bold">Name</th>
                  <th className="px-3 py-2 font-bold">Area / list</th>
                  <th className="px-3 py-2 font-bold">ID</th>
                  <th className="px-3 py-2 font-bold">Contact</th>
                </tr>
              </thead>
              <tbody>
                {list.map((a, i) => (
                  <tr key={a.id} className="border-b border-brand-border/50 last:border-0 hover:bg-brand-cardBgHeavy/50">
                    <td className="px-4 py-2 text-[11px] text-brand-textMuted tabular-nums">{i + 1}</td>
                    <td className="px-3 py-2 font-semibold text-brand-textActive">{a.fullName}</td>
                    <td className="px-3 py-2 text-[11px] text-brand-textMuted">{a.area ?? '—'}</td>
                    <td className="px-3 py-2 text-[11px] text-brand-textMuted tabular-nums">{a.nationalId ?? '—'}</td>
                    <td className="px-3 py-2">
                      {a.phone ? (
                        <PhoneActions phone={a.phone} size="sm" />
                      ) : (
                        <span className="text-[10px] text-brand-textMuted italic">not recorded</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <p className="text-[11px] text-brand-textMuted">
        Restricted personal data (SRS BR-130.1). A blank contact means the number on the register
        could not be attributed to one person with confidence and was deliberately left out.
      </p>
    </div>
  );
}
