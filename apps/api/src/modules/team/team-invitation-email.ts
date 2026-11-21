import { escapeEmailHtml } from '../delivery/email-provider';
import {
  renderEventEmail, type EmailTemplateContent,
} from '../email-templates/email-template-renderer';

/** Render trusted action URL outside organiser-editable content. */
export function renderTeamInvitationEmail(
  template: EmailTemplateContent, eventName: string, link: string,
) {
  const message = renderEventEmail(template, {
    guest_name: 'Team member',
    event_name: eventName, event_date: '', venue_name: '',
    invitation_link: link, action_link: link, expires_in: '7 days',
  });
  const notice = 'This invitation expires after 7 days and is intended only for the email address ' +
    'that received it. Opening the link does not join the team: choose a name and password ' +
    'if you are new to InviteFlow, or sign in to your existing account, then explicitly accept. ' +
    'Ignore this invitation if unexpected; do not forward the private link.';
  return {
    ...message,
    text: message.text + '\n\n' + notice,
    html: message.html.replace('</body></html>',
      '<p style="max-width:600px;margin:20px auto;font:12px Arial,sans-serif;color:#596b60">' +
      escapeEmailHtml(notice) + '</p></body></html>'),
  };
}
