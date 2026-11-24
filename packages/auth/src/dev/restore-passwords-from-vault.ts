// IMPORTANT: env-bootstrap first so dotenv runs before @an/db reads DATABASE_URL.
import './env-bootstrap';

import { db } from '@an/db';
import { sql } from 'drizzle-orm';
import { hashDefaultPassword, hashPassword } from '../passwords';

// Restore every active account's ORIGINAL password from the super-admin recovery
// vault (auth_credentials.password_recovery_enc, see db/extras/08_password_recovery.sql).
//
// WHY THIS EXISTS
// ---------------
// `reset:all` rewrites password_hash but never touches password_recovery_enc. A
// bulk reset therefore leaves the two out of sync: /admin/credentials keeps
// displaying each person's pre-reset password, which no longer logs anyone in.
// Because the vault is an ENCRYPTED PLAINTEXT copy rather than a hash, the
// originals are recoverable — so the clean fix is to put them back rather than
// to tell 47 people a new shared password.
//
// This re-hashes each stored plaintext with Argon2id and writes it back to
// password_hash. It deliberately does NOT touch totp_secret,
// must_change_password, failed_login_attempts or locked_until: this is a
// restoration, not a reset.
//
//   pnpm --filter @an/auth restore:passwords          # dry run, shows what would change
//   pnpm --filter @an/auth restore:passwords -- --apply
//
// DO NOT RUN IN PRODUCTION.

type Row = { person_id: string; full_name: string; phone: string; plaintext: string | null };

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to rewrite credentials in production.');
    process.exit(1);
  }

  const key = (process.env.PGCRYPTO_KEY ?? '').trim();
  if (!key) {
    console.error('PGCRYPTO_KEY is not set — cannot decrypt the recovery vault.');
    process.exit(1);
  }

  const apply = process.argv.includes('--apply');

  const rows = (await db.execute(sql`
    SELECT p.id AS person_id,
           p.full_name,
           p.phone,
           CASE WHEN ac.password_recovery_enc IS NOT NULL
                THEN pgp_sym_decrypt(ac.password_recovery_enc, ${key})
                ELSE NULL END AS plaintext
    FROM people p
    JOIN auth_credentials ac ON ac.person_id = p.id
    WHERE p.active = true AND p.deleted_at IS NULL
    ORDER BY p.full_name
  `)) as unknown as Row[];

  let restored = 0;
  let skipped = 0;
  const belowPolicy: string[] = [];

  for (const r of rows) {
    const pw = (r.plaintext ?? '').trim();
    if (!pw) {
      console.log(`  – ${r.full_name} (${r.phone}) — no vault copy, left as is`);
      skipped += 1;
      continue;
    }
    // Some originals predate the 12-char policy (BR-001.1). hashPassword()
    // enforces that minimum because it guards NEW, user-chosen passwords;
    // restoring a credential that was already in use is not the same act, so
    // those go through hashDefaultPassword — identical Argon2id parameters,
    // without the length gate. Refusing them would instead lock those people
    // out, which is the opposite of what a restore is for. They are listed at
    // the end so the weak ones can be chased up.
    const short = pw.length < 12;
    if (short) belowPolicy.push(`${r.full_name} (${pw.length} chars)`);
    if (apply) {
      const hashed = short ? await hashDefaultPassword(pw) : await hashPassword(pw);
      await db.execute(sql`
        UPDATE auth_credentials
        SET password_hash = ${hashed}, updated_at = now()
        WHERE person_id = ${r.person_id}
      `);
    }
    console.log(`  ${apply ? '✓' : '·'} ${r.full_name} (${r.phone})${short ? '  [below 12-char policy]' : ''}`);
    restored += 1;
  }

  console.log(
    `\n${apply ? 'Restored' : 'Would restore'} ${restored} account(s) from the vault; ${skipped} skipped.`,
  );
  if (belowPolicy.length > 0) {
    console.log(`\n${belowPolicy.length} restored password(s) are below the 12-char policy:`);
    for (const b of belowPolicy) console.log(`  ! ${b}`);
    console.log('  These were already in use; ask those members to set a longer one.');
  }
  if (!apply) console.log('Dry run — re-run with -- --apply to write.');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Restore failed:', err);
    process.exit(1);
  });
