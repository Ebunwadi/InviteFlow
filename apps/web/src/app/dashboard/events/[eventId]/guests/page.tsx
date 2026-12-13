'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, ArrowUpRight, BarChart3, ClipboardCopy, Mail, MessageCircle, ShieldCheck, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { OrganiserShell } from '@/components/organiser-shell';
import { GuestPartyForm } from '@/components/guest-party-form';
import type { EventDetail } from '@/lib/events';
import type { GuestParty, GuestPartyWrite, InvitationIssueResult, RsvpSummary } from '@/lib/guests';
import { whatsappShareUrl } from '@/lib/guests';

const GUESTS_PER_PAGE = 25;

function GuestWorkspace({ eventId }: { eventId: string }) {
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [parties, setParties] = useState<GuestParty[]>([]);
  const [summary, setSummary] = useState<RsvpSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState('');
  const [linkTokens, setLinkTokens] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<GuestParty | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csv, setCsv] = useState('party,guest,seats,phone,email\n');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rsvpFilter, setRsvpFilter] = useState('ALL');
  const [duplicateOnly, setDuplicateOnly] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // RSVP summary is independently loaded: a failure must never hide the
  // guest list or silently suppress the entire RSVP overview panel.
  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    setSummaryError('');
    try {
      const nextSummary = await api<RsvpSummary>(`/events/${eventId}/rsvps/summary`);
      setSummary(nextSummary);
    } catch (cause: unknown) {
      setSummary(null);
      setSummaryError(cause instanceof Error ? cause.message : 'The RSVP service is unavailable.');
    } finally {
      setSummaryLoading(false);
    }
  }, [eventId]);

  const reload = useCallback(async () => {
    const [nextEvent, nextParties] = await Promise.all([
      api<EventDetail>(`/events/${eventId}`),
      api<GuestParty[]>(`/events/${eventId}/guest-parties`),
    ]);
    setEvent(nextEvent);
    setParties(nextParties);
    await loadSummary();
  }, [eventId, loadSummary]);

  useEffect(() => {
    let active = true;
    // Fetch independently, with no synchronous setState calls from this effect.
    // The RSVP request is allowed to fail without hiding the guest workspace.
    api<RsvpSummary>(`/events/${eventId}/rsvps/summary`)
      .then(next => { if (active) setSummary(next); })
      .catch((cause: unknown) => {
        if (!active) return;
        setSummary(null);
        setSummaryError(cause instanceof Error ? cause.message : 'The RSVP service is unavailable.');
      })
      .finally(() => { if (active) setSummaryLoading(false); });
    Promise.all([
      api<EventDetail>(`/events/${eventId}`),
      api<GuestParty[]>(`/events/${eventId}/guest-parties`),
    ]).then(([nextEvent, nextParties]) => {
      if (active) { setEvent(nextEvent); setParties(nextParties); }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Unable to load guests');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId, loadSummary]);

  async function perform(action: () => Promise<void>, success: string) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); await reload(); setNotice(success); }
    catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Request failed');
      throw cause;
    } finally { setBusy(false); }
  }

  async function saveParty(data: GuestPartyWrite) {
    // PATCH only modified fields. An already-responded guest can update
    // their contact email without accidentally replacing confirmed guests.
    const patch: Partial<GuestPartyWrite> = {};
    if (editing) {
      if (data.label.trim() !== editing.label) patch.label = data.label.trim();
      const oldNames = editing.guests.map(g => g.fullName);
      if (data.guestNames.length !== oldNames.length ||
          data.guestNames.some((name, i) => name.trim() !== oldNames[i])) {
        patch.guestNames = data.guestNames;
      }
      if (data.allowedSeats !== editing.allowedSeats) patch.allowedSeats = data.allowedSeats;
      const oldPhone = editing.contactPhone ?? null;
      if ((data.contactPhone?.trim() || null) !== oldPhone) patch.contactPhone = data.contactPhone;
      const oldEmail = editing.contactEmail ?? null;
      if ((data.contactEmail?.trim().toLowerCase() || null) !== oldEmail) {
        patch.contactEmail = data.contactEmail;
      }
      const oldSessions = new Set(editing.eligibility.map(s => s.sessionId));
      if (data.sessionIds.length !== oldSessions.size ||
          data.sessionIds.some(id => !oldSessions.has(id))) patch.sessionIds = data.sessionIds;
      if (!Object.keys(patch).length) {
        setEditing(null); setFormOpen(false);
        setNotice('No changes to save.');
        return;
      }
    }

    await perform(async () => {
      const route = editing
        ? `/events/${eventId}/guest-parties/${editing.id}`
        : `/events/${eventId}/guest-parties`;
      const saved = await api<GuestParty>(route, {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify(editing ? patch : data),
      });
      // Contact-only edits preserve invitation validity and any copied link.
      // Audience-changing edits revoke the link and must clear its cached token.
      if (editing && saved.invitation?.revokedAt) {
        const oldPartyId = editing.id;
        setLinkTokens(old => { const next = { ...old }; delete next[oldPartyId]; return next; });
      }
      setEditing(null); setFormOpen(false);
    }, editing ? 'Guest party updated.' : 'Guest party created.');
  }

  async function importCsv() {
    try {
      let imported = { importedParties: 0, importedGuests: 0 };
      await perform(async () => {
        imported = await api<{ importedParties: number; importedGuests: number }>(
          `/events/${eventId}/guest-parties/import`, { method: 'POST', body: JSON.stringify({ csv }) },
        );
        setCsvOpen(false);
      }, 'CSV imported successfully.');
      setNotice(`Imported ${imported.importedParties} parties and ${imported.importedGuests} guests.`);
    } catch { /* The request error is displayed by perform(). */ }
  }

  async function issueLink(party: GuestParty) {
    try {
      await perform(async () => {
        const result = await api<InvitationIssueResult>(
          `/events/${eventId}/guest-parties/${party.id}/issue`, { method: 'POST' },
        );
        setLinkTokens(old => ({ ...old, [party.id]: result.token }));
      }, 'Personal link is ready. Copy, email or share it on WhatsApp.');
    } catch { /* The request error is displayed by perform(). */ }
  }

  async function revoke(party: GuestParty) {
    if (!window.confirm('Revoke this invitation link? The previous link will stop working.')) return;
    try {
      await perform(async () => {
        await api(`/events/${eventId}/guest-parties/${party.id}/revoke`, { method: 'POST' });
        setLinkTokens(old => { const next = { ...old }; delete next[party.id]; return next; });
      }, 'Invitation link revoked.');
    } catch { /* Shown above. */ }
  }

  async function remove(party: GuestParty) {
    if (!window.confirm(`Delete ${party.label} and revoke its invitation?`)) return;
    try {
      await perform(async () => {
        await api(`/events/${eventId}/guest-parties/${party.id}`, { method: 'DELETE' });
        setEditing(null); setFormOpen(false);
      }, 'Guest party deleted.');
    } catch { /* Shown above. */ }
  }

  function invitationUrl(partyId: string): string {
    return window.location.origin + '/invite/' + linkTokens[partyId];
  }

  async function copy(partyId: string) {
    try {
      await navigator.clipboard.writeText(invitationUrl(partyId));
      setNotice('Private invitation link copied to your clipboard.');
    } catch {
      setNotice('Clipboard unavailable. Select and copy the link shown below.');
    }
  }

  // Duplicate signals are advisory: shared surnames and household email
  // addresses may be legitimate. Never merge or delete parties automatically.
  const byKey = new Map<string, string[]>();
  for (const party of parties) {
    const keys = new Set<string>();
    if (party.contactEmail) keys.add('email:' + party.contactEmail.trim().toLowerCase());
    if (party.contactPhone) keys.add('phone:' + party.contactPhone.replace(/\D/g, ''));
    for (const guest of party.guests) keys.add('name:' + guest.fullName.trim().toLowerCase());
    for (const key of keys) {
      const list = byKey.get(key) ?? [];
      list.push(party.id); byKey.set(key, list);
    }
  }
  const duplicated = new Set([...byKey.values()]
    .filter(ids => ids.length > 1).flat());
  const filtered = parties.filter(party => {
    const query = search.trim().toLowerCase();
    if (query && ![party.label, party.contactEmail ?? '', party.contactPhone ?? '',
      ...party.guests.map(guest => guest.fullName)]
      .some(value => value.toLowerCase().includes(query))) return false;
    if (duplicateOnly && !duplicated.has(party.id)) return false;
    const status = summary?.parties.find(item => item.id === party.id)?.status ?? 'PENDING';
    return rsvpFilter === 'ALL' || status === rsvpFilter;
  });
  const selected = filtered.filter(p => selectedIds.includes(p.id));
  const pageCount = Math.max(1, Math.ceil(filtered.length / GUESTS_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const visibleParties = filtered.slice((currentPage - 1) * GUESTS_PER_PAGE,
    currentPage * GUESTS_PER_PAGE);

  async function bulkLinks() {
    if (!selected.length || selected.length > 25 || !event ||
        event.status !== 'PUBLISHED') return;
    if (!window.confirm('Create/retrieve private links for ' + selected.length +
      ' selected parties? Links are invitation credentials; handle them privately.')) return;
    setBusy(true); setError(''); setNotice('');
    const tokens: Record<string, string> = {};
    const failures: string[] = [];
    try {
      // Sequential requests avoid sudden load and keep failed parties visible.
      for (const party of selected) {
        try {
          const issued = await api<InvitationIssueResult>(
            '/events/' + eventId + '/guest-parties/' + party.id + '/issue',
            { method: 'POST' },
          );
          tokens[party.id] = issued.token;
        } catch { failures.push(party.label); }
      }
      setLinkTokens(old => ({ ...old, ...tokens }));
      setNotice(Object.keys(tokens).length + ' private links ready. Copy each to share.');
      if (failures.length) setError('Could not issue links for: ' + failures.join(', '));
    } finally { setBusy(false); }
  }

  if (loading) return <p className="shell py-20" role="status">Loading guests…</p>;
  if (!event) return <p className="shell py-20 text-red-700" role="alert">{error || 'Event unavailable'}</p>;
  const archived = event.status === 'ARCHIVED';

  return <div className="shell py-10 pb-24">
    <Link className="inline-flex gap-2 items-center text-sm text-[#607966] hover:underline"
      href={`/dashboard/events/${eventId}`}><ArrowLeft size={16}/> Back to event</Link>
    <header className="flex flex-wrap justify-between items-start gap-5 mt-8">
      <div><p className="eyebrow mb-2">Guest management</p>
        <h1 className="font-serif text-4xl">Guests for {event.title}</h1>
        <p className="text-[#718276] mt-3">Invite families or individuals, control seats and choose eligible sessions.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/dashboard/events/${eventId}/planning`}
          className="btn-secondary inline-flex items-center gap-2">
          Seating &amp; RSVP questions <ArrowUpRight size={16}/>
        </Link>
        <Link href={`/dashboard/events/${eventId}/analytics`}
          className="btn-secondary inline-flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#31674f] focus-visible:ring-offset-2"
          aria-label="Open event analytics, CSV exports and RSVP corrections">
          <BarChart3 size={18} aria-hidden="true"/>
          Analytics &amp; reports
          <ArrowUpRight size={16} aria-hidden="true"/>
        </Link>
        <Link href={`/dashboard/events/${eventId}/email`}
          className="btn-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#31674f] focus-visible:ring-offset-2">
          <Mail size={18}/> Email delivery <ArrowUpRight size={16}/>
        </Link>
        {!archived && <>
          <button className="btn-primary" type="button" onClick={() => {
            setEditing(null); setFormOpen(true); setCsvOpen(false);
          }}><Users size={17}/> Add party</button>
          <button className="btn-secondary" type="button"
            onClick={() => { setCsvOpen(v => !v); setFormOpen(false); }}>
            Import CSV
          </button>
        </>}
      </div>
    </header>
    {error && <p role="alert" className="mt-5 text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-5 text-[#365f4c]">{notice}</p>}
    {archived && <p className="panel p-5 mt-6 text-sm">Restore this event before changing guests or issuing links. Existing links are unavailable while archived.</p>}
    {event.status === 'DRAFT' && <p className="panel p-5 mt-6 text-sm">You can prepare your guest list now. Publish the event and invitation design before issuing links.</p>}
    {formOpen && !archived && <div className="mt-8">
      <GuestPartyForm key={editing?.id ?? 'new'} sessions={event.sessions}
        initial={editing ?? undefined} busy={busy} onSave={saveParty}
        onCancel={() => { setFormOpen(false); setEditing(null); }}/>
    </div>}
    {csvOpen && !archived && <section className="panel p-6 mt-8">
      <h2 className="font-serif text-2xl">Import guests from CSV</h2>
      <p className="text-sm text-[#728274] mt-2">Required columns: <code>party,guest,seats,phone,email</code>. One row per named guest. Repeat the party name for families. All current sessions are selected by default.</p>
      <input className="mt-4 block text-sm" aria-label="Choose CSV file" type="file" accept=".csv,text/csv"
        onChange={async e => {
          const file = e.currentTarget.files?.[0];
          if (!file) return;
          if (file.size > 65536) { setError('CSV exceeds the 64 KiB limit.'); return; }
          setCsv(await file.text());
        }}/>
      <textarea className="input min-h-36 mt-4 font-mono text-xs" aria-label="Guest CSV contents"
        maxLength={65536} value={csv} onChange={e => setCsv(e.target.value)}/>
      <p className="text-xs text-[#728274] mt-2">Example: Okafor Family,Ada Okafor,3,+2348012345678,ada@example.com</p>
      <div className="flex gap-3 mt-4">
        <button className="btn-primary" type="button" disabled={busy} onClick={() => void importCsv()}>Import guests</button>
        <button className="btn-secondary" type="button" onClick={() => setCsvOpen(false)}>Cancel</button>
      </div>
    </section>}

    <section className="panel p-6 mt-9 space-y-5" aria-label="RSVP overview">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h2 className="font-serif text-2xl">RSVP overview</h2>
        <button type="button" className="btn-secondary" disabled={busy || summaryLoading}
          onClick={() => void loadSummary()}>
          {summaryLoading ? 'Loading…' : 'Refresh responses'}
        </button>
      </div>
      {summaryLoading && <p role="status" className="text-sm text-[#718276]">
        Loading RSVP responses…
      </p>}
      {!summaryLoading && summaryError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <strong>Could not load RSVP overview.</strong>
        <p className="mt-2">{summaryError}</p>
        <p className="mt-2">The guest list is still available. Check the API server logs, make sure the
          database is available, then select Refresh responses.</p>
      </div>}
      {summary && <div className="space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
        <div><strong className="block text-2xl">{summary.invitedParties}</strong> Invited parties</div>
        <div><strong className="block text-2xl">{summary.attendingParties}</strong> Attending</div>
        <div><strong className="block text-2xl">{summary.declinedParties}</strong> Declined</div>
        <div><strong className="block text-2xl">{summary.pendingParties}</strong> Awaiting reply</div>
      </div>
      <p className="text-sm text-[#718276]">
        <strong>{summary.confirmedGuests}</strong> confirmed guests
        {summary.capacity !== null ? ` · event capacity ${summary.capacity}` : ' · no event capacity limit'}
      </p>
      <div className="grid sm:grid-cols-2 gap-2">
        {summary.sessions.map(s => <div key={s.id} className="rounded-lg border px-3 py-2 text-sm">
          <strong>{s.title}</strong> · {s.confirmed} confirmed
          {s.capacity !== null ? ` / ${s.capacity} seats` : ''}
        </div>)}
      </div>
      </div>}
    </section>
    <section className="mt-10">
      <h2 className="font-serif text-2xl">Guest parties ({filtered.length} of {parties.length})</h2>
      <p className="text-sm text-[#708176] mt-2">Showing {filtered.length ? (currentPage - 1) * GUESTS_PER_PAGE + 1 : 0}–{Math.min(currentPage * GUESTS_PER_PAGE, filtered.length)} of {filtered.length} matching parties, 25 per page.</p>
      <p className="text-sm text-[#728274] mt-2">
        Search guests, check RSVP responses and review possible duplicates before sending.
      </p>
      <div className="panel p-4 mt-5 space-y-3 print:hidden">
        <div className="grid md:grid-cols-[1fr_180px_auto] gap-3 items-end">
          <label className="label">Search guest, party or contact
            <input className="input mt-2" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
              placeholder="Name, email or number"/>
          </label>
          <label className="label">RSVP status
            <select className="input mt-2" value={rsvpFilter}
              onChange={e => { setRsvpFilter(e.target.value); setPage(1); }}>
              <option value="ALL">All responses</option>
              <option value="ATTENDING">Attending</option>
              <option value="DECLINED">Declined</option>
              <option value="PENDING">Awaiting response</option>
            </select>
          </label>
          <label className="flex gap-2 items-center text-sm pb-3">
            <input type="checkbox" checked={duplicateOnly}
              onChange={e => { setDuplicateOnly(e.target.checked); setPage(1); }}/>
            Possible duplicates ({duplicated.size})
          </label>
        </div>
        <div className="flex flex-wrap gap-3 items-center">
          <label className="flex gap-2 items-center text-sm">
            <input type="checkbox" checked={visibleParties.length > 0 &&
              visibleParties.every(p => selectedIds.includes(p.id))}
              onChange={e => setSelectedIds(old => e.target.checked
                ? [...new Set([...old, ...visibleParties.map(p => p.id)])]
                : old.filter(id => !visibleParties.some(p => p.id === id)))}/>
            Select all on this page
          </label>
          <span className="text-xs text-[#718276]">{selected.length} selected in this view</span>
          {event.status === 'PUBLISHED' && <button className="btn-secondary" type="button"
            disabled={busy || selected.length === 0 || selected.length > 25}
            onClick={() => void bulkLinks()}>
            Generate selected invitation links (max 25)
          </button>}
        </div>
        <p className="text-xs text-[#718276]">
          Possible duplicates are only suggestions based on shared names or contact details.
          Verify before removing anything. Selected links remain private on this screen.
        </p>
      </div>
      {pageCount > 1 && <nav className="flex flex-wrap items-center gap-3 my-5"
        aria-label="Guest list pagination">
        <button type="button" className="btn-secondary"
          disabled={currentPage <= 1}
          onClick={() => setPage(currentPage - 1)}>Previous</button>
        <span className="text-sm text-[#718276]">Page {currentPage} of {pageCount}</span>
        <button type="button" className="btn-secondary"
          disabled={currentPage >= pageCount}
          onClick={() => setPage(currentPage + 1)}>Next</button>
      </nav>}
      {parties.length === 0 && <div className="panel p-8 mt-5 text-[#718276]">No guests yet. Add your first family or individual above.</div>}
      <div className="grid gap-5 mt-5">
        {visibleParties.map(party => {
          const token = linkTokens[party.id];
          const active = !!party.invitation && !party.invitation.revokedAt;
          const rsvp = summary?.parties.find(item => item.id === party.id);
          const link = token ? invitationUrl(party.id) : '';
          const extras = Math.max(0, party.allowedSeats - party.guests.length);
          return <article key={party.id} className="panel p-6 space-y-4">
            <div className="flex flex-wrap justify-between items-start gap-4">
              <div>
                <div className="flex flex-wrap gap-3 items-center">
                  <label className="flex gap-2 items-center text-xs text-[#718276]">
                    <input type="checkbox" checked={selectedIds.includes(party.id)}
                      aria-label={'Select ' + party.label}
                      onChange={e => setSelectedIds(old => e.target.checked
                        ? [...new Set([...old, party.id])]
                        : old.filter(id => id !== party.id))}/>
                    Select
                  </label>
                  <h3 className="font-serif text-2xl">{party.label}</h3>
                  {duplicated.has(party.id) && <span className="text-xs text-amber-800">
                    Possible duplicate — review
                  </span>}
                </div>
                <p className="text-sm text-[#708176] mt-1">{party.guests.map(g => g.fullName).join(', ')}</p>
                {rsvp && <p className="text-sm mt-2 font-semibold text-[#396d52]">
                  RSVP: {rsvp.status === 'PENDING' ? 'Awaiting response'
                    : rsvp.status === 'ATTENDING' ? `Attending · ${rsvp.confirmedGuests} confirmed`
                    : 'Unable to attend'}
                </p>}
                <p className="text-xs text-[#859285] mt-2">
                  {party.allowedSeats} seats · {extras} additional {extras === 1 ? 'seat' : 'seats'} ·
                  {party.eligibility.length} {party.eligibility.length === 1 ? 'session' : 'sessions'}
                </p>
                {(party.contactPhone || party.contactEmail) && <p className="text-sm text-[#728274] mt-2">
                  {[party.contactPhone, party.contactEmail].filter(Boolean).join(' · ')}
                </p>}
                {party.invitation && <p className="text-xs mt-2 flex gap-2 items-center text-[#52745c]">
                  <ShieldCheck size={15}/> {active ? 'Link active' : 'Link revoked'} ·
                  invitation version {party.invitation.publication.version}
                </p>}
              </div>
              {!archived && <div className="flex flex-wrap gap-2">
                <button className="btn-secondary" type="button" disabled={busy} onClick={() => {
                  setEditing(party); setFormOpen(true); setCsvOpen(false);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}>Edit</button>
                <button className="btn-secondary" type="button" disabled={busy}
                  onClick={() => void remove(party)}>Delete</button>
              </div>}
            </div>
            {event.status === 'PUBLISHED' && <div className="border-t pt-4">
              <div className="flex flex-wrap gap-2">
                <button className="btn-primary" type="button" disabled={busy}
                  onClick={() => void issueLink(party)}>
                  {active ? 'Get / update link' : 'Create private link'}
                </button>
                {active && <button className="btn-secondary" disabled={busy} type="button"
                  onClick={() => void revoke(party)}>Revoke link</button>}
                {token && <button className="btn-secondary" type="button" onClick={() => void copy(party.id)}>
                  <ClipboardCopy size={15}/> Copy link
                </button>}
                {token && party.contactEmail && <a className="btn-secondary"
                  href={'mailto:' + party.contactEmail + '?subject=' +
                    encodeURIComponent('Your invitation: ' + event.title) + '&body=' +
                    encodeURIComponent('Hello ' + party.label + ',\n\nYou are invited to ' +
                      event.title + '.\n\nOpen your private invitation here:\n' + link +
                      '\n\nPlease keep this link private.')}>
                  <Mail size={15}/> Email link
                </a>}
                {token && <a className="btn-secondary" rel="noopener noreferrer" target="_blank"
                  href={whatsappShareUrl(party.contactPhone,
                    `Hello ${party.label}! You're invited to ${event.title}. Open your private invitation: ${link}`)}>
                  <MessageCircle size={15}/> WhatsApp
                </a>}
              </div>
              {token && <input className="input mt-3 text-xs" aria-label={`Private link for ${party.label}`}
                readOnly value={link} onFocus={e => e.currentTarget.select()}/>}
              {active && !token && <p className="text-xs text-[#748579] mt-2">Click Get / update link to securely retrieve the link for sharing.</p>}
              <p className="text-xs text-[#829084] mt-2">Manual sharing only. Updating a link to the latest publication invalidates its earlier URL.</p>
            </div>}
          </article>;
        })}
      </div>
    </section>
  </div>;
}

export default function GuestsPage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <OrganiserShell>{() => <GuestWorkspace eventId={eventId}/>}</OrganiserShell>;
}
