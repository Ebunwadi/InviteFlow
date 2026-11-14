/** API-facing event types; the backend remains authoritative for validation. */
export type EventKind = 'WEDDING' | 'BIRTHDAY' | 'GRADUATION' | 'CORPORATE' | 'OTHER';
export type EventStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export interface EventSession {
  id: string;
  eventId: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  venueName: string | null;
  venueAddress: string | null;
  capacity: number | null;
}

export interface EventSummary {
  myRole?: 'OWNER' | 'CO_ORGANISER' | 'SUPERVISOR';
  id: string;
  title: string;
  slug: string;
  description: string | null;
  type: EventKind;
  customType: string | null;
  status: EventStatus;
  contentRevision: number;
  designVersion: number;
  timezone: string;
  rsvpDeadline: string | null;
  capacity: number | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { sessions: number };
}
export interface EventDetail extends EventSummary { sessions: EventSession[]; }

export type EventWrite = {
  title: string;
  description?: string | null;
  type: EventKind;
  customType?: string | null;
  timezone: string;
  rsvpDeadline?: string | null;
  capacity?: number | null;
};
export type SessionWrite = {
  title: string;
  startsAt: string;
  endsAt?: string | null;
  venueName?: string | null;
  venueAddress?: string | null;
  capacity?: number | null;
};

export const EVENT_KIND_OPTIONS: Array<{ value: EventKind; label: string }> = [
  { value: 'WEDDING', label: 'Wedding' },
  { value: 'BIRTHDAY', label: 'Birthday' },
  { value: 'GRADUATION', label: 'Graduation' },
  { value: 'CORPORATE', label: 'Corporate event' },
  { value: 'OTHER', label: 'Other celebration' },
];

/** Show real IANA IDs in the dropdown so they match the required manual-entry format. */
export const TIMEZONE_OPTIONS = [
  { value: 'Europe/London', label: 'Europe/London' },
  { value: 'Africa/Lagos', label: 'Africa/Lagos' },
  { value: 'Africa/Lusaka', label: 'Africa/Lusaka' },
  { value: 'America/New_York', label: 'America/New_York' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai' },
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata' },
];

export function eventTypeLabel(event: Pick<EventSummary, 'type' | 'customType'>): string {
  if (event.type === 'OTHER') return event.customType || 'Other celebration';
  return EVENT_KIND_OPTIONS.find(option => option.value === event.type)?.label ?? event.type;
}

export function isIanaTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone });
    return true;
  } catch { return false; }
}

type WallTime = { year: number; month: number; day: number; hour: number; minute: number };

/** Read a UTC instant using the event venue's local calendar and clock. */
function wallTime(date: Date, timeZone: string): WallTime {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const values = new Map(formatter.formatToParts(date).map(part => [part.type, part.value]));
  return { year: Number(values.get('year')), month: Number(values.get('month')),
    day: Number(values.get('day')), hour: Number(values.get('hour')),
    minute: Number(values.get('minute')) };
}
function pad(value: number): string { return String(value).padStart(2, '0'); }

/** Populate datetime-local from the event timezone, not the browser timezone. */
export function toZonedInput(value: string | null | undefined, timeZone: string): string {
  if (!value) return '';
  const wall = wallTime(new Date(value), timeZone);
  return String(wall.year) + '-' + pad(wall.month) + '-' + pad(wall.day) + 'T' +
    pad(wall.hour) + ':' + pad(wall.minute);
}

/** Convert event-local wall clock time to UTC, rejecting invalid DST gaps/overlaps. */
export function zonedInputToIso(value: string, timeZone: string): string {
  if (!isIanaTimeZone(timeZone)) throw new Error('Enter a valid IANA timezone, such as Africa/Lusaka.');
  const parsed = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!parsed) throw new Error('Enter a complete date and time.');
  const [year, month, day, hour, minute] = parsed.slice(1).map(Number);
  const localAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  const date = new Date(localAsUtc);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day || date.getUTCHours() !== hour ||
      date.getUTCMinutes() !== minute) throw new Error('Enter a valid date and time.');
  const desired: WallTime = { year, month, day, hour, minute };
  const offsets = new Set<number>();
  // Offsets can change around daylight-saving transitions.
  for (const days of [-2, -1, 0, 1, 2]) {
    const sample = localAsUtc + days * 86400000;
    const wall = wallTime(new Date(sample), timeZone);
    offsets.add(Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute) - sample);
  }
  const matches = new Set<number>();
  for (const offset of offsets) {
    const instant = localAsUtc - offset;
    const wall = wallTime(new Date(instant), timeZone);
    if (wall.year === desired.year && wall.month === desired.month &&
        wall.day === desired.day && wall.hour === desired.hour &&
        wall.minute === desired.minute) matches.add(instant);
  }
  if (!matches.size) throw new Error('This time does not exist in that timezone due to a daylight-saving change. Choose another time.');
  if (matches.size > 1) throw new Error('This time occurs twice due to a daylight-saving change. Choose an unambiguous time.');
  return new Date([...matches][0]).toISOString();
}

export function eventDate(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone,
  }).format(new Date(value));
}
