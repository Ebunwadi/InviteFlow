import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { hashInvitationToken, invitationToken } from '../guests/invitation-token';
import {
  EmailProvider, EmailProviderError, invitationEmail, publicInvitationUrl,
} from './email-provider';

const LEASE_MS = 90_000;
const MAX_ATTEMPTS = 3;

@Injectable()
export class EmailWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(EmailWorkerService.name);
  private interval?: ReturnType<typeof setInterval>;
  private processing = false;
  constructor(private readonly db: PrismaService, private readonly provider: EmailProvider) {}

  onModuleInit() {
    if (process.env.EMAIL_WORKER_ENABLED !== 'true') return;
    this.interval = setInterval(() => {
      void this.processNext().catch(() => {
        // Do not log recipient addresses, secrets, request/response bodies or URLs.
        this.log.error('Email worker tick failed; next scheduled tick will retry');
      });
    }, 3_000);
    this.interval.unref?.();
  }

  onModuleDestroy() { if (this.interval) clearInterval(this.interval); }

  /** One atomic DB claim per job; safe with multiple NestJS instances. */
  async processNext(): Promise<boolean> {
    if (this.processing) return false;
    this.processing = true;
    try {
      // A worker may have crashed after a provider accepted an email.
      // Never automatically resend an abandoned PROCESSING job.
      await this.db.emailDelivery.updateMany({
        where: { status: 'PROCESSING', leaseUntil: { lt: new Date() } },
        data: { status: 'REVIEW', leaseUntil: null, errorCode: 'WORKER_INTERRUPTED' },
      });
      const next = await this.db.emailDelivery.findFirst({
        where: { status: 'QUEUED', nextAttemptAt: { lte: new Date() } },
        select: { id: true }, orderBy: { createdAt: 'asc' },
      });
      if (!next) return false;
      const now = new Date();
      const claim = await this.db.emailDelivery.updateMany({
        where: { id: next.id, status: 'QUEUED', nextAttemptAt: { lte: now } },
        data: {
          status: 'PROCESSING', attempts: { increment: 1 },
          leaseUntil: new Date(now.getTime() + LEASE_MS),
        },
      });
      if (!claim.count) return false;
      await this.deliver(next.id);
      return true;
    } finally {
      this.processing = false;
    }
  }

  private async deliver(id: string): Promise<void> {
    const delivery = await this.db.emailDelivery.findUnique({
      where: { id },
      include: {
        party: {
          include: {
            event: { select: { status: true, title: true } },
            invitation: true,
          },
        },
      },
    });
    if (!delivery || delivery.status !== 'PROCESSING') return;
    const invitation = delivery.party.invitation;
    const invalid = !invitation || !!invitation.revokedAt ||
      delivery.party.event.status !== 'PUBLISHED' ||
      invitation.tokenHash !== delivery.invitationHash ||
      delivery.party.contactEmail?.toLowerCase() !== delivery.recipient;
    if (invalid) {
      await this.db.emailDelivery.updateMany({
        where: { id, status: 'PROCESSING' },
        data: { status: 'CANCELLED', leaseUntil: null, errorCode: 'INVITATION_CHANGED' },
      });
      return;
    }
    // Validate configuration and the *derived* token before contacting the
    // email provider. A rotated HMAC secret would otherwise send dead links.
    // Preflight failures are definite: no external provider call was attempted.
    let message: ReturnType<typeof invitationEmail>;
    try {
      const token = invitationToken(invitation.id, invitation.nonce);
      if (hashInvitationToken(token) !== invitation.tokenHash) {
        throw new Error('INVITATION_SECRET_CHANGED');
      }
      const url = publicInvitationUrl(token);
      message = invitationEmail(delivery.party.event.title, delivery.party.label, url);
    } catch {
      await this.db.emailDelivery.updateMany({
        where: { id, status: 'PROCESSING' },
        data: { status: 'FAILED', leaseUntil: null, errorCode: 'INVALID_INVITATION_CONFIGURATION' },
      });
      return;
    }
    try {
      const outcome = await this.provider.send({
        idempotencyKey: delivery.id, to: delivery.recipient, ...message,
      });
      await this.db.emailDelivery.updateMany({
        where: { id, status: 'PROCESSING' },
        data: {
          status: outcome.outcome, providerId: outcome.providerId,
          acceptedAt: outcome.outcome === 'ACCEPTED' ? new Date() : null,
          leaseUntil: null, errorCode: null,
        },
      });
    } catch (error) {
      const code = error instanceof EmailProviderError ? error.httpStatus : null;
      // Only a definite rate-limit rejection may be automatically retried,
      // while the provider idempotency key remains within its 24-hour window.
      if (code === 429 && delivery.attempts < MAX_ATTEMPTS) {
        await this.db.emailDelivery.updateMany({
          where: { id, status: 'PROCESSING' },
          data: {
            status: 'QUEUED', leaseUntil: null, errorCode: 'RATE_LIMIT',
            nextAttemptAt: new Date(Date.now() + 60_000 * delivery.attempts),
          },
        });
        return;
      }
      const uncertain = code === null || code >= 500 || code === 409;
      await this.db.emailDelivery.updateMany({
        where: { id, status: 'PROCESSING' },
        data: {
          status: uncertain ? 'REVIEW' : 'FAILED', leaseUntil: null,
          errorCode: code === null ? 'PROVIDER_RESPONSE_UNKNOWN' : 'PROVIDER_HTTP_' + code,
        },
      });
    }
  }
}
