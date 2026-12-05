'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Download, Printer, RefreshCw } from 'lucide-react';
import { OrganiserShell } from '@/components/organiser-shell';
import { api } from '@/lib/api';

type Table = { id: string; sessionId: string; name: string; capacity: number; assigned: number };
type Attendee = {
  attendeeId: string; sessionId: string; name: string;
  partyLabel: string; tableId: string | null;
};
type Seating = {
  archived: boolean;
  sessions: Array<{ id: string; title: string }>;
  tables: Table[]; attendees: Attendee[];
};
type Question = {
  id: string; label: string; kind: 'TEXT' | 'CHOICE';
  options: string[]; isRequired: boolean; isActive: boolean;
};

function PlanningWorkspace({ eventId }: { eventId: string }) {
  const [seating, setSeating] = useState<Seating | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [search, setSearch] = useState('');
  const [tableName, setTableName] = useState('');
  const [capacity, setCapacity] = useState('10');
  const [editing, setEditing] = useState<string | null>(null);
  const [questionLabel, setQuestionLabel] = useState('');
  const [questionKind, setQuestionKind] = useState<'TEXT' | 'CHOICE'>('TEXT');
  const [questionOptions, setQuestionOptions] = useState('');
  const [questionRequired, setQuestionRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const base = '/events/' + eventId + '/planning';

  const refresh = useCallback(async () => {
    const [plan, qs] = await Promise.all([
      api<Seating>('/events/' + eventId + '/planning/seating'),
      api<Question[]>('/events/' + eventId + '/planning/questions'),
    ]);
    setSeating(plan); setQuestions(qs);
    setSessionId(old => plan.sessions.some(s => s.id === old) ? old : plan.sessions[0]?.id ?? '');
  }, [eventId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<Seating>('/events/' + eventId + '/planning/seating'),
      api<Question[]>('/events/' + eventId + '/planning/questions'),
    ]).then(([plan, qs]) => {
      if (!active) return;
      setSeating(plan); setQuestions(qs); setSessionId(plan.sessions[0]?.id ?? '');
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Could not load planning');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId]);

  async function perform(task: () => Promise<void>, message: string) {
    setBusy(true); setError(''); setNotice('');
    try { await task(); await refresh(); setNotice(message); }
    catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to save your changes');
    } finally { setBusy(false); }
  }

  function resetTable() { setEditing(null); setTableName(''); setCapacity('10'); }
  async function saveTable() {
    const seats = Number(capacity);
    if (!Number.isInteger(seats) || seats < 1 || seats > 50) {
      setError('Enter between 1 and 50 seats per table.'); return;
    }
    await perform(async () => {
      await api(base + '/tables' + (editing ? '/' + editing : ''), {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: tableName.trim(), capacity: seats,
          ...(editing ? {} : { sessionId }),
        }),
      });
      resetTable();
    }, 'Table saved.');
  }
  async function deleteTable(table: Table) {
    if (!window.confirm('Remove "' + table.name + '"? It must be empty.')) return;
    await perform(async () => {
      await api(base + '/tables/' + table.id, { method: 'DELETE' });
    }, 'Table removed.');
  }
  async function assign(attendee: Attendee, tableId: string) {
    await perform(async () => {
      await api(base + '/assign', {
        method: 'POST',
        body: JSON.stringify({
          attendeeId: attendee.attendeeId,
          sessionId: attendee.sessionId, tableId: tableId || null,
        }),
      });
    }, tableId ? 'Guest seated.' : 'Guest unassigned.');
  }
  async function addQuestion() {
    const options = questionKind === 'CHOICE'
      ? questionOptions.split('\n').map(s => s.trim()).filter(Boolean) : [];
    await perform(async () => {
      await api(base + '/questions', {
        method: 'POST',
        body: JSON.stringify({
          label: questionLabel.trim(), kind: questionKind,
          options, isRequired: questionRequired,
        }),
      });
      setQuestionLabel(''); setQuestionOptions(''); setQuestionRequired(false);
    }, 'RSVP question added.');
  }
  async function toggleQuestion(q: Question) {
    await perform(async () => {
      await api(base + '/questions/' + q.id, {
        method: 'PATCH', body: JSON.stringify({ isActive: !q.isActive }),
      });
    }, q.isActive ? 'Question disabled.' : 'Question enabled.');
  }
  async function download(kind: 'seating' | 'answers') {
    setBusy(true); setError(''); setNotice('');
    try {
      const endpoint = kind === 'seating' ? 'seating/export' : 'answers/export';
      const res = await fetch('/api/v1' + base + '/' + endpoint, {
        credentials: 'include', cache: 'no-store',
      });
      if (!res.ok) throw new Error('Export unavailable. Please sign in and retry.');
      const url = URL.createObjectURL(await res.blob());
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'inviteflow-' + kind + '-' + eventId.slice(0, 8) + '.csv';
      document.body.append(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Exported. Treat guest details as confidential.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Export failed');
    } finally { setBusy(false); }
  }

  if (loading) return <p className="shell py-20" role="status">Loading planning…</p>;
  if (!seating) return <p className="shell py-20 text-red-700" role="alert">
    {error || 'Planning unavailable.'}
  </p>;

  const tables = seating.tables.filter(t => t.sessionId === sessionId);
  const attending = seating.attendees.filter(a => a.sessionId === sessionId);
  const matching = attending.filter(a =>
    (a.name + ' ' + a.partyLabel).toLowerCase().includes(search.toLowerCase().trim()));
  const title = seating.sessions.find(s => s.id === sessionId)?.title ?? '';
  const occupied = tables.reduce((sum, t) => sum + t.assigned, 0);

  return <div className="shell py-10 pb-24 space-y-9">
    <div className="print:hidden">
      <Link className="inline-flex items-center gap-2 text-sm text-[#56755f]"
        href={'/dashboard/events/' + eventId}>
        <ArrowLeft size={16}/> Back to event
      </Link>
    </div>
    <header className="flex flex-wrap justify-between gap-4 items-end">
      <div>
        <p className="eyebrow">Organiser planning</p>
        <h1 className="font-serif text-4xl mt-2">Seating &amp; RSVP questions</h1>
        <p className="text-sm text-[#718276] mt-2 print:hidden">
          Create tables per session, place confirmed guests and collect custom RSVP information.
        </p>
      </div>
      <div className="flex flex-wrap gap-2 print:hidden">
        <button className="btn-secondary" type="button" disabled={busy}
          onClick={() => void perform(async () => {}, 'Refreshed.')}>
          <RefreshCw size={16}/> Refresh
        </button>
        <button className="btn-secondary" type="button" onClick={() => window.print()}>
          <Printer size={16}/> Print
        </button>
        <button className="btn-secondary" type="button" disabled={busy}
          onClick={() => void download('seating')}>
          <Download size={16}/> Export seating
        </button>
      </div>
    </header>
    {error && <p role="alert" className="p-4 bg-red-50 text-red-700 rounded-lg print:hidden">{error}</p>}
    {notice && <p role="status" className="p-4 bg-[#edf6ef] text-[#285d42] rounded-lg print:hidden">{notice}</p>}
    {seating.archived && <p className="panel p-4">This event is archived; restore it to edit planning.</p>}
    <section className="panel p-6 space-y-5" aria-label="Seating plan">
      <div className="flex flex-wrap gap-4 items-end justify-between print:hidden">
        <label className="label">Session
          <select className="input mt-2" value={sessionId}
            onChange={e => { setSessionId(e.target.value); resetTable(); }}>
            {seating.sessions.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </label>
        <p className="text-sm text-[#718276]">
          {attending.length} attending · {occupied} seated · {attending.length - occupied} unassigned
        </p>
      </div>
      <h2 className="font-serif text-2xl">Tables — {title}</h2>
      {!seating.archived && sessionId && <div className="grid md:grid-cols-[1fr_110px_auto] gap-3 items-end print:hidden">
        <label className="label">Table name
          <input className="input mt-2" maxLength={80} value={tableName}
            onChange={e => setTableName(e.target.value)} placeholder="Table 1"/>
        </label>
        <label className="label">Seats
          <input className="input mt-2" type="number" min={1} max={50}
            value={capacity} onChange={e => setCapacity(e.target.value)}/>
        </label>
        <div className="flex gap-2">
          <button type="button" className="btn-primary" disabled={busy || !tableName.trim()}
            onClick={() => void saveTable()}>
            {editing ? 'Save changes' : 'Add table'}
          </button>
          {editing && <button type="button" className="btn-secondary" onClick={resetTable}>Cancel</button>}
        </div>
      </div>}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {tables.map(t => <div key={t.id} className="rounded-xl border p-4">
          <div className="flex flex-wrap justify-between gap-2">
            <div><h3 className="font-serif text-lg">{t.name}</h3>
              <p className="text-sm text-[#718276]">{t.assigned} / {t.capacity} seats</p>
            </div>
            {!seating.archived && <div className="flex gap-2 print:hidden">
              <button type="button" className="underline text-sm" disabled={busy}
                onClick={() => { setEditing(t.id); setTableName(t.name); setCapacity(String(t.capacity)); }}>
                Edit
              </button>
              <button type="button" className="underline text-sm text-red-700"
                disabled={busy || t.assigned > 0} onClick={() => void deleteTable(t)}>Remove</button>
            </div>}
          </div>
          <ul className="text-sm space-y-1 mt-3">
            {attending.filter(a => a.tableId === t.id).map(a =>
              <li key={a.attendeeId}>{a.name}</li>)}
          </ul>
        </div>)}
        {!tables.length && <p className="text-sm text-[#718276]">No tables for this session yet.</p>}
      </div>
      <label className="label print:hidden">Find an attendee
        <input className="input mt-2" value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search confirmed guests or families"/>
      </label>
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead><tr className="border-b text-[#5d7564]">
            <th className="py-3 pr-3">Guest</th>
            <th className="py-3 pr-3">Party</th>
            <th className="py-3">Table</th>
          </tr></thead>
          <tbody>
            {matching.map(a => <tr className="border-b" key={a.attendeeId}>
              <td className="py-3 pr-3">{a.name}</td>
              <td className="py-3 pr-3">{a.partyLabel}</td>
              <td className="py-3">
                {seating.archived ? (tables.find(t => t.id === a.tableId)?.name ?? 'Unassigned')
                  : <select className="input py-2" disabled={busy} value={a.tableId ?? ''}
                    aria-label={'Assign ' + a.name + ' to table'}
                    onChange={e => void assign(a, e.target.value)}>
                    <option value="">Unassigned</option>
                    {tables.map(t => <option key={t.id} value={t.id}
                      disabled={t.assigned >= t.capacity && a.tableId !== t.id}>
                      {t.name} ({t.assigned}/{t.capacity})
                    </option>)}
                  </select>}
              </td>
            </tr>)}
          </tbody>
        </table>
        {!matching.length && <p className="text-sm text-[#718276] p-3">No matching attendees.</p>}
      </div>
    </section>
    <section className="panel p-6 space-y-5 print:hidden" aria-label="RSVP questions">
      <div className="flex flex-wrap justify-between gap-3">
        <div><h2 className="font-serif text-2xl">Custom RSVP questions</h2>
          <p className="text-sm text-[#718276] mt-2">
            Ask about dietary preferences, accessibility or anything important for the event.
            Each invitation party responds once.
          </p>
        </div>
        <button className="btn-secondary" type="button" disabled={busy}
          onClick={() => void download('answers')}>
          <Download size={16}/> Export answers
        </button>
      </div>
      {questions.map(q => <div className="border rounded-xl p-4 flex justify-between gap-4" key={q.id}>
        <div><p className="font-semibold">{q.label}{q.isRequired ? ' · Required' : ''}</p>
          <p className="text-xs text-[#718276] mt-1">
            {q.kind === 'CHOICE' ? q.options.join(', ') : 'Free text'}
            {!q.isActive ? ' · Disabled' : ''}
          </p>
        </div>
        {!seating.archived && <button type="button" className="btn-secondary"
          disabled={busy} onClick={() => void toggleQuestion(q)}>
          {q.isActive ? 'Disable' : 'Enable'}
        </button>}
      </div>)}
      {!seating.archived && <div className="space-y-4 border-t pt-5">
        <h3 className="font-serif text-xl">New question</h3>
        <label className="label">Question
          <input className="input mt-2" maxLength={160} value={questionLabel}
            onChange={e => setQuestionLabel(e.target.value)}
            placeholder="Any dietary requirements?"/>
        </label>
        <label className="label">Answer type
          <select className="input mt-2" value={questionKind}
            onChange={e => setQuestionKind(e.target.value as 'TEXT' | 'CHOICE')}>
            <option value="TEXT">Free-text answer</option>
            <option value="CHOICE">Choose one option</option>
          </select>
        </label>
        {questionKind === 'CHOICE' && <label className="label">
          Choices, one per line (2–10)
          <textarea className="input mt-2 min-h-28" maxLength={1010}
            value={questionOptions} onChange={e => setQuestionOptions(e.target.value)}/>
        </label>}
        <label className="text-sm flex gap-2 items-center">
          <input type="checkbox" checked={questionRequired}
            onChange={e => setQuestionRequired(e.target.checked)}/>
          Required when attending
        </label>
        <button className="btn-primary" type="button"
          disabled={busy || questionLabel.trim().length < 3}
          onClick={() => void addQuestion()}>Add question</button>
      </div>}
      <p className="text-xs text-[#718276]">
        Disabling a question preserves its existing answers. Only organisers and
        co-organisers can export this information.
      </p>
    </section>
  </div>;
}

export default function PlanningPage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <OrganiserShell>{() => <PlanningWorkspace eventId={eventId}/>}</OrganiserShell>;
}
