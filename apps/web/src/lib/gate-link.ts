const token = /^C1\.[\w-]{22}\.[\w-]{22}$/;
const route = /^\/dashboard\/events\/([\da-f-]{36})\/check-in#([\da-f-]{36})\/(.+)$/i;

export function gateLink(path: string) {
  const match = route.exec(path);
  if (!match || !token.test(match[3])) return null;
  return { eventId: match[1], sessionId: match[2], credential: match[3] };
}

export function gateCredential(value: string) {
  const raw = value.trim();
  if (token.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (url.origin === window.location.origin) {
      return gateLink(url.pathname + url.hash)?.credential ?? null;
    }
  } catch { /* Hand-entered backup codes are checked separately. */ }
  return null;
}
