'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

// Sign out.
//
// Two shapes. 'quiet' is the small outlined control that sits in the desktop
// top bar, where it should not compete with the navigation. 'prominent' is the
// full-width, thumb-sized button used in the mobile drawer - on a phone this is
// the ONLY way out of the app, so it has to look like a button and be big
// enough to hit without aiming.
export function LogoutButton({ variant = 'quiet' }: { variant?: 'quiet' | 'prominent' }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function logout() {
    setBusy(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
    }
  }

  if (variant === 'prominent') {
    return (
      <button
        onClick={logout}
        disabled={busy}
        className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] rounded-xl bg-brand-rust px-4 text-sm font-bold uppercase tracking-wider text-white shadow-sm transition active:scale-[0.98] hover:bg-brand-burnt disabled:opacity-50"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
        </svg>
        {busy ? 'Signing out…' : 'Sign out'}
      </button>
    );
  }

  return (
    <button
      onClick={logout}
      disabled={busy}
      className="text-xs uppercase tracking-wider text-brand-textMuted hover:text-brand-textActive border border-brand-border rounded px-3 py-1.5 transition disabled:opacity-50"
    >
      {busy ? 'Signing out…' : 'Sign out'}
    </button>
  );
}
