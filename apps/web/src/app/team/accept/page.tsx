'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api, ApiError } from '@/lib/api';
import type { AuthResponse } from '@/lib/api';
import type { TeamMemberRole } from '@/lib/team';
import { teamRoleLabel } from '@/lib/team';

type Accepted = { accepted: true; eventId: string; role: TeamMemberRole };

/**
 * The emailed/shared link never triggers membership acceptance on GET.
 * Scanner previews are harmless. Only the intended signed-in, verified
 * user may actively accept with a POST; the URL fragment is cleared.
 */
export default function TeamAcceptPage() {
  const tokenRef = useRef<string | null>(null);
  const workingRef = useRef(false);
  const [hasToken, setHasToken] = useState(false);
  const [checked, setChecked] = useState(false);
  const [signedInAs, setSignedInAs] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Accepted | null>(null);

  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (token) tokenRef.current = token;
    window.history.replaceState(null, '', window.location.pathname);
    let mounted = true;
    queueMicrotask(() => { if (mounted) setHasToken(!!tokenRef.current); });
    void api<AuthResponse>('/auth/me').then(r => {
      if (mounted) setSignedInAs(r.user.email);
    }).catch(() => { /* Render the sign-in help instead of leaking token in redirects. */ })
      .finally(() => { if (mounted) setChecked(true); });
    return () => { mounted = false; };
  }, []);

  async function accept() {
    const token = tokenRef.current;
    if (!token || workingRef.current) return;
    workingRef.current = true; setBusy(true); setError('');
    try {
      const accepted = await api<Accepted>('/team/invitations/accept', {
        method: 'POST', body: JSON.stringify({ token }),
      });
      tokenRef.current = null; setResult(accepted);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        setError('Sign in with the exact account that was invited, then try again.');
      } else setError(cause instanceof Error ? cause.message : 'Cannot accept invitation');
    } finally { setBusy(false); workingRef.current = false; }
  }

  return <main className="min-h-screen bg-[#f8f7f3] flex justify-center items-center p-5">
    <section className="panel p-7 sm:p-10 w-full max-w-xl">
      <Link href="/" className="brand">InviteFlow<span className="text-[#c18f80]">.</span></Link>
      <p className="eyebrow mt-8">Event team</p>
      <h1 className="font-serif text-3xl mt-3">Accept team invitation</h1>
      {result ? <>
        <p role="status" className="mt-5 text-[#285d42]">
          Invitation accepted. Your role is {teamRoleLabel(result.role)}.
        </p>
        <Link className="btn-primary mt-6" href={
          result.role === 'SUPERVISOR'
            ? '/dashboard/events/' + result.eventId + '/roster'
            : '/dashboard/events/' + result.eventId
        }>Open your event</Link>
      </> : <>
        <p className="mt-5 text-[#718276] leading-7">
          To join an event team, sign into the exact registered account that
          received this invitation. Visiting this link does not grant access.
        </p>
        {!checked && <p className="mt-4" role="status">Checking your login…</p>}
        {checked && signedInAs && <p className="mt-4 text-sm">
          Signed in as <strong>{signedInAs}</strong>.
        </p>}
        {checked && !signedInAs && <>
          <p className="mt-4 text-sm text-amber-800">
            Sign in using the account the organiser invited. Keep this page open,
            then return here to accept the invitation.
          </p>
          <Link href="/login" target="_blank" rel="noopener noreferrer"
            className="btn-secondary mt-4">Sign in in another tab</Link>
        </>}
        {error && <p role="alert" className="mt-4 text-red-700">{error}</p>}
        {checked && !hasToken && <p role="alert" className="mt-4 text-amber-800">
          This page needs the private link from your organiser.
        </p>}
        {checked && hasToken && <button className="btn-primary mt-7"
          disabled={busy} onClick={() => void accept()}>
          {busy ? 'Accepting…' : 'Accept team invitation'}
        </button>}
      </>}
    </section>
  </main>;
}
