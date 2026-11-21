import { defaultEmailTemplate } from '../email-templates/email-template-renderer';
import { renderCheckInPassEmail } from './check-in-delivery.message';

describe('editable check-in mail with mandatory safe pass content', () => {
  it('escapes guest names and forces a private QR + fallback code into the message', () => {
    const mail = renderCheckInPassEmail(defaultEmailTemplate('CHECK_IN_PASS'), {
      guestName: 'Ada <Family>',
      eventName: 'Ceremony & Celebration',
      date: 'Friday, 10 April, 10:00',
      venue: 'Wedding venue',
      invitationUrl: 'https://example.test/invite/secret',
      code: 'G23456789ABCD',
      acceptedNames: ['Ada <script>alert(1)</script>', 'Plus One'],
    });
    expect(mail.subject).toContain('Ceremony & Celebration');
    expect(mail.text).toContain('G23456789ABCD');
    expect(mail.html).toContain('cid:inviteflow-entry-pass');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('G23456789ABCD');
    expect(mail.html).toContain('https://example.test/invite/secret');
    expect(mail.html).not.toContain('email@example.test');
  });
});
