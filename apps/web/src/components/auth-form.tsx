'use client';
import { gateLink } from '@/lib/gate-link';

import { useState, type SubmitEventHandler } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { api, AuthResponse } from '@/lib/api';

type AuthMode = 'login' | 'register';

export function AuthForm({ mode, expired = false }: { mode: AuthMode; expired?: boolean }) {
  const router = useRouter();
  const isRegister = mode === 'register';
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(expired ? 'Your session has expired. Please sign in again to continue.' : '');
  const [busy, setBusy] = useState(false);

  const handleSubmit: SubmitEventHandler<HTMLFormElement> = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api<AuthResponse>(isRegister ? '/auth/register' : '/auth/login', {
        method: 'POST',
        body: JSON.stringify(isRegister ? { displayName, email, password } : { email, password }),
      });
      const target = new URLSearchParams(window.location.hash.slice(1)).get('gate');
      if (!isRegister && target && gateLink(target)) {
        window.location.replace(target);
        return;
      }
      router.replace('/dashboard');
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to sign in.');
    } finally { setBusy(false); }
  };

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-[445px]">
        <div className="text-center mb-9"><Link href="/" className="brand">InviteFlow<span className="text-[#c18f80]">.</span></Link><div className="eyebrow mt-3">Your invitation studio</div></div>
        <div className="panel p-7 sm:p-9">
          <h1 className="font-serif text-4xl tracking-tight">{isRegister ? 'Begin something beautiful' : 'Welcome back'}</h1>
          <p className="text-[#738075] mt-3 mb-8">{isRegister ? 'Create your organiser account.' : 'Sign in to your organiser dashboard.'}</p>
          <form onSubmit={handleSubmit} className="space-y-5">
            {isRegister && <div><label className="label" htmlFor="display-name">Your name</label><input className="input" id="display-name" autoComplete="name" minLength={2} maxLength={160} required value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="How should we address you?"/></div>}
            <div><label className="label" htmlFor="email">Email address</label><input className="input" id="email" type="email" autoComplete="email" maxLength={320} required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"/></div>
            <div><label className="label" htmlFor="password">Password</label><input className="input" id="password" type="password" autoComplete={isRegister ? 'new-password' : 'current-password'} required minLength={isRegister ? 8: undefined} value={password} onChange={e => setPassword(e.target.value)} placeholder={isRegister ? 'At least 8 characters' : 'Your password'}/></div>
            {error && <p role="alert" className="rounded-lg bg-[#fff0ee] border border-[#efceca] px-3 py-3 text-sm text-[#a43c36]">{error}</p>}
            <button type="submit" disabled={busy} className="btn-primary w-full">{busy ? 'Please wait…' : isRegister ? 'Create account' : 'Sign in'} {!busy && <ArrowRight size={17}/>}</button>
          </form>
          {!isRegister && <p className="mt-5 text-center text-sm"><Link className="font-semibold text-[#315949] hover:underline" href="/forgot-password">Forgot your password?</Link></p>}
          <p className="text-center text-sm text-[#718076] mt-7">{isRegister ? 'Already have an account?' : 'New to InviteFlow?'} <Link className="font-bold text-[#315949] hover:underline" href={isRegister ? '/login' : '/register'}>{isRegister ? 'Sign in' : 'Create an account'}</Link></p>
        </div>
        <p className="mt-7 text-xs text-[#7e8c81] flex items-center justify-center gap-2"><ShieldCheck size={15}/> Secure session-based authentication</p>
      </div>
    </main>
  );
}
