'use client';

import { useState, type SubmitEventHandler } from 'react';
import type { EventWrite, EventSummary, EventKind } from '@/lib/events';
import { EVENT_KIND_OPTIONS, toLocalInput } from '@/lib/events';

type Props = {
  initial?: EventSummary;
  saving: boolean;
  onSave: (event: EventWrite) => Promise<void>;
};

export function EventForm({ initial, saving, onSave }: Props) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [type, setType] = useState<EventKind>(initial?.type ?? 'WEDDING');
  const [timezone, setTimezone] = useState(initial?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC');
  const [deadline, setDeadline] = useState(toLocalInput(initial?.rsvpDeadline));
  const [capacity, setCapacity] = useState(initial?.capacity?.toString() ?? '');

  const handleSubmit: SubmitEventHandler<HTMLFormElement> = async (e) => {
    e.preventDefault();
    await onSave({
      title, description: description.trim() || null, type, timezone,
      rsvpDeadline: deadline ? new Date(deadline).toISOString() : null,
      capacity: capacity ? Number(capacity) : null,
    });
  };

  return (
    <form className="panel p-7 sm:p-9 space-y-6" onSubmit={handleSubmit}>
      <div><label className="label" htmlFor="event-title">Event title</label><input id="event-title" className="input" required minLength={3} maxLength={160} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Our Wedding Celebration"/></div>
      <div><label className="label" htmlFor="event-description">Description (optional)</label><textarea id="event-description" className="input min-h-28" maxLength={1000} value={description} onChange={e=>setDescription(e.target.value)} placeholder="A few words about the occasion"/></div>
      <div className="grid sm:grid-cols-2 gap-5">
        <div><label className="label" htmlFor="event-type">Celebration type</label><select id="event-type" className="input" value={type} onChange={e=>setType(e.target.value as EventKind)}>{EVENT_KIND_OPTIONS.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
        <div><label className="label" htmlFor="event-timezone">Event timezone</label><input id="event-timezone" className="input" required value={timezone} onChange={e=>setTimezone(e.target.value)} placeholder="Europe/London"/><p className="mt-1 text-xs text-[#87948a]">IANA timezone, e.g. Africa/Lusaka</p></div>
        <div><label className="label" htmlFor="event-deadline">RSVP deadline (optional)</label><input id="event-deadline" type="datetime-local" className="input" value={deadline} onChange={e=>setDeadline(e.target.value)}/></div>
        <div><label className="label" htmlFor="event-capacity">Overall guest capacity (optional)</label><input id="event-capacity" type="number" min={1} step={1} className="input" value={capacity} onChange={e=>setCapacity(e.target.value)} placeholder="No limit"/></div>
      </div>
      <p className="text-xs leading-6 text-[#758679]">Date/time fields are entered using your device timezone and stored as UTC; the event timezone is used for display. Direct event-zone entry will be introduced before public use.</p>
      <button className="btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : initial ? 'Save event details' : 'Create draft event'}</button>
    </form>
  );
}
