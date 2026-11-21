import { escapeEmailHtml } from '../delivery/email-provider';
import {
  renderEventEmail, type EmailTemplateContent,
} from '../email-templates/email-template-renderer';

const QR_CID = 'inviteflow-entry-pass';

export const CHECK_IN_QR_CID = QR_CID;

/**
 * Organisers edit all prose and styling via the existing studio, but cannot
 * accidentally remove the QR, backup code or private safety guidance.
 * These fields are appended by trusted backend code, never via HTML from a
 * writable template or a user-supplied URL.
 */
export function renderCheckInPassEmail(
  template: EmailTemplateContent,
  context: {
    guestName: string; eventName: string; date: string; venue: string;
    invitationUrl: string; code: string; acceptedNames: string[];
  },
) {
  const message = renderEventEmail(template, {
    guest_name: context.guestName, event_name: context.eventName,
    event_date: context.date, venue_name: context.venue,
    invitation_link: context.invitationUrl, action_link: context.invitationUrl,
  });
  const audience = context.acceptedNames.join(', ');
  const safety = 'This QR and backup code are private, intended only for ' +
    'your accepted party members for this session. Show them to a gate ' +
    'supervisor; each attending guest is checked in individually. ' +
    'Do not forward this email.';
  const content = [
    '<div style="max-width:560px;margin:24px auto;padding:16px;text-align:center;',
    'background:#fff;border:1px solid #d8e3da;border-radius:12px">',
    '<p style="font:600 15px Arial;color:#315c4a">Your QR entry pass</p>',
    '<img src="cid:', QR_CID, '" width="222" height="222" ',
    'alt="Private QR entry pass. Use the backup special code if the image is hidden." ',
    'style="display:block;width:222px;height:222px;margin:12px auto" />',
    '<p style="font:12px Arial;color:#687b70">Backup special code</p>',
    '<p style="font:bold 21px monospace;letter-spacing:2px">',
    escapeEmailHtml(context.code), '</p>',
    '<p style="font:13px Arial;color:#37443b">Accepted guests: ',
    escapeEmailHtml(audience), '</p>',
    '<p style="font:12px Arial;color:#687b70">',
    escapeEmailHtml(safety), '</p></div>',
  ].join('');
  return {
    ...message,
    text: message.text +
      '\n\nBackup special code: ' + context.code +
      '\nAccepted attendees for this session: ' + audience +
      '\n\n' + safety,
    html: message.html.replace('</body></html>', content + '</body></html>'),
  };
}
