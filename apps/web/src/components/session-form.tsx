'use client';

import { useState, type SubmitEventHandler } from 'react';
import type { EventSession, SessionWrite } from '@/lib/events';
import { toZonedInput, zonedInputToIso } from '@/lib/events';

export function SessionForm({ initial, timezone, saving, onSave, onCancel }: {
  initial?: EventSession;
  timezone: string;
  saving: boolean;
  onSave: (data: SessionWrite) => Promise<void>;
  onCancel?: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [startsAt, setStartsAt] = useState(toZonedInput(initial?.startsAt, timezone));
  const [endsAt, setEndsAt] = useState(toZonedInput(initial?.endsAt, timezone));
  const [formError, setFormError] = useState('');
  const [venueName, setVenueName] = useState(initial?.venueName ?? '');
  const [venueAddress, setVenueAddress] = useState(initial?.venueAddress ?? '');
  const [capacity, setCapacity] = useState(initial?.capacity?.toString() ?? '');

  const handleSubmit: SubmitEventHandler<HTMLFormElement> = async (e) => {
    e.preventDefault();
    setFormError('');
    try {
      const startInstant = zonedInputToIso(startsAt, timezone);
      const endInstant = endsAt ? zonedInputToIso(endsAt, timezone) : null;
      if (endInstant && endInstant <= startInstant) {
        setFormError('End time must be after start time.');
        return;
      }
      await onSave({
        title, startsAt: startInstant, endsAt: endInstant,
        venueName: venueName.trim() || null,
        venueAddress: venueAddress.trim() || null,
        capacity: capacity ? Number(capacity) : null,
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Invalid session times.');
    }
  };
  // ISO-shaped datetime-local values sort chronologically without using the device timezone.
  const invalidTime = Boolean(startsAt && endsAt && endsAt <= startsAt);

  return (
    <form className="rounded-xl border border-[#dce6dc] bg-[#f8faf7] p-6 space-y-5" onSubmit={handleSubmit}>
      <h3 className="font-serif text-2xl">{initial ? 'Edit session' : 'Add a ceremony or session'}</h3>
      <div><label className="label" htmlFor="session-title">Session title</label><input id="session-title" className="input" required minLength={2} maxLength={100} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Ceremony, Reception, Traditional celebration…"/></div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div><label className="label" htmlFor="session-start">Starts ({timezone})</label><input id="session-start" type="datetime-local" className="input" required value={startsAt} onChange={e=>setStartsAt(e.target.value)}/></div>
        <div><label className="label" htmlFor="session-end">Ends (optional)</label><input id="session-end" type="datetime-local" className="input" value={endsAt} onChange={e=>setEndsAt(e.target.value)}/></div>
        <div><label className="label" htmlFor="venue-name">Venue name (optional)</label><input id="venue-name" className="input" maxLength={160} value={venueName} onChange={e=>setVenueName(e.target.value)} placeholder="e.g. The Grand Palm Hotel"/></div>
        <div><label className="label" htmlFor="session-capacity">Session capacity (optional)</label><input id="session-capacity" className="input" type="number" min={1} step={1} value={capacity} onChange={e=>setCapacity(e.target.value)}/></div>
      </div>
      <div><label className="label" htmlFor="venue-address">Venue address (optional)</label><textarea id="venue-address" className="input min-h-20" maxLength={400} value={venueAddress} onChange={e=>setVenueAddress(e.target.value)} placeholder="Street address, city, postcode, country"/></div>
      {invalidTime && <p role="alert" className="text-sm text-red-700">End time must be after start time.</p>}
      {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
      <div className="flex gap-3 flex-wrap"><button type="submit" className="btn-primary" disabled={saving || invalidTime}>{saving ? 'Saving…' : initial ? 'Save session' : 'Add session'}</button>{onCancel && <button className="btn-secondary" type="button" onClick={onCancel}>Cancel</button>}</div>
    </form>
  );
}
