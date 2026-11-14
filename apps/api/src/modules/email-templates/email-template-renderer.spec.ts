import {
  defaultEmailTemplate, exampleTemplateContext, renderEventEmail,
  snapshotEmailTemplate, templateFromSnapshot, validateTemplateVariables,
} from './email-template-renderer';

describe('Sprint 10 structured email templates', () => {
  it('renders personalised invitation text and safe HTML', () => {
    const content = defaultEmailTemplate('INVITATION');
    const values = {
      ...exampleTemplateContext('<The Wedding>'),
      guest_name: '<script>alert(1)</script> & family',
      venue_name: 'Hall <East>',
      invitation_link: 'https://example.test/invite/abc123?guest=1&source=email',
    };
    const rendered = renderEventEmail(content, values);
    expect(rendered.subject).toContain('<The Wedding>');
    expect(rendered.subject).not.toContain('\n');
    expect(rendered.text).toContain(values.invitation_link);
    expect(rendered.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(rendered.html).toContain('Hall &lt;East&gt;');
    expect(rendered.html).not.toContain('<script>alert(1)</script>');
    expect(rendered.html).toContain('guest=1&amp;source=email');
    expect(rendered.html).toContain('href="https://example.test/invite/abc123');
    expect(rendered.html).toContain('<table role="presentation"');
  });

  it('rejects unknown and partial placeholders, and disallows raw links in email headers', () => {
    const original = defaultEmailTemplate('INVITATION');
    expect(validateTemplateVariables({ ...original, message: 'Hello {{evil_code}}' }))
      .toMatch(/Unsupported variable/);
    expect(validateTemplateVariables({ ...original, message: 'Hello {{guest_name' }))
      .toMatch(/Incomplete/);
    expect(validateTemplateVariables({
      ...original, subject: 'Subject {{invitation_link}}',
    })).toMatch(/cannot appear/);
    expect(validateTemplateVariables({
      ...original, preheader: '{{invitation_link}}',
    })).toMatch(/cannot appear/);
    expect(validateTemplateVariables({
      ...original, preheader: '{{ action_link }}',
    })).toMatch(/cannot appear/);
    expect(validateTemplateVariables({
      ...original, subject: '{{ invitation_link }}',
    })).toMatch(/cannot appear/);
    expect(validateTemplateVariables({
      ...original, accentColor: 'red;url(http://unsafe.test)',
    })).toMatch(/HEX/);
  });

  it('renders all three layouts without allowing arbitrary CSS', () => {
    for (const purpose of ['INVITATION', 'REMINDER', 'EVENT_UPDATE'] as const) {
      const content = defaultEmailTemplate(purpose);
      const draft = snapshotEmailTemplate(purpose, 2, content);
      expect(templateFromSnapshot(draft)).toEqual(draft);
      const rendered = renderEventEmail(content, exampleTemplateContext('Sample Event'));
      expect(rendered.html).toContain('InviteFlow'.toUpperCase());
      expect(rendered.text).toContain('https://example.invalid/invite/preview-only');
    }
    expect(() => templateFromSnapshot({ purpose: 'INVITATION', version: 1,
      ...defaultEmailTemplate('INVITATION'), backgroundColor: 'javascript:alert(1)',
    })).toThrow('INVALID_EMAIL_TEMPLATE_SNAPSHOT');
    expect(() => templateFromSnapshot({})).toThrow('INVALID_EMAIL_TEMPLATE_SNAPSHOT');
  });

  it('never serialises unexpected database fields into a frozen template snapshot', () => {
    const content = {
      ...defaultEmailTemplate('INVITATION'),
      id: 'secret-db-id', userEmail: 'private@example.test',
      token: 'never-store-a-token',
    };
    const frozen = snapshotEmailTemplate('INVITATION', 1, content);
    expect(JSON.stringify(frozen)).not.toContain('never-store-a-token');
    expect(JSON.stringify(frozen)).not.toContain('private@example.test');
    expect(JSON.stringify(frozen)).not.toContain('secret-db-id');
  });
});
