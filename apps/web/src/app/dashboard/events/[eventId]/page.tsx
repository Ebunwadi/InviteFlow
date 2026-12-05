'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, CalendarDays, Edit3, Trash2 } from 'lucide-react';
import { OrganiserShell } from '@/components/organiser-shell';
import { EventForm } from '@/components/event-form';
import { SessionForm } from '@/components/session-form';
import { api } from '@/lib/api';
import { eventDate, eventTypeLabel } from '@/lib/events';
import type { EventDetail, EventSession, EventWrite, SessionWrite } from '@/lib/events';
import type { TeamAccess, TeamRole } from '@/lib/team';

function EventWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [myRole, setMyRole] = useState<TeamRole | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingSession, setEditingSession] = useState<EventSession | null>(null);
  const [showNewSession, setShowNewSession] = useState(false);
  const [editingEvent, setEditingEvent] = useState(false);

  const reload = useCallback(async () => {
    const next = await api<EventDetail>(`/events/${eventId}`);
    setEvent(next);
  }, [eventId]);

  useEffect(() => {
    let active = true;
    // Check access before loading the full organiser event. Supervisors can
    // only open their limited roster, never the management surface.
    void api<TeamAccess>(`/events/${eventId}/team/my-role`)
      .then(async access => {
        if (!active) return;
        setMyRole(access.role);
        if (access.role === 'SUPERVISOR') {
          router.replace(`/dashboard/events/${eventId}/roster`);
          return;
        }
        const next = await api<EventDetail>(`/events/${eventId}`);
        if (active) setEvent(next);
      })
      .catch((e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : 'Unable to load event');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId, router]);

  async function perform(action: () => Promise<void>, success: string) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); await reload(); setNotice(success); }
    catch (e: unknown) { setError(e instanceof Error ? e.message : 'Something went wrong'); }
    finally { setBusy(false); }
  }
  async function updateEvent(data: EventWrite) {
    await perform(async () => { await api(`/events/${eventId}`, {method:'PATCH', body:JSON.stringify(data)}); setEditingEvent(false); }, 'Event details saved. Republish the invitation if guests should see the update.');
  }
  async function saveSession(data: SessionWrite) {
    await perform(async () => {
      const path = editingSession ? `/events/${eventId}/sessions/${editingSession.id}` : `/events/${eventId}/sessions`;
      await api(path, {method:editingSession ? 'PATCH' : 'POST', body:JSON.stringify(data)});
      setEditingSession(null);setShowNewSession(false);
    }, 'Session saved. If an invitation was already published, republish it to reflect this change.');
  }
  async function removeSession(sessionId: string) {
    if (!window.confirm('Remove this session?')) return;
    await perform(async () => { await api(`/events/${eventId}/sessions/${sessionId}`, {method:'DELETE'}); }, 'Session removed');
  }
  async function publish() {
    if (!window.confirm('Publish this event? You can still edit it afterwards; changes will be tracked.')) return;
    await perform(async () => { await api(`/events/${eventId}/publish`, {method:'POST'}); }, 'Event published');
  }
  async function archive() {
    if (!window.confirm('Archive this event?')) return;
    await perform(async () => { await api(`/events/${eventId}/archive`, {method:'POST'}); }, 'Event archived');
  }
  async function restore() {
    if (!window.confirm('Restore this event to Published status? Its details and invitation history will be kept.')) return;
    await perform(async () => {
      await api(`/events/${eventId}/restore`, { method: 'POST' });
    }, 'Event restored. Review its details and republish the invitation if needed.');
  }

  async function removeEvent() {
    if (!window.confirm('Permanently delete this draft event and all its sessions?')) return;
    setBusy(true);setError('');
    try { await api(`/events/${eventId}`, {method:'DELETE'}); router.push('/dashboard'); }
    catch (e: unknown) { setError(e instanceof Error ? e.message : 'Delete failed'); setBusy(false); }
  }

  if (loading) return <p role="status" className="mt-10">Loading event…</p>;
  if (!event) return <p role={error ? 'alert' : 'status'} className="mt-10 text-red-700">
    {error || 'Opening your permitted event view…'}
  </p>;
  const isDraft = event.status === 'DRAFT';
  const isEditable = event.status === 'DRAFT' || event.status === 'PUBLISHED';
  return <div className="py-10 pb-24">
    <Link href="/dashboard" className="inline-flex gap-2 items-center text-sm text-[#637a6b] hover:underline"><ArrowLeft size={16}/> Back to dashboard</Link>
    <div className="flex flex-wrap items-start justify-between gap-4 mt-9">
      <div><div className="eyebrow">{eventTypeLabel(event)} · {event.status}</div><h1 className="font-serif text-4xl sm:text-5xl mt-3">{event.title}</h1><p className="text-[#708176] mt-3">{event.description || 'No description yet'} · {event.timezone}
        {myRole && myRole !== 'OWNER' && <> · Co-organiser access</>}
      </p></div>
      <div className="flex flex-wrap gap-2">
        {isEditable && <button className="btn-secondary" type="button" onClick={()=>setEditingEvent(v=>!v)}><Edit3 size={15}/> {editingEvent ? 'Close editor' : 'Edit details'}</button>}
        <Link href={`/dashboard/events/${eventId}/design`} className="btn-secondary">Design invitation</Link>
        <Link href={`/dashboard/events/${eventId}/guests`} className="btn-secondary">Manage guests</Link>
        <Link href={`/dashboard/events/${eventId}/planning`} className="btn-secondary">Seating &amp; RSVP questions</Link>
        <Link href={`/dashboard/events/${eventId}/team`} className="btn-secondary">Event team</Link>
        <Link href={`/dashboard/events/${eventId}/roster`} className="btn-secondary">Guest roster</Link>
        <Link href={`/dashboard/events/${eventId}/check-in`} className="btn-secondary">Gate check-in</Link>
        <Link href={`/dashboard/events/${eventId}/operations`} className="btn-secondary">Operations &amp; reports</Link>
        <Link href={`/dashboard/events/${eventId}/analytics`} className="btn-secondary">Analytics &amp; exports</Link>
        <Link href={`/dashboard/events/${eventId}/notifications`} className="btn-secondary">Guest notifications</Link>
        <Link href={`/dashboard/events/${eventId}/email-templates`} className="btn-secondary">
          Email templates
        </Link>
        <Link href={`/dashboard/events/${eventId}/email`} className="btn-secondary">
          Email delivery
        </Link>
        {isDraft && <button className="btn-primary" type="button" disabled={busy || !event.sessions.length} onClick={()=>void publish()}>Publish event</button>}
        {event.status === 'PUBLISHED' && <button className="btn-secondary" type="button" disabled={busy} onClick={()=>void archive()}>Archive</button>}
        {event.status === 'ARCHIVED' && <button className="btn-primary" type="button" disabled={busy} onClick={()=>void restore()}>Restore event</button>}
      </div>
    </div>
    {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-4 text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-5 rounded-lg bg-green-50 p-4 text-green-900">{notice}</p>}
    {editingEvent && isEditable && <div className="mt-7"><EventForm key={event.id} initial={event} saving={busy} onSave={updateEvent}/></div>}
    {event.status === 'PUBLISHED' && <div className="panel p-5 mt-6 text-sm text-[#667b6d]">Published event details can be edited. Every change is recorded; republish the invitation design to update the latest invitation version. Use Guest notifications to schedule reminders and event updates for guests who opted in.</div>}
    {event.status === 'ARCHIVED' && <div className="panel p-5 mt-6 text-sm text-[#667b6d]">This event is archived and read-only. You can restore it to Published to make changes. Invitation versions and event history are preserved.</div>}
    <section className="mt-12">
      <div className="flex items-center justify-between gap-4 flex-wrap"><h2 className="font-serif text-3xl">Ceremonies and sessions</h2>{isEditable && !showNewSession && !editingSession && <button className="btn-secondary" onClick={()=>setShowNewSession(true)} type="button">+ Add session</button>}</div>
      <p className="text-[#758579] mt-2 mb-6">Manage distinct parts of the event, such as a ceremony and a reception. Times below use the event timezone. Published changes are recorded as revisions.</p>
      {(showNewSession || editingSession) && isEditable && <div className="mb-5"><SessionForm key={editingSession?.id ?? 'new'} initial={editingSession ?? undefined} timezone={event.timezone} saving={busy} onSave={saveSession} onCancel={()=>{setEditingSession(null);setShowNewSession(false);}}/></div>}
      {!event.sessions.length && <div className="panel p-8 text-[#758579]">No sessions yet. Add at least one before publishing.</div>}
      <div className="grid gap-4">{event.sessions.map(s => <article className="panel p-6" key={s.id}>
        <div className="flex justify-between gap-3 flex-wrap"><div className="flex items-center gap-3"><CalendarDays size={21} className="text-[#648777]"/><h3 className="font-serif text-2xl">{s.title}</h3></div>
          {isEditable && <div className="flex gap-2"><button type="button" className="btn-secondary !py-2 !px-3" disabled={busy} onClick={()=>{setEditingSession(s);setShowNewSession(false);}}>Edit</button><button type="button" className="btn-secondary !py-2 !px-3" disabled={busy} aria-label={`Delete ${s.title}`} onClick={()=>void removeSession(s.id)}><Trash2 size={16}/></button></div>}
        </div>
        <p className="text-[#667b6e] mt-3">{eventDate(s.startsAt,event.timezone)}{s.endsAt ? ` – ${eventDate(s.endsAt,event.timezone)}` : ''}</p>
        {(s.venueName || s.venueAddress) && <p className="text-sm text-[#7b877e] mt-2">{[s.venueName,s.venueAddress].filter(Boolean).join(' · ')}</p>}
        {s.capacity && <p className="text-xs text-[#89978a] mt-2">Capacity: {s.capacity}</p>}
      </article>)}</div>
    </section>
    {isDraft && <div className="mt-12 border-t border-[#dce5da] pt-6"><button className="text-red-700 text-sm flex gap-2 items-center hover:underline" type="button" disabled={busy} onClick={()=>void removeEvent()}><Trash2 size={16}/> Delete draft event</button></div>}
  </div>;
}

export default function EventDetailPage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <OrganiserShell>{() => <div className="shell"><EventWorkspace eventId={eventId}/></div>}</OrganiserShell>;
}
