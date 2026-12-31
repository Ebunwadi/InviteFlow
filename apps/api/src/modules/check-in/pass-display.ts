/** Keep the credential in a fragment, away from HTTP request paths. */
export function gateUrl(eventId: string, sessionId: string, qr: string) {
  const origin = process.env.PUBLIC_WEB_URL || 'http://localhost:3000';
  return new URL('/dashboard/events/' + eventId + '/check-in#' + sessionId + '/' + qr, origin).href;
}

export const seating = { select: {
  sessionId: true, table: { select: { name: true } },
} } as const;

export function tableFor(attendee: {
  seatingAssignments?: Array<{ sessionId: string; table: { name: string } }>;
}, sessionId: string) {
  return attendee.seatingAssignments?.find(row => row.sessionId === sessionId)?.table.name ?? null;
}
