import { defaultEmailTemplate } from '../email-templates/email-template-renderer';
import { renderGuestWorkflowEmail } from './guest-email-template';

describe('configurable guest lifecycle emails', () => {
  const context = {
    guest_name: '<Ada>', event_name: 'A & B', event_date: 'Saturday',
    venue_name: 'The Hall', invitation_link: '',
  };
  const links = {
    confirm: 'https://example.test/notifications/confirm#token=private',
    rsvp: 'https://example.test/invite/private',
    unsubscribe: 'https://example.test/notifications/unsubscribe#token=secret',
  };
  it('always displays secure confirmation and an opt-out link', () => {
    const t = {
      ...defaultEmailTemplate('GUEST_CONFIRMATION'),
      subject: 'Our own confirmation for {{guest_name}}',
      footerText: 'Thanks for visiting.',
    };
    const m = renderGuestWorkflowEmail('CONFIRM', t, context, links);
    expect(m.subject).toBe('Our own confirmation for <Ada>');
    expect(m.html).toContain('&lt;Ada&gt;');
    expect(m.html).not.toContain('<Ada>');
    expect(m.html).toContain('href="' + links.confirm + '"');
    expect(m.text).toContain('48 hours');
    expect(m.text).toContain('Stop or cancel event emails');
    expect(m.text).toContain(links.unsubscribe);
    expect(m.text).not.toContain(links.rsvp);
  });

  it('keeps RSVP CTA and unsubscribe even if organiser strips all footer text', () => {
    const t = { ...defaultEmailTemplate('GUEST_WELCOME'), footerText: 'Regards.' };
    const m = renderGuestWorkflowEmail('WELCOME', t, context, links);
    expect(m.text).toContain(links.rsvp);
    expect(m.text).toContain(links.unsubscribe);
    expect(m.html).toContain('href="' + links.rsvp + '"');
    expect(m.html).toContain('href="' + links.unsubscribe + '"');
  });
});
