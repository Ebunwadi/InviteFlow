'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';

export function GuestNotificationAction({ purpose }: {
  purpose: 'confirm' | 'unsubscribe';
}) {
  const [token, setToken] = useState<string | null>(null);
  const capturedToken = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // Action URLs keep bearer credentials in fragments, not GET routes or
    // access logs. Only a deliberate click sends the token in a POST body.
    const credential = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (credential) {
      capturedToken.current = credential;
      window.history.replaceState(null, '', window.location.pathname);
    }
    // Deferring the state update avoids synchronous effect cascades, and
    // the ref survives React Strict Mode's double effect setup/cleanup.
    const frame = window.setTimeout(() => setToken(capturedToken.current), 0);
    return () => window.clearTimeout(frame);
  }, []);

  async function apply() {
    if (!token || busy) return;
    setBusy(true); setError('');
    try {
      await api('/public/guest-notifications/' + purpose, {
        method: 'POST', body: JSON.stringify({ token }),
      });
      setSuccess(true); setToken(null);
    } catch {
      setError('This action link could not be used. It may have expired or already been replaced.');
    } finally { setBusy(false); }
  }

  const confirm = purpose === 'confirm';
  return <main className="min-h-screen bg-[#f8f7f3] flex items-center justify-center px-4 py-20">
    <section className="panel p-8 max-w-lg w-full text-center">
      <p className="brand">InviteFlow<span className="text-[#c18f80]">.</span></p>
      <h1 className="font-serif text-3xl mt-8">
        {confirm ? 'Confirm your email preferences' : 'Stop event emails'}
      </h1>
      {success ? <p role="status" className="mt-5 text-[#285d42] leading-6">
        {confirm
          ? 'Your email has been confirmed! We have queued a welcome email with a link to view or change your RSVP.'
          : 'You have unsubscribed. You will no longer receive optional event reminders or updates.'}
      </p> : <>
        <p className="mt-5 text-[#718176] leading-6">
          {confirm
            ? 'Confirm that you want reminders and event updates at this email address.'
            : 'Unsubscribe from event reminders and updates. Your RSVP will not be changed.'}
        </p>
        {token && <button type="button" className="btn-primary mt-7"
          disabled={busy} onClick={() => void apply()}>
          {busy ? 'Saving…' : confirm ? 'Confirm email preferences' : 'Unsubscribe'}
        </button>}
        {!token && !error && <p className="mt-5 text-sm text-amber-800">
          This page needs the private link from your email.
        </p>}
        {error && <p role="alert" className="mt-5 text-sm text-red-700">{error}</p>}
      </>}
      <p className="mt-8 text-sm text-[#718176]">
        To change your RSVP, use the private invitation link from your email.
      </p>
      <Link href="/" className="btn-secondary mt-6 inline-flex">InviteFlow home</Link>
    </section>
  </main>;
}
