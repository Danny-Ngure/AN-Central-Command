import { eq } from 'drizzle-orm';
import { people, wards } from '@an/db';
import { getServerAuthOrRedirect } from '@/lib/server-auth';
import { withRlsTx } from '@/lib/api';
import { greetingFor } from '@/lib/greeting';
import { LogoImg } from '@/components/logo-img';
import { WelcomeForward } from './welcome-forward';

// The splash shown for a moment straight after sign-in, before the home page.
//
// It sits OUTSIDE the (authed) route group on purpose: that group's layout
// draws the navbar, sidebar and countdown, and the greeting is meant to be the
// only thing on screen. Auth is still enforced here by getServerAuthOrRedirect.
export const dynamic = 'force-dynamic';

export default async function WelcomePage() {
  const claims = await getServerAuthOrRedirect();

  // people_read_self lets every role read its own row under RLS, so this
  // works for a canvasser just as it does for the candidate.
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

  // No people row (or RLS hid it): still greet, using what the session knows,
  // rather than showing a blank screen or skipping straight past the splash.
  const greeting = row
    ? greetingFor(row)
    : greetingFor({ fullName: 'Team Member', role: claims.role });

  return (
    <main className="min-h-screen bg-brand-darkBg flex items-center justify-center p-6">
      <WelcomeForward to="/dashboard" delayMs={2600} />

      <div className="max-w-2xl w-full text-center space-y-8">
        <div className="flex justify-center">
          <LogoImg size={72} />
        </div>

        <div className="space-y-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-brand-teal">
            Alfayo Nelson Central Command
          </p>
          {/* Burnt orange, not gold: gold is a highlight colour and goes thin
              against the light theme's cream background. */}
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-black leading-tight uppercase text-brand-burnt">
            {greeting}
          </h1>
          {row?.title && (
            <p className="text-sm text-brand-textMuted">{row.title}</p>
          )}
        </div>

        <div className="space-y-3">
          <a
            href="/dashboard"
            className="inline-block rounded-lg bg-brand-burnt px-8 py-3 text-sm font-bold uppercase tracking-wider text-white hover:bg-brand-tealBright transition"
          >
            Continue to Home
          </a>
          <p className="text-xs text-brand-textMuted">Opening your home page&hellip;</p>
        </div>
      </div>
    </main>
  );
}
