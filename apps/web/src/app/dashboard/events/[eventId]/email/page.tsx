'use client';

import { displayDateTime } from '@/lib/date-format';


import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, ChevronDown, Mail, RefreshCw, Send, ShieldAlert } from 'lucide-react';
import { OrganiserShell } from '@/components/organiser-shell';
import { api } from '@/lib/api';
import type { GuestParty } from '@/lib/guests';
import type { EventDetail } from '@/lib/events';
import {
  type EmailDelivery, type EmailDeliverySettings, type EventEmailHistory,
  eventEmailCategoryLabels, receiptStateLabels, emailStatusDescriptions,
} from '@/lib/email-delivery';

function DeliveryWorkspace({ eventId }: { eventId: string }) {
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [parties, setParties] = useState<GuestParty[]>([]);
  const [deliveries, setDeliveries] = useState<EmailDelivery[]>([]);
  const [history, setHistory] = useState<EventEmailHistory[]>([]);
  const [openMenuPartyId, setOpenMenuPartyId] = useState<string | null>(null);
  const [partyPage, setPartyPage] = useState(1);
  const [settings, setSettings] = useState<EmailDeliverySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // Reuse a request ID if a network response is lost, preventing duplicate jobs.
  const pending = useRef<Record<string, string>>({});

  // Lightweight status updates: unlike a manual page refresh, this only
  // queries delivery jobs and does not reload the event or guest roster.
  const refreshStatuses = useCallback(async () => {
    const [jobs, all] = await Promise.all([
      api<EmailDelivery[]>(`/events/${eventId}/email-deliveries`),
      api<EventEmailHistory[]>(`/events/${eventId}/email-deliveries/history`),
    ]);
    setDeliveries(jobs); setHistory(all);
  }, [eventId]);

  const refresh = useCallback(async () => {
    const [nextEvent, nextParties, nextJobs, nextSettings, nextHistory] = await Promise.all([
      api<EventDetail>(`/events/${eventId}`),
      api<GuestParty[]>(`/events/${eventId}/guest-parties`),
      api<EmailDelivery[]>(`/events/${eventId}/email-deliveries`),
      api<EmailDeliverySettings>(`/events/${eventId}/email-deliveries/settings`),
      api<EventEmailHistory[]>(`/events/${eventId}/email-deliveries/history`),
    ]);
    setEvent(nextEvent); setParties(nextParties);
    setDeliveries(nextJobs); setSettings(nextSettings); setHistory(nextHistory);
  }, [eventId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<EventDetail>(`/events/${eventId}`),
      api<GuestParty[]>(`/events/${eventId}/guest-parties`),
      api<EmailDelivery[]>(`/events/${eventId}/email-deliveries`),
      api<EmailDeliverySettings>(`/events/${eventId}/email-deliveries/settings`),
      api<EventEmailHistory[]>(`/events/${eventId}/email-deliveries/history`),
    ]).then(([ev, list, jobs, opts, all]) => {
      if (active) { setEvent(ev); setParties(list); setDeliveries(jobs); setSettings(opts); setHistory(all); }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Unable to load email deliveries.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId]);

  // The worker changes QUEUED → PROCESSING → ACCEPTED/PREVIEWED/FAILED.
  // Poll quickly while any job is pending, and occasionally otherwise to
  // reflect sends initiated in another tab. Stop polling when unmounted.
  // The browser manages the timer: no interval leaks, overlapping calls,
  // or extra requests when the tab is hidden.
  const hasPendingDelivery = history.some(job =>
    job.status === 'QUEUED' || job.status === 'PROCESSING');
  useEffect(() => {
    if (loading) return;
    let cancelled = false;
    let inFlight = false;
    const intervalMs = hasPendingDelivery ? 2_000 : 15_000;
    const poll = async () => {
      if (cancelled || inFlight || document.visibilityState === 'hidden') return;
      inFlight = true;
      try {
        const [jobs, all] = await Promise.all([
          api<EmailDelivery[]>(`/events/${eventId}/email-deliveries`),
          api<EventEmailHistory[]>(`/events/${eventId}/email-deliveries/history`),
        ]);
        if (!cancelled) { setDeliveries(jobs); setHistory(all); }
      } catch {
        // Quietly retain the last known status on transient network errors.
        // The explicit Refresh button remains available as a fallback.
      } finally {
        inFlight = false;
      }
    };
    const interval = window.setInterval(() => { void poll(); }, intervalMs);
    // When returning to the tab, catch up immediately.
    const onVisible = () => { if (document.visibilityState === 'visible') void poll(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [eventId, hasPendingDelivery, loading]);

  async function queueEmail(party: GuestParty) {
    if (!window.confirm(settings?.mode === 'preview'
      ? `Queue a PREVIEW for ${party.contactEmail}? No email will be sent.`
      : `Send an actual private invitation email to ${party.contactEmail}?`)) return;
    setBusyId(party.id); setError(''); setNotice('');
    try {
      const id = pending.current[party.id] ?? crypto.randomUUID();
      pending.current[party.id] = id;
      const queued = await api<EmailDelivery>(
        `/events/${eventId}/email-deliveries/parties/${party.id}`, {
          method: 'POST', body: JSON.stringify({ requestId: id }),
        },
      );
      delete pending.current[party.id];
      // Show QUEUED immediately rather than waiting for a full reload.
      setDeliveries(old => [queued, ...old.filter(job => job.id !== queued.id)]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
      // Worker results are refreshed automatically while this job is pending.
      setOpenMenuPartyId(null);
      await refreshStatuses();
      setNotice(settings?.mode === 'preview'
        ? 'Added to preview queue. No real email will be sent.'
        : 'Invitation queued for email delivery.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not queue invitation.');
    } finally { setBusyId(null); }
  }

  async function changeDelivery(job: EmailDelivery, action: 'retry' | 'cancel') {
    if (action === 'retry' && !window.confirm(`Retry sending to ${job.recipient}?`)) return;
    setBusyId(job.id); setError(''); setNotice('');
    try {
      await api(`/events/${eventId}/email-deliveries/${job.id}/${action}`, { method: 'POST' });
      await refreshStatuses();
      setNotice(action === 'retry' ? 'Definitively failed email queued again.' : 'Queued email cancelled.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to update email delivery.');
    } finally { setBusyId(null); }
  }

  const partyPageCount = Math.max(1, Math.ceil(parties.length / 25));
  const visiblePartyPage = Math.min(partyPage, partyPageCount);
  const visibleParties = parties.slice((visiblePartyPage - 1) * 25, visiblePartyPage * 25);

  if (loading) return <p className="shell py-24" role="status">Loading email delivery…</p>;
  if (!event || !settings) return <div className="shell py-24 text-red-700" role="alert">
    {error || 'Email delivery unavailable.'}
  </div>;

  return <div className="shell py-10 pb-24">
    <Link href={`/dashboard/events/${eventId}/guests`}
      className="text-sm text-[#607966] inline-flex gap-2 items-center hover:underline">
      <ArrowLeft size={16}/> Back to guests
    </Link>
    <header className="flex flex-wrap justify-between items-start gap-4 mt-8">
      <div>
        <p className="eyebrow">Event communications</p>
        <h1 className="font-serif text-4xl mt-3">Email delivery centre</h1>
        <p className="mt-3 text-[#718276]">{event.title} · Invitations, guest opt-in messages, reminders, updates, entry passes and team emails.</p>
      </div>
      <button type="button" className="btn-secondary" disabled={!!busyId}
        onClick={() => void refresh()}><RefreshCw size={17}/> Refresh statuses</button>
    </header>

    <div className="panel p-5 mt-8 space-y-2">
      <p className="flex items-center gap-2 font-semibold text-[#244f42]">
        <Mail size={18}/> {settings.mode === 'preview' ? 'Preview mode — nothing is emailed'
          : settings.mode === 'gmail' ? 'Real email mode — Gmail SMTP (testing only)'
          : 'Real email mode — Resend provider'}
      </p>
      {!settings.workerEnabled && <p className="text-sm text-amber-800 flex items-start gap-2">
        <ShieldAlert size={16}/> Email worker is disabled. Queued invitations will remain pending until the worker is enabled.
      </p>}
      <p className="text-sm">
        <Link className="font-semibold underline text-[#315c4a]"
          href={`/dashboard/events/${eventId}/email-templates`}>
          Design your invitation email in the Email Template Studio
        </Link>
      </p>
      <p className="text-sm text-[#718276]">
        Personal invitations are sent on request; subscription messages, scheduled entry passes
        and approved campaigns can be queued automatically. An <strong>Accepted</strong> message
        was only accepted for processing by the provider. With a configured, signed Resend
        webhook, <strong>Delivered</strong> confirms acceptance by the recipient mail server —
        not that the guest opened or read it. Gmail SMTP has no verified-delivery callback here.
      </p>
    </div>

    {error && <p role="alert" className="mt-5 text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-5 text-[#31674f]">{notice}</p>}

    <section className="mt-10">
      <h2 className="font-serif text-2xl">Choose what to send ({parties.length} guest parties)</h2>
      <p className="text-sm text-[#718276] mt-2">A personal invitation is sent to one party. Reminders and event updates are separate campaigns sent only to eligible guests who opted in.</p>
      <p className="text-xs text-[#718276] mt-2">Showing {parties.length ? (visiblePartyPage - 1) * 25 + 1 : 0}–{Math.min(visiblePartyPage * 25, parties.length)} of {parties.length} guest parties.</p>
      {partyPageCount > 1 && <nav aria-label="Email recipient pages" className="flex items-center gap-3 mt-4">
        <button className="btn-secondary" type="button" disabled={visiblePartyPage === 1}
          onClick={() => setPartyPage(visiblePartyPage - 1)}>Previous</button>
        <span className="text-sm">Page {visiblePartyPage} of {partyPageCount}</span>
        <button className="btn-secondary" type="button" disabled={visiblePartyPage === partyPageCount}
          onClick={() => setPartyPage(visiblePartyPage + 1)}>Next</button>
      </nav>}
      <div className="space-y-4 mt-5">
        {visibleParties.map(party => {
          const recent = deliveries.find(job => job.partyId === party.id);
          const active = recent?.status === 'QUEUED' || recent?.status === 'PROCESSING' ||
            deliveries.some(job => job.partyId === party.id && job.status === 'REVIEW');
          return <article key={party.id} className="panel p-5 flex flex-wrap justify-between items-center gap-4">
            <div className="min-w-0">
              <h3 className="font-serif text-xl">{party.label}</h3>
              <p className="text-sm text-[#708176] mt-1">{party.contactEmail || 'No contact email'}</p>
              {recent && <p className="text-sm mt-2">
                <strong>{emailStatusDescriptions[recent.status]}</strong>
                <span className="text-xs text-[#829084] ml-2">
                  {displayDateTime(recent.createdAt)}
                </span>
              </p>}
              {recent?.errorCode && <p className="text-xs text-amber-800 mt-1">
                Error: {recent.errorCode}
              </p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <button type="button" className="btn-primary"
                  disabled={!!busyId || event.status !== 'PUBLISHED'}
                  aria-expanded={openMenuPartyId === party.id}
                  aria-label={'Choose email type for ' + party.label}
                  onClick={() => setOpenMenuPartyId(current =>
                    current === party.id ? null : party.id)}>
                  <Send size={16}/> {busyId === party.id ? 'Queuing…' : 'Choose email'}
                  <ChevronDown size={16}/>
                </button>
                {openMenuPartyId === party.id && <div className="absolute z-20 right-0 top-full mt-2 w-72 bg-white border shadow-lg rounded-xl p-2 space-y-1">
                  <button type="button" className="block text-sm text-left w-full p-3 rounded-lg hover:bg-[#eff5ed] disabled:opacity-50"
                    disabled={!!busyId || !!active || !party.contactEmail ||
                      !party.invitation || !!party.invitation.revokedAt}
                    onClick={() => void queueEmail(party)}>
                    <strong>Invitation email</strong>
                    <span className="block text-xs text-[#718276]">
                      Send a private invitation to this party
                    </span>
                  </button>
                  <Link className="block text-sm p-3 rounded-lg hover:bg-[#eff5ed]"
                    href={'/dashboard/events/' + eventId + '/notifications?kind=REMINDER'}>
                    <strong>Reminder email</strong>
                    <span className="block text-xs text-[#718276]">Campaign to subscribed guests</span>
                  </Link>
                  <Link className="block text-sm p-3 rounded-lg hover:bg-[#eff5ed]"
                    href={'/dashboard/events/' + eventId + '/notifications?kind=EVENT_UPDATE'}>
                    <strong>Event update email</strong>
                    <span className="block text-xs text-[#718276]">Campaign to subscribed guests</span>
                  </Link>
                </div>}
              </div>
              {recent?.status === 'QUEUED' && <button type="button" className="btn-secondary"
                disabled={!!busyId} onClick={() => void changeDelivery(recent, 'cancel')}>
                Cancel queued
              </button>}
              {recent?.status === 'FAILED' && <button type="button" className="btn-secondary"
                disabled={!!busyId} onClick={() => void changeDelivery(recent, 'retry')}>
                Retry failed
              </button>}
            </div>
          </article>;
        })}
        {!parties.length && <div className="panel p-8 text-sm text-[#718276]">
          Add guests and publish invitation links before sending emails.
        </div>}
      </div>
    </section>
    <section className="panel p-6 mt-8">
      <h2 className="font-serif text-2xl">All event email activity</h2>
      <p className="text-sm text-[#728276] mt-2">Latest 200 event-related emails, including automatic guest confirmations, welcome messages, scheduled QR passes, reminders, updates and team invitations. Only signed Resend callbacks can verify recipient-mail-server delivery; Gmail does not provide this confirmation in InviteFlow.</p>
      <div className="mt-5 overflow-x-auto">
        <table className="text-left text-sm w-full">
          <thead><tr className="border-b">
            <th className="pb-3 pr-3">Email type</th>
            <th className="pb-3 pr-3">Recipient</th>
            <th className="pb-3 pr-3">Queue status</th>
            <th className="pb-3 pr-3">Delivery confirmation</th>
            <th className="pb-3 pr-3">Attempts</th><th className="pb-3">Requested</th>
          </tr></thead>
          <tbody>{history.map(job => <tr key={job.category + ':' + job.id} className="border-b last:border-0">
            <td className="py-3 pr-3">{eventEmailCategoryLabels[job.category]}</td>
            <td className="py-3 pr-3">{job.recipient}</td>
            <td className="py-3 pr-3">{emailStatusDescriptions[job.status]}</td>
            <td className="py-3 pr-3">
              {job.deliveryState
                ? <><strong>{receiptStateLabels[job.deliveryState]}</strong>
                    {job.deliveryUpdatedAt &&
                      <span className="block text-xs text-[#718276]">{displayDateTime(job.deliveryUpdatedAt)}</span>}
                  </>
                : job.status === 'ACCEPTED'
                  ? 'Not yet verified by recipient mail server'
                  : 'No delivery receipt'}
            </td>
            <td className="py-3 pr-3">{job.attempts}</td>
            <td className="py-3">{displayDateTime(job.createdAt)}</td>
          </tr>)}</tbody>
        </table>
        {!history.length && <p className="py-5 text-[#708176]">No email requests yet.</p>}
      </div>
    </section>
  </div>;
}

export default function EmailDeliveryPage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <OrganiserShell>{() => <DeliveryWorkspace eventId={eventId}/>}</OrganiserShell>;
}
