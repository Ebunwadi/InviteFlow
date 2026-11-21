import { createHmac, timingSafeEqual } from 'node:crypto';

export type TwilioHookKind = 'status' | 'inbound';

/**
 * The callback's canonical public URL is configured server-side, never
 * reconstructed from untrusted Host / X-Forwarded-* request headers.
 * Twilio signs the EXACT URL it requested, followed by all sorted form
 * parameters. The public Next.js proxy must preserve this route.
 */
export function twilioWebhookUrl(kind: TwilioHookKind): string {
  const origin = new URL(process.env.PUBLIC_WEB_URL ?? '');
  if (origin.protocol !== 'https:' || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash ||
      !origin.hostname.includes('.') ||
      ['localhost', '127.0.0.1'].includes(origin.hostname)) {
    throw new Error('Twilio webhook URL requires a public HTTPS origin');
  }
  return new URL('/api/v1/webhooks/twilio/' + kind, origin).toString();
}

export function safeTwilioForm(body: unknown): Record<string, string> | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const values = body as Record<string, unknown>;
  const keys = Object.keys(values);
  // Twilio may add parameters over time; reject malformed, nested and
  // oversized payloads but do not hardcode an allowlist of known field names.
  if (keys.length < 2 || keys.length > 100 ||
      keys.some(key => !/^[A-Za-z0-9_]{1,80}$/.test(key) ||
        typeof values[key] !== 'string' || (values[key] as string).length > 4096)) {
    return null;
  }
  return values as Record<string, string>;
}

/** Constant-time verification of Twilio's form-webhook HMAC-SHA1 signature. */
export function verifyTwilioWebhook(
  kind: TwilioHookKind, header: unknown, form: unknown,
): form is Record<string, string> {
  if (process.env.PHONE_MESSAGING_MODE !== 'twilio') return false;
  const token = process.env.TWILIO_AUTH_TOKEN ?? '';
  if (!token || typeof header !== 'string' ||
      !/^[A-Za-z0-9+/]{27}=$/.test(header)) return false;
  const data = safeTwilioForm(form);
  if (!data) return false;
  let url: string;
  try { url = twilioWebhookUrl(kind); }
  catch { return false; }
  const signed = url + Object.keys(data).sort()
    .map(key => key + data[key]).join('');
  const supplied = Buffer.from(header, 'base64');
  const expected = createHmac('sha1', token).update(signed).digest();
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
