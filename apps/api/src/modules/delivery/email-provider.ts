import { Injectable } from '@nestjs/common';
import nodemailer from 'nodemailer';

/** Only provider acceptance can be inferred from the POST /emails response;
 * delivery to the actual mailbox requires separately verified webhooks.
 */
export class EmailProviderError extends Error {
  constructor(public readonly httpStatus: number | null, message: string) {
    super(message);
    this.name = 'EmailProviderError';
  }
}

export type EmailDeliveryMode = 'preview' | 'resend' | 'gmail' | 'gmail_api';

export function deliveryMode(): EmailDeliveryMode {
  const configured = process.env.EMAIL_DELIVERY_MODE;
  return configured === 'gmail_api' || configured === 'resend' || configured === 'gmail' ? configured : 'preview';
}

export function publicInvitationUrl(token: string): string {
  const configured = process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000';
  const url = new URL(configured);
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  // Only Gmail SMTP in development may send actionable localhost links:
  // the recipient must open these links on the same computer.
  const localhostGmail = deliveryMode() === 'gmail' &&
    process.env.NODE_ENV === 'development' && url.protocol === 'http:' && local;
  if (deliveryMode() !== 'preview' && !localhostGmail &&
      (url.protocol !== 'https:' || local)) {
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

export type EmailInlineAttachment = {
  filename: string; content: Buffer; contentType: 'image/png'; cid: string;
};

@Injectable()
export class EmailProvider {
  /**
   * Preview mode does NOT make a network call; no real email is sent.
   * Resend uses stable idempotency keys. Gmail SMTP is test-only: SMTP cannot
   * guarantee idempotent delivery after disconnect, so ambiguous results require REVIEW.
   */
  async send(args: {
    idempotencyKey: string; to: string; subject: string; text: string; html: string;
    attachments?: EmailInlineAttachment[];
  }): Promise<{ outcome: 'PREVIEWED' | 'ACCEPTED'; providerId: string | null }> {
    if (deliveryMode() === 'preview') {
      return { outcome: 'PREVIEWED', providerId: null };
    }
    if (deliveryMode() === 'gmail_api') return this.sendGmailApi(args);
    if (deliveryMode() === 'gmail') {
      return this.sendGmail(args);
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
          ...(args.attachments?.length ? {
            attachments: args.attachments.map(item => ({
              filename: item.filename,
              content: item.content.toString('base64'),
              content_type: item.contentType,
              content_id: item.cid,
            })),
          } : {}),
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

  /** Staging only. Use Gmail's HTTPS send endpoint, never its SMTP port. */
  private async sendGmailApi(args: {
    to: string; subject: string; text: string; html: string;
    attachments?: EmailInlineAttachment[];
  }): Promise<{ outcome: 'ACCEPTED'; providerId: string }> {
    const sender = process.env.GMAIL_SENDER?.toLowerCase();
    const client = process.env.GMAIL_CLIENT_ID;
    const secret = process.env.GMAIL_CLIENT_SECRET;
    const refresh = process.env.GMAIL_REFRESH_TOKEN;
    if (!sender || !client || !secret || !refresh) {
      throw new EmailProviderError(400, 'GMAIL_API_NOT_CONFIGURED');
    }
    const allowed = (process.env.GMAIL_TEST_RECIPIENTS ?? sender)
      .split(',').map(email => email.trim().toLowerCase());
    if (!/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(args.to) ||
        !allowed.includes(args.to.toLowerCase())) {
      throw new EmailProviderError(403, 'GMAIL_TEST_RECIPIENT_REQUIRED');
    }
    // The local SMTP type declaration does not describe Nodemailer's stream transport.
    const compose = nodemailer.createTransport as unknown as (options: {
      streamTransport: true; buffer: true; newline: 'windows';
      disableFileAccess: true; disableUrlAccess: true;
    }) => { sendMail(message: object): Promise<{ message: Buffer }> };
    let raw: string;
    let access: string;
    try {
      const mime = await compose({
        streamTransport: true, buffer: true, newline: 'windows',
        disableFileAccess: true, disableUrlAccess: true,
      }).sendMail({
        from: { name: 'InviteFlow', address: sender }, to: { address: args.to },
        subject: args.subject, text: args.text, html: args.html,
        attachments: args.attachments?.map(item => ({ ...item, contentDisposition: 'inline' })),
      });
      raw = mime.message.toString('base64url');
      const token = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({ client_id: client, client_secret: secret,
          refresh_token: refresh, grant_type: 'refresh_token' }),
      });
      if (!token.ok) throw new Error();
      const auth: unknown = await token.json();
      if (!auth || typeof auth !== 'object' || !('access_token' in auth) ||
          typeof auth.access_token !== 'string' || !auth.access_token) throw new Error();
      access = auth.access_token;
    } catch {
      throw new EmailProviderError(400, 'GMAIL_PREPARATION_FAILED');
    }
    try {
      const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
        headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw }),
      });
      if (!response.ok && response.status < 500 && response.status !== 408) {
        throw new EmailProviderError(response.status, 'GMAIL_API_REJECTED');
      }
      if (!response.ok) throw new Error();
      const result: unknown = await response.json();
      if (!result || typeof result !== 'object' || !('id' in result) ||
          typeof result.id !== 'string' || !result.id) throw new Error();
      return { outcome: 'ACCEPTED', providerId: result.id.slice(0, 120) };
    } catch (error) {
      if (error instanceof EmailProviderError) throw error;
      // Gmail has no idempotency key. Leave uncertain sends for manual review.
      throw new EmailProviderError(null, 'GMAIL_API_OUTCOME_UNKNOWN');
    }
  }

  /**
   * Local/staging Gmail SMTP transport. Never use the account's ordinary
   * Google password; a Google app password or OAuth2 is required.
   *
   * SMTP acknowledgement is not evidence of final inbox delivery.
   * We never retry an uncertain SMTP result automatically.
   */
  private async sendGmail(args: {
    to: string; subject: string; text: string; html: string;
    attachments?: EmailInlineAttachment[];
  }): Promise<{ outcome: 'ACCEPTED'; providerId: string | null }> {
    if (process.env.NODE_ENV === 'production') {
      throw new EmailProviderError(400, 'GMAIL_ONLY_ALLOWED_FOR_TESTING');
    }
    const user = process.env.GMAIL_SMTP_USER?.trim().toLowerCase();
    const password = process.env.GMAIL_SMTP_APP_PASSWORD?.replace(/\s+/g, '');
    // Lock the sender to the authenticated Gmail address. No From spoofing.
    if (!user || !/^[a-z0-9.+_-]+@gmail\.com$/.test(user) ||
        !password || password.length < 16) {
      throw new EmailProviderError(400, 'GMAIL_SMTP_NOT_CONFIGURED');
    }
    const smtp = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 465, secure: true,
      auth: { user, pass: password },
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
      tls: { servername: 'smtp.gmail.com', rejectUnauthorized: true },
      disableFileAccess: true, disableUrlAccess: true,
    });
    try {
      const response = await smtp.sendMail({
        from: { name: 'InviteFlow', address: user },
        to: args.to, subject: args.subject, text: args.text, html: args.html,
        attachments: args.attachments?.map(item => ({
          filename: item.filename, content: item.content, contentType: item.contentType,
          cid: item.cid, contentDisposition: 'inline' as const,
        })),
      });
      if (!response.accepted.includes(args.to)) {
        throw new EmailProviderError(422, 'SMTP_RECIPIENT_REJECTED');
      }
      // Message IDs have a bounded database column; truncate as metadata only.
      return { outcome: 'ACCEPTED', providerId: response.messageId?.slice(0, 120) ?? null };
    } catch (error) {
      if (error instanceof EmailProviderError) throw error;
      // Authentication rejection is definite. Other SMTP outcomes may have
      // reached the recipient before the connection failed.
      if (typeof error === 'object' && error !== null && 'code' in error &&
          error.code === 'EAUTH') {
        throw new EmailProviderError(401, 'GMAIL_AUTH_REJECTED');
      }
      throw new EmailProviderError(null, 'SMTP_OUTCOME_UNKNOWN');
    } finally {
      smtp.close();
    }
  }

}
