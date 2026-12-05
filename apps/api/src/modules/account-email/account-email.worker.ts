import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EmailProvider, EmailProviderError, deliveryMode } from '../delivery/email-provider';
import {
  RESEND_RECOVERABLE_CODES, SAFE_RESEND_WINDOW_MS,
  safeResendRecovery,
} from '../delivery/safe-resend-recovery';
import { actionToken, actionTokenHash } from './account-token';
import { accountActionEmail, accountActionUrl } from './account-email.message';
import { templateFromSnapshot } from '../email-templates/email-template-renderer';
import { renderAccountTemplate } from './account-email.template';

const LEASE_MS = 90_000;
const MAX_ATTEMPTS = 3;

/** Independent durable queue for password resets and verification emails. */
@Injectable()
export class AccountEmailWorker implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(AccountEmailWorker.name);
  private interval?: ReturnType<typeof setInterval>;
  private processing = false;

  constructor(private readonly db: PrismaService, private readonly provider: EmailProvider) {}

  onModuleInit() {
    if (process.env.EMAIL_WORKER_ENABLED !== 'true') return;
    this.interval = setInterval(() => {
      void this.processNext().catch(() => {
        // Never log credentials, URLs, recipients or provider response bodies.
        this.log.error('Account mail worker tick failed');
      });
    }, 3_000);
    this.interval.unref?.();
  }

  onModuleDestroy() { if (this.interval) clearInterval(this.interval); }

  async processNext(): Promise<boolean> {
    if (this.processing) return false;
    this.processing = true;
    try {
      // A crashed worker could have sent the message. No blind resends.
      const recoveryNow = new Date();
      await this.db.accountEmailJob.updateMany({
        where: { status: 'PROCESSING', leaseUntil: { lt: recoveryNow } },
        data: {
          status: 'REVIEW', leaseUntil: null, errorCode: 'WORKER_INTERRUPTED',
          nextAttemptAt: new Date(recoveryNow.getTime() + 120_000),
        },
      });
      // Only Resend's 24-hour provider-side idempotency allows replay. The
      // same persisted job ID is reused; changed consent/link data is
      // revalidated in deliver(), and invalid requests remain in REVIEW.
      if (deliveryMode() === 'resend' &&
          process.env.EMAIL_SAFE_RETRY_ENABLED === 'true') {
        const review = await this.db.accountEmailJob.findFirst({
          where: {
            status: 'REVIEW', attempts: { lt: 3 },
            firstAttemptAt: {
              gte: new Date(recoveryNow.getTime() - SAFE_RESEND_WINDOW_MS),
              lte: recoveryNow,
            },
            nextAttemptAt: { lte: recoveryNow },
            errorCode: { in: RESEND_RECOVERABLE_CODES },
          },
          orderBy: { nextAttemptAt: 'asc' },
          select: {
            id: true, status: true, attempts: true,
            firstAttemptAt: true, nextAttemptAt: true, errorCode: true,
          },
        });
        if (review && safeResendRecovery(review, deliveryMode(), true, recoveryNow)) {
          await this.db.accountEmailJob.updateMany({
            where: {
              id: review.id, status: 'REVIEW',
              attempts: { lt: 3 }, firstAttemptAt: review.firstAttemptAt,
            },
            data: { status: 'QUEUED' },
          });
        }
      }
      const next = await this.db.accountEmailJob.findFirst({
        where: { status: 'QUEUED', nextAttemptAt: { lte: new Date() } },
        select: { id: true, firstAttemptAt: true }, orderBy: { createdAt: 'asc' },
      });
      if (!next) return false;
      const now = new Date();
      const claimed = await this.db.accountEmailJob.updateMany({
        where: { id: next.id, status: 'QUEUED', nextAttemptAt: { lte: now } },
        data: { status: 'PROCESSING', attempts: { increment: 1 },
          firstAttemptAt: next.firstAttemptAt ?? now,
          leaseUntil: new Date(now.getTime() + LEASE_MS) },
      });
      if (!claimed.count) return false;
      await this.deliver(next.id);
      return true;
    } finally {
      this.processing = false;
    }
  }

  private async deliver(id: string): Promise<void> {
    const job = await this.db.accountEmailJob.findUnique({
      where: { id }, include: { token: { include: { user: true } } },
    });
    if (!job || job.status !== 'PROCESSING') return;
    const tokenRecord = job.token;
    if (tokenRecord.consumedAt || tokenRecord.expiresAt <= new Date() ||
        tokenRecord.recipient !== job.recipient || tokenRecord.user.email !== job.recipient ||
        (tokenRecord.purpose === 'VERIFY_EMAIL' && tokenRecord.user.emailVerifiedAt)) {
      await this.db.accountEmailJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: { status: 'CANCELLED', leaseUntil: null, errorCode: 'ACCOUNT_LINK_INVALID' },
      });
      return;
    }
    let message: ReturnType<typeof accountActionEmail>;
    try {
      const token = actionToken(tokenRecord.purpose, tokenRecord.id, tokenRecord.nonce);
      if (actionTokenHash(token) !== tokenRecord.tokenHash) throw new Error('ROTATED_SIGNING_KEY');
      const link = accountActionUrl(tokenRecord.purpose, token);
      if (job.templateSnapshot === null) {
        // Pre-Sprint-11 jobs keep their original formatting.
        message = accountActionEmail(tokenRecord.purpose, tokenRecord.user.displayName, link);
      } else {
        const template = templateFromSnapshot(job.templateSnapshot);
        if (template.purpose !== tokenRecord.purpose) throw new Error('INVALID_ACCOUNT_TEMPLATE_PURPOSE');
        message = renderAccountTemplate(tokenRecord.purpose, template,
          tokenRecord.user.displayName, link);
      }
    } catch {
      await this.db.accountEmailJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: { status: 'FAILED', leaseUntil: null, errorCode: 'INVALID_ACCOUNT_EMAIL_CONFIG' },
      });
      return;
    }
    try {
      const result = await this.provider.send({
        idempotencyKey: 'account:' + job.id, to: job.recipient, ...message,
      });
      await this.db.accountEmailJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: { status: result.outcome, providerId: result.providerId,
          acceptedAt: result.outcome === 'ACCEPTED' ? new Date() : null,
          leaseUntil: null, errorCode: null },
      });
    } catch (error) {
      const code = error instanceof EmailProviderError ? error.httpStatus : null;
      if (code === 429 && job.attempts < MAX_ATTEMPTS) {
        await this.db.accountEmailJob.updateMany({
          where: { id, status: 'PROCESSING' },
          data: { status: 'QUEUED', leaseUntil: null, errorCode: 'RATE_LIMIT',
            nextAttemptAt: new Date(Date.now() + 60_000 * job.attempts) },
        });
        return;
      }
      const uncertain = code === null || code >= 500 || code === 409;
      await this.db.accountEmailJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: { status: uncertain ? 'REVIEW' : 'FAILED', leaseUntil: null,
          nextAttemptAt: uncertain
            ? new Date(Date.now() + Math.min(15, 2 ** job.attempts) * 60_000)
            : job.nextAttemptAt,
          errorCode: code === null ? 'PROVIDER_RESPONSE_UNKNOWN' : 'PROVIDER_HTTP_' + code },
      });
    }
  }
}
