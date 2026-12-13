'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, BellRing, MailCheck, Send, XCircle } from 'lucide-react';
import { OrganiserShell } from '@/components/organiser-shell';
import { api } from '@/lib/api';
import { eventDate, toZonedInput, zonedInputToIso } from '@/lib/events';
import type { EventDetail } from '@/lib/events';

type Kind = 'REMINDER' | 'EVENT_UPDATE';
type CampaignStatus = 'SCHEDULED' | 'QUEUED' | 'CANCELLED';
type Campaign = {
  id: string; title: string; kind: Kind; status: CampaignStatus;
  sendAt: string; createdAt: string; queuedAt: string | null;
  session: { id: string; title: string; startsAt: string };
  deliveryCounts: Record<string, number>;
};

function GuestNotifications({ eventId }: { eventId: string }) {
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [kind, setKind] = useState<Kind>('REMINDER');
  const [title, setTitle] = useState('Friendly reminder');
  const [timing, setTiming] = useState<'now' | 'later'>('later');
  const [localTime, setLocalTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const reload = useCallback(async () => {
    setCampaigns(await api<Campaign[]>('/events/' + eventId + '/notifications'));
  }, [eventId]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      api<EventDetail>('/events/' + eventId),
      api<Campaign[]>('/events/' + eventId + '/notifications'),
    ]).then(([nextEvent, rows]) => {
      if (!active) return;
      setEvent(nextEvent); setCampaigns(rows);
      // Email centre can direct organisers to the relevant campaign type.
      // No email is sent until this form is explicitly submitted.
      const requestedKind = new URLSearchParams(window.location.search).get('kind');
      if (requestedKind === 'REMINDER' || requestedKind === 'EVENT_UPDATE') {
        setKind(requestedKind);
        setTitle(requestedKind === 'REMINDER'
          ? 'Friendly reminder' : 'Important event update');
      }
      const first = nextEvent.sessions[0];
      if (first) {
        setSessionId(first.id);
        const suggested = Math.max(
          Date.now() + 10 * 60_000,
          new Date(first.startsAt).getTime() - 24 * 60 * 60_000,
        );
        if (suggested < new Date(first.startsAt).getTime()) {
          setLocalTime(toZonedInput(new Date(suggested).toISOString(), nextEvent.timezone));
        }
      }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Unable to load notifications');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId]);

  // Updates the status without asking an organiser to press Refresh.
  useEffect(() => {
    if (!event) return;
    const pending = campaigns.some(row =>
      row.status === 'SCHEDULED' || row.deliveryCounts.QUEUED || row.deliveryCounts.PROCESSING);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') void reload().catch(() => {});
    }, pending ? 3000 : 15000);
    return () => clearInterval(interval);
  }, [event, campaigns, reload]);

  function chooseSession(id: string) {
    setSessionId(id);
    const selected = event?.sessions.find(s => s.id === id);
    if (!selected || !event) return;
    const suggested = Math.max(
      Date.now() + 10 * 60_000,
      new Date(selected.startsAt).getTime() - 24 * 60 * 60_000,
    );
    setLocalTime(suggested < new Date(selected.startsAt).getTime()
      ? toZonedInput(new Date(suggested).toISOString(), event.timezone) : '');
  }

  function chooseKind(value: Kind) {
    setKind(value);
    setTitle(value === 'REMINDER' ? 'Friendly reminder' : 'Important event update');
  }

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!event) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const sendAt = timing === 'later'
        ? zonedInputToIso(localTime, event.timezone) : undefined;
      await api('/events/' + eventId + '/notifications', {
        method: 'POST',
        body: JSON.stringify({ kind, sessionId, title, ...(sendAt ? { sendAt } : {}) }),
      });
      await reload();
      setNotice(timing === 'now'
        ? 'Message queued for eligible opted-in guests. Watch the delivery status below.'
        : 'Campaign scheduled. The template design has been frozen.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to create campaign');
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string) {
    if (!window.confirm('Cancel this campaign? Messages already accepted by the email provider cannot be recalled.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/events/' + eventId + '/notifications/' + id + '/cancel', { method: 'POST' });
      await reload();
      setNotice('Campaign cancelled. Pending messages will not be sent.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to cancel campaign');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="p-8 text-[#68786d]">Loading event notifications…</div>;
  if (!event) return <div role="alert" className="p-8 text-red-700">{error || 'Event unavailable'}</div>;

  return <div className="max-w-5xl mx-auto py-8 px-4 sm:px-6">
    <Link className="inline-flex gap-2 items-center text-sm text-[#637a6b] hover:underline"
      href={'/dashboard/events/' + eventId}><ArrowLeft size={16}/> Back to event</Link>
    <header className="mt-6 mb-8">
      <div className="flex items-center gap-3"><BellRing size={29} className="text-[#315c4a]"/>
        <h1 className="font-serif text-4xl">Guest notifications</h1></div>
      <p className="text-[#637a6b] mt-3">Schedule personalised reminders and event updates for guests who
        accepted a session and verified the matching email preference. No unverified address is mailed.</p>
    </header>

    {error && <p role="alert" className="p-4 my-4 rounded-lg bg-red-50 text-red-800">{error}</p>}
    {notice && <p role="status" className="p-4 my-4 rounded-lg bg-green-50 text-green-900">{notice}</p>}

    <section className="panel p-6 mb-8">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h2 className="font-serif text-2xl">Create a campaign</h2>
        <Link href={'/dashboard/events/' + eventId + '/email-templates'}
          className="btn-secondary">Edit email templates</Link>
      </div>
      <p className="text-[#68786d] text-sm mt-2 mb-6">The active Reminder or Event Update design
        is saved with each campaign. Edit your template before scheduling if this message should
        contain specific news or instructions.</p>
      <form className="space-y-5" onSubmit={e => void create(e)}>
        <label className="block text-sm font-medium">Email category
          <select className="input mt-2 w-full" value={kind}
            onChange={e => chooseKind(e.target.value as Kind)}>
            <option value="REMINDER">Reminder — reminder opt-in</option>
            <option value="EVENT_UPDATE">Event update — updates opt-in</option>
          </select>
        </label>
        <label className="block text-sm font-medium">Event session
          <select required className="input mt-2 w-full" value={sessionId}
            onChange={e => chooseSession(e.target.value)}>
            {event.sessions.map(session => <option key={session.id} value={session.id}>
              {session.title} — {eventDate(session.startsAt, event.timezone)}
            </option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">Internal campaign name
          <input required maxLength={120} minLength={3}
            className="input mt-2 w-full" value={title} onChange={e => setTitle(e.target.value)}/>
        </label>
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">When should it go out?</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={timing === 'now'} onChange={() => setTiming('now')}/>
            Send on the next worker tick
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={timing === 'later'} onChange={() => setTiming('later')}/>
            Schedule a date and time
          </label>
          {timing === 'later' && <label className="block text-sm">
            Time in {event.timezone}
            <input required type="datetime-local" className="input mt-2 w-full"
              value={localTime} onChange={e => setLocalTime(e.target.value)}/>
          </label>}
        </fieldset>
        <div className="text-sm text-[#68786d]">Messages can only go out before the selected
          session starts. Eligible recipients are determined when the campaign becomes due.
          Every email includes a private invitation link and an unsubscribe option.</div>
        <button type="submit" className="btn-primary inline-flex gap-2 items-center"
          disabled={busy || event.status !== 'PUBLISHED' || !event.sessions.length}>
          <Send size={16}/>{busy ? 'Saving…' : 'Create campaign'}
        </button>
      </form>
    </section>

    <section className="space-y-4">
      <div className="flex items-center gap-3 mb-4">
        <MailCheck size={23} className="text-[#315c4a]"/>
        <h2 className="font-serif text-2xl">Campaign history</h2>
      </div>
      {!campaigns.length && <div className="panel p-7 text-[#68786d]">
        No reminders or updates have been created yet.</div>}
      {campaigns.map(item => {
        const counts = item.deliveryCounts;
        const delivered = (counts.ACCEPTED ?? 0) + (counts.PREVIEWED ?? 0);
        const processing = (counts.QUEUED ?? 0) + (counts.PROCESSING ?? 0);
        const exceptions = (counts.REVIEW ?? 0) + (counts.FAILED ?? 0);
        return <article key={item.id} className="panel p-5">
          <div className="flex justify-between items-start gap-4 flex-wrap">
            <div>
              <p className="text-xs uppercase tracking-wide text-[#648777]">
                {item.kind === 'REMINDER' ? 'Reminder' : 'Event update'} · {item.status}
              </p>
              <h3 className="font-serif text-xl mt-1">{item.title}</h3>
              <p className="text-sm text-[#68786d] mt-1">{item.session.title}
                {' · '}Scheduled: {eventDate(item.sendAt, event.timezone)}</p>
            </div>
            {item.status !== 'CANCELLED' && <button className="btn-secondary inline-flex items-center gap-2"
              type="button" disabled={busy} onClick={() => void cancel(item.id)}>
              <XCircle size={16}/> Cancel
            </button>}
          </div>
          <p className="text-sm text-[#68786d] mt-4">
            {delivered} provider accepted / previewed · {processing} pending ·
            {' '}{exceptions} require attention · {counts.CANCELLED ?? 0} cancelled
          </p>
          {counts.REVIEW ? <p className="mt-2 text-sm text-amber-800">
            Some provider outcomes are uncertain. Review them before attempting any resend.</p> : null}
        </article>;
      })}
    </section>
  </div>;
}

export default function GuestNotificationsPage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <OrganiserShell>{() => <GuestNotifications eventId={eventId}/>}</OrganiserShell>;
}
