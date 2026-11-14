import type { AccountActionPurpose } from '../../generated/prisma/client';
import {
  renderEventEmail, validateTemplateVariables,
} from '../email-templates/email-template-renderer';
import type { EmailTemplateContent } from '../email-templates/email-template-renderer';
import { escapeEmailHtml } from '../delivery/email-provider';

export function defaultAccountTemplate(purpose: AccountActionPurpose): EmailTemplateContent {
  const common = {
    layout: 'CLASSIC' as const,
    accentColor: '#315c4a', backgroundColor: '#f5f2eb',
  };
  if (purpose === 'VERIFY_EMAIL') return {
    ...common,
    subject: 'Verify your InviteFlow email',
    preheader: 'Secure your account by confirming your email address.',
    headline: 'Welcome to InviteFlow',
    message: 'Hello {{guest_name}},\n\nThanks for joining InviteFlow! Please verify your email address so we know it belongs to you.',
    buttonText: 'Verify email address',
    footerText: 'This secure link will expire in {{expires_in}}.',
  };
  return {
    ...common,
    subject: 'Reset your InviteFlow password',
    preheader: 'Secure password recovery instructions for your account.',
    headline: 'Reset your password',
    message: 'Hello {{guest_name}},\n\nWe received a password-reset request for your InviteFlow account. Use the button below to set a new password.',
    buttonText: 'Reset password',
    footerText: 'If you did not request a password reset, you can safely ignore this email.',
  };
}

/**
 * Organiser-written content cannot remove the system-managed action button,
 * expiration notice or guidance about unsolicited security requests.
 */
export function renderAccountTemplate(
  purpose: AccountActionPurpose, content: EmailTemplateContent,
  displayName: string, link: string,
) {
  const error = validateTemplateVariables(content);
  if (error) throw new Error(error);
  const expiry = purpose === 'VERIFY_EMAIL' ? '24 hours' : '1 hour';
  const rendered = renderEventEmail(content, {
    guest_name: displayName, event_name: 'InviteFlow',
    venue_name: '', event_date: '', expires_in: expiry,
    invitation_link: link, action_link: link,
  });
  const warning = 'Security notice: This link expires in ' + expiry +
    '. If you did not request this message, ignore it. Never share your private security link.';
  return {
    ...rendered,
    text: rendered.text + '\n\n' + warning,
    html: rendered.html.replace('</body></html>',
      '<p style="max-width:600px;margin:20px auto;font:12px Arial,sans-serif;color:#596b60">' +
      escapeEmailHtml(warning) + '</p></body></html>'),
  };
}
