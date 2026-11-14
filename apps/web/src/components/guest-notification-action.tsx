'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';

/**
 * Viewing a link never confirms or withdraws consent. Email security
 * scanners may execute JavaScript; an actual click on the final button is
 * needed for either POST. This applies to both CONFIRM and UNSUBSCRIBE.
 */
export function GuestNotificationAction({ purpose }: {
  purpose: 'confirm' | 'unsubscribe';
}) {
  const [token, setToken] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const capturedToken = useRef<string | null>(null);
  const submittingRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // Fragment tokens stay out of GET requests and web access logs.
    const credential = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (credential) capturedToken.current = credential;
    window.history.replaceState(null, '', window.location.pathname);

    let mounted = true;
    // Avoid synchronous effect-driven React updates; preserve the captured
    // value during Strict Mode's setup / cleanup / setup cycle.
    queueMicrotask(() => {
      if (mounted) {
        setToken(capturedToken.current);
        setLoaded(true);
      }
    });
    return () => { mounted = false; };
  }, []);

  async function apply() {
    const credential = capturedToken.current;
    if (!credential || submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true);
    setError('');
    try {
      // This POST is invoked ONLY by the visible action button below.
      await api('/public/guest-notifications/' + purpose, {
        method: 'POST', body: JSON.stringify({ token: credential }),
      });
      setSuccess(true);
      setToken(null);
      capturedToken.current = null;
    } catch {
      setError('This link could not be used. It may have expired or already been replaced.');
    } finally {
      setBusy(false);
      submittingRef.current = false;
    }
  }

  const confirm = purpose === 'confirm';
  return <main className="min-h-screen bg-[#f8f7f3] flex items-center justify-center px-4 py-20">
    <section className="panel p-8 max-w-lg w-full text-center">
      <p className="brand">InviteFlow<span className="text-[#c18f80]">.</span></p>
      <h1 className="font-serif text-3xl mt-8">
        {confirm ? 'Confirm your email preferences' : 'Stop event emails'}
      </h1>

      {success
        ? <p role="status" className="mt-5 text-[#285d42] leading-6">
          {confirm
            ? 'Your email has been confirmed! We have queued a welcome email with a link to view or change your RSVP.'
            : 'You have unsubscribed. You will no longer receive optional event reminders or updates.'}
        </p>
        : <>
          <p className="mt-5 text-[#718176] leading-6">
            {confirm
              ? 'To receive reminders and event updates, confirm that you want to use this email address. Opening the link alone does not subscribe you.'
              : 'Stop receiving optional event reminders and updates. Your RSVP will stay unchanged.'}
          </p>
          {!loaded && <p className="mt-5 text-[#285d42]" role="status">
            Loading your secure link…
          </p>}
          {token && <button type="button" className="btn-primary mt-7"
            disabled={busy} onClick={() => void apply()}>
            {busy ? 'Saving…' : error ? 'Try again'
              : confirm ? 'Confirm email preferences' : 'Unsubscribe'}
          </button>}
          {loaded && !token && !busy && <p className="mt-5 text-sm text-amber-800">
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
