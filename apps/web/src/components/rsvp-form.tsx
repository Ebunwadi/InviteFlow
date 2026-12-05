'use client';

import { useRef, useState, type SubmitEventHandler } from 'react';
import { api } from '@/lib/api';
import type { PublicInvitation, RsvpResponse, RsvpState } from '@/lib/guests';

type NamedRow = { guestId: string; name: string; selected: boolean; sessionIds: string[] };
type PlusOne = { name: string; sessionIds: string[] };

/**
 * Every RSVP is party-scoped: named members may attend independently, and
 * extra guests consume their own seats. Session selections are per attendee.
 */
export function RsvpForm({ token, invitation, initial, onResponseChange }: {
  token: string;
  invitation: PublicInvitation;
  initial: RsvpState;
  onResponseChange?: (response: RsvpResponse | null) => void;
}) {
  const allSessions = invitation.sessions.map(session => session.id);
  const [decision, setDecision] = useState<'ATTENDING' | 'DECLINED'>(
    initial.response?.status ?? 'ATTENDING',
  );
  const [named, setNamed] = useState<NamedRow[]>(
    invitation.guestParty.members.map(member => {
      const saved = initial.response?.attendees.find(a => a.guestId === member.id);
      return {
        guestId: member.id, name: member.fullName,
        selected: initial.response ? !!saved : true,
        sessionIds: saved?.sessionIds ?? allSessions,
      };
    }),
  );
  const [plusOnes, setPlusOnes] = useState<PlusOne[]>(
    initial.response?.attendees.filter(a => a.guestId === null).map(a => ({
      name: a.name, sessionIds: a.sessionIds,
    })) ?? [],
  );
  const [response, setResponse] = useState<RsvpResponse | null>(initial.response);
  const [questions, setQuestions] = useState(initial.questions ?? []);
  const [answers, setAnswers] = useState<Record<string, string>>(
    Object.fromEntries((initial.response?.answers ?? []).map(a => [a.questionId, a.value])),
  );
  const [closed, setClosed] = useState(initial.closed);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  // Keep the same key when retrying the same request after a network error.
  const submissionId = useRef<string | null>(null);

  function edited() {
    submissionId.current = null;
    setChanged(true); setNotice(''); setError('');
  }

  const selectedCount = named.filter(row => row.selected).length + plusOnes.length;
  const extraAllowance = Math.max(0,
    invitation.guestParty.allowedSeats - invitation.guestParty.members.length);
  const availablePlusOnes = extraAllowance - plusOnes.length;
  function toggleSession(ids: string[], id: string): string[] {
    return ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id];
  }

  const submit: SubmitEventHandler<HTMLFormElement> = async event => {
    event.preventDefault();
    if (busy || closed) return;
    const attendees = decision === 'ATTENDING'
      ? [
          ...named.filter(row => row.selected).map(row => ({
            guestId: row.guestId, name: row.name, sessionIds: row.sessionIds,
          })),
          ...plusOnes.map(row => ({
            name: row.name.trim(), sessionIds: row.sessionIds,
          })),
        ]
      : [];

    if (decision === 'ATTENDING' && (!attendees.length ||
        attendees.length > invitation.guestParty.allowedSeats ||
        attendees.some(row => row.name.length < 2 || !row.sessionIds.length))) {
      setError('Select at least one attendee and one session for each person, within your seat allowance.');
      return;
    }

    const questionAnswers = decision === 'ATTENDING'
      ? questions.map(q => ({ questionId: q.id, value: answers[q.id] ?? '' }))
      : [];
    setBusy(true); setError(''); setNotice('');
    try {
      const id = submissionId.current ?? crypto.randomUUID();
      submissionId.current = id;
      const saved = await api<RsvpResponse>('/public/rsvp', {
        method: 'POST',
        body: JSON.stringify({
          token, submissionId: id, expectedRevision: response?.revision ?? 0,
          status: decision, attendees, answers: questionAnswers,
        }),
      });
      setResponse(saved); onResponseChange?.(saved);
      setChanged(false); submissionId.current = null;
      setNotice(saved.status === 'DECLINED'
        ? 'Your response has been saved. Thank you for letting the organiser know.'
        : 'Your attendance has been confirmed! Thank you for responding.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Your response could not be saved.');
    } finally { setBusy(false); }
  };

  async function reload() {
    try {
      const state = await api<RsvpState>('/public/rsvp/status', {
        method: 'POST', body: JSON.stringify({ token }),
      });
      setResponse(state.response); onResponseChange?.(state.response);
      setQuestions(state.questions ?? []);
      setAnswers(Object.fromEntries((state.response?.answers ?? [])
        .map(a => [a.questionId, a.value])));
      setDecision(state.response?.status ?? 'ATTENDING');
      setNamed(invitation.guestParty.members.map(member => {
        const saved = state.response?.attendees.find(a => a.guestId === member.id);
        return {
          guestId: member.id, name: member.fullName,
          selected: state.response ? !!saved : true,
          sessionIds: saved?.sessionIds ?? allSessions,
        };
      }));
      setPlusOnes(state.response?.attendees.filter(a => a.guestId === null).map(a => ({
        name: a.name, sessionIds: a.sessionIds,
      })) ?? []);
      setClosed(state.closed);
      submissionId.current = null;
      setChanged(false);
      setError('');
      setNotice('The latest RSVP has been loaded.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to refresh your response.');
    }
  }

  return <section className="panel p-6 sm:p-9 mt-8" aria-label="RSVP">
    <h2 className="font-serif text-3xl">Kindly RSVP</h2>
    <p className="mt-2 text-sm text-[#728274]">Please reply for the people in your invitation.
      You can change your answer before the RSVP deadline.</p>
    {response && !changed && <p className="mt-5 rounded-lg bg-[#edf6ef] p-4 text-sm text-[#285d42]">
      Current response: <strong>{response.status === 'ATTENDING' ? 'Attending' : 'Unable to attend'}</strong>
      {' · '}Revision {response.revision}
    </p>}
    {closed ? <p role="status" className="mt-5 text-amber-800">
      RSVPs are closed. Please contact the organiser if you need to make a change.
    </p> : <form onSubmit={submit} className="mt-7 space-y-7">
      <fieldset className="space-y-3">
        <legend className="label mb-2">Can your party attend?</legend>
        <label className="flex gap-3 items-center text-sm">
          <input type="radio" checked={decision === 'ATTENDING'} name="decision"
            onChange={() => { setDecision('ATTENDING'); edited(); }}/>
          Yes, we&apos;ll be there
        </label>
        <label className="flex gap-3 items-center text-sm">
          <input type="radio" checked={decision === 'DECLINED'} name="decision"
            onChange={() => { setDecision('DECLINED'); edited(); }}/>
          Sorry, we can&apos;t make it
        </label>
      </fieldset>
      {decision === 'ATTENDING' && <>
        <div>
          <h3 className="font-serif text-xl">Who will attend?</h3>
          <p className="text-xs text-[#728274] mt-1">Select attendees and their sessions. You have {invitation.guestParty.allowedSeats} seats in total.</p>
        </div>
        {named.map((row, index) => <div key={row.guestId} className="border rounded-xl p-4 space-y-3">
          <label className="flex gap-3 items-center font-semibold text-sm">
            <input type="checkbox" checked={row.selected} onChange={e => {
              setNamed(rows => rows.map((r, i) => i === index ? { ...r, selected: e.target.checked } : r)); edited();
            }}/>
            {row.name}
          </label>
          {row.selected && <fieldset>
            <legend className="text-xs text-[#758579] mb-2">Attending which sessions?</legend>
            <div className="flex flex-wrap gap-4">
              {invitation.sessions.map(s => <label key={s.id} className="flex gap-2 items-center text-sm">
                <input type="checkbox" checked={row.sessionIds.includes(s.id)} onChange={() => {
                  setNamed(rows => rows.map((r, i) => i === index
                    ? { ...r, sessionIds: toggleSession(r.sessionIds, s.id) } : r)); edited();
                }}/>{s.title}
              </label>)}
            </div>
          </fieldset>}
        </div>)}
        {plusOnes.map((row, index) => <div key={index} className="border rounded-xl p-4 space-y-3">
          <div className="flex gap-3 justify-between items-center">
            <label className="label flex-1" htmlFor={`plus-one-${index}`}>Additional guest {index + 1}</label>
            <button type="button" className="text-sm underline text-[#8b5348]" onClick={() => {
              setPlusOnes(rows => rows.filter((_, i) => i !== index)); edited();
            }}>Remove</button>
          </div>
          <input id={`plus-one-${index}`} className="input" required minLength={2} maxLength={160}
            placeholder="Full name" value={row.name} onChange={e => {
              setPlusOnes(rows => rows.map((r, i) => i === index ? { ...r, name: e.target.value } : r));
              edited();
            }}/>
          <fieldset>
            <legend className="text-xs text-[#758579] mb-2">Attending which sessions?</legend>
            <div className="flex flex-wrap gap-4">
              {invitation.sessions.map(s => <label key={s.id} className="flex gap-2 items-center text-sm">
                <input type="checkbox" checked={row.sessionIds.includes(s.id)} onChange={() => {
                  setPlusOnes(rows => rows.map((r, i) => i === index
                    ? { ...r, sessionIds: toggleSession(r.sessionIds, s.id) } : r)); edited();
                }}/>{s.title}
              </label>)}
            </div>
          </fieldset>
        </div>)}
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <p>{selectedCount} of {invitation.guestParty.allowedSeats} seats selected ·
            {Math.max(0, availablePlusOnes)} additional guest slots remaining</p>
          <button type="button" className="btn-secondary" disabled={availablePlusOnes <= 0} onClick={() => {
            setPlusOnes(rows => [...rows, { name: '', sessionIds: allSessions }]); edited();
          }}>Add plus-one</button>
        </div>
        {questions.length > 0 && <fieldset className="border-t pt-6 space-y-4">
          <legend className="font-serif text-xl">A few questions from your host</legend>
          <p className="text-xs text-[#718276]">
            These answers apply to your invitation party. Share only details
            your organiser needs to plan the event.
          </p>
          {questions.map(q => <label className="label block" key={q.id}>
            {q.label}{q.isRequired ? ' *' : ''}
            {q.kind === 'CHOICE' ? <select className="input mt-2"
              required={q.isRequired} value={answers[q.id] ?? ''}
              onChange={e => {
                setAnswers(old => ({ ...old, [q.id]: e.target.value }));
                edited();
              }}>
              <option value="">Select an answer</option>
              {q.options.map(option => <option key={option} value={option}>{option}</option>)}
            </select> : <textarea className="input mt-2 min-h-20"
              maxLength={500} required={q.isRequired} value={answers[q.id] ?? ''}
              onChange={e => {
                setAnswers(old => ({ ...old, [q.id]: e.target.value }));
                edited();
              }}/>}
          </label>)}
        </fieldset>}
      </>}
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
      {notice && <p role="status" className="text-[#285d42] text-sm">{notice}</p>}
      <div className="flex flex-wrap gap-3">
        <button className="btn-primary" disabled={busy} type="submit">
          {busy ? 'Saving RSVP…' : response ? 'Update RSVP' : 'Submit RSVP'}
        </button>
        {response && <button className="btn-secondary" disabled={busy} onClick={() => void reload()}
          type="button">Check latest response</button>}
      </div>
      <p className="text-xs leading-6 text-[#718276]">Please do not forward your private invitation link.
        A response from anyone with this link can update the party&apos;s RSVP.</p>
    </form>}
    {closed && error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>;
}
