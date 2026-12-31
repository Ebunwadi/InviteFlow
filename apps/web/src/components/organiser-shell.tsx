'use client';
import { gateLink } from '@/lib/gate-link';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { LogOut } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import type { AuthResponse, PublicUser } from '@/lib/api';

/** Shared authenticated wrapper for the event dashboard and editing screens. */
export function OrganiserShell({ children }: { children: (user: PublicUser) => ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [verificationNotice, setVerificationNotice] = useState('');
  const [sendingVerification, setSendingVerification] = useState(false);

  useEffect(() => {
    let active = true;
    api<AuthResponse>('/auth/me')
      .then(({ user: next }) => { if (active) setUser(next); })
      .catch((cause: unknown) => {
        if (!active) return;
        if (cause instanceof ApiError && cause.status === 401) {
          const path = window.location.pathname + window.location.hash;
          if (gateLink(path)) window.location.replace('/login#gate=' + encodeURIComponent(path));
          else router.replace('/login');
        }
        else setError(cause instanceof Error ? cause.message : 'Cannot load your session.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [router]);

  useEffect(() => {
    if (!user) return;
    const minimumRefreshGap = 15 * 60 * 1000;
    let lastRefresh = Date.now();
    let inFlight = false;
    let mounted = true;

    const renewOnActivity = async () => {
      // Do not prolong sessions through background polling or inactive tabs.
      if (!mounted || inFlight || document.visibilityState !== 'visible' ||
          Date.now() - lastRefresh < minimumRefreshGap) return;
      inFlight = true;
      try {
        await api<void>('/auth/refresh', { method: 'POST' });
        if (mounted) lastRefresh = Date.now();
      } catch (cause: unknown) {
        if (mounted && cause instanceof ApiError && cause.status === 401) {
          router.replace('/login?reason=session-expired');
        }
        // Other connectivity errors are retried on the next real interaction.
      } finally {
        inFlight = false;
      }
    };
    const onActivity = () => { void renewOnActivity(); };
    document.addEventListener('pointerdown', onActivity, { passive: true });
    document.addEventListener('keydown', onActivity);
    window.addEventListener('focus', onActivity);
    return () => {
      mounted = false;
      document.removeEventListener('pointerdown', onActivity);
      document.removeEventListener('keydown', onActivity);
      window.removeEventListener('focus', onActivity);
    };
  }, [user, router]);

  async function resendVerification() {
    setSendingVerification(true);
    setVerificationNotice('');
    try {
      const response = await api<{message: string}>('/auth/verification/resend', {method: 'POST'});
      setVerificationNotice(response.message);
    } catch (cause) {
      setVerificationNotice(cause instanceof Error ? cause.message : 'Could not request verification.');
    } finally { setSendingVerification(false); }
  }

  async function signOut() {
    try { await api<void>('/auth/logout', { method: 'POST' }); }
    finally { router.replace('/login'); router.refresh(); }
  }

  if (loading) return <main className="shell py-24" role="status">Loading your workspace…</main>;
  if (error) return <main className="shell py-24"><p role="alert">{error}</p><button className="btn-secondary mt-4" type="button" onClick={() => window.location.reload()}>Try again</button></main>;
  if (!user) return null;
  return (
    <main className="min-h-screen">
      <header className="bg-white border-b border-[#e6e9e2]">
        <div className="shell h-[76px] flex justify-between items-center gap-4">
          <Link href="/dashboard" className="brand">InviteFlow<span className="text-[#c18f80]">.</span></Link>
          <div className="flex items-center gap-3 sm:gap-6">
            <span className="hidden sm:inline text-sm text-[#688074]">{user.displayName}</span>
            <button type="button" className="flex gap-2 items-center text-sm font-semibold hover:underline" onClick={() => void signOut()}>
              <LogOut size={16}/> Sign out
            </button>
          </div>
        </div>
      </header>
      {!user.emailVerified && <div className="bg-[#fff7e8] border-b border-[#eddcc6]">
        <div className="shell py-3 flex flex-wrap gap-3 items-center justify-between text-sm">
          <p><strong>Verify your email address</strong> to secure your organiser account. Check your inbox or request a new link.</p>
          <button className="font-semibold text-[#315949] underline disabled:opacity-50" type="button"
            disabled={sendingVerification} onClick={() => void resendVerification()}>
            {sendingVerification ? 'Requesting…' : 'Resend verification'}
          </button>
          {verificationNotice && <p role="status" className="w-full text-[#315949]">{verificationNotice}</p>}
        </div>
      </div>}
      {children(user)}
    </main>
  );
}
