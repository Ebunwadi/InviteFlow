import { Injectable } from '@nestjs/common';

/** Only provider acceptance can be inferred from the POST /emails response;
 * delivery to the actual mailbox requires separately verified webhooks.
 */
export class EmailProviderError extends Error {
  constructor(public readonly httpStatus: number | null, message: string) {
    super(message);
    this.name = 'EmailProviderError';
  }
}

export function deliveryMode(): 'preview' | 'resend' {
  return process.env.EMAIL_DELIVERY_MODE === 'resend' ? 'resend' : 'preview';
}

export function publicInvitationUrl(token: string): string {
  const configured = process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000';
  const url = new URL(configured);
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (deliveryMode() === 'resend' && (url.protocol !== 'https:' || local)) {
    throw new Error('Real email delivery requires a public HTTPS invitation URL');
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('PUBLIC_WEB_URL must use HTTPS (except for local development)');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('PUBLIC_WEB_URL must be a public origin without credentials or query');
  }
  return new URL('/invite/' + token, url.origin).toString();
}

export function escapeEmailHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function invitationEmail(title: string, party: string, link: string) {
  const subject = 'Your invitation: ' + title;
  const text = `Hello ${party},\n\nYou are invited to ${title}.\n\nView your private invitation and RSVP here:\n${link}\n\nPlease keep this link private. It is intended for your party.\n\nInviteFlow\n`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto">
    <p>Hello ${escapeEmailHtml(party)},</p>
    <h1 style="color:#244f42;font-family:Georgia,serif">${escapeEmailHtml(title)}</h1>
    <p>You're invited! Open your private invitation and respond using this link:</p>
    <p><a href="${escapeEmailHtml(link)}" style="display:inline-block;background:#244f42;color:#fff;padding:14px 20px;border-radius:8px;text-decoration:none">View invitation &amp; RSVP</a></p>
    <p style="font-size:13px;color:#687b70">This personal link is intended for your party. Please do not forward it.</p>
    <p style="font-size:13px;color:#687b70">InviteFlow</p>
    </div>`;
  return { subject, text, html };
}

@Injectable()
export class EmailProvider {
  /**
   * Preview mode does NOT make a network call; no real email is sent.
   * Production mode uses Resend's API with a stable idempotency key.
   */
  async send(args: {
    idempotencyKey: string; to: string; subject: string; text: string; html: string;
  }): Promise<{ outcome: 'PREVIEWED' | 'ACCEPTED'; providerId: string | null }> {
    if (deliveryMode() === 'preview') {
      return { outcome: 'PREVIEWED', providerId: null };
    }
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    if (!apiKey || !from) {
      throw new EmailProviderError(400, 'EMAIL_PROVIDER_NOT_CONFIGURED');
    }
    let response: Response;
    try {
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
          'Idempotency-Key': args.idempotencyKey,
        },
        body: JSON.stringify({
          from, to: [args.to], subject: args.subject,
          text: args.text, html: args.html,
        }),
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      // The provider may have received the email before a timeout/disconnect.
      // Do NOT automatically retry this ambiguous result.
      throw new EmailProviderError(null, 'PROVIDER_RESPONSE_UNKNOWN');
    }
    if (!response.ok) {
      // Do not log remote error response bodies: they may contain PII.
      throw new EmailProviderError(response.status, 'PROVIDER_HTTP_' + response.status);
    }
    const data: unknown = await response.json().catch(() => null);
    if (!data || typeof data !== 'object' || !('id' in data) ||
        typeof data.id !== 'string') {
      throw new EmailProviderError(null, 'PROVIDER_RESPONSE_UNKNOWN');
    }
    return { outcome: 'ACCEPTED', providerId: data.id };
  }
}
