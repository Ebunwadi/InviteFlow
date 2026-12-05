import type { EmailDeliveryMode } from './email-provider';

const SAFE_CODES = new Set([
  'PROVIDER_RESPONSE_UNKNOWN',
  'PROVIDER_HTTP_500', 'PROVIDER_HTTP_502',
  'PROVIDER_HTTP_503', 'PROVIDER_HTTP_504',
  'WORKER_INTERRUPTED',
]);

export const SAFE_RESEND_WINDOW_MS = 20 * 60 * 60_000;
export const MAX_SAFE_RESEND_ATTEMPTS = 3;

/**
 * Resend deduplicates the same (stable key + identical request) for 24 hours.
 * We allow ambiguous retry only within 20 hours of the first attempt,
 * for known uncertainty classes and with an explicit feature flag.
 *
 * No Gmail/SMTP recovery, no expired/missing attempt timestamp, no retry of
 * provider 409 payload conflicts, and no blanket retry of unknown providers.
 */
export function safeResendRecovery(
  job: {
    status: string; attempts: number; firstAttemptAt: Date | null;
    nextAttemptAt: Date; errorCode: string | null;
  },
  mode: EmailDeliveryMode,
  enabled: boolean,
  now = new Date(),
): boolean {
  if (!enabled || mode !== 'resend' || job.status !== 'REVIEW' ||
      job.attempts >= MAX_SAFE_RESEND_ATTEMPTS ||
      !job.firstAttemptAt || !job.errorCode ||
      !SAFE_CODES.has(job.errorCode) || job.nextAttemptAt > now) return false;
  const elapsed = now.getTime() - job.firstAttemptAt.getTime();
  return elapsed >= 0 && elapsed < SAFE_RESEND_WINDOW_MS;
}
export const RESEND_RECOVERABLE_CODES = [...SAFE_CODES];
