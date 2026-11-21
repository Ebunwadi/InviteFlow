export type EmailTemplatePurpose = 'INVITATION' | 'REMINDER' | 'EVENT_UPDATE' | 'GUEST_CONFIRMATION' | 'GUEST_WELCOME' | 'TEAM_INVITATION' | 'CHECK_IN_PASS' | 'CUSTOM';
export type EmailTemplateLayout = 'CLASSIC' | 'MINIMAL' | 'ELEGANT';

export type EmailTemplateData = {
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
export type EmailTemplateRecord = EmailTemplateData & {
  id: string | null;
  purpose: EmailTemplatePurpose;
  name: string;
  isActive: boolean;
  version: number;
  isCustom: boolean;
};
export type EmailTemplateWrite = EmailTemplateData & { expectedVersion: number };
export type EmailPreview = {
  purpose: EmailTemplatePurpose;
  subject: string;
  text: string;
  html: string;
  previewOnly: boolean;
};
export const TEMPLATE_PURPOSES: Array<{
  key: EmailTemplatePurpose; name: string; description: string;
  activeNow: boolean;
}> = [
  {
    key: 'INVITATION', name: 'Invitation',
    description: 'Personal invitation link and RSVP', activeNow: true,
  },
  {
    key: 'REMINDER', name: 'Reminder',
    description: 'Upcoming event reminder — delivery in a later sprint',
    activeNow: false,
  },
  {
    key: 'EVENT_UPDATE', name: 'Event update',
    description: 'Schedule or venue updates — delivery in a later sprint',
    activeNow: false,
  },
  {
    key: 'GUEST_CONFIRMATION', name: 'Guest email confirmation',
    description: 'Sent to a guest requesting event notifications',
    activeNow: true,
  },
  {
    key: 'GUEST_WELCOME', name: 'Guest welcome',
    description: 'Sent after confirming notification preferences',
    activeNow: true,
  },
  {
    key: 'TEAM_INVITATION', name: 'Team member invitation',
    description: 'Sent when an organiser invites a co-organiser or supervisor',
    activeNow: true,
  },
  {
    key: 'CHECK_IN_PASS', name: 'Guest QR entry pass',
    description: 'Automatically emailed 48 hours before each accepted session to verified reminder subscribers',
    activeNow: true,
  },
];
export const EMAIL_VARIABLES = [
  { variable: '{{guest_name}}', description: 'Party or guest name' },
  { variable: '{{event_name}}', description: 'Event title' },
  { variable: '{{event_date}}', description: 'First session date' },
  { variable: '{{venue_name}}', description: 'First session venue' },
  { variable: '{{invitation_link}}', description: 'Private action link (message/footer only)' },
  { variable: '{{action_link}}', description: 'Private button link for this email type' },
  { variable: '{{expires_in}}', description: 'Security email link lifetime' },
] as const;


/** Starting copy for an independent, top-level template, not a child of a
 * built-in invitation/reminder/update workflow. Organisers edit it afterwards. */
export const CUSTOM_TEMPLATE_STARTER: EmailTemplateData = {
  subject: 'A message about {{event_name}}',
  preheader: 'A personal message for {{guest_name}}',
  headline: 'A message for you',
  message: 'Hello {{guest_name}},\n\nWe wanted to share a message about {{event_name}}.\n\nAdd your own words here.',
  buttonText: 'View event details',
  footerText: 'Sent by the organiser of {{event_name}}.',
  layout: 'CLASSIC',
  accentColor: '#315c4a',
  backgroundColor: '#f5f2eb',
};
