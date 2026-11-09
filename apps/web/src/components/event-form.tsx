'use client';

import { useState, type SubmitEventHandler } from 'react';
import type { EventWrite, EventSummary, EventKind } from '@/lib/events';
import { EVENT_KIND_OPTIONS, TIMEZONE_OPTIONS, isIanaTimeZone, toZonedInput, zonedInputToIso } from '@/lib/events';

type Props = {
  initial?: EventSummary;
  saving: boolean;
  onSave: (event: EventWrite) => Promise<void>;
};

export function EventForm({ initial, saving, onSave }: Props) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [type, setType] = useState<EventKind>(initial?.type ?? 'WEDDING');
  const [customType, setCustomType] = useState(initial?.customType ?? '');
  // A stable default prevents server/client hydration mismatches.
  const initialTimezone = initial?.timezone ?? 'Europe/London';
  const isPreset = TIMEZONE_OPTIONS.some(option => option.value === initialTimezone);
  const [timezoneChoice, setTimezoneChoice] = useState(isPreset ? initialTimezone : 'CUSTOM');
  const [customTimezone, setCustomTimezone] = useState(isPreset ? '' : initialTimezone);
  const timezone = timezoneChoice === 'CUSTOM' ? customTimezone.trim() : timezoneChoice;
  const [deadline, setDeadline] = useState(toZonedInput(initial?.rsvpDeadline, initialTimezone));
  const [formError, setFormError] = useState('');
  const [capacity, setCapacity] = useState(initial?.capacity?.toString() ?? '');

  const handleSubmit: SubmitEventHandler<HTMLFormElement> = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!isIanaTimeZone(timezone)) {
      setFormError('Please choose or enter a valid IANA timezone, such as Australia/Sydney.');
      return;
    }
    if (type === 'OTHER' && customType.trim().length < 2) {
      setFormError('Please describe your celebration (at least 2 characters).');
      return;
    }
    try {
      await onSave({
        title, description: description.trim() || null, type,
        customType: type === 'OTHER' ? customType.trim() : null, timezone,
        rsvpDeadline: deadline ? zonedInputToIso(deadline, timezone) : null,
        capacity: capacity ? Number(capacity) : null,
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Invalid event details.');
    }
  };

  return (
    <form className="panel p-7 sm:p-9 space-y-6" onSubmit={handleSubmit}>
      <div><label className="label" htmlFor="event-title">Event title</label><input id="event-title" className="input" required minLength={3} maxLength={160} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Our Wedding Celebration"/></div>
      <div><label className="label" htmlFor="event-description">Description (optional)</label><textarea id="event-description" className="input min-h-28" maxLength={1000} value={description} onChange={e=>setDescription(e.target.value)} placeholder="A few words about the occasion"/></div>
      <div className="grid sm:grid-cols-2 gap-5">
        <div>
          <label className="label" htmlFor="event-type">Celebration type</label>
          <select id="event-type" className="input" value={type} onChange={e=>setType(e.target.value as EventKind)}>
            {EVENT_KIND_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          {type === 'OTHER' && <div className="mt-4">
            <label className="label" htmlFor="custom-event-type">What are you celebrating?</label>
            <input id="custom-event-type" className="input" required minLength={2} maxLength={100}
              value={customType} onChange={e => setCustomType(e.target.value)}
              placeholder="Naming ceremony, anniversary, baby shower…" />
          </div>}
        </div>
        <div>
          <label className="label" htmlFor="event-timezone">Event timezone</label>
          <select id="event-timezone" className="input" value={timezoneChoice}
            onChange={e => setTimezoneChoice(e.target.value)}>
            {TIMEZONE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            <option value="CUSTOM">Other timezone — enter manually</option>
          </select>
          {timezoneChoice === 'CUSTOM' && <div className="mt-4">
            <label className="label" htmlFor="custom-timezone">Enter an IANA timezone</label>
            <input id="custom-timezone" className="input" required maxLength={64}
              value={customTimezone} onChange={e => setCustomTimezone(e.target.value)}
              placeholder="e.g. Africa/Johannesburg" />
          </div>}
          <p className="mt-2 text-xs text-[#87948a]">Select the IANA timezone for your venue, or enter one manually in Area/City format (e.g. Africa/Lagos).</p>
        </div>
        <div><label className="label" htmlFor="event-deadline">RSVP deadline (optional)</label><input id="event-deadline" type="datetime-local" className="input" value={deadline} onChange={e=>setDeadline(e.target.value)}/></div>
        <div><label className="label" htmlFor="event-capacity">Overall guest capacity (optional)</label><input id="event-capacity" type="number" min={1} step={1} className="input" value={capacity} onChange={e=>setCapacity(e.target.value)} placeholder="No limit"/></div>
      </div>
      <p className="text-xs leading-6 text-[#758679]">Enter the date and time in the chosen event timezone. Times are converted to UTC for storage.</p>
      {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
      <button className="btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : initial ? 'Save event details' : 'Create draft event'}</button>
    </form>
  );
}
