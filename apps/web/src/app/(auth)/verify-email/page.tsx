'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';

export default function VerifyEmailPage() {
  const tokenRef = useRef<string | null>(null);
  const startedRef = useRef(false);
  const [state, setState] = useState<'verifying' | 'verified' | 'error' | 'missing'>('verifying');
  const [error, setError] = useState('');

  async function verify(token: string, mounted: () => boolean) {
    try {
      // No mutating GET request: token lives in the fragment, and the browser
      // sends exactly one POST after opening the clicked link.
      await api<{message: string}>('/auth/verify-email', {
        method: 'POST', body: JSON.stringify({ token }),
      });
      tokenRef.current = null;
      if (mounted()) setState('verified');
    } catch (cause) {
      if (mounted()) {
        setError(cause instanceof Error ? cause.message : 'Unable to verify email.');
        setState('error');
      }
    }
  }

  useEffect(() => {
    const urlToken = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (urlToken) {
      tokenRef.current = urlToken;
      window.history.replaceState(null, '', window.location.pathname);
    }
    let mounted = true;
    // Defer the call so React Strict Mode's first effect cleanup can cancel it.
    const frame = window.setTimeout(() => {
      if (!mounted || startedRef.current) return;
      const token = tokenRef.current;
      if (!token) {
        setState('missing');
        return;
      }
      startedRef.current = true;
      void verify(token, () => mounted);
    }, 0);
    return () => { mounted = false; window.clearTimeout(frame); };
  }, []);

  function retry() {
    if (!tokenRef.current) return;
    setState('verifying');
    setError('');
    void verify(tokenRef.current, () => true);
  }

  return <main className="min-h-screen flex items-center justify-center px-4 py-12">
    <div className="w-full max-w-[445px]">
      <div className="text-center mb-9">
        <Link href="/" className="brand">InviteFlow<span className="text-[#c18f80]">.</span></Link>
      </div>
      <div className="panel p-7 sm:p-9">
        <h1 className="font-serif text-4xl">Verify your email</h1>
        {state === 'verifying' && <p className="mt-5 text-[#315949]" role="status">
          Verifying your email address…
        </p>}
        {state === 'verified' && <p className="mt-5 text-[#315949]" role="status">
          Your email address has been verified successfully! You can continue to InviteFlow.
        </p>}
        {state === 'missing' && <p className="mt-5 text-red-700" role="alert">
          No verification link was provided. Please open the link from your email.
        </p>}
        {state === 'error' && <>
          <p role="alert" className="mt-5 text-red-700">{error}</p>
          <button type="button" className="btn-secondary w-full mt-5"
            onClick={retry}>Try verification again</button>
        </>}
        <p className="text-sm mt-6 text-center">
          <Link className="font-semibold text-[#315949] hover:underline"
            href="/dashboard">Go to dashboard</Link>
        </p>
      </div>
    </div>
  </main>;
}
