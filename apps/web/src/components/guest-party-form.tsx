'use client';

import { useState, type SubmitEventHandler } from 'react';
import type { EventSession } from '@/lib/events';
import type { GuestParty, GuestPartyWrite } from '@/lib/guests';

export function GuestPartyForm({
  sessions, initial, busy, onSave, onCancel,
}: {
  sessions: EventSession[];
  initial?: GuestParty;
  busy: boolean;
  onSave: (data: GuestPartyWrite) => Promise<void>;
  onCancel: () => void;
}) {
  const [label, setLabel] = useState(initial?.label ?? '');
  const [names, setNames] = useState(initial?.guests.map(g => g.fullName).join('\n') ?? '');
  const [phone, setPhone] = useState(initial?.contactPhone ?? '');
  const [email, setEmail] = useState(initial?.contactEmail ?? '');
  const [seats, setSeats] = useState(String(initial?.allowedSeats ?? 1));
  const [sessionIds, setSessionIds] = useState<string[]>(
    initial?.eligibility.map(item => item.sessionId) ?? sessions.map(item => item.id),
  );
  const [error, setError] = useState('');
  const submit: SubmitEventHandler<HTMLFormElement> = async event => {
    event.preventDefault();
    setError('');
    const guestNames = names.split('\n').map(name => name.trim()).filter(Boolean);
    const allowedSeats = Number(seats);
    if (!guestNames.length || guestNames.some(name => name.length < 2) ||
        !Number.isInteger(allowedSeats) || allowedSeats < guestNames.length ||
        allowedSeats > 20) {
      setError('Enter valid guest names and allow at least one seat per named guest (maximum 20).');
      return;
    }
    if (!sessionIds.length) { setError('Select at least one session.'); return; }
    try {
      await onSave({
        label: label.trim(), guestNames, allowedSeats,
        contactPhone: phone.trim() || null,
        contactEmail: email.trim() || null,
        sessionIds,
      });
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to save guest party');
    }
  };
  return <form className="panel p-6 space-y-5" onSubmit={submit}>
    <div>
      <h3 className="font-serif text-2xl">{initial ? 'Edit guest party' : 'Add a guest party'}</h3>
      <p className="text-sm text-[#728274] mt-1">Each party receives one private invitation link.</p>
    </div>
    <div><label className="label" htmlFor="party-label">Party / family name</label>
      <input id="party-label" className="input" required minLength={2} maxLength={160}
        placeholder="e.g. The Okafor Family" value={label} onChange={e => setLabel(e.target.value)}/></div>
    <div><label className="label" htmlFor="party-guest-names">Named guests (one per line)</label>
      <textarea id="party-guest-names" className="input min-h-28" required value={names}
        onChange={e => setNames(e.target.value)} placeholder={'Ada Okafor\nChidi Okafor'}/>
      <p className="text-xs text-[#728274] mt-1">Guests sharing an invitation belong to the same party.</p></div>
    <div className="grid sm:grid-cols-2 gap-4">
      <div><label className="label" htmlFor="party-seats">Maximum seats including plus-ones</label>
        <input id="party-seats" className="input" type="number" required min={1} max={20}
          value={seats} onChange={e => setSeats(e.target.value)}/></div>
      <div><label className="label" htmlFor="party-phone">Phone / WhatsApp (optional)</label>
        <input id="party-phone" className="input" maxLength={32} type="tel"
          placeholder="+447700900000" value={phone} onChange={e => setPhone(e.target.value)}/></div>
    </div>
    <div><label className="label" htmlFor="party-email">Email (optional)</label>
      <input id="party-email" className="input" type="email" maxLength={320}
        value={email} onChange={e => setEmail(e.target.value)}/></div>
    <fieldset>
      <legend className="label mb-2">Which sessions may this party attend?</legend>
      <div className="space-y-2">
        {sessions.map(session => <label key={session.id} className="flex gap-3 items-center text-sm">
          <input type="checkbox" checked={sessionIds.includes(session.id)}
            onChange={e => setSessionIds(ids => e.target.checked
              ? [...ids, session.id] : ids.filter(id => id !== session.id))}/>
          {session.title}
        </label>)}
      </div>
    </fieldset>
    {initial && <p className="text-xs text-amber-800">
      Contact email, phone and party label can be updated even after an RSVP, without
      changing attendance or invalidating the invitation link. Guest names, seats and
      eligible sessions cannot be changed here after a response. Before a response,
      changing those fields revokes the old link.
    </p>}
    {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
    <div className="flex gap-3">
      <button className="btn-primary" type="submit" disabled={busy || !sessions.length}>
        {busy ? 'Saving…' : initial ? 'Save changes' : 'Add party'}
      </button>
      <button className="btn-secondary" type="button" onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}
