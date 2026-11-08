import { BadRequestException } from '@nestjs/common';

/** IANA timezone IDs keep an international event consistent on display. */
export function assertTimeZone(timezone: string): void {
  try { new Intl.DateTimeFormat('en-GB', { timeZone: timezone }); }
  catch { throw new BadRequestException('timezone must be a valid IANA timezone, e.g. Europe/London'); }
}

/** An explicit offset prevents silently interpreting timestamps in server-local time. */
export function instant(value: string): Date {
  if (!/(Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    throw new BadRequestException('Datetime must include Z or an explicit timezone offset');
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new BadRequestException('Invalid datetime');
  return date;
}

export function validateWindow(startsAt: Date, endsAt: Date | null): void {
  if (endsAt && endsAt <= startsAt) throw new BadRequestException('Session end must be after its start');
}

export function titleSlug(title: string): string {
  return title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 65) || 'event';
}
