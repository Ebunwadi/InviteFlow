import {
  safeResendRecovery, SAFE_RESEND_WINDOW_MS,
} from './safe-resend-recovery';

describe('Sprint 20: safe Resend-only uncertain-message recovery', () => {
  const now = new Date('2026-12-05T12:00:00.000Z');
  const job = {
    status: 'REVIEW',
    attempts: 1,
    firstAttemptAt: new Date(now.getTime() - 5 * 60_000),
    nextAttemptAt: new Date(now.getTime() - 1),
    errorCode: 'PROVIDER_RESPONSE_UNKNOWN',
  };

  it('requeues an ambiguous Resend request only with opt-in and within the key window', () => {
    expect(safeResendRecovery(job, 'resend', true, now)).toBe(true);
    expect(safeResendRecovery({ ...job, errorCode: 'WORKER_INTERRUPTED' },
      'resend', true, now)).toBe(true);
    expect(safeResendRecovery({ ...job, errorCode: 'PROVIDER_HTTP_503' },
      'resend', true, now)).toBe(true);
  });

  it('rejects SMTP, disabled mode, expired keys and missing first-attempt evidence', () => {
    expect(safeResendRecovery(job, 'gmail', true, now)).toBe(false);
    expect(safeResendRecovery(job, 'preview', true, now)).toBe(false);
    expect(safeResendRecovery(job, 'resend', false, now)).toBe(false);
    expect(safeResendRecovery({ ...job, firstAttemptAt: null }, 'resend', true, now)).toBe(false);
    expect(safeResendRecovery({
      ...job, firstAttemptAt: new Date(now.getTime() - SAFE_RESEND_WINDOW_MS - 1),
    }, 'resend', true, now)).toBe(false);
    expect(safeResendRecovery({
      ...job, firstAttemptAt: new Date(now.getTime() + 1000),
    }, 'resend', true, now)).toBe(false);
    expect(safeResendRecovery({
      ...job, nextAttemptAt: new Date(now.getTime() + 1000),
    }, 'resend', true, now)).toBe(false);
  });

  it('fails closed for concurrent/payload-conflict responses and exhausted attempts', () => {
    expect(safeResendRecovery({
      ...job, status: 'FAILED',
    }, 'resend', true, now)).toBe(false);
    expect(safeResendRecovery({
      ...job, attempts: 3,
    }, 'resend', true, now)).toBe(false);
    expect(safeResendRecovery({
      ...job, errorCode: 'PROVIDER_HTTP_409',
    }, 'resend', true, now)).toBe(false);
    expect(safeResendRecovery({
      ...job, errorCode: 'SMTP_OUTCOME_UNKNOWN',
    }, 'resend', true, now)).toBe(false);
    expect(safeResendRecovery({
      ...job, errorCode: 'PROVIDER_HTTP_422',
    }, 'resend', true, now)).toBe(false);
  });
});
