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
  id: string;
  title: string;
  slug: string;
  description: string | null;
  type: EventKind;
  status: EventStatus;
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

/** Browser-local date input value; the API always receives explicit UTC. */
export function toLocalInput(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function eventDate(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone,
  }).format(new Date(value));
}
