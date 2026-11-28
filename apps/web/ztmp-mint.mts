import fs from 'node:fs';
for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/.exec(line);
  if (m) process.env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
}
const { db, people } = await import('@an/db');
const { createSession } = await import('@an/auth');
const { eq } = await import('drizzle-orm');
const [p] = await db.select({ id: people.id, role: people.role, wardId: people.wardId })
  .from(people).where(eq(people.fullName, process.argv[2])).limit(1);
const s = await createSession({ personId: p!.id, role: p!.role, wardId: p!.wardId, ttlSeconds: 1800, userAgent: 'claude-verification' });
console.log(s.token);
process.exit(0);
