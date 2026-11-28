import { eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { people, wards } from '@an/db';
import { getServerAuthOrRedirect } from '@/lib/server-auth';
import { withRlsTx } from '@/lib/api';
import { greetingFor, shouldShowWelcome } from '@/lib/greeting';
import { LogoImg } from '@/components/logo-img';
import { WelcomeGreeting } from './welcome-greeting';

// The greeting shown for a few seconds after sign-in, before the home page.
//
// It sits OUTSIDE the (authed) route group on purpose: that group's layout
// draws the navbar, countdown and footer, and the greeting is meant to be the
// only thing on screen. Auth is still enforced by getServerAuthOrRedirect.
//
// Leadership and co-ordinators see it; ordinary members are sent straight on.
export const dynamic = 'force-dynamic';

export default async function WelcomePage() {
  const claims = await getServerAuthOrRedirect();

  // people_read_self lets every role read its own row under RLS.
  const row = await withRlsTx(claims, async (tx) => {
    const [r] = await tx
      .select({
        fullName: people.fullName,
        role: people.role,
        title: people.title,
        wardName: wards.name,
      })
      .from(people)
      .leftJoin(wards, eq(wards.id, people.wardId))
      .where(eq(people.id, claims.sub))
      .limit(1);
    return r ?? null;
  });

  // Members go straight to work. The role on the person row is the authority;
  // the session claim is only the fallback when RLS returned nothing.
  if (!shouldShowWelcome(row?.role ?? claims.role)) redirect('/dashboard');

  const greeting = row
    ? greetingFor(row)
    : greetingFor({ fullName: 'Team Member', role: claims.role });

  return (
    <main className="min-h-screen bg-brand-darkBg flex flex-col items-center justify-center gap-10 p-6">
      <LogoImg size={64} />
      <WelcomeGreeting text={greeting} to="/dashboard" />
    </main>
  );
}
