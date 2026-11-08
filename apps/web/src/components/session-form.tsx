'use client';

import { useState, type SubmitEventHandler } from 'react';
import type { EventSession, SessionWrite } from '@/lib/events';
import { toLocalInput } from '@/lib/events';

export function SessionForm({ initial, saving, onSave, onCancel }: {
  initial?: EventSession;
  saving: boolean;
  onSave: (data: SessionWrite) => Promise<void>;
  onCancel?: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [startsAt, setStartsAt] = useState(toLocalInput(initial?.startsAt));
  const [endsAt, setEndsAt] = useState(toLocalInput(initial?.endsAt));
  const [venueName, setVenueName] = useState(initial?.venueName ?? '');
  const [venueAddress, setVenueAddress] = useState(initial?.venueAddress ?? '');
  const [capacity, setCapacity] = useState(initial?.capacity?.toString() ?? '');

  const handleSubmit: SubmitEventHandler<HTMLFormElement> = async (e) => {
    e.preventDefault();
    if (endsAt && new Date(endsAt) <= new Date(startsAt)) return;
    await onSave({
      title,
      startsAt: new Date(startsAt).toISOString(),
      endsAt: endsAt ? new Date(endsAt).toISOString() : null,
      venueName: venueName.trim() || null,
      venueAddress: venueAddress.trim() || null,
      capacity: capacity ? Number(capacity) : null,
    });
  };
  const invalidTime = Boolean(startsAt && endsAt && new Date(endsAt) <= new Date(startsAt));

  return (
    <form className="rounded-xl border border-[#dce6dc] bg-[#f8faf7] p-6 space-y-5" onSubmit={handleSubmit}>
      <h3 className="font-serif text-2xl">{initial ? 'Edit session' : 'Add a ceremony or session'}</h3>
      <div><label className="label" htmlFor="session-title">Session title</label><input id="session-title" className="input" required minLength={2} maxLength={100} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Ceremony, Reception, Traditional celebration…"/></div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div><label className="label" htmlFor="session-start">Starts (device local time)</label><input id="session-start" type="datetime-local" className="input" required value={startsAt} onChange={e=>setStartsAt(e.target.value)}/></div>
        <div><label className="label" htmlFor="session-end">Ends (optional)</label><input id="session-end" type="datetime-local" className="input" value={endsAt} onChange={e=>setEndsAt(e.target.value)}/></div>
        <div><label className="label" htmlFor="venue-name">Venue (optional)</label><input id="venue-name" className="input" maxLength={160} value={venueName} onChange={e=>setVenueName(e.target.value)}/></div>
        <div><label className="label" htmlFor="session-capacity">Session capacity (optional)</label><input id="session-capacity" className="input" type="number" min={1} step={1} value={capacity} onChange={e=>setCapacity(e.target.value)}/></div>
      </div>
      <div><label className="label" htmlFor="venue-address">Venue address (optional)</label><textarea id="venue-address" className="input min-h-20" maxLength={400} value={venueAddress} onChange={e=>setVenueAddress(e.target.value)}/></div>
      {invalidTime && <p role="alert" className="text-sm text-red-700">End time must be after start time.</p>}
      <div className="flex gap-3 flex-wrap"><button type="submit" className="btn-primary" disabled={saving || invalidTime}>{saving ? 'Saving…' : initial ? 'Save session' : 'Add session'}</button>{onCancel && <button className="btn-secondary" type="button" onClick={onCancel}>Cancel</button>}</div>
    </form>
  );
}
