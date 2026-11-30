import { sql } from 'drizzle-orm';

// Resolving "who gets this message" into a concrete list of numbers.
//
// Every source funnels through one SQL shape so the same three rules are
// applied everywhere, with no way to bypass them by picking a different
// audience:
//
//   1. The number must be a real Kenyan mobile (+254 7XXXXXXXX / 1XXXXXXXX).
//      Eight numbers in the community registers are a digit short or a digit
//      long - transcription slips from the source PDFs. Sending to a repaired
//      guess would text a stranger, so they are excluded, not fixed.
//   2. The number must not be in message_opt_outs. Someone who replied STOP
//      stays out whichever list they happen to appear on.
//   3. One row per number. The same person is often in several registers -
//      a community member who is also a site contact and a registered voter.
//      Without the DISTINCT they get the same text three times.
//
// Voters carry a fourth rule: consent_withdrawn_at must be null (BR-130.1).

export type AudienceSource =
  | 'team'
  | 'community'
  | 'site_contacts'
  | 'beneficiaries'
  | 'voters';

export interface AudienceFilter {
  source: AudienceSource;
  /** Restrict to one ward by name. Null means the whole constituency. */
  ward?: string | null;
  /** For source 'community': which register (Abaluhya, LISTS, ...). */
  community?: string | null;
  /** For source 'site_contacts': mosque / church / boda_stage / ... */
  siteType?: string | null;
  /** For source 'voters': narrow by polling station name. */
  station?: string | null;
}

export interface AudienceRow {
  name: string | null;
  phone: string;
  wardName: string | null;
  sourceTable: string;
  sourceId: string | null;
}

const VALID_KE = `~ '^\\+254[71][0-9]{8}$'`;

/**
 * Build the SELECT that resolves an audience. Returned as a sql fragment so
 * the caller can run it for a count, a preview, or the full insert without the
 * three versions ever drifting apart.
 */
export function audienceQuery(f: AudienceFilter) {
  const ward = f.ward ?? null;

  switch (f.source) {
    case 'team':
      return sql`
        SELECT DISTINCT ON (p.phone)
               p.full_name AS name, p.phone, w.name AS ward_name,
               'people' AS source_table, p.id AS source_id
        FROM people p
        LEFT JOIN wards w ON w.id = p.ward_id
        WHERE p.active AND p.deleted_at IS NULL
          AND p.phone ${sql.raw(VALID_KE)}
          AND (${ward}::text IS NULL OR w.name = ${ward})
          AND NOT EXISTS (SELECT 1 FROM message_opt_outs o WHERE o.phone = p.phone)
        ORDER BY p.phone, p.full_name
      `;

    case 'community':
      return sql`
        SELECT DISTINCT ON (a.phone)
               a.full_name AS name, a.phone, NULL::text AS ward_name,
               'community' AS source_table, a.id AS source_id
        FROM community_event_attendees a
        JOIN community_events e ON e.id = a.event_id
        WHERE a.phone ${sql.raw(VALID_KE)}
          AND (${f.community ?? null}::text IS NULL OR e.community = ${f.community ?? null})
          AND NOT EXISTS (SELECT 1 FROM message_opt_outs o WHERE o.phone = a.phone)
        ORDER BY a.phone, a.full_name
      `;

    case 'site_contacts':
      return sql`
        SELECT DISTINCT ON (cs.contact_phone)
               coalesce(cs.contact_person_name, cs.name) AS name,
               cs.contact_phone AS phone, w.name AS ward_name,
               'site' AS source_table, cs.id AS source_id
        FROM community_sites cs
        LEFT JOIN wards w ON w.id = cs.ward_id
        WHERE cs.contact_phone ${sql.raw(VALID_KE)}
          AND (${ward}::text IS NULL OR w.name = ${ward})
          AND (${f.siteType ?? null}::text IS NULL OR cs.type::text = ${f.siteType ?? null})
          AND NOT EXISTS (SELECT 1 FROM message_opt_outs o WHERE o.phone = cs.contact_phone)
        ORDER BY cs.contact_phone, cs.name
      `;

    case 'beneficiaries':
      return sql`
        SELECT DISTINCT ON (b.phone)
               b.full_name AS name, b.phone, w.name AS ward_name,
               'beneficiary' AS source_table, b.id AS source_id
        FROM beneficiaries b
        LEFT JOIN wards w ON w.id = b.ward_id
        WHERE b.phone ${sql.raw(VALID_KE)}
          AND (${ward}::text IS NULL OR w.name = ${ward})
          AND NOT EXISTS (SELECT 1 FROM message_opt_outs o WHERE o.phone = b.phone)
        ORDER BY b.phone, b.full_name
      `;

    case 'voters':
      // consent_withdrawn_at IS NULL is the lawful-basis gate (BR-130.1).
      // It is in the WHERE clause rather than applied afterwards so there is
      // no code path that can return a withdrawn voter.
      return sql`
        SELECT DISTINCT ON (v.phone)
               trim(coalesce(v.first_name,'') || ' ' || coalesce(v.surname,'')) AS name,
               v.phone, w.name AS ward_name,
               'voter' AS source_table, v.id AS source_id
        FROM voters v
        LEFT JOIN wards w ON w.id = v.ward_id
        LEFT JOIN polling_stations ps ON ps.id = v.polling_station_id
        WHERE v.phone ${sql.raw(VALID_KE)}
          AND v.consent_withdrawn_at IS NULL
          AND (${ward}::text IS NULL OR w.name = ${ward})
          AND (${f.station ?? null}::text IS NULL OR ps.name = ${f.station ?? null})
          AND NOT EXISTS (SELECT 1 FROM message_opt_outs o WHERE o.phone = v.phone)
        ORDER BY v.phone, v.surname
      `;
  }
}

export const AUDIENCE_LABELS: Record<AudienceSource, string> = {
  team: 'Campaign team',
  community: 'Community registers',
  site_contacts: 'Church / mosque / boda contacts',
  beneficiaries: 'Beneficiaries',
  voters: 'Registered voters',
};

/**
 * Substitute the merge fields. Only {{name}} and {{ward}} are supported - a
 * richer template language would mean storing per-recipient data we do not
 * need. An unknown placeholder is left alone rather than blanked, so a typo is
 * visible in the preview instead of silently producing "Hi ,".
 */
export function renderTemplate(
  template: string,
  row: { name: string | null; wardName: string | null },
): string {
  const firstName = (row.name ?? '').trim().split(/\s+/)[0] ?? '';
  return template
    .replace(/\{\{\s*name\s*\}\}/gi, firstName || 'Mwananchi')
    .replace(/\{\{\s*ward\s*\}\}/gi, row.wardName ?? 'Nyali');
}

/**
 * SMS billing is per 160-character segment (70 if any character is outside
 * GSM-7, which includes curly quotes and most emoji). Showing the segment
 * count matters: a 161-character message costs twice what a 160 one does, and
 * at 20,000 recipients that is a real amount of money.
 */
export function smsSegments(text: string): { chars: number; segments: number; unicode: boolean } {
  const unicode = /[^\x20-\x7E\n\r]/.test(text);
  const limit = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153; // concatenated parts carry a UDH header
  const chars = text.length;
  if (chars === 0) return { chars: 0, segments: 0, unicode };
  const segments = chars <= limit ? 1 : Math.ceil(chars / multi);
  return { chars, segments, unicode };
}
