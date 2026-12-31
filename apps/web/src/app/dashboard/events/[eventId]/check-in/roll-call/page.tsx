'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Printer, ShieldCheck } from 'lucide-react';
import { OrganiserShell } from '@/components/organiser-shell';
import { api } from '@/lib/api';
import { displayDateTime } from '@/lib/date-format';

type Session = {
  id: string;
  title: string;
  startsAt: string;
};
type SessionList = {
  eventName: string;
  sessions: Session[];
};
type RollCall = {
  eventName: string;
  sessionTitle: string;
  sessionStartsAt: string;
  generatedAt: string;
  eventStatus: string;
  guests: Array<{
    attendeeId: string;
    name: string;
    party: string;
    tableName: string | null;
    plusOne: boolean;
    alreadyCheckedAt: string | null;
  }>;
};

/**
 * Paper-only offline contingency. No invitation tokens or pass credentials are
 * downloaded to a device. A tick is NOT a digital admission. On recovery,
 * gate staff must use the regular QR/special-code lookup and live admission.
 */
function EmergencyRollCall({ eventId }: { eventId: string }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [sheet, setSheet] = useState<RollCall | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  // In-memory only; paper ticks do NOT create a server check-in.
  const [marked, setMarked] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    api<SessionList>('/events/' + eventId + '/check-in/sessions')
      .then(data => {
        if (!active) return;
        setSessions(data.sessions);
        setSessionId(data.sessions[0]?.id ?? '');
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load sessions');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId]);

  async function load() {
    if (!sessionId) return;
    setBusy(true); setError('');
    try {
      const roster = await api<RollCall>(
        '/events/' + eventId + '/check-in/roll-call/' + sessionId,
      );
      setSheet(roster);
      setMarked({});
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to load emergency sheet');
    } finally { setBusy(false); }
  }

  if (loading) return <p className="shell py-20" role="status">Loading session list…</p>;
  return <main className="shell py-10 pb-24 space-y-8">
    <div className="print:hidden">
      <Link className="inline-flex items-center gap-2 text-sm text-[#56755f]"
        href={'/dashboard/events/' + eventId + '/check-in'}>
        <ArrowLeft size={16}/> Back to gate check-in
      </Link>
    </div>
    <header>
      <p className="eyebrow print:hidden">Event-day contingency</p>
      <h1 className="font-serif text-4xl mt-2">Emergency paper roll call</h1>
      <p className="text-sm text-[#718276] mt-3 print:hidden">
        Prepare and print a contact-free list while you have internet.
        Tick names on screen before printing, or tick the printed boxes by hand.
        These marks are temporary and do not update digital check-ins.
      </p>
    </header>
    <section className="panel p-5 space-y-3 print:hidden">
      <label className="label block">Choose an event session
        <select className="input mt-2" value={sessionId}
          onChange={e => { setSessionId(e.target.value); setSheet(null); setMarked({}); }}>
          {sessions.map(s => <option value={s.id} key={s.id}>{s.title}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" onClick={() => void load()}
          disabled={busy || !sessionId}>{busy ? 'Loading…' : 'Prepare roll call'}</button>
        <button type="button" className="btn-secondary" disabled={!sheet}
          onClick={() => window.print()}><Printer size={16}/> Print sheet</button>
      </div>
      <p className="text-xs text-amber-800">
        Printouts contain guest names and must be kept secure and destroyed
        after reconciliation. No copies are saved in browser storage.
      </p>
      <Link href={'/dashboard/events/' + eventId + '/check-in'}
        className="text-sm underline text-[#315c4a]">
        Return to authenticated pass scanning when connectivity returns
      </Link>
    </section>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {sheet && <section className="space-y-4">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl">{sheet.eventName} · {sheet.sessionTitle}</h2>
          <p className="text-sm text-[#708176] mt-1">
            Session: {displayDateTime(sheet.sessionStartsAt)}
          </p>
          <p className="text-xs text-[#708176]">
            Generated {displayDateTime(sheet.generatedAt)}
          </p>
        </div>
        <p className="text-sm font-semibold">{sheet.guests.length} confirmed attendees</p>
      </div>
      <div className="rounded-lg border p-4 text-sm">
        <ShieldCheck size={18} className="inline mr-2"/>
        <strong>Offline ticks are provisional.</strong> Do not accept a paper
        tick as evidence of a valid QR pass, and do not mark a guest digitally
        present until the normal secure pass verification succeeds online.
      </div>
      <p className="text-sm text-[#718276] print:hidden">
        {Object.values(marked).filter(Boolean).length} provisional paper marks on this sheet.
        Marks reset if you reload or refresh the roster.
      </p>
      <div className="overflow-x-auto print:overflow-visible">
      <table className="w-full border-collapse text-sm text-left [overflow-wrap:anywhere] min-w-[36rem] print:min-w-0">
        <thead><tr className="border-b-2">
          <th className="p-2 w-12">Tick</th>
          <th className="p-2">Guest</th>
          <th className="p-2">Party</th>
          <th className="p-2">Table</th>
          <th className="p-2">Checked in when printed</th>
        </tr></thead>
        <tbody>{sheet.guests.map(guest => <tr key={guest.attendeeId} className="border-b break-inside-avoid">
          <td className="p-2"><input type="checkbox"
            className="h-5 w-5 accent-[#315c4a]"
            aria-label={'Provisional roll call mark for ' + guest.name}
            checked={!!marked[guest.attendeeId]}
            onChange={e => setMarked(current => ({
              ...current, [guest.attendeeId]: e.target.checked,
            }))}/></td>
          <td className="p-2">{guest.name}{guest.plusOne ? ' (plus-one)' : ''}</td>
          <td className="p-2">{guest.party}</td>
          <td className="p-2">{guest.tableName ?? 'Unassigned'}</td>
          <td className="p-2">{guest.alreadyCheckedAt ?
            displayDateTime(guest.alreadyCheckedAt) : '—'}</td>
        </tr>)}</tbody>
      </table>
      </div>
      {sheet.guests.length === 0 && <p className="text-sm">
        No confirmed attendees for this session.
      </p>}
      <p className="text-xs leading-6 text-[#718276]">
        On reconnect, verify each provisional attendee using their QR or
        special code in gate check-in. Do not assume anyone is admitted
        merely because their name appears on this list.
      </p>
    </section>}
  </main>;
}

export default function RollCallPage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <OrganiserShell>{() => <EmergencyRollCall eventId={eventId}/>}</OrganiserShell>;
}
