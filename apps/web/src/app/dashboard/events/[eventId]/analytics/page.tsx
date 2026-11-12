'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Download, RefreshCw } from 'lucide-react';
import { OrganiserShell } from '@/components/organiser-shell';
import { RsvpCorrectionForm } from '@/components/rsvp-correction-form';
import { api } from '@/lib/api';
import type { EventDetail } from '@/lib/events';
import type { CorrectionDetail, CorrectRsvpWrite, RsvpAnalytics } from '@/lib/guests';

/** The API buckets RSVP actions by UTC day; format them consistently in the UI. */
function formatActivityDate(date: string) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(date + 'T12:00:00Z'));
}

function AnalyticsWorkspace({ eventId }: { eventId: string }) {
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [data, setData] = useState<RsvpAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [detail, setDetail] = useState<CorrectionDetail | null>(null);
  const correctionAnchor = useRef<HTMLDivElement>(null);
  const [fetchingParty, setFetchingParty] = useState<string | null>(null);
  const [selectedActivityDate, setSelectedActivityDate] = useState<string | null>(null);

  // Wait for the correction panel to render, then bring it into view.
  // Target a non-sticky wrapper rather than scrolling to a dynamic child.
  useEffect(() => {
    if (!detail) return;
    const target = correctionAnchor.current;
    if (!target) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  }, [detail]);

  const refresh = useCallback(async () => {
    const [nextEvent, nextData] = await Promise.all([
      api<EventDetail>(`/events/${eventId}`),
      api<RsvpAnalytics>(`/events/${eventId}/rsvps/analytics`),
    ]);
    setEvent(nextEvent);
    setData(nextData);
  }, [eventId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<EventDetail>(`/events/${eventId}`),
      api<RsvpAnalytics>(`/events/${eventId}/rsvps/analytics`),
    ]).then(([ev, analytics]) => {
      if (active) { setEvent(ev); setData(analytics); }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Could not load analytics.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId]);

  async function reload() {
    setError('');
    try { await refresh(); }
    catch (cause: unknown) { setError(cause instanceof Error ? cause.message : 'Unable to refresh.'); }
  }

  async function exportCsv(kind: 'parties' | 'attendees') {
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch(`/api/v1/events/${eventId}/rsvps/export/${kind}`, {
        credentials: 'include', cache: 'no-store',
      });
      if (!response.ok) {
        const body: { message?: string | string[] } = await response.json().catch(() => ({}));
        throw new Error(Array.isArray(body.message) ? body.message.join('; ')
          : body.message ?? 'Unable to download this report.');
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const element = document.createElement('a');
      element.href = objectUrl;
      element.download = `inviteflow-${eventId.slice(0, 8).replace(/[^a-zA-Z0-9-]/g, '')}-${kind}.csv`;
      document.body.append(element);
      element.click();
      element.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setNotice(`Exported ${kind} CSV. Treat downloaded guest information as confidential.`);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Export failed.');
    } finally { setBusy(false); }
  }

  async function openCorrection(partyId: string) {
    setFetchingParty(partyId); setError(''); setNotice('');
    try {
      const next = await api<CorrectionDetail>(`/events/${eventId}/rsvps/parties/${partyId}`);
      setDetail(next);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not load this party.');
    } finally { setFetchingParty(null); }
  }

  async function saveCorrection(payload: CorrectRsvpWrite) {
    if (!detail) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/events/${eventId}/rsvps/parties/${detail.partyId}/corrections`, {
        method: 'POST', body: JSON.stringify(payload),
      });
      await refresh();
      setDetail(null);
      setNotice('RSVP corrected and recorded in the audit history. The guest will see the updated response when they open their link.');
    } catch (cause: unknown) {
      const message = cause instanceof Error ? cause.message : 'Unable to save correction.';
      setError(message);
      throw cause;
    } finally { setBusy(false); }
  }

  if (loading) return <p role="status" className="shell py-24">Loading analytics…</p>;
  if (!event || !data) return <p role="alert" className="shell py-24 text-red-700">
    {error || 'Analytics unavailable.'} <button className="underline" type="button"
      onClick={() => void reload()}>Try again</button>
  </p>;
  // Keep an explicit integer vertical scale. Do not render non-zero-looking bars
  // for dates with zero actions, and never imply that submissions = unique guests.
  const peakActions = Math.max(0, ...data.activity.map(day => day.submissions + day.corrections));
  const activityStep = Math.max(1, Math.ceil(peakActions / 4));
  const axisMax = activityStep * 4;
  const axisTicks = [4, 3, 2, 1, 0].map(n => n * activityStep);
  const selectedActivity = data.activity.find(day => day.date === selectedActivityDate)
    ?? data.activity.at(-1);
  const totalSubmissions = data.activity.reduce((sum, day) => sum + day.submissions, 0);
  const totalCorrections = data.activity.reduce((sum, day) => sum + day.corrections, 0);
  const responseRate = Math.max(0, Math.min(100, data.responseRate));

  return <div className="shell py-10 pb-24">
    <Link className="text-sm text-[#607966] inline-flex gap-2 items-center hover:underline"
      href={`/dashboard/events/${eventId}`}><ArrowLeft size={16}/> Back to event</Link>
    <header className="flex flex-wrap justify-between items-start gap-5 mt-8">
      <div>
        <p className="eyebrow">Event insights</p>
        <h1 className="font-serif text-4xl mt-3">{event.title}</h1>
        <p className="text-[#718276] mt-3">Plan attendance, review replies and manage corrections.</p>
      </div>
      <button type="button" className="btn-secondary" disabled={busy} onClick={() => void reload()}>
        <RefreshCw size={16}/> Refresh
      </button>
    </header>
    {error && <p role="alert" className="mt-6 text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-6 text-[#31674f]">{notice}</p>}
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-9">
      {[
        ['Response rate', `${data.responseRate}%`, `${data.respondedParties} of ${data.invitedParties} parties`],
        ['Confirmed guests', String(data.confirmedGuests), 'Individual attendees'],
        ['Awaiting reply', String(data.pendingParties), 'Guest parties'],
        ['Corrections', String(data.correctionCount), 'Recorded organiser changes'],
      ].map(([label, value, note]) => <div className="panel p-5" key={label}>
        <p className="text-sm text-[#718276]">{label}</p>
        <p className="font-serif text-4xl mt-3">{value}</p>
        <p className="text-xs text-[#839083] mt-2">{note}</p>
      </div>)}
    </div>

    <section className="panel p-6 mt-8">
      <h2 className="font-serif text-2xl">Replies and seats</h2>
      <div className="mt-5 bg-[#e8eee7] rounded-full h-3 overflow-hidden" role="img"
        aria-label={`${data.responseRate}% of invited parties have responded`}>
        <div className="bg-[#3e735a] h-full" style={{ width: `${responseRate}%` }}/>
      </div>
      <p className="text-sm mt-3 text-[#718276]">
        {data.attendingParties} attending parties · {data.declinedParties} declined ·
        {data.pendingParties} pending
      </p>
      <p className="text-sm mt-2 text-[#718276]">
        Overall capacity: {data.capacity ?? 'Unlimited'}
        {data.remainingEventCapacity !== null
          ? ` · ${data.remainingEventCapacity} places remaining` : ''}
      </p>
    </section>

    <section className="panel p-6 mt-8">
      <h2 className="font-serif text-2xl">Session occupancy</h2>
      {data.sessionOccupancy.length === 0 && <p className="mt-3 text-sm">No sessions configured.</p>}
      <div className="space-y-5 mt-6">
        {data.sessionOccupancy.map(session => <div key={session.id}>
          <div className="flex justify-between gap-3 text-sm">
            <strong>{session.title}</strong>
            <span>{session.confirmed}{session.capacity !== null ? ` / ${session.capacity}` : ''} confirmed</span>
          </div>
          <div className="h-2 mt-2 rounded-full bg-[#e8eee7] overflow-hidden" role="img"
            aria-label={`${session.title}: ${session.confirmed} confirmed out of ${session.capacity ?? 'unlimited'} seats`}>
            <div className="h-full bg-[#66937a]" style={{
              width: `${session.percentage === null ? (session.confirmed ? 100 : 0)
                : Math.min(100, Math.max(0, session.percentage))}%`,
            }}/>
          </div>
          {session.capacity === null && <p className="text-xs text-[#879689] mt-1">
            Unlimited capacity; bar indicates whether confirmations exist.
          </p>}
        </div>)}
      </div>
    </section>

    <section className="panel p-6 mt-8" aria-labelledby="activity-heading">
      <h2 className="font-serif text-2xl" id="activity-heading">
        RSVP activity — last 14 days
      </h2>
      <p className="text-sm mt-2 text-[#728276]">
        Number of RSVP submissions and organiser corrections each day (UTC).
        Submissions include new replies <strong>and updates</strong>; they are not unique guests.
      </p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mt-5 text-sm">
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-3 rounded-sm bg-[#507c62]" aria-hidden="true"/>
          Guest RSVP submissions <strong>{totalSubmissions}</strong>
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-3 rounded-sm bg-[#bd8877]" aria-hidden="true"/>
          Organiser corrections <strong>{totalCorrections}</strong>
        </span>
      </div>

      <p className="text-xs text-[#728276] mt-5 font-semibold">Number of actions</p>
      <div className="overflow-x-auto mt-2 pb-2" aria-label="Scrollable 14-day activity chart">
        <div className="min-w-[730px]">
          <div className="flex">
            <div className="relative h-56 w-12 shrink-0" aria-hidden="true">
              {axisTicks.map((tick, i) => <span key={tick}
                className="absolute right-3 text-xs text-[#697b70]"
                style={{ top: `${i * 25}%`, transform: 'translateY(-50%)' }}>
                {tick}
              </span>)}
            </div>
            <div className="relative h-56 flex-1 border-b border-[#b7c9ba]">
              {axisTicks.map((tick, i) => <div key={tick} aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 border-t border-[#e8eee8]"
                style={{ top: `${i * 25}%` }}/>)}
              <div className="absolute inset-0 grid grid-cols-14 gap-2 px-2">
                {data.activity.map(day => {
                  const total = day.submissions + day.corrections;
                  const selected = selectedActivity?.date === day.date;
                  const description = `${formatActivityDate(day.date)}: ${day.submissions} guest RSVP submissions or updates, ${day.corrections} organiser corrections; ${total} total actions`;
                  return <button key={day.date} type="button"
                    title={description} aria-label={description} aria-pressed={selected}
                    onClick={() => setSelectedActivityDate(day.date)}
                    className={`relative flex h-full min-w-0 flex-col items-center justify-end rounded-t-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#244f42] ${selected ? 'bg-[#eff5ee]' : 'hover:bg-[#f5f8f4]'}`}>
                    {total > 0 ? <div className="relative flex w-8 flex-col justify-end rounded-t-sm"
                      style={{ height: `${(total / axisMax) * 100}%` }}>
                      <span className="absolute -top-6 inset-x-0 text-center text-xs font-bold text-[#244f42]">
                        {total}
                      </span>
                      {day.corrections > 0 && <div className="w-full bg-[#bd8877] rounded-t-sm"
                        style={{ height: `${100 * day.corrections / total}%` }}/>}
                      {day.submissions > 0 && <div className="w-full bg-[#507c62]"
                        style={{ height: `${100 * day.submissions / total}%` }}/>}
                    </div> : <span className="mb-1 text-xs text-[#a5b1a8]">0</span>}
                  </button>;
                })}
              </div>
            </div>
          </div>
          <div className="flex mt-2">
            <div className="w-12 shrink-0"/>
            <div className="grid flex-1 grid-cols-14 gap-2 px-2">
              {data.activity.map(day => <span key={day.date}
                className={`text-center text-[11px] ${selectedActivity?.date === day.date
                  ? 'font-bold text-[#244f42]' : 'text-[#718276]'}`}>
                {day.date.slice(5)}
              </span>)}
            </div>
          </div>
        </div>
      </div>
      <p className="text-xs text-[#728276] mt-1">Date (UTC). Select a bar or date column to see the exact daily breakdown.</p>
      {selectedActivity && <div className="mt-5 rounded-xl border border-[#dce7dc] bg-[#f5f8f4] p-4"
        aria-live="polite">
        <p className="font-semibold text-[#244f42]">{formatActivityDate(selectedActivity.date)}</p>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm mt-2">
          <span><strong>{selectedActivity.submissions}</strong> guest RSVP submissions / updates</span>
          <span><strong>{selectedActivity.corrections}</strong> organiser corrections</span>
          <span><strong>{selectedActivity.submissions + selectedActivity.corrections}</strong> total actions</span>
        </div>
      </div>}
      {peakActions === 0 && <p className="text-sm mt-3 text-[#718276]">
        No RSVP or correction activity was recorded during these 14 days.
      </p>}
      <p className="text-xs mt-4 text-[#899488]">{data.activityNote}</p>
    </section>

    <section className="panel p-6 mt-8">
      <h2 className="font-serif text-2xl">Export reports</h2>
      <p className="text-sm text-[#718276] mt-2">Download private, organiser-only CSV reports.
        Do not upload guest contact details to public services.</p>
      <div className="flex flex-wrap gap-3 mt-5">
        <button className="btn-primary" type="button" disabled={busy}
          onClick={() => void exportCsv('parties')}><Download size={17}/> Export guest parties</button>
        <button className="btn-secondary" type="button" disabled={busy}
          onClick={() => void exportCsv('attendees')}><Download size={17}/> Export confirmed attendees</button>
      </div>
    </section>

    {detail && <div ref={correctionAnchor} tabIndex={-1} className="scroll-mt-8">
      <RsvpCorrectionForm key={detail.partyId + '-' + (detail.response?.revision ?? 0)}
        detail={detail} saving={busy} onSave={saveCorrection} onCancel={() => setDetail(null)}/>
    </div>}

    <section className="panel p-6 mt-8">
      <h2 className="font-serif text-2xl">Guest-party responses</h2>
      <p className="text-sm text-[#718276] mt-2">Corrections are restricted to the event organiser,
        require a reason and always create an audit record.</p>
      <div className="overflow-x-auto mt-5">
        <table className="w-full text-sm text-left">
          <thead className="border-b">
            <tr><th className="pb-3 pr-3">Party</th><th className="pb-3 pr-3">Response</th>
              <th className="pb-3 pr-3">Confirmed</th><th className="pb-3">Action</th></tr>
          </thead>
          <tbody>
            {data.parties.map(party => <tr key={party.id} className="border-b last:border-0">
              <td className="py-3 pr-3 font-semibold">{party.label}</td>
              <td className="py-3 pr-3">{party.status}</td>
              <td className="py-3 pr-3">{party.confirmedGuests}</td>
              <td className="py-3">
                {event.status === 'PUBLISHED' && <button className="text-[#31674f] underline"
                  type="button" disabled={busy || fetchingParty === party.id}
                  onClick={() => void openCorrection(party.id)}>
                  {fetchingParty === party.id ? 'Loading…' : 'Correct RSVP'}
                </button>}
              </td>
            </tr>)}
          </tbody>
        </table>
        {!data.parties.length && <p className="text-sm text-[#718276] py-4">No guest parties yet.</p>}
      </div>
    </section>
  </div>;
}

export default function EventAnalyticsPage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <OrganiserShell>{() => <AnalyticsWorkspace eventId={eventId}/>}</OrganiserShell>;
}
