'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Forwards to the home page after the greeting has been on screen a moment.
 *
 * router.replace rather than push, so the browser Back button from the
 * dashboard does not land the user on the splash again.
 */
export function WelcomeForward({ to, delayMs }: { to: string; delayMs: number }) {
  const router = useRouter();

  useEffect(() => {
    const t = setTimeout(() => {
      router.replace(to);
      router.refresh();
    }, delayMs);
    return () => clearTimeout(t);
  }, [router, to, delayMs]);

  return null;
}
