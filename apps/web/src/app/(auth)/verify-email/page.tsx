'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';

/**
 * Never consume a verification token just because the URL was visited:
 * email security scanners can follow links and even run JavaScript.
 *
 * Opening this page only captures the fragment. A real button click is
 * required before the browser POSTs the one-time credential.
 */
export default function VerifyEmailPage() {
  const tokenRef = useRef<string | null>(null);
  const submittingRef = useRef(false);
  const [state, setState] = useState<'loading' | 'ready' | 'verifying' | 'verified' | 'error' | 'missing'>('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    // A URL fragment is not transmitted in a GET request. Capture and erase
    // it before offering the action; support React Strict Mode double effects.
    const urlToken = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (urlToken) tokenRef.current = urlToken;
    window.history.replaceState(null, '', window.location.pathname);

    let active = true;
    queueMicrotask(() => {
      if (active) setState(tokenRef.current ? 'ready' : 'missing');
    });
    return () => { active = false; };
  }, []);

  async function verify() {
    const token = tokenRef.current;
    if (!token || submittingRef.current) return;
    submittingRef.current = true;
    setState('verifying');
    setError('');
    try {
      // The only call that consumes the token is inside this button handler.
      await api<{ message: string }>('/auth/verify-email', {
        method: 'POST', body: JSON.stringify({ token }),
      });
      tokenRef.current = null;
      setState('verified');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to verify email.');
      setState('error');
    } finally {
      submittingRef.current = false;
    }
  }

  return <main className="min-h-screen flex items-center justify-center px-4 py-12">
    <div className="w-full max-w-[445px]">
      <div className="text-center mb-9">
        <Link href="/" className="brand">InviteFlow<span className="text-[#c18f80]">.</span></Link>
      </div>
      <div className="panel p-7 sm:p-9">
        <h1 className="font-serif text-4xl">Verify your email</h1>

        {state === 'loading' && <p className="mt-5 text-[#315949]" role="status">
          Preparing your verification…
        </p>}
        {(state === 'ready' || state === 'error') && <>
          <p className="mt-5 text-[#637668] leading-6">
            Confirm that this email address belongs to you. Your account will
            only be verified after you choose the button below.
          </p>
          {state === 'error' && <p className="mt-4 text-red-700" role="alert">
            {error}
          </p>}
          <button type="button" className="btn-primary w-full mt-7"
            onClick={() => void verify()}>
            {state === 'error' ? 'Try again' : 'Verify my email'}
          </button>
        </>}
        {state === 'verifying' && <p className="mt-5 text-[#315949]" role="status">
          Verifying your email address…
        </p>}
        {state === 'verified' && <p className="mt-5 text-[#315949]" role="status">
          Your email address has been verified successfully!
        </p>}
        {state === 'missing' && <p className="mt-5 text-red-700" role="alert">
          No verification link was provided. Please open the link from your email
          or request another verification email.
        </p>}
        <p className="text-sm mt-6 text-center">
          <Link className="font-semibold text-[#315949] hover:underline"
            href="/dashboard">Go to dashboard</Link>
        </p>
      </div>
    </div>
  </main>;
}
