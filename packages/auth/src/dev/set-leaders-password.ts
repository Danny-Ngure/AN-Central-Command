// IMPORTANT: env-bootstrap first so dotenv runs before @an/db reads DATABASE_URL.
import './env-bootstrap';

import { authCredentials, db, people } from '@an/db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { hashPassword } from '../passwords';

// Set ONE shared password for the leadership and the co-ordinators, so they can
// sign in with their phone number and that password. Ordinary field members
// (canvassers, polling agents) are NOT touched - they keep whatever they have.
//
//   LEADERS_PASSWORD='...' npx tsx src/dev/set-leaders-password.ts
//
// Pass --dry to list who would be changed without writing anything.
//
// The previous hashes are not recoverable from here, so take a backup first:
//   docker exec alfayo-postgres pg_dump -U alfayo -d alfayo_dev \
//     -t auth_credentials --data-only --column-inserts > backup.sql
//
// DO NOT RUN IN PRODUCTION.

// Same set as shouldShowWelcome() in apps/web/lib/greeting.ts: everyone who
// holds a named position. Keep the two in step.
const LEADER_ROLES = [
  'candidate',
  'campaign_manager',
  'chief_strategist',
  'constituency_coordinator',
  'patron_ceo',
  'ward_coordinator',
  'assistant_ward_coordinator',
  'polling_station_lead',
  'influence_liaison',
  'media_head',
  'comms_head',
  'tech_lead',
  'finance_lead',
];

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to run a bulk password reset in production.');
    process.exit(1);
  }

  const dry = process.argv.includes('--dry');
  const password = (process.env.LEADERS_PASSWORD ?? '').trim();
  if (password.length < 12) {
    console.error('Set LEADERS_PASSWORD to at least 12 characters.');
    process.exit(1);
  }

  const pgcryptoKey = (process.env.PGCRYPTO_KEY ?? '').trim();
  if (!pgcryptoKey) {
    console.warn('PGCRYPTO_KEY is not set - the recovery vault will go stale for these accounts.');
  }

  const leaders = await db
    .select({ id: people.id, fullName: people.fullName, phone: people.phone, role: people.role })
    .from(people)
    .where(and(eq(people.active, true), isNull(people.deletedAt), inArray(people.role, LEADER_ROLES as never)))
    .orderBy(people.fullName);

  console.log(`${leaders.length} leaders / co-ordinators matched.\n`);
  for (const p of leaders) console.log(`  ${p.phone.padEnd(16)}  ${p.fullName}  (${p.role})`);

  if (dry) {
    console.log('\n--dry: nothing written.');
    process.exit(0);
  }

  let updated = 0;
  let created = 0;
  let noPhone = 0;

  for (const p of leaders) {
    // Everyone in the leadership gets the same password. Most sign in with
    // their mobile; a service login such as ADMIN001 signs in with that
    // identifier instead. Flag those so nobody is told to use a phone number
    // that does not exist.
    if (!/^\+254[71]\d{8}$/.test(p.phone)) {
      noPhone += 1;
      console.warn(`  ! ${p.fullName} signs in with "${p.phone}", not a phone number`);
    }

    const hashed = await hashPassword(password);
    const existing = await db
      .select({ id: authCredentials.id })
      .from(authCredentials)
      .where(eq(authCredentials.personId, p.id))
      .limit(1);

    if (existing.length > 0) {
      await db
        .update(authCredentials)
        .set({
          passwordHash: hashed,
          mustChangePassword: false,
          failedLoginAttempts: 0,
          lockedUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(authCredentials.personId, p.id));
      updated += 1;
    } else {
      await db.insert(authCredentials).values({
        personId: p.id,
        passwordHash: hashed,
        mustChangePassword: false,
      });
      created += 1;
    }

    // Keep the encrypted recovery copy in step, so /admin/credentials keeps
    // showing the truth rather than a password that no longer works.
    if (pgcryptoKey) {
      await db.execute(sql`
        UPDATE auth_credentials
           SET password_recovery_enc = pgp_sym_encrypt(${password}, ${pgcryptoKey})
         WHERE person_id = ${p.id}
      `);
    }
  }

  console.log(`\nupdated: ${updated}   created: ${created}   skipped (no usable phone): ${noPhone}`);
  console.log('TOTP secrets were left alone - this changes the password only.');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
