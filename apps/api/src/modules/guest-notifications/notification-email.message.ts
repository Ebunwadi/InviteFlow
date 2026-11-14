import { escapeEmailHtml, publicInvitationUrl } from '../delivery/email-provider';
import type { GuestNotificationEmailKind } from '../../generated/prisma/client';
import { notificationActionToken } from './notification-token';

export function notificationActionUrl(
  action: 'CONFIRM' | 'UNSUBSCRIBE', token: string,
): string {
  const origin = new URL(publicInvitationUrl('origin-check')).origin;
  const path = action === 'CONFIRM' ? '/notifications/confirm' : '/notifications/unsubscribe';
  // Fragments never go to the server in GETs or into ordinary access logs.
  return new URL(path + '#token=' + encodeURIComponent(token), origin).toString();
}

export function notificationEmail(
  kind: GuestNotificationEmailKind, event: string, guest: string,
  links: { confirm?: string; rsvp?: string; unsubscribe: string },
): { subject: string; text: string; html: string } {
  const confirm = kind === 'CONFIRM';
  const subject = (confirm
    ? 'Confirm your email preferences for ' + event
    : 'Thank you for your RSVP — ' + event).replace(/[\r\n]+/g, ' ').slice(0, 200);
  const intro = confirm
    ? 'Thank you for responding to the invitation. You requested event emails. Please confirm that you own this email address to enable reminders and updates.'
    : 'Thank you for accepting the invitation! Your email preferences are now confirmed. You can change your RSVP or stop receiving event updates at any time.';
  const label = confirm ? 'Confirm my preferences' : 'View or change my RSVP';
  const actionUrl = confirm ? links.confirm : links.rsvp;
  if (!actionUrl) throw new Error('NOTIFICATION_MESSAGE_LINK_MISSING');
  const footer = confirm
    ? 'If you did not request these emails, do not confirm. You can cancel this request below.'
    : 'You can change your response before the RSVP deadline using your private invitation link.';
  const text = [
    'Hello ' + guest + ',', intro, label + ': ' + actionUrl,
    footer, 'Stop or cancel emails: ' + links.unsubscribe,
    'Please do not forward these private links.', 'InviteFlow',
  ].join('\n\n');
  const h = escapeEmailHtml;
  const html = '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#294235">' +
    '<p>Hello ' + h(guest) + ',</p>' +
    '<h1 style="font-family:Georgia,serif;color:#315c4a">' + h(event) + '</h1>' +
    '<p style="line-height:1.6">' + h(intro) + '</p>' +
    '<p><a href="' + h(actionUrl) + '" style="display:inline-block;background:#315c4a;color:white;padding:14px 20px;border-radius:8px;text-decoration:none">' + h(label) + '</a></p>' +
    '<p style="font-size:13px;color:#596b60">' + h(footer) + '</p>' +
    '<p><a href="' + h(links.unsubscribe) + '">Stop or cancel event emails</a></p>' +
    '<p style="font-size:12px;color:#6f8175">Do not forward your links. · InviteFlow</p></div>';
  return { subject, text, html };
}

export function notificationLinks(
  id: string, nonce: string,
  rsvpToken: string | null = null,
): { confirm?: string; rsvp?: string; unsubscribe: string } {
  return {
    confirm: notificationActionUrl('CONFIRM',
      notificationActionToken('CONFIRM', id, nonce)),
    ...(rsvpToken ? { rsvp: publicInvitationUrl(rsvpToken) } : {}),
    unsubscribe: notificationActionUrl('UNSUBSCRIBE',
      notificationActionToken('UNSUBSCRIBE', id, nonce)),
  };
}
