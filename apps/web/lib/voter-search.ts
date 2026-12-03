import { sql } from 'drizzle-orm';
import { voters } from '@an/db';

// One search box that works out what you typed, rather than five boxes the user
// has to choose between. Shared by /voters and /wards/[id]/voters so the two
// never drift apart.
//
// What people actually type, and what has to happen for each:
//
//   "Mwangi"            a name. May be the surname, the first name, or the
//                       middle name - and middle names live INSIDE first_name
//                       (the register's fname + mname joined), so a plain
//                       prefix match on first_name misses them. Hence the
//                       extra "% Mwangi%" arm: it catches the second word.
//   "23708652"          a national ID.
//   "224515044"         a serial from the printed register.
//   "0712345678"        a phone, in any of the four forms Kenyans write
//   "+254712345678"     (bare 9, leading 0, 254, +254). All four have to find
//   "254712345678"      the same person, because the number is stored E.164
//   "712345678"         and nobody types it that way.
//
// Numbers are matched by prefix as well as exactly, so a half-remembered ID
// still narrows the list instead of returning nothing.

/** True when the input is a number the user typed - digits plus the punctuation
 *  phone numbers are written with. Letters anywhere means it is a name. */
function looksNumeric(q: string): boolean {
  return /^[\d\s+()\-./]+$/.test(q) && /\d/.test(q);
}

/**
 * Strip a Kenyan phone down to its 9 significant digits, so every way of
 * writing the same number compares equal. Returns '' if it is not phone-shaped.
 */
function phoneTail(digits: string): string {
  let d = digits;
  if (d.startsWith('254')) d = d.slice(3);
  else if (d.startsWith('0')) d = d.slice(1);
  return /^[71]\d{0,8}$/.test(d) ? d : '';
}

/** The WHERE fragment for a free-text voter search. */
export function voterSearchFilter(raw: string) {
  const q = raw.trim();

  if (looksNumeric(q)) {
    const digits = q.replace(/\D/g, '');
    const tail = phoneTail(digits);

    // A phone arm only when the digits can actually be one. Without this guard
    // a 6-digit ID would also run a LIKE '%123456' across every phone column
    // for nothing.
    const phoneArm = tail
      ? sql` OR ${voters.phone} LIKE ${'+254' + tail + '%'}`
      : sql``;

    return sql`(
      ${voters.nationalId} = ${digits}
      OR ${voters.serialNo} = ${digits}
      OR ${voters.nationalId} LIKE ${digits + '%'}
      OR ${voters.serialNo} LIKE ${digits + '%'}
      ${phoneArm}
    )`;
  }

  // Matched against voters.search_name — a generated column holding surname +
  // first_name (which carries the middle name), uppercased, with the register's
  // digit-for-letter typos folded back so OUMA finds the person stored as 0UMA.
  // See migration 0020.
  //
  // Must stay LIKE on an already-uppercased needle: ILIKE cannot use the trigram
  // index, and that is the whole point of the column. Before it, a name search
  // was a 1.8s full scan; now it is ~10ms.
  //
  // Two arms so a match means "a name starts with this", not "contains it
  // anywhere" — searching ANN should not return every MWANNGI.
  const needle = q.toUpperCase();

  return sql`(
    ${voters.searchName} LIKE ${needle + '%'}
    OR ${voters.searchName} LIKE ${'% ' + needle + '%'}
  )`;
}
