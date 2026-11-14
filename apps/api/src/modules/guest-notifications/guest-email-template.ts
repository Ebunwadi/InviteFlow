import { escapeEmailHtml } from '../delivery/email-provider';
import {
  renderEventEmail,
} from '../email-templates/email-template-renderer';
import type {
  EmailTemplateContent, EmailTemplateContext,
} from '../email-templates/email-template-renderer';

/**
 * User-controlled text goes through the strict escaped template renderer.
 * The actual CTA, unsubscribe link and legally important consent disclosure
 * remain server-controlled, regardless of how the organiser edits the copy.
 */
export function renderGuestWorkflowEmail(
  kind: 'CONFIRM' | 'WELCOME',
  template: EmailTemplateContent,
  context: EmailTemplateContext,
  links: { confirm?: string; rsvp?: string; unsubscribe: string },
) {
  const actionLink = kind === 'CONFIRM' ? links.confirm : links.rsvp;
  if (!actionLink) throw new Error('GUEST_WORKFLOW_ACTION_LINK_MISSING');
  const message = renderEventEmail(template, {
    ...context, action_link: actionLink, invitation_link: actionLink,
    expires_in: kind === 'CONFIRM' ? '48 hours' : '',
  });
  const notice = kind === 'CONFIRM'
    ? 'Please confirm your email address to activate optional event notifications. ' +
      'The confirmation link expires in 48 hours. If you did not request this, do not confirm.'
    : 'You can change your RSVP before the event deadline using your private invitation link.';
  const stop = 'Stop or cancel event emails';
  return {
    ...message,
    text: message.text + '\n\n' + notice + '\n\n' +
      stop + ': ' + links.unsubscribe + '\n\nPlease do not forward private links.',
    html: message.html.replace('</body></html>',
      '<p style="font:12px Arial,sans-serif;max-width:600px;margin:18px auto;color:#53695b">' +
      escapeEmailHtml(notice) + '</p>' +
      '<p style="font:13px Arial,sans-serif;max-width:600px;margin:12px auto">' +
      '<a href="' + escapeEmailHtml(links.unsubscribe) + '">' + stop + '</a></p>' +
      '</body></html>'),
  };
}
