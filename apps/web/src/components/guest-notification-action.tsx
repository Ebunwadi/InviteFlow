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
  const startedRef = useRef(false);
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
    const frame = window.setTimeout(() => {
      const value = capturedToken.current;
      setToken(value);
      // Confirmation is one click from the email. It is a client-side POST,
      // not a mutating GET; an email-scanner fetching the URL won't confirm.
      // Never automatically unsubscribe: link scanners must not opt users out.
      if (purpose === 'confirm' && value && !startedRef.current) {
        startedRef.current = true;
        void performAction(value);
      }
    }, 0);
    return () => window.clearTimeout(frame);
  }, []);

  async function performAction(credential: string) {
    setBusy(true); setError('');
    try {
      await api('/public/guest-notifications/' + purpose, {
        method: 'POST', body: JSON.stringify({ token: credential }),
      });
      setSuccess(true); setToken(null);
      capturedToken.current = null;
    } catch {
      setError('This action link could not be used. It may have expired or already been replaced.');
    } finally { setBusy(false); }
  }

  function retry() {
    if (busy || !token) return;
    void performAction(token);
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
            ? 'Your confirmation link is being verified automatically.'
            : 'Unsubscribe from event reminders and updates. Your RSVP will not be changed.'}
        </p>
        {confirm && busy && <p role="status" className="mt-5 text-[#285d42]">
          Confirming your email preferences…
        </p>}
        {token && (!confirm || !!error) && <button type="button" className="btn-primary mt-7"
          disabled={busy} onClick={retry}>
          {busy ? 'Saving…' : confirm ? 'Retry confirmation' : 'Unsubscribe'}
        </button>}
        {!token && !error && !busy && <p className="mt-5 text-sm text-amber-800">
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
