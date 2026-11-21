'use client';

import { useEffect, useRef, useState, type SubmitEventHandler } from 'react';
import Link from 'next/link';
import { api, ApiError } from '@/lib/api';
import type { AuthResponse } from '@/lib/api';
import type { TeamMemberRole } from '@/lib/team';
import { teamRoleLabel } from '@/lib/team';

type Accepted = { accepted: true; eventId: string; role: TeamMemberRole };
type InviteDetails = {
  eventName: string; role: TeamMemberRole;
  requiresSetup: boolean; requiresEmailVerification: boolean;
};

/**
 * The link does NOT activate a role on GET. Inspection is a read-only POST.
 * A new recipient must choose a password and submit the form; an existing
 * member must sign in and explicitly click Accept. No scanner-driven setup.
 */
export default function TeamAcceptPage() {
  const tokenRef = useRef<string | null>(null);
  const workingRef = useRef(false);
  const [hasToken, setHasToken] = useState(false);
  const [loading, setLoading] = useState(true);
  const [signedInAs, setSignedInAs] = useState('');
  const [details, setDetails] = useState<InviteDetails | null>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Accepted | null>(null);

  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (token) tokenRef.current = token;
    window.history.replaceState(null, '', window.location.pathname);
    let mounted = true;
    const credential = tokenRef.current;
    queueMicrotask(() => { if (mounted) setHasToken(!!credential); });
    if (!credential) {
      queueMicrotask(() => { if (mounted) setLoading(false); });
    } else {
      // This does not consume the token or create an account. It only
      // displays which action the recipient must choose next.
      void Promise.all([
        api<InviteDetails>('/public/team-invitations/inspect', {
          method: 'POST', body: JSON.stringify({ token: credential }),
        }),
        api<AuthResponse>('/auth/me').catch(() => null),
      ]).then(([invitation, account]) => {
        if (mounted) {
          setDetails(invitation);
          if (account) setSignedInAs(account.user.email);
        }
      }).catch(cause => {
        if (mounted) setError(
          cause instanceof Error ? cause.message : 'This invitation link cannot be used',
        );
      }).finally(() => { if (mounted) setLoading(false); });
    }
    return () => { mounted = false; };
  }, []);

  async function submit(event?: Parameters<SubmitEventHandler<HTMLFormElement>>[0]) {
    event?.preventDefault();
    const token = tokenRef.current;
    if (!token || workingRef.current || !details) return;
    if (details.requiresSetup) {
      if (signedInAs) {
        setError('You are already signed in. Open this invitation in a different browser profile or sign out first.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      if (password.length < 8 || password.length > 128 || name.trim().length < 2) {
        setError('Enter your name and a password between 8 and 128 characters.');
        return;
      }
    }
    workingRef.current = true; setBusy(true); setError('');
    try {
      const accepted = details.requiresSetup
        ? await api<Accepted>('/public/team-invitations/complete-setup', {
          method: 'POST',
          body: JSON.stringify({
            token, displayName: name.trim(), password,
          }),
        })
        : await api<Accepted>('/team/invitations/accept', {
          method: 'POST', body: JSON.stringify({ token }),
        });
      tokenRef.current = null;
      setPassword(''); setConfirmPassword('');
      setResult(accepted);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        setError('Sign in with the exact existing account invited, then try again.');
      } else setError(cause instanceof Error ? cause.message : 'Cannot accept invitation');
    } finally { setBusy(false); workingRef.current = false; }
  }

  return <main className="min-h-screen bg-[#f8f7f3] flex justify-center items-center p-5">
    <section className="panel p-7 sm:p-10 w-full max-w-xl">
      <Link href="/" className="brand">
        InviteFlow<span className="text-[#c18f80]">.</span>
      </Link>
      <p className="eyebrow mt-8">Event team</p>
      <h1 className="font-serif text-3xl mt-3">
        {details?.requiresSetup ? 'Create your team account' : 'Accept team invitation'}
      </h1>

      {result ? <>
        <p role="status" className="mt-5 text-[#285d42]">
          Your invitation has been accepted as {teamRoleLabel(result.role)}.
          {details?.requiresSetup && ' Your InviteFlow account is now ready.'}
        </p>
        <Link className="btn-primary mt-6" href={
          result.role === 'SUPERVISOR'
            ? '/dashboard/events/' + result.eventId + '/roster'
            : '/dashboard/events/' + result.eventId
        }>Open your event</Link>
      </> : <>
        {loading && <p className="mt-5 text-sm" role="status">
          Checking the invitation…
        </p>}
        {!loading && details && <p className="mt-5 text-[#718276] leading-7">
          You were invited to join <strong>{details.eventName}</strong> as a{' '}
          <strong>{teamRoleLabel(details.role)}</strong>. This invitation only
          grants access after you finish the step below.
        </p>}
        {!loading && signedInAs && <p className="mt-4 text-sm">
          Signed in as <strong>{signedInAs}</strong>.
        </p>}
        {error && <p role="alert" className="mt-5 text-red-700">{error}</p>}

        {!loading && !hasToken && <p role="alert" className="mt-4 text-amber-800">
          This page requires the private invitation link from your email.
        </p>}
        {!loading && details?.requiresSetup && <>
          <p className="mt-4 text-sm text-[#718276]">
            Welcome to InviteFlow! Your account has been reserved using the
            email that received this invitation. Choose your own name and
            password. No one else, including the organiser, can choose your password.
          </p>
          {!signedInAs ? <form className="space-y-4 mt-6" onSubmit={e => void submit(e)}>
            <div>
              <label className="label" htmlFor="team-new-name">Your full name</label>
              <input className="input" id="team-new-name" autoComplete="name"
                minLength={2} maxLength={160} required value={name}
                onChange={e => setName(e.target.value)} disabled={busy}/>
            </div>
            <div>
              <label className="label" htmlFor="team-new-password">Choose password</label>
              <input className="input" id="team-new-password" type="password"
                autoComplete="new-password" minLength={8} maxLength={128}
                required value={password} disabled={busy}
                onChange={e => setPassword(e.target.value)}/>
            </div>
            <div>
              <label className="label" htmlFor="team-confirm-password">Confirm password</label>
              <input className="input" id="team-confirm-password" type="password"
                autoComplete="new-password" minLength={8} maxLength={128}
                required value={confirmPassword} disabled={busy}
                onChange={e => setConfirmPassword(e.target.value)}/>
            </div>
            <button type="submit" className="btn-primary w-full" disabled={busy}>
              {busy ? 'Creating your account…' : 'Create account & accept invitation'}
            </button>
          </form> : <p className="mt-5 text-sm text-amber-800">
            Open the invitation in a separate browser profile, or sign out before
            completing account setup. This prevents switching accounts unexpectedly.
          </p>}
        </>}
        {!loading && details && !details.requiresSetup && <>
          <p className="mt-5 text-sm text-[#718276]">
            You already have an InviteFlow account. Sign in with the
            email address that received this invitation, then explicitly accept.
          </p>
          {!signedInAs && <>
            <Link href="/login" target="_blank" rel="noopener noreferrer"
              className="btn-secondary mt-5">
              Sign in in another tab
            </Link>
            <p className="text-xs mt-2 text-[#718276]">
              Return to this tab after signing in. Do not close this invitation.
            </p>
          </>}
          {details.requiresEmailVerification && <p className="text-amber-800 mt-4 text-sm">
            Verify your account email address using the regular account
            verification message before accepting.
          </p>}
          <button className="btn-primary mt-7" disabled={busy}
            onClick={() => void submit()}>
            {busy ? 'Accepting…' : 'Accept team invitation'}
          </button>
        </>}
      </>}
    </section>
  </main>;
}
