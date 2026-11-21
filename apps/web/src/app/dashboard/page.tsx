'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarDays, Heart, LayoutDashboard, PlusCircle, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { OrganiserShell } from '@/components/organiser-shell';
import type { EventSummary } from '@/lib/events';
import { eventTypeLabel } from '@/lib/events';

/** Counts are scoped by the authenticated organiser in the API. */
type DashboardSummary = {
  eventCount: number;
  invitedGuests: number;
  rsvpResponses: number;
};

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
      {events.map(event => <Link href={event.myRole === 'SUPERVISOR'
        ? `/dashboard/events/${event.id}/roster`
        : `/dashboard/events/${event.id}`} key={event.id} className="panel p-6 group hover:border-[#bacabd] transition-colors">
        <span className="text-xs text-[#728577] tracking-widest uppercase">{eventTypeLabel(event)} · {event.status}</span>
        <h2 className="font-serif text-2xl mt-3 group-hover:underline">{event.title}</h2>
        <p className="text-sm mt-3 text-[#78877c]">{event._count?.sessions ?? 0} session(s) · {event.timezone}
          {event.myRole && event.myRole !== 'OWNER' &&
            <> · {event.myRole === 'CO_ORGANISER' ? 'Co-organiser' : 'Supervisor access'}</>}
        </p>
        <p className="text-sm font-semibold mt-5 text-[#2b5d49] flex gap-2 items-center">
          {event.myRole === 'SUPERVISOR' ? 'View guest roster' : 'Manage event'}
          <ArrowRight size={16}/></p>
      </Link>)}
    </div>
  );
}

export default function Dashboard() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [summaryError, setSummaryError] = useState('');
  const [summaryLoading, setSummaryLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api<DashboardSummary>('/events/overview')
      .then(value => { if (active) setSummary(value); })
      .catch((cause: unknown) => {
        if (active) setSummaryError(cause instanceof Error ? cause.message : 'Unable to load your totals.');
      })
      .finally(() => { if (active) setSummaryLoading(false); });
    return () => { active = false; };
  }, []);

  // Keep the cards present during loading/errors rather than suggesting that
  // completed features are still unavailable.
  const count = (value: number | undefined) =>
    summaryLoading ? '…' : value === undefined ? '—' : value.toLocaleString('en-GB');
  const cards = [
    { icon: CalendarDays, label: 'Your events', value: count(summary?.eventCount),
      detail: 'Events across your workspace' },
    { icon: Users, label: 'Invited guests', value: count(summary?.invitedGuests),
      detail: 'Named guests across all events' },
    { icon: Heart, label: 'RSVPs', value: count(summary?.rsvpResponses),
      detail: 'Guest parties that have replied' },
  ];

  return <OrganiserShell>{user => (
    <div className="shell py-12 sm:py-16">
      <div className="eyebrow mb-3 flex items-center gap-2"><LayoutDashboard size={15}/> Organiser dashboard</div>
      <div className="flex items-start justify-between gap-5 flex-wrap">
        <div><h1 className="font-serif text-4xl sm:text-5xl tracking-tight">Hello, {user.displayName.split(' ')[0]} <span className="text-[#bb8b78]">✦</span></h1><p className="text-[#768479] mt-4">Every celebration starts here.</p></div>
        <Link className="btn-primary" href="/dashboard/events/new"><PlusCircle size={18}/> Create event</Link>
      </div>
      <div className="mt-7">
        <Link className="btn-secondary" href="/dashboard/account/email-templates">
          Configure account emails · Verification & password recovery
        </Link>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-10" aria-busy={summaryLoading}>
        {cards.map(({ icon: Icon, label, value, detail }) => (
          <div className="panel p-6" key={label}>
            <div className="text-[#749280]"><Icon size={22}/></div>
            <div className="text-sm text-[#697b70] mt-6">{label}</div>
            <div className="font-serif text-4xl mt-2">{value}</div>
            <div className="text-xs text-[#97a198] mt-2">{detail}</div>
          </div>
        ))}
      </div>
      {summaryError && <p className="mt-3 text-sm text-red-700" role="alert">
        Dashboard counts unavailable: {summaryError}. Your event list is still accessible.
      </p>}
      <div className="mt-12 flex justify-between items-center"><h2 className="font-serif text-3xl">Your events</h2></div>
      <EventsOverview/>
    </div>
  )}</OrganiserShell>;
}
