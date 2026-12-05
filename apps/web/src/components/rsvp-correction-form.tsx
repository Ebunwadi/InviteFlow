'use client';

import { displayDateTime } from '@/lib/date-format';


import { useRef, useState, type SubmitEventHandler } from 'react';
import type { CorrectionDetail, CorrectRsvpWrite } from '@/lib/guests';

type Named = { id: string; fullName: string; selected: boolean; sessions: string[] };
type Extra = { name: string; sessions: string[] };

/** Organiser corrections are explicit, reasoned, revision-checked edits. */
export function RsvpCorrectionForm({
  detail, saving, onSave, onCancel,
}: {
  detail: CorrectionDetail;
  saving: boolean;
  onSave: (data: CorrectRsvpWrite) => Promise<void>;
  onCancel: () => void;
}) {
  const allSessions = detail.sessions.map(session => session.id);
  const [status, setStatus] = useState<'ATTENDING' | 'DECLINED'>(
    detail.response?.status ?? 'ATTENDING',
  );
  const [named, setNamed] = useState<Named[]>(detail.members.map(member => {
    const attending = detail.response?.attendees.find(a => a.guestId === member.id);
    return {
      id: member.id, fullName: member.fullName,
      selected: detail.response ? !!attending : true,
      sessions: attending?.sessionIds ?? allSessions,
    };
  }));
  const [extras, setExtras] = useState<Extra[]>(
    detail.response?.attendees.filter(a => a.guestId === null).map(a => ({
      name: a.name, sessions: a.sessionIds,
    })) ?? [],
  );
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const requestId = useRef<string | null>(null);
  const extraAllowance = Math.max(0, detail.allowedSeats - detail.members.length);

  function touched() {
    requestId.current = null;
    setError('');
  }
  function toggle(ids: string[], sessionId: string) {
    return ids.includes(sessionId) ? ids.filter(x => x !== sessionId) : [...ids, sessionId];
  }
  const submit: SubmitEventHandler<HTMLFormElement> = async e => {
    e.preventDefault();
    setError('');
    const attendees = status === 'DECLINED' ? [] : [
      ...named.filter(n => n.selected).map(n => ({
        guestId: n.id, name: n.fullName, sessionIds: n.sessions,
      })),
      ...extras.map(n => ({ name: n.name.trim(), sessionIds: n.sessions })),
    ];
    if (reason.trim().length < 10) {
      setError('Provide at least 10 characters explaining the correction.');
      return;
    }
    if (status === 'ATTENDING' && (!attendees.length ||
      attendees.length > detail.allowedSeats ||
      extras.length > extraAllowance ||
      attendees.some(a => a.name.length < 2 || !a.sessionIds.length))) {
      setError('Select valid attendees and sessions within the invitation allowance.');
      return;
    }
    try {
      const id = requestId.current ?? crypto.randomUUID();
      requestId.current = id;
      await onSave({
        requestId: id, expectedRevision: detail.response?.revision ?? 0,
        status, attendees, reason: reason.trim(),
      });
      requestId.current = null;
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to save this correction.');
    }
  };

  return <section className="panel p-6 mt-7 space-y-5" aria-label="Correct RSVP">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p className="eyebrow">Owner-only correction</p>
        <h2 className="font-serif text-3xl mt-2">Correct RSVP — {detail.label}</h2>
        <p className="text-sm text-[#758579] mt-2">
          Current revision {detail.response?.revision ?? 0} ·
          {detail.allowedSeats} total seats · {extraAllowance} allowed plus-one places
        </p>
      </div>
      <button className="btn-secondary" type="button" onClick={onCancel}>Close</button>
    </div>
    <p className="text-sm text-amber-800">This replaces the party&apos;s current response.
      The previous response, reason and corrected version are saved in the audit history.
      The correction is not automatically messaged to guests.</p>
    <form className="space-y-5" onSubmit={submit}>
      <fieldset className="flex flex-wrap gap-5">
        <legend className="label mb-2">Correct response</legend>
        <label className="flex gap-2 items-center text-sm">
          <input type="radio" checked={status === 'ATTENDING'} name="correction-status"
            onChange={() => { setStatus('ATTENDING'); touched(); }}/> Attending
        </label>
        <label className="flex gap-2 items-center text-sm">
          <input type="radio" checked={status === 'DECLINED'} name="correction-status"
            onChange={() => { setStatus('DECLINED'); touched(); }}/> Declined
        </label>
      </fieldset>
      {status === 'ATTENDING' && <>
        {named.map((member, index) => <div key={member.id} className="border rounded-xl p-4 space-y-3">
          <label className="flex items-center gap-2 font-semibold text-sm">
            <input type="checkbox" checked={member.selected} onChange={e => {
              setNamed(items => items.map((n, i) =>
                i === index ? { ...n, selected: e.target.checked } : n)); touched();
            }}/> {member.fullName}
          </label>
          {member.selected && <div className="flex flex-wrap gap-4">
            {detail.sessions.map(session => <label key={session.id} className="flex gap-2 items-center text-sm">
              <input type="checkbox" checked={member.sessions.includes(session.id)}
                onChange={() => {
                  setNamed(items => items.map((n, i) => i === index
                    ? { ...n, sessions: toggle(n.sessions, session.id) } : n)); touched();
                }}/>{session.title}
            </label>)}
          </div>}
        </div>)}
        {extras.map((extra, index) => <div key={index} className="border rounded-xl p-4 space-y-3">
          <div className="flex justify-between items-center gap-3">
            <label htmlFor={`correction-extra-${index}`} className="label">Plus-one {index + 1}</label>
            <button type="button" className="underline text-sm text-[#985b51]" onClick={() => {
              setExtras(items => items.filter((_, i) => i !== index)); touched();
            }}>Remove</button>
          </div>
          <input id={`correction-extra-${index}`} className="input" required minLength={2}
            maxLength={160} value={extra.name} placeholder="Full name" onChange={e => {
              setExtras(items => items.map((n, i) => i === index
                ? { ...n, name: e.target.value } : n)); touched();
            }}/>
          <div className="flex flex-wrap gap-4">
            {detail.sessions.map(session => <label key={session.id} className="flex gap-2 items-center text-sm">
              <input type="checkbox" checked={extra.sessions.includes(session.id)}
                onChange={() => {
                  setExtras(items => items.map((n, i) => i === index
                    ? { ...n, sessions: toggle(n.sessions, session.id) } : n)); touched();
                }}/>{session.title}
            </label>)}
          </div>
        </div>)}
        {extras.length < extraAllowance && <button className="btn-secondary" type="button"
          onClick={() => { setExtras(items => [...items, { name: '', sessions: allSessions }]); touched(); }}>
          + Add plus-one
        </button>}
      </>}
      <div>
        <label className="label" htmlFor="correction-reason">Reason for correction (required)</label>
        <textarea id="correction-reason" className="input min-h-24" required minLength={10} maxLength={500}
          placeholder="e.g. Guest contacted the organiser to correct their reception attendance."
          value={reason} onChange={e => { setReason(e.target.value); touched(); }}/>
      </div>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
      <div className="flex gap-3">
        <button type="submit" className="btn-primary" disabled={saving || detail.eventStatus !== 'PUBLISHED'}>
          {saving ? 'Saving correction…' : 'Save audited correction'}
        </button>
        <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
      </div>
    </form>
    <div className="border-t pt-5">
      <h3 className="font-semibold">Previous corrections ({detail.corrections.length} recent)</h3>
      {detail.corrections.length === 0
        ? <p className="text-sm text-[#758579] mt-2">No corrections recorded yet.</p>
        : <div className="space-y-3 mt-3">
          {detail.corrections.map(c => <div className="text-sm border rounded-lg p-3" key={c.id}>
            <strong>Revision {c.revision}</strong> · {displayDateTime(c.recordedAt)}
            <p className="text-[#687b70] mt-1">{c.reason}</p>
          </div>)}
        </div>}
    </div>
  </section>;
}
