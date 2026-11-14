import { escapeEmailHtml, publicInvitationUrl } from '../delivery/email-provider';
import type { AccountActionPurpose } from '../../generated/prisma/client';

/**
 * URL fragment is never sent in an HTTP request or ordinary access log.
 * The browser reads it and submits the credential in a POST body only.
 */
export function accountActionUrl(purpose: AccountActionPurpose, token: string): string {
  // Reuse the same configured origin and HTTPS safety checks as invitations.
  const origin = new URL(publicInvitationUrl('origin-check')).origin;
  const path = purpose === 'VERIFY_EMAIL' ? '/verify-email' : '/reset-password';
  return new URL(path + '#token=' + encodeURIComponent(token), origin).toString();
}

export function accountActionEmail(
  purpose: AccountActionPurpose, displayName: string, link: string,
): { subject: string; text: string; html: string } {
  const verify = purpose === 'VERIFY_EMAIL';
  const subject = verify ? 'Verify your InviteFlow email' : 'Reset your InviteFlow password';
  const action = verify ? 'Verify email address' : 'Reset password';
  const explanation = verify
    ? 'Verify your organiser email address using this secure link. It expires in 24 hours.'
    : 'A password reset was requested for your InviteFlow account. This link expires in 1 hour.';
  const footer = 'If you did not request this, you can ignore this email. Never share this link.';
  return {
    subject,
    text: `Hello ${displayName},\n\n${explanation}\n\n${link}\n\n${footer}\n\nInviteFlow\n`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto">
      <p>Hello ${escapeEmailHtml(displayName)},</p>
      <h1 style="color:#244f42;font-family:Georgia,serif">${escapeEmailHtml(subject)}</h1>
      <p>${escapeEmailHtml(explanation)}</p>
      <p><a href="${escapeEmailHtml(link)}" style="display:inline-block;background:#244f42;color:white;padding:14px 20px;border-radius:8px;text-decoration:none">${escapeEmailHtml(action)}</a></p>
      <p style="color:#687b70;font-size:13px">${escapeEmailHtml(footer)}</p>
      <p>InviteFlow</p></div>`,
  };
}
