'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, CalendarDays, Heart, LayoutDashboard, LogOut, PlusCircle, Users } from 'lucide-react';
import { api, ApiError, AuthResponse, PublicUser } from '@/lib/api';

export default function Dashboard() {
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api<AuthResponse>('/auth/me')
      .then(({ user }) => { if (active) setUser(user); })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) router.replace('/login');
        else setError(err instanceof Error ? err.message : 'Could not load your session.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [router]);

  async function handleLogout() {
    try { await api<void>('/auth/logout', { method: 'POST' }); }
    finally { router.replace('/login'); router.refresh(); }
  }

  if (loading) return <main className="shell py-24 text-[#748579]" role="status">Loading your workspace…</main>;
  if (error) return <main className="shell py-24"><p role="alert">{error}</p><button className="btn-secondary mt-4" onClick={() => window.location.reload()}>Try again</button></main>;
  if (!user) return null;

  return (
    <main className="min-h-screen">
      <header className="bg-white border-b border-[#e6e9e2]"><div className="shell h-[76px] flex justify-between items-center gap-4">
        <Link href="/" className="brand">InviteFlow<span className="text-[#c18f80]">.</span></Link>
        <div className="flex items-center gap-3 sm:gap-6"><span className="hidden sm:inline text-sm text-[#688074]">{user.displayName}</span><button type="button" className="flex gap-2 items-center text-sm font-semibold hover:underline" onClick={() => void handleLogout()}><LogOut size={16}/> Sign out</button></div>
      </div></header>
      <div className="shell py-12 sm:py-16">
        <div className="eyebrow mb-3 flex items-center gap-2"><LayoutDashboard size={15}/> Organiser dashboard</div>
        <h1 className="font-serif text-4xl sm:text-5xl tracking-tight">Hello, {user.displayName.split(' ')[0]} <span className="text-[#bb8b78]">✦</span></h1>
        <p className="text-[#768479] mt-4">Your celebrations will have a beautiful home here.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-10">
          {[{ icon: CalendarDays, label: 'Your events', value: '—', detail: 'Coming in Sprint 2' }, { icon: Users, label: 'Invited guests', value: '—', detail: 'Coming in Sprint 4' }, { icon: Heart, label: 'RSVPs', value: '—', detail: 'Coming in Sprint 5' }].map(({icon: Icon, label, value, detail}) => (
            <div className="panel p-6" key={label}><div className="text-[#749280]"><Icon size={22}/></div><div className="text-sm text-[#697b70] mt-6">{label}</div><div className="font-serif text-4xl mt-2">{value}</div><div className="text-xs text-[#97a198] mt-2">{detail}</div></div>
          ))}
        </div>
        <div className="panel mt-6 py-16 px-7 text-center flex flex-col items-center">
          <div className="w-16 h-16 rounded-2xl bg-[#eef4eb] grid place-items-center text-[#6d9278]"><PlusCircle size={32}/></div>
          <h2 className="font-serif text-3xl mt-6">Your first celebration awaits</h2>
          <p className="text-[#7a897d] mt-3 max-w-[440px] leading-7">Your secure account is ready. Event creation and invitation templates are next on our roadmap.</p>
          <span className="btn-secondary mt-7 opacity-70 cursor-not-allowed" aria-label="Create event available in Sprint 2">Create an event <ArrowRight size={17}/></span>
          <p className="text-xs mt-4 text-[#98a69b]">Available after Sprint 2</p>
        </div>
      </div>
    </main>
  );
}
