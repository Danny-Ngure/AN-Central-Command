import Link from 'next/link';
import { and, asc, count, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { beneficiaries, wards } from '@an/db';
import { getServerAuthOrRedirect } from '@/lib/server-auth';
import { withRlsTx } from '@/lib/api';
import { PhoneActions } from '@/components/phone-actions';

export const dynamic = 'force-dynamic';

// ANHF programme beneficiaries (SRS BR-130.1 — RESTRICTED PII).
//
// Consolidated from the foundation's own award documents. Access is governed by
// the RLS policies in migration 0015: ward-scoped staff see their own ward only,
// leadership and oversight see everything.

// Keep in step with the `programme` values written by the loader. A programme
// with rows but no tile here is unreachable from the UI — which is how the
// Alfayo Flames awards were briefly invisible behind an empty "Church" tile.
const PROGRAMMES: Array<{ key: string; label: string; blurb: string }> = [
  { key: 'all', label: 'All programmes', blurb: 'Every recorded award' },
  { key: 'bursary', label: 'Bursaries', blurb: 'School & college bursary awards' },
  { key: 'kicodep_bursary', label: 'KICODEP', blurb: 'May 2026 KICODEP event' },
  { key: 'iyf_training', label: 'IYF training', blurb: 'Vocational cohorts' },
  { key: 'bodaboda_bursary', label: 'Boda boda', blurb: 'Rider bursary scheme' },
  { key: 'alfayo_flames', label: 'Alfayo Flames', blurb: 'Scholarship remittances' },
];

const PAGE_SIZE = 50;

export default async function BeneficiariesPage({
  searchParams,
}: {
  searchParams: { q?: string; programme?: string; ward?: string; page?: string };
}) {
  const claims = await getServerAuthOrRedirect();

  const q = (searchParams.q ?? '').trim();
  const programme = searchParams.programme && searchParams.programme !== 'all' ? searchParams.programme : null;
  const wardFilter = searchParams.ward ?? null;
  const page = Math.max(1, Number(searchParams.page ?? 1) || 1);

  const data = await withRlsTx(claims, async (tx) => {
    const where = and(
      isNull(beneficiaries.deletedAt),
      programme ? eq(beneficiaries.programme, programme) : undefined,
      wardFilter ? eq(beneficiaries.wardId, wardFilter) : undefined,
      q
        ? or(
            ilike(beneficiaries.fullName, `%${q}%`),
            ilike(beneficiaries.school, `%${q}%`),
            ilike(beneficiaries.guardianName, `%${q}%`),
            ilike(beneficiaries.admissionNo, `%${q}%`),
          )
        : undefined,
    );

    const rows = await tx
      .select({
        id: beneficiaries.id,
        fullName: beneficiaries.fullName,
        programme: beneficiaries.programme,
        cohortGroup: beneficiaries.cohortGroup,
        school: beneficiaries.school,
        admissionNo: beneficiaries.admissionNo,
        guardianName: beneficiaries.guardianName,
        phone: beneficiaries.phone,
        course: beneficiaries.course,
        wardName: wards.name,
        sourceFiles: beneficiaries.sourceFiles,
      })
      .from(beneficiaries)
      .leftJoin(wards, eq(wards.id, beneficiaries.wardId))
      .where(where)
      .orderBy(asc(beneficiaries.fullName))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE);

    const [{ total }] = await tx
      .select({ total: count() })
      .from(beneficiaries)
      .where(where);

    // Separate GROUP BY queries + JS merge — correlated subqueries silently
    // return 0 through a nested sql template (see CLAUDE.md "Drizzle quirk").
    const byProgramme = await tx
      .select({ programme: beneficiaries.programme, n: count() })
      .from(beneficiaries)
      .where(isNull(beneficiaries.deletedAt))
      .groupBy(beneficiaries.programme);

    const byWard = await tx
      .select({ wardId: beneficiaries.wardId, wardName: wards.name, n: count() })
      .from(beneficiaries)
      .leftJoin(wards, eq(wards.id, beneficiaries.wardId))
      .where(isNull(beneficiaries.deletedAt))
      .groupBy(beneficiaries.wardId, wards.name);

    const [{ grand }] = await tx
      .select({ grand: count() })
      .from(beneficiaries)
      .where(isNull(beneficiaries.deletedAt));

    return { rows, total: Number(total), byProgramme, byWard, grand: Number(grand) };
  });

  const progCount = new Map(data.byProgramme.map((r) => [r.programme, Number(r.n)]));
  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const qs = (over: Record<string, string | number | null>) => {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (searchParams.programme && searchParams.programme !== 'all') p.set('programme', searchParams.programme);
    if (wardFilter) p.set('ward', wardFilter);
    for (const [k, v] of Object.entries(over)) {
      if (v === null || v === '') p.delete(k);
      else p.set(k, String(v));
    }
    const s = p.toString();
    return s ? `/beneficiaries?${s}` : '/beneficiaries';
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-brand-textActive">Programme beneficiaries</h1>
        <p className="text-sm text-brand-textMuted mt-1">
          {data.grand.toLocaleString()} recorded awards from Alfayo Nelson Hope Foundation programmes.
        </p>
      </div>

      {/* Programme tiles — also the filter */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
        {PROGRAMMES.map((p) => {
          const n = p.key === 'all' ? data.grand : progCount.get(p.key) ?? 0;
          const active = (searchParams.programme ?? 'all') === p.key;
          return (
            <Link
              key={p.key}
              href={qs({ programme: p.key === 'all' ? null : p.key, page: null })}
              className={[
                'rounded-xl border p-3 transition block',
                active
                  ? 'border-brand-orangeBright bg-brand-orangeBright/10'
                  : 'border-brand-border bg-brand-cardBg hover:border-brand-orangeBright/60',
              ].join(' ')}
            >
              <div className="text-xl font-bold tabular-nums text-brand-textActive">{n.toLocaleString()}</div>
              <div className="text-[11px] font-semibold text-brand-textActive">{p.label}</div>
              <div className="text-[10px] text-brand-textMuted leading-tight mt-0.5">{p.blurb}</div>
            </Link>
          );
        })}
      </div>

      {/* Search */}
      <form method="GET" className="flex flex-wrap items-center gap-2">
        {searchParams.programme && searchParams.programme !== 'all' && (
          <input type="hidden" name="programme" value={searchParams.programme} />
        )}
        {wardFilter && <input type="hidden" name="ward" value={wardFilter} />}
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search name, school, guardian or admission no."
          className="flex-1 min-w-[260px] rounded-lg border border-brand-border bg-brand-cardBg px-3 py-2 text-sm text-brand-textActive placeholder:text-brand-textMuted focus:border-brand-orangeBright outline-none"
        />
        <button
          type="submit"
          className="rounded-lg bg-brand-orangeBright px-4 py-2 text-sm font-bold text-white hover:opacity-90 transition"
        >
          Search
        </button>
        {(q || programme || wardFilter) && (
          <Link href="/beneficiaries" className="text-xs text-brand-textMuted hover:text-brand-orangeBright underline">
            Clear
          </Link>
        )}
      </form>

      {/* Ward chips */}
      <div className="flex flex-wrap gap-1.5">
        {data.byWard
          .filter((w) => w.wardId)
          .sort((a, b) => (a.wardName ?? '').localeCompare(b.wardName ?? ''))
          .map((w) => (
            <Link
              key={w.wardId}
              href={qs({ ward: wardFilter === w.wardId ? null : w.wardId!, page: null })}
              className={[
                'rounded-full border px-3 py-1 text-[11px] font-semibold transition',
                wardFilter === w.wardId
                  ? 'border-brand-orangeBright bg-brand-orangeBright/15 text-brand-orangeBright'
                  : 'border-brand-border bg-brand-cardBg text-brand-textMuted hover:text-brand-textActive',
              ].join(' ')}
            >
              {w.wardName} · {Number(w.n)}
            </Link>
          ))}
      </div>

      {/* Results */}
      <div className="rounded-xl border border-brand-border bg-brand-cardBg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-brand-border text-xs font-bold uppercase tracking-wider text-brand-textMuted">
          {data.total.toLocaleString()} result{data.total === 1 ? '' : 's'}
          {pages > 1 && <> · page {page} of {pages}</>}
        </div>

        {data.rows.length === 0 ? (
          <div className="p-6 text-sm text-brand-textMuted italic">No beneficiaries match that search.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-wider text-brand-textMuted border-b border-brand-border">
                  <th className="px-4 py-2 font-bold">Name</th>
                  <th className="px-3 py-2 font-bold">School / course</th>
                  <th className="px-3 py-2 font-bold">Adm no.</th>
                  <th className="px-3 py-2 font-bold">Guardian</th>
                  <th className="px-3 py-2 font-bold">Ward</th>
                  <th className="px-3 py-2 font-bold">Contact</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="border-b border-brand-border/50 last:border-0 hover:bg-brand-cardBgHeavy/50">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-brand-textActive">{r.fullName}</div>
                      {r.cohortGroup && (
                        <div className="text-[10px] text-brand-textMuted">{r.cohortGroup}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-brand-textBody">{r.school ?? r.course ?? <span className="text-brand-textMuted">—</span>}</td>
                    <td className="px-3 py-2.5 text-brand-textMuted tabular-nums">{r.admissionNo ?? '—'}</td>
                    <td className="px-3 py-2.5 text-brand-textBody">{r.guardianName ?? <span className="text-brand-textMuted">—</span>}</td>
                    <td className="px-3 py-2.5 text-brand-textMuted">{r.wardName ?? '—'}</td>
                    <td className="px-3 py-2.5">
                      <PhoneActions phone={r.phone} size="sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-brand-border">
            <Link
              href={qs({ page: Math.max(1, page - 1) })}
              aria-disabled={page <= 1}
              className={`text-xs font-semibold ${page <= 1 ? 'pointer-events-none text-brand-textMuted/40' : 'text-brand-orangeBright hover:underline'}`}
            >
              ← Previous
            </Link>
            <span className="text-xs text-brand-textMuted">Page {page} of {pages}</span>
            <Link
              href={qs({ page: Math.min(pages, page + 1) })}
              aria-disabled={page >= pages}
              className={`text-xs font-semibold ${page >= pages ? 'pointer-events-none text-brand-textMuted/40' : 'text-brand-orangeBright hover:underline'}`}
            >
              Next →
            </Link>
          </div>
        )}
      </div>

      <p className="text-[11px] text-brand-textMuted">
        Restricted personal data (SRS BR-130.1). Consolidated from foundation award documents;
        a name listed in several drafts is recorded once, with every source document retained.
      </p>
    </div>
  );
}
