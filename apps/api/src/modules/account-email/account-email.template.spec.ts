import { defaultAccountTemplate, renderAccountTemplate } from './account-email.template';
import {
  snapshotEmailTemplate, templateFromSnapshot, validateTemplateVariables,
} from '../email-templates/email-template-renderer';

describe('editable account security email copy', () => {
  it('uses a system-controlled CTA, expiry disclosure and abuse warning', () => {
    for (const purpose of ['VERIFY_EMAIL', 'RESET_PASSWORD'] as const) {
      const template = {
        ...defaultAccountTemplate(purpose),
        headline: 'Hello, {{guest_name}}',
        message: 'Please follow the button for {{event_name}}.',
        footerText: 'Warm regards!',
        buttonText: 'Secure action',
      };
      const url = 'https://example.test/action#token=private';
      const email = renderAccountTemplate(purpose, template, '<Admin>', url);
      expect(email.html).toContain('Hello, &lt;Admin&gt;');
      expect(email.html).not.toContain('<Admin>');
      expect(email.html).toContain('href="' + url + '"');
      expect(email.html).toContain('Security notice:');
      expect(email.text).toContain('If you did not request this message');
      expect(email.text).toContain(purpose === 'VERIFY_EMAIL' ? '24 hours' : '1 hour');
      const snapshot = snapshotEmailTemplate(purpose, 2, template);
      expect(templateFromSnapshot(snapshot)).toEqual(snapshot);
      expect(JSON.stringify(snapshot)).not.toContain('token=private');
    }
  });

  it('rejects arbitrary placeholders, malicious colours, and bearer tokens in subjects', () => {
    const t = defaultAccountTemplate('VERIFY_EMAIL');
    expect(validateTemplateVariables({ ...t, subject: 'Link {{action_link}}' }))
      .toMatch(/cannot appear/);
    expect(validateTemplateVariables({ ...t, backgroundColor: 'red!important' }))
      .toMatch(/HEX/);
    expect(validateTemplateVariables({ ...t, message: 'Hi {{unknown_secret}}' }))
      .toMatch(/Unsupported variable/);
  });
});
