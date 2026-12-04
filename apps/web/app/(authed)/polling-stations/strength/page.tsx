import Link from 'next/link';
import { sql } from 'drizzle-orm';
import { getServerAuthOrRedirect } from '@/lib/server-auth';
import { withRlsTx } from '@/lib/api';

// /polling-stations/strength — where the vote actually sits, and therefore
// where the agents go.
//
// Election day is won or lost at the stream, not the ward. A candidate is
// entitled to one agent per STREAM, and the IEBC caps a stream at 700 voters,
// so a centre with 9,820 voters needs 15 agents and a centre with 1,377 needs
// 2. Ranking by ward hides that: Kongowea and Mkomani have similar totals but
// very different concentrations.
//
// Everything here is computed from the live register, so it moves as the roll
// moves. Nothing is hard-coded.
export const dynamic = 'force-dynamic';

/** IEBC caps a polling stream at 700 registered voters. */
const STREAM_CAP = 700;

interface Row {
  station: string;
  ward: string;
  voters: number;
  with_phone: number;
  men: number;
  women: number;
}

const WARD_COLOUR: Record<string, string> = {
  'Frere Town': '#BE5103',
  Kadzandani: '#069494',
  Kongowea: '#FFCE1B',
  Mkomani: '#B7410E',
  "Ziwa La Ng'ombe": '#807040',
};

export default async function StrengthPage() {
  const claims = await getServerAuthOrRedirect();

  const rows = await withRlsTx(claims, async (tx) =>
    (await tx.execute(sql`
      SELECT ps.name AS station, w.name AS ward,
             count(v.id)::int                               AS voters,
             count(v.phone)::int                            AS with_phone,
             count(*) FILTER (WHERE v.gender = 'M')::int    AS men,
             count(*) FILTER (WHERE v.gender = 'F')::int    AS women
        FROM polling_stations ps
        JOIN wards w ON w.id = ps.ward_id
        LEFT JOIN voters v ON v.polling_station_id = ps.id
       GROUP BY ps.name, w.name
       ORDER BY count(v.id) DESC
    `)) as unknown as Row[],
  );

  const active = rows.filter((r) => r.voters > 0);
  const dormant = rows.filter((r) => r.voters === 0);

  const total = active.reduce((s, r) => s + r.voters, 0);
  const max = active[0]?.voters ?? 1;

  // Agents: one per stream, plus a chief agent holding the centre together.
  const streamsOf = (v: number) => Math.max(1, Math.ceil(v / STREAM_CAP));
  const agentsOf = (v: number) => streamsOf(v) + 1;

  const totalStreams = active.reduce((s, r) => s + streamsOf(r.voters), 0);
  const totalAgents = active.reduce((s, r) => s + agentsOf(r.voters), 0);

  // Running share, so "how few centres carry half the vote" is answerable.
  let running = 0;
  const ranked = active.map((r, i) => {
    running += r.voters;
    return { ...r, rank: i + 1, cum: running, cumPct: (running / total) * 100 };
  });
  const halfAt = ranked.find((r) => r.cumPct >= 50)?.rank ?? ranked.length;
  const eightyAt = ranked.find((r) => r.cumPct >= 80)?.rank ?? ranked.length;

  return (
    <div className="space-y-6 max-w-6xl">
      <header className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold text-brand-textActive">
          Polling strength &amp; where to put people
        </h1>
        <p className="text-sm text-brand-textMuted">
          Every polling centre in Nyali, largest first. Agent numbers follow the IEBC rule
          of one stream per {STREAM_CAP} voters &mdash; you may place one agent per stream,
          plus a chief agent per centre.
        </p>
      </header>

      {/* The headline numbers */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Registered voters" value={total.toLocaleString()} sub={`${active.length} active centres`} />
        <Stat label="Streams on the day" value={totalStreams.toLocaleString()} sub={`at ${STREAM_CAP} voters each`} />
        <Stat label="Agents needed" value={totalAgents.toLocaleString()} sub="1 per stream + 1 chief per centre" tone="text-brand-rust" />
        <Stat label="Half the vote sits in" value={`${halfAt} centres`} sub={`80% sits in ${eightyAt}`} tone="text-brand-teal" />
      </div>

      {/* The strategic point, stated plainly */}
      <div className="rounded-xl border border-brand-burnt/40 bg-brand-burnt/5 p-4">
        <h2 className="text-sm font-bold text-brand-textActive mb-1">Where the race is decided</h2>
        <p className="text-[13px] text-brand-textBody leading-relaxed">
          <b>{halfAt} of the {active.length} centres hold half of all {total.toLocaleString()} voters.</b>{' '}
          Spreading people evenly across every centre wastes them. Staff the top {halfAt} to full
          strength first &mdash; that is {ranked.slice(0, halfAt).reduce((s, r) => s + agentsOf(r.voters), 0)} agents
          covering {Math.round(ranked[halfAt - 1]?.cumPct ?? 0)}% of the vote &mdash; then work down.
          A missing agent at {ranked[0]?.station} costs {Math.round((ranked[0]?.voters ?? 0) / streamsOf(ranked[0]?.voters ?? 1)).toLocaleString()} unwatched
          votes; at the smallest centre it costs a few hundred.
        </p>
      </div>

      {/* The ranking */}
      <section className="space-y-2">
        <h2 className="text-sm font-bold uppercase tracking-wider text-brand-textMuted">
          Every centre, largest to smallest
        </h2>

        <div className="rounded-xl border border-brand-border bg-brand-cardBg divide-y divide-brand-border/50">
          {ranked.map((r) => {
            const pct = (r.voters / max) * 100;
            const tier = r.rank <= halfAt ? 'critical' : r.rank <= eightyAt ? 'major' : 'standard';
            const reach = r.voters ? Math.round((r.with_phone / r.voters) * 100) : 0;
            return (
              <div key={r.station} className="p-3 hover:bg-brand-cardBgHeavy/40">
                <div className="flex items-baseline gap-2 flex-wrap mb-1.5">
                  <span className="text-[11px] font-black tabular-nums text-brand-textMuted w-6 shrink-0">
                    {r.rank}
                  </span>
                  <span className="font-bold text-brand-textActive text-[13px] flex-1 min-w-0 break-words">
                    {r.station}
                  </span>
                  <TierChip tier={tier} />
                  <span className="text-[11px] text-brand-textMuted whitespace-nowrap">{r.ward}</span>
                </div>

                {/* The bar. Width is share of the largest centre, so the eye
                    reads relative weight rather than absolute numbers. */}
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-5 rounded bg-brand-cardBgHeavy overflow-hidden min-w-0">
                    <div
                      className="h-full rounded transition-all flex items-center justify-end pr-1.5"
                      style={{ width: `${Math.max(pct, 2)}%`, backgroundColor: WARD_COLOUR[r.ward] ?? '#8D5A2B' }}
                    >
                      <span className="text-[10px] font-black text-white drop-shadow tabular-nums">
                        {r.voters.toLocaleString()}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right w-[112px]">
                    <div className="text-[11px] font-bold text-brand-rust tabular-nums">
                      {agentsOf(r.voters)} agents
                    </div>
                    <div className="text-[10px] text-brand-textMuted tabular-nums">
                      {streamsOf(r.voters)} stream{streamsOf(r.voters) === 1 ? '' : 's'}
                    </div>
                  </div>
                </div>

                <div className="flex gap-3 flex-wrap mt-1 pl-8 text-[10px] text-brand-textMuted tabular-nums">
                  <span>{reach}% reachable by phone</span>
                  <span>·</span>
                  <span>{r.men.toLocaleString()} men / {r.women.toLocaleString()} women</span>
                  <span>·</span>
                  <span>{r.cumPct.toFixed(1)}% of the vote covered by here</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {dormant.length > 0 && (
        <section className="rounded-xl border border-brand-border bg-brand-cardBgHeavy/30 p-3">
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-brand-textMuted mb-1">
            {dormant.length} centres with no voters on the register
          </h2>
          <p className="text-[11px] text-brand-textMuted leading-relaxed">
            {dormant.map((d) => d.station).join(' · ')} &mdash; these exist in our records but no
            voter is assigned to them. They need no agents unless the IEBC gazettes them before
            the election.
          </p>
        </section>
      )}

      <p className="text-[11px] text-brand-textMuted leading-relaxed border-t border-brand-border pt-3">
        Counts come from the live voter register, so this page moves when the register does.
        Streams are derived at the IEBC cap of {STREAM_CAP} voters and are an estimate &mdash; the
        commission publishes the real stream split per centre closer to the election, and the
        numbers here should be reconciled against that gazette when it lands.{' '}
        <Link href="/polling-stations" className="text-brand-burnt font-semibold hover:underline">
          All polling stations &rarr;
        </Link>
      </p>
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-brand-border bg-brand-cardBg p-3">
      <div className="text-[10px] font-bold uppercase tracking-wider text-brand-textMuted">{label}</div>
      <div className={`text-2xl font-black tabular-nums ${tone ?? 'text-brand-burnt'}`}>{value}</div>
      <div className="text-[10px] text-brand-textMuted">{sub}</div>
    </div>
  );
}

function TierChip({ tier }: { tier: 'critical' | 'major' | 'standard' }) {
  const map = {
    critical: ['Max strength', 'bg-brand-rust/15 text-brand-rust border-brand-rust/40'],
    major: ['Full cover', 'bg-brand-gold/20 text-brand-brown border-brand-gold/50'],
    standard: ['Standard', 'bg-brand-teal/10 text-brand-teal border-brand-teal/30'],
  } as const;
  const [label, cls] = map[tier];
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider whitespace-nowrap ${cls}`}>
      {label}
    </span>
  );
}
