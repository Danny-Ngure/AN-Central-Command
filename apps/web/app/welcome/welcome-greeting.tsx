'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

// Timings, all measured from mount. The greeting types itself, rests, then
// fades away and hands over to the home page - no button, nothing to click.
//
// The typing window is fixed rather than the per-character speed, so a short
// line ("Welcome Tech Lead Dan Ngure") and a long one ("Welcome Assistant Ziwa
// La Ng'ombe Co-ordinator Damah Sammy Baya") both finish at about the same
// moment and the screen always lasts the same ~5.5s. Per-character speed is
// clamped so a very short name still types visibly rather than appearing.
const LEAD_IN_MS = 450; // beat before typing starts, so the fade-in lands first
const TYPE_WINDOW_MS = 2300;
const MIN_CHAR_MS = 24;
const MAX_CHAR_MS = 62;
const FADE_OUT_AT_MS = 5000;
const FADE_MS = 700;

// With motion reduced there is no typing and no fade - the greeting is simply
// shown, held briefly, and left behind.
const REDUCED_HOLD_MS = 2200;

export function WelcomeGreeting({ text, to }: { text: string; to: string }) {
  const router = useRouter();
  const [shown, setShown] = useState(0);
  const [entered, setEntered] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [instant, setInstant] = useState(false);

  useEffect(() => {
    // Warm the home page while the greeting is on screen, so the handover is
    // a fade rather than a wait.
    router.prefetch(to);

    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const timers: ReturnType<typeof setTimeout>[] = [];
    let typer: ReturnType<typeof setInterval> | undefined;

    if (reduced) {
      setInstant(true);
      setEntered(true);
      setShown(text.length);
      timers.push(setTimeout(() => router.replace(to), REDUCED_HOLD_MS));
    } else {
      // Next frame, so the opacity transition has an initial state to run from.
      timers.push(setTimeout(() => setEntered(true), 30));

      const perChar = Math.min(
        MAX_CHAR_MS,
        Math.max(MIN_CHAR_MS, TYPE_WINDOW_MS / Math.max(text.length, 1)),
      );
      timers.push(
        setTimeout(() => {
          let i = 0;
          typer = setInterval(() => {
            i += 1;
            setShown(i);
            if (i >= text.length && typer) clearInterval(typer);
          }, perChar);
        }, LEAD_IN_MS),
      );

      timers.push(setTimeout(() => setLeaving(true), FADE_OUT_AT_MS));
      timers.push(setTimeout(() => router.replace(to), FADE_OUT_AT_MS + FADE_MS));
    }

    return () => {
      timers.forEach(clearTimeout);
      if (typer) clearInterval(typer);
    };
  }, [router, text, to]);

  const typed = text.slice(0, shown);
  const done = shown >= text.length;

  return (
    <div
      className={[
        'max-w-3xl w-full text-center',
        instant ? '' : 'transition-all ease-out',
        leaving ? 'opacity-0 -translate-y-2' : entered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2',
      ].join(' ')}
      style={instant ? undefined : { transitionDuration: `${leaving ? FADE_MS : 600}ms` }}
    >
      <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-brand-teal mb-5">
        Alfayo Nelson Central Command
      </p>

      {/* The full line is rendered invisibly to hold the box at its final
          height, with the typed text laid over it. Without this the heading
          re-wraps as it grows and the whole screen jumps. */}
      <div className="relative">
        <span
          aria-hidden
          className="invisible block text-3xl sm:text-4xl md:text-5xl font-black leading-tight uppercase"
        >
          {text}
        </span>
        <h1
          aria-hidden
          className="absolute inset-0 text-3xl sm:text-4xl md:text-5xl font-black leading-tight uppercase text-brand-burnt"
        >
          {typed}
          {!instant && (
            <span
              className={[
                'inline-block w-[0.07em] h-[0.85em] translate-y-[0.08em] ml-[0.06em] bg-brand-burnt align-middle',
                done ? 'animate-caret-blink' : '',
              ].join(' ')}
              style={done ? undefined : { opacity: 1 }}
            />
          )}
        </h1>
        {/* The animation is decoration; this is what a screen reader gets. */}
        <span className="sr-only">{text}</span>
      </div>
    </div>
  );
}
