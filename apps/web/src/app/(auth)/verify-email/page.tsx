'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';

export default function VerifyEmailPage() {
  const [token, setToken] = useState('');
  const initialToken = useRef<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (initialToken.current === null) {
      initialToken.current = new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
    }
    const credential = initialToken.current;
    window.history.replaceState(null, '', '/verify-email');
    let active = true;
    queueMicrotask(() => { if (active) { setToken(credential); setLoaded(true); } });
    return () => { active = false; };
  }, []);

  async function verify() {
    setError('');
    setBusy(true);
    try {
      const response = await api<{message: string}>('/auth/verify-email', {
        method: 'POST', body: JSON.stringify({ token }),
      });
      setNotice(response.message);
      setToken('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to verify email.');
    } finally { setBusy(false); }
  }

  return <main className="min-h-screen flex items-center justify-center px-4 py-12">
    <div className="w-full max-w-[445px]">
      <div className="text-center mb-9"><Link href="/" className="brand">InviteFlow<span className="text-[#c18f80]">.</span></Link></div>
      <div className="panel p-7 sm:p-9">
        <h1 className="font-serif text-4xl">Verify your email</h1>
        {notice && <p className="mt-5 text-[#315949]" role="status">{notice}</p>}
        {error && <p className="mt-5 text-red-700" role="alert">{error}</p>}
        {loaded && !token && !notice && <p className="mt-5 text-red-700" role="alert">No verification link was provided.</p>}
        {loaded && token && !notice && <button type="button" className="btn-primary w-full mt-7" disabled={busy}
          onClick={() => void verify()}>{busy ? 'Verifying…' : 'Verify email address'}</button>}
        <p className="text-sm mt-6 text-center"><Link className="font-semibold text-[#315949] hover:underline" href="/dashboard">Go to dashboard</Link></p>
      </div>
    </div>
  </main>;
}
