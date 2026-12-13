/**
 * Consistent, unambiguous date presentation across InviteFlow.
 * We deliberately do not change the ISO values sent to APIs or HTML's
 * datetime-local controls (those require a browser-defined input value).
 */
export function displayDate(
  value: string | Date | number, timeZone?: string,
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

export function displayDateTime(
  value: string | Date | number, timeZone?: string,
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}
