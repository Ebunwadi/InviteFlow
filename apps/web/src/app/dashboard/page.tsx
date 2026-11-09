'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarDays, Heart, LayoutDashboard, PlusCircle, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { OrganiserShell } from '@/components/organiser-shell';
import type { EventSummary } from '@/lib/events';
import { eventTypeLabel } from '@/lib/events';

function EventsOverview() {
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<EventSummary[]>('/events').then(value => { if (active) setEvents(value); })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Unable to load events'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  if (loading) return <p role="status" className="mt-8 text-[#687b70]">Loading your events…</p>;
  if (error) return <p role="alert" className="mt-8 text-red-700">{error}</p>;
  if (!events.length) return (
    <div className="panel mt-6 py-16 px-7 text-center flex flex-col items-center">
      <div className="w-16 h-16 rounded-2xl bg-[#eef4eb] grid place-items-center text-[#6d9278]"><PlusCircle size={32}/></div>
      <h2 className="font-serif text-3xl mt-6">Your first celebration awaits</h2>
      <p className="text-[#7a897d] mt-3 max-w-[440px] leading-7">Create a draft, then add one or more sessions before publishing.</p>
      <Link className="btn-primary mt-7" href="/dashboard/events/new">Create an event <ArrowRight size={17}/></Link>
    </div>
  );
  return (
    <div className="grid gap-4 mt-6 md:grid-cols-2">
      {events.map(event => <Link href={`/dashboard/events/${event.id}`} key={event.id} className="panel p-6 group hover:border-[#bacabd] transition-colors">
        <span className="text-xs text-[#728577] tracking-widest uppercase">{eventTypeLabel(event)} · {event.status}</span>
        <h2 className="font-serif text-2xl mt-3 group-hover:underline">{event.title}</h2>
        <p className="text-sm mt-3 text-[#78877c]">{event._count?.sessions ?? 0} session(s) · {event.timezone}</p>
        <p className="text-sm font-semibold mt-5 text-[#2b5d49] flex gap-2 items-center">Manage event <ArrowRight size={16}/></p>
      </Link>)}
    </div>
  );
}

export default function Dashboard() {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => { let active = true; api<EventSummary[]>('/events').then(value => { if (active) setCount(value.length); }).catch(() => {}); return () => { active = false; }; }, []);
  return <OrganiserShell>{user => (
    <div className="shell py-12 sm:py-16">
      <div className="eyebrow mb-3 flex items-center gap-2"><LayoutDashboard size={15}/> Organiser dashboard</div>
      <div className="flex items-start justify-between gap-5 flex-wrap">
        <div><h1 className="font-serif text-4xl sm:text-5xl tracking-tight">Hello, {user.displayName.split(' ')[0]} <span className="text-[#bb8b78]">✦</span></h1><p className="text-[#768479] mt-4">Every celebration starts here.</p></div>
        <Link className="btn-primary" href="/dashboard/events/new"><PlusCircle size={18}/> Create event</Link>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-10">
        {[{icon:CalendarDays,label:'Your events',value:count === null ? '…' : String(count),detail:'Manage ceremonies and sessions'}, {icon:Users,label:'Invited guests',value:'—',detail:'Available in Sprint 4'}, {icon:Heart,label:'RSVPs',value:'—',detail:'Available in Sprint 5'}].map(({icon:Icon,label,value,detail})=> (
          <div className="panel p-6" key={label}><div className="text-[#749280]"><Icon size={22}/></div><div className="text-sm text-[#697b70] mt-6">{label}</div><div className="font-serif text-4xl mt-2">{value}</div><div className="text-xs text-[#97a198] mt-2">{detail}</div></div>
        ))}
      </div>
      <div className="mt-12 flex justify-between items-center"><h2 className="font-serif text-3xl">Your events</h2></div>
      <EventsOverview/>
    </div>
  )}</OrganiserShell>;
}
