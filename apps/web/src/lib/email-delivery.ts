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
  ACCEPTED: 'Email provider accepted (delivery not yet verified)',
  FAILED: 'Send failed — safe to retry',
  REVIEW: 'Check provider dashboard before retrying; delivery may have occurred',
  CANCELLED: 'Cancelled without sending',
};
