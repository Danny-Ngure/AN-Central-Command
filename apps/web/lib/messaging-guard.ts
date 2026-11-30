import { eq } from 'drizzle-orm';
import { db, people } from '@an/db';
import { canUseMessaging } from './messaging-access';

// The messaging access check for API routes.
//
// The nav hides the entry and both pages call notFound(), but neither of those
// stops a POST to /api/messages/create from a terminal. Mass messaging spends
// money and sends in the campaign's name, so every route that can build or
// dispatch a broadcast checks here too.
//
// Returns null when allowed, so a caller reads:
//     const denied = await denyIfNotMessenger(claims.sub);
//     if (denied) return denied;

export async function assertCanMessage(personId: string): Promise<boolean> {
  const rows = await db
    .select({ fullName: people.fullName })
    .from(people)
    .where(eq(people.id, personId))
    .limit(1);
  return canUseMessaging(rows[0]?.fullName);
}
