export type EmailDeliveryStatus =
  | 'QUEUED' | 'PROCESSING' | 'PREVIEWED' | 'ACCEPTED'
  | 'FAILED' | 'REVIEW' | 'CANCELLED';

export type EmailDelivery = {
  id: string;
  partyId: string;
  recipient: string;
  status: EmailDeliveryStatus;
  attempts: number;
  nextAttemptAt: string;
  providerId: string | null;
  errorCode: string | null;
  acceptedAt: string | null;
  createdAt: string;
};

export type EmailDeliverySettings = {
  mode: 'preview' | 'resend' | 'gmail';
  workerEnabled: boolean;
};

export const emailStatusDescriptions: Record<EmailDeliveryStatus, string> = {
  QUEUED: 'Queued for sending',
  PROCESSING: 'Worker processing',
  PREVIEWED: 'Preview only — no email was sent',
  ACCEPTED: 'Email provider accepted — awaiting recipient-mail-server confirmation',
  FAILED: 'Send failed — safe to retry',
  REVIEW: 'Check provider dashboard before retrying; delivery may have occurred',
  CANCELLED: 'Cancelled without sending',
};


export type EmailReceiptState = 'DELAYED' | 'DELIVERED' | 'FAILED' |
  'BOUNCED' | 'COMPLAINED';

export type EventEmailHistory = {
  id: string;
  category: 'INVITATION' | 'QR_PASS' | 'REMINDER' | 'EVENT_UPDATE' |
    'SUBSCRIPTION_CONFIRMATION' | 'SUBSCRIPTION_WELCOME' | 'TEAM_INVITATION';
  recipient: string;
  status: EmailDeliveryStatus;
  attempts: number;
  createdAt: string;
  errorCode: string | null;
  deliveryState: EmailReceiptState | null;
  deliveryUpdatedAt: string | null;
};

export const eventEmailCategoryLabels: Record<EventEmailHistory['category'], string> = {
  INVITATION: 'Personal invitation',
  QR_PASS: '48-hour entry pass',
  REMINDER: 'Event reminder',
  EVENT_UPDATE: 'Event update',
  SUBSCRIPTION_CONFIRMATION: 'Guest email confirmation',
  SUBSCRIPTION_WELCOME: 'Guest welcome',
  TEAM_INVITATION: 'Team invitation',
};

export const receiptStateLabels: Record<EmailReceiptState, string> = {
  DELAYED: 'Delayed at recipient mail server',
  DELIVERED: 'Delivered to recipient mail server',
  FAILED: 'Provider reported delivery failure',
  BOUNCED: 'Recipient mail server bounced the email',
  COMPLAINED: 'Recipient reported email as spam',
};
