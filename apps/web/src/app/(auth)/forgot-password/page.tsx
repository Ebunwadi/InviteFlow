'use client';

import { useState, type SubmitEventHandler } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const onSubmit: SubmitEventHandler<HTMLFormElement> = async event => {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const response = await api<{message: string}>('/auth/forgot-password', {
        method: 'POST', body: JSON.stringify({ email }),
      });
      setNotice(response.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Please try again.');
    } finally { setBusy(false); }
  };

  return <main className="min-h-screen flex items-center justify-center px-4 py-12">
    <div className="w-full max-w-[445px]">
      <div className="text-center mb-9"><Link href="/" className="brand">InviteFlow<span className="text-[#c18f80]">.</span></Link></div>
      <div className="panel p-7 sm:p-9">
        <h1 className="font-serif text-4xl">Forgot your password?</h1>
        <p className="text-[#738075] mt-3 mb-7">Enter your organiser email. If an account exists, we&apos;ll send a secure recovery link.</p>
        <form onSubmit={onSubmit} className="space-y-5">
          <div><label className="label" htmlFor="email">Email address</label>
            <input className="input" id="email" type="email" autoComplete="email" required maxLength={320}
              value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"/></div>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {notice && <p role="status" className="text-sm text-[#315949]">{notice}</p>}
          <button className="btn-primary w-full" disabled={busy} type="submit">
            {busy ? 'Requesting…' : 'Send recovery link'}</button>
        </form>
        <p className="text-sm mt-6 text-center"><Link className="text-[#315949] font-semibold hover:underline" href="/login">Back to sign in</Link></p>
      </div>
    </div>
  </main>;
}
