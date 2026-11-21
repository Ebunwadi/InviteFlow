/** Sprint 10 email templates: user text never becomes executable HTML or CSS. */
/** Built-in workflow categories are fixed; CUSTOM rows are independent cards. */
export const BUILT_IN_EMAIL_TEMPLATE_PURPOSES = [
  'INVITATION', 'REMINDER', 'EVENT_UPDATE', 'GUEST_CONFIRMATION',
  'GUEST_WELCOME', 'TEAM_INVITATION', 'CHECK_IN_PASS',
] as const;
export const EMAIL_TEMPLATE_PURPOSES = [...BUILT_IN_EMAIL_TEMPLATE_PURPOSES, 'CUSTOM'] as const;
export type EmailTemplatePurpose = typeof EMAIL_TEMPLATE_PURPOSES[number];
export const EMAIL_TEMPLATE_LAYOUTS = ['CLASSIC', 'MINIMAL', 'ELEGANT'] as const;
export type EmailTemplateLayout = typeof EMAIL_TEMPLATE_LAYOUTS[number];

export type EmailTemplateContent = {
  subject: string;
  preheader: string;
  headline: string;
  message: string;
  buttonText: string;
  footerText: string;
  layout: EmailTemplateLayout;
  accentColor: string;
  backgroundColor: string;
};
export type EmailTemplateDraft = EmailTemplateContent & {
  purpose: EmailTemplatePurpose | 'VERIFY_EMAIL' | 'RESET_PASSWORD';
  version: number;
};
export type EmailTemplateContext = {
  guest_name: string;
  event_name: string;
  event_date: string;
  venue_name: string;
  invitation_link: string;
  // The CTA always uses a trusted server-derived URL. Optional names make
  // verification/recovery/confirmation templates self-explanatory.
  action_link?: string;
  expires_in?: string;
};

export const EMAIL_TEMPLATE_VARIABLES = [
  'guest_name', 'event_name', 'event_date', 'venue_name',
  'invitation_link', 'action_link', 'expires_in',
] as const;

const variableSet = new Set<string>(EMAIL_TEMPLATE_VARIABLES);
const isHex = (value: string) => /^#[a-f0-9]{6}$/i.test(value);

/** Every event starts with editable built-in copy; no DB row until first save. */
export function defaultEmailTemplate(purpose: EmailTemplatePurpose): EmailTemplateContent {
  const common = {
    preheader: 'A message about {{event_name}}',
    layout: 'CLASSIC' as const,
    accentColor: '#315c4a',
    backgroundColor: '#f5f2eb',
  };
  if (purpose === 'CHECK_IN_PASS') return {
    ...common,
    subject: 'Your entry pass for {{event_name}}',
    preheader: 'Your QR and backup code are ready for {{event_name}}.',
    headline: 'Your entry pass is ready',
    message: 'Hello {{guest_name}},\n\nWe look forward to seeing you at {{event_name}} on {{event_date}}.\n\nPlease bring your QR code and backup code to {{venue_name}}. At the entrance, our team will check in each person who has arrived.',
    buttonText: 'View my entry pass',
    footerText: 'Keep your pass and special code private. They are valid for this event session only.',
  };
  if (purpose === 'TEAM_INVITATION') return {
    ...common,
    subject: 'Join the team for {{event_name}}',
    preheader: 'You have been invited to help organise {{event_name}}.',
    headline: 'You are invited to the event team',
    message: 'Hello!\n\nYou have been invited to help with {{event_name}} on InviteFlow. Open this private link to accept your role. If you do not have an account, you will be asked to choose your name and password.',
    buttonText: 'Accept my invitation',
    footerText: 'This private invitation expires in {{expires_in}}. Ignore this message if you were not expecting it.',
  };
  if (purpose === 'GUEST_CONFIRMATION') return {
    ...common,
    subject: 'Confirm your updates for {{event_name}}',
    preheader: 'Please confirm your email address before we send updates.',
    headline: 'One quick confirmation',
    message: 'Hello {{guest_name}},\n\nThank you for accepting our invitation to {{event_name}}. You requested email notifications. Please confirm this email address to activate your preferences.',
    buttonText: 'Confirm my email preferences',
    footerText: 'If you did not request emails, do not confirm. You can cancel this request below.',
  };
  if (purpose === 'GUEST_WELCOME') return {
    ...common,
    subject: 'Thanks for your RSVP — {{event_name}}',
    preheader: 'Your email preferences are confirmed.',
    headline: 'Thank you for saying yes!',
    message: 'Hello {{guest_name}},\n\nThank you for accepting our invitation to {{event_name}}! Your email preferences are confirmed. You can update your RSVP before the deadline using your private link.',
    buttonText: 'View or change my RSVP',
    footerText: 'You can stop receiving optional updates at any time using the link below.',
  };
  if (purpose === 'REMINDER') return {
    ...common,
    subject: 'Reminder: {{event_name}}',
    headline: 'We look forward to seeing you',
    message: 'Hello {{guest_name}},\n\nA friendly reminder about {{event_name}} on {{event_date}}.\n\n{{venue_name}}',
    buttonText: 'View your invitation',
    footerText: 'Please use your private invitation link. Do not forward it.',
  };
  if (purpose === 'CUSTOM') return {
    ...common,
    subject: 'A message about {{event_name}}',
    preheader: 'A personal message for {{guest_name}}',
    headline: 'A message for you',
    message: 'Hello {{guest_name}},\n\nWe wanted to share a message about {{event_name}}.\n\nAdd your own words here.',
    buttonText: 'View event details',
    footerText: 'Sent by the organiser of {{event_name}}.',
  };
  if (purpose === 'EVENT_UPDATE') return {
    ...common,
    subject: 'An update about {{event_name}}',
    headline: 'An important update',
    message: 'Hello {{guest_name}},\n\nWe have an update about {{event_name}}.\n\nPlease review your invitation for the latest details.',
    buttonText: 'View event details',
    footerText: 'You are receiving this message because you chose to get event updates.',
  };
  return {
    ...common,
    subject: "You're invited to {{event_name}}",
    preheader: 'A special invitation for {{guest_name}}',
    headline: "You're invited!",
    message: 'Hello {{guest_name}},\n\nWe would love for you to join us for {{event_name}} on {{event_date}}.\n\n{{venue_name}}\n\nWe hope you can celebrate with us!',
    buttonText: 'View invitation & RSVP',
    footerText: 'This private invitation link is intended for your party. Please do not forward it.',
  };
}

export function validateTemplateVariables(draft: EmailTemplateContent): string | null {
  const texts = [draft.subject, draft.preheader, draft.headline,
    draft.message, draft.buttonText, draft.footerText];
  for (const text of texts) {
    // Don't accept malformed/incomplete placeholders: never silently send
    // {{broken}} variables that an organiser expects to be replaced.
    const markers = text.match(/\{\{[^{}]*\}\}/g) ?? [];
    for (const marker of markers) {
      const key = marker.slice(2, -2).trim();
      if (!variableSet.has(key)) return 'Unsupported variable: ' + marker;
    }
    const leftover = text.replace(/\{\{[^{}]*\}\}/g, '');
    if (leftover.includes('{{') || leftover.includes('}}')) return 'Incomplete email variable';
  }
  // Match both {{action_link}} and {{ action_link }}. Whitespace cannot be
  // used to hide bearer credentials in subject lines or inbox snippets.
  if (/\{\{\s*(?:invitation_link|action_link)\s*\}\}/.test(
    draft.subject + '\n' + draft.preheader,
  )) {
    return 'Private action links cannot appear in the email subject or preheader';
  }
  if (!EMAIL_TEMPLATE_LAYOUTS.includes(draft.layout) ||
      !isHex(draft.accentColor) || !isHex(draft.backgroundColor)) {
    return 'Use a supported layout and six-digit HEX colours';
  }
  return null;
}

function escapeHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function interpolate(text: string, values: EmailTemplateContext): string {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g,
    (_match: string, key: string) => values[key as keyof EmailTemplateContext] ?? '');
}
function normaliseHeading(text: string): string {
  return text.replace(/[\r\n\t]+/g, ' ').trim();
}

/** Frozen, JSON-serialisable editable values, NOT tokens or contact PII. */
export function snapshotEmailTemplate(
  purpose: EmailTemplateDraft['purpose'], version: number, content: EmailTemplateContent,
): EmailTemplateDraft {
  return {
    purpose, version,
    subject: content.subject, preheader: content.preheader,
    headline: content.headline, message: content.message,
    buttonText: content.buttonText, footerText: content.footerText,
    layout: content.layout, accentColor: content.accentColor,
    backgroundColor: content.backgroundColor,
  };
}

export function templateFromSnapshot(snapshot: unknown): EmailTemplateDraft {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new Error('INVALID_EMAIL_TEMPLATE_SNAPSHOT');
  }
  const x = snapshot as Record<string, unknown>;
  if (![...EMAIL_TEMPLATE_PURPOSES, 'VERIFY_EMAIL', 'RESET_PASSWORD'].includes(x.purpose as EmailTemplatePurpose) ||
      !Number.isInteger(x.version) || Number(x.version) < 0) {
    throw new Error('INVALID_EMAIL_TEMPLATE_SNAPSHOT');
  }
  const keys: (keyof EmailTemplateContent)[] = [
    'subject', 'preheader', 'headline', 'message',
    'buttonText', 'footerText', 'layout', 'accentColor', 'backgroundColor',
  ];
  if (keys.some(key => typeof x[key] !== 'string')) {
    throw new Error('INVALID_EMAIL_TEMPLATE_SNAPSHOT');
  }
  const content = x as unknown as EmailTemplateContent;
  if (validateTemplateVariables(content) !== null) {
    throw new Error('INVALID_EMAIL_TEMPLATE_SNAPSHOT');
  }
  return x as unknown as EmailTemplateDraft;
}

export function renderEventEmail(
  template: EmailTemplateContent, values: EmailTemplateContext,
): { subject: string; text: string; html: string } {
  const error = validateTemplateVariables(template);
  if (error) throw new Error(error);
  // Resolve the trusted CTA alias for all workflows. An editable
  // {{action_link}} must not become empty for an ordinary invitation.
  const bindings = {
    ...values, action_link: values.action_link || values.invitation_link,
  };
  // We encode *after* interpolation so guest/event text cannot inject tags.
  const subject = normaliseHeading(interpolate(template.subject, bindings)).slice(0, 200);
  const preheader = escapeHtml(interpolate(template.preheader, bindings));
  const headline = escapeHtml(interpolate(template.headline, bindings));
  const label = escapeHtml(interpolate(template.buttonText, bindings));
  const footer = escapeHtml(interpolate(template.footerText, bindings));
  const body = interpolate(template.message, bindings);
  const paragraphs = body.split(/\n\s*\n/g).map(p =>
    '<p style="margin:0 0 16px;line-height:1.65">' +
    escapeHtml(p).replace(/\r?\n/g, '<br>') + '</p>').join('');
  const colour = template.accentColor;
  const paper = template.backgroundColor;
  const serif = template.layout === 'ELEGANT' ? 'Georgia,serif' : 'Arial,sans-serif';
  const contentPadding = template.layout === 'MINIMAL' ? '26px' : '38px';
  const borderRadius = template.layout === 'MINIMAL' ? '0px' : '14px';
  const url = escapeHtml(bindings.action_link);
  // Email-safe table layout, inline CSS, and a fixed CTA URL. No user HTML.
  const html = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;background-color:', paper, ';font-family:Arial,sans-serif">',
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0">',
    preheader, '</div>',
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0"',
    ' style="width:100%;max-width:600px;margin:auto;background:#fff;border-radius:',
    borderRadius, ';border-collapse:separate">',
    '<tr><td style="padding:', contentPadding, ';color:#28342d">',
    '<p style="font-size:12px;letter-spacing:3px;text-transform:uppercase;color:',
    colour, ';font-weight:700">INVITEFLOW</p>',
    '<h1 style="font-family:', serif, ';font-size:32px;line-height:1.2;color:',
    colour, ';margin:22px 0">', headline, '</h1>',
    '<div style="font-size:15px;color:#37443b">', paragraphs, '</div>',
    '<p style="margin:25px 0"><a href="', url,
    '" style="display:inline-block;background:', colour,
    ';color:#fff;padding:15px 20px;text-decoration:none;border-radius:7px;font-weight:bold">',
    label, '</a></p>',
    '<p style="color:#6a736e;font-size:12px;line-height:1.5">',
    footer, '</p></td></tr></table></body></html>',
  ].join('');
  const text = [
    interpolate(template.headline, bindings),
    body,
    interpolate(template.buttonText, bindings) + ': ' + bindings.action_link,
    interpolate(template.footerText, bindings),
    'InviteFlow',
  ].join('\n\n');
  return { subject, text, html };
}

/** Build safe copy previews without mailing a real recipient or storing a token. */
export function exampleTemplateContext(eventName: string): EmailTemplateContext {
  return {
    guest_name: 'Ada & Family',
    event_name: eventName,
    event_date: 'Saturday, 10 April 2027',
    venue_name: 'The Celebration Hall',
    invitation_link: 'https://example.invalid/invite/preview-only',
  };
}
