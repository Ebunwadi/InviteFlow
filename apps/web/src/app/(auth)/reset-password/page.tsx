'use client';

import { useEffect, useRef, useState, type SubmitEventHandler } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';

export default function ResetPasswordPage() {
  const [token, setToken] = useState('');
  const initialToken = useRef<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    // Fragments are not included in HTTP requests. Remove after reading.
    if (initialToken.current === null) {
      initialToken.current = new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
    }
    const credential = initialToken.current;
    window.history.replaceState(null, '', '/reset-password');
    // Defer React updates until the external browser fragment has been read.
    let active = true;
    queueMicrotask(() => { if (active) { setToken(credential); setLoaded(true); } });
    return () => { active = false; };
  }, []);

  const onSubmit: SubmitEventHandler<HTMLFormElement> = async event => {
    event.preventDefault();
    setError('');
    if (password !== confirmPassword) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try {
      const result = await api<{message: string}>('/auth/reset-password', {
        method: 'POST', body: JSON.stringify({ token, newPassword: password }),
      });
      setSuccess(result.message);
      setToken('');
      setPassword('');
      setConfirmPassword('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reset password.');
    } finally { setBusy(false); }
  };

  return <main className="min-h-screen flex items-center justify-center px-4 py-12">
    <div className="w-full max-w-[445px]">
      <div className="text-center mb-9"><Link href="/" className="brand">InviteFlow<span className="text-[#c18f80]">.</span></Link></div>
      <div className="panel p-7 sm:p-9">
        <h1 className="font-serif text-4xl">Choose a new password</h1>
        {success ? <p role="status" className="text-[#315949] mt-5">{success}</p>
          : !loaded ? <p className="mt-6" role="status">Loading…</p>
          : !token ? <p role="alert" className="text-red-700 mt-5">This recovery link is missing. Request a new one.</p>
          : <form onSubmit={onSubmit} className="space-y-5 mt-7">
            <div><label className="label" htmlFor="password">New password</label>
              <input className="input" id="password" type="password" autoComplete="new-password"
                minLength={8} maxLength={128} required value={password} onChange={e => setPassword(e.target.value)}/></div>
            <div><label className="label" htmlFor="confirm">Confirm new password</label>
              <input className="input" id="confirm" type="password" autoComplete="new-password"
                minLength={8} maxLength={128} required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)}/></div>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <button className="btn-primary w-full" disabled={busy} type="submit">
              {busy ? 'Updating…' : 'Reset password'}</button>
          </form>}
        <p className="text-sm mt-6 text-center">
          <Link className="font-semibold text-[#315949] hover:underline" href={success ? '/login' : '/forgot-password'}>
            {success ? 'Sign in' : 'Request a new link'}</Link>
        </p>
      </div>
    </div>
  </main>;
}
