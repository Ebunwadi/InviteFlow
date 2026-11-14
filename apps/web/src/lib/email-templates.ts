export type EmailTemplatePurpose = 'INVITATION' | 'REMINDER' | 'EVENT_UPDATE';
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
];
export const EMAIL_VARIABLES = [
  { variable: '{{guest_name}}', description: 'Party or guest name' },
  { variable: '{{event_name}}', description: 'Event title' },
  { variable: '{{event_date}}', description: 'First session date' },
  { variable: '{{venue_name}}', description: 'First session venue' },
  { variable: '{{invitation_link}}', description: 'Private link (message/footer only)' },
] as const;
