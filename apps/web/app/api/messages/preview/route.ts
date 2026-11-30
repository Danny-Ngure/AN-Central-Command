import { NextRequest } from 'next/server';
import { sql } from 'drizzle-orm';
import { withAuth, withRlsTx, ok, err } from '@/lib/api';
import { assertCanMessage } from '@/lib/messaging-guard';
import { audienceQuery, renderTemplate, type AudienceFilter } from '@/lib/audience';

// POST /api/messages/preview
//
// How many people this audience reaches, and what the first few will actually
// receive. Run before anything is created, so the team sees the real number
// and the merge fields resolved against real rows - not a guess from the
// template. Writes nothing.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAuth(async (req: NextRequest, { claims }) => {
  // Mass messaging is restricted to named people - see lib/admin.ts.
  if (!(await assertCanMessage(claims.sub))) {
    return err('MSG_FORBIDDEN', 'You do not have access to mass messaging.', 403);
  }
  const body = (await req.json()) as { filter: AudienceFilter; template?: string };
  if (!body?.filter?.source) return err('MSG_BAD_AUDIENCE', 'Pick an audience first.', 400);

  const data = await withRlsTx(claims, async (tx) => {
    const q = audienceQuery(body.filter);

    const countRows = (await tx.execute(
      sql`SELECT count(*)::int AS n FROM (${q}) AS a`,
    )) as unknown as { n: number }[];

    const sampleRows = (await tx.execute(
      sql`SELECT * FROM (${q}) AS a ORDER BY name NULLS LAST LIMIT 5`,
    )) as unknown as { name: string | null; phone: string; ward_name: string | null }[];

    return {
      total: countRows[0]?.n ?? 0,
      sample: sampleRows.map((r) => ({
        name: r.name,
        phone: r.phone,
        wardName: r.ward_name,
        preview: body.template
          ? renderTemplate(body.template, { name: r.name, wardName: r.ward_name })
          : null,
      })),
    };
  });

  return ok(data);
});
