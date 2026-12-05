import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EmailProvider, EmailProviderError, deliveryMode } from '../delivery/email-provider';
import {
  RESEND_RECOVERABLE_CODES, SAFE_RESEND_WINDOW_MS,
  safeResendRecovery,
} from '../delivery/safe-resend-recovery';
import {
  invitationToken, hashInvitationToken,
} from '../guests/invitation-token';
import {
  notificationActionToken, notificationTokenHash,
} from './notification-token';
import { notificationEmail, notificationLinks } from './notification-email.message';
import { templateFromSnapshot } from '../email-templates/email-template-renderer';
import { renderGuestWorkflowEmail } from './guest-email-template';

const LEASE_MS = 90_000;
const MAX_ATTEMPTS = 3;

/**
 * Durable, separately leased queue for opt-in confirmations and welcome mail.
 * Only ACTIVE, email-verified preferences can receive future guest updates.
 * The worker never logs guest addresses or private token-bearing URLs.
 */
@Injectable()
export class GuestNotificationsWorker implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(GuestNotificationsWorker.name);
  private interval?: ReturnType<typeof setInterval>;
  private processing = false;

  constructor(private readonly db: PrismaService, private readonly provider: EmailProvider) {}

  onModuleInit() {
    if (process.env.EMAIL_WORKER_ENABLED !== 'true') return;
    this.interval = setInterval(() => {
      void this.processNext().catch(() => this.log.error('Guest email worker tick failed'));
    }, 3_000);
    this.interval.unref?.();
  }
  onModuleDestroy() { if (this.interval) clearInterval(this.interval); }

  async processNext(): Promise<boolean> {
    if (this.processing) return false;
    this.processing = true;
    try {
      // A crashed worker might already have sent; do not automatically resend.
      const recoveryNow = new Date();
      await this.db.guestNotificationEmailJob.updateMany({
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
        const review = await this.db.guestNotificationEmailJob.findFirst({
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
          await this.db.guestNotificationEmailJob.updateMany({
            where: {
              id: review.id, status: 'REVIEW',
              attempts: { lt: 3 }, firstAttemptAt: review.firstAttemptAt,
            },
            data: { status: 'QUEUED' },
          });
        }
      }
      const next = await this.db.guestNotificationEmailJob.findFirst({
        where: { status: 'QUEUED', nextAttemptAt: { lte: new Date() } },
        select: { id: true, firstAttemptAt: true }, orderBy: { createdAt: 'asc' },
      });
      if (!next) return false;
      const now = new Date();
      const claimed = await this.db.guestNotificationEmailJob.updateMany({
        where: { id: next.id, status: 'QUEUED', nextAttemptAt: { lte: now } },
        data: {
          status: 'PROCESSING', attempts: { increment: 1 },
          firstAttemptAt: next.firstAttemptAt ?? now,
          leaseUntil: new Date(now.getTime() + LEASE_MS),
        },
      });
      if (!claimed.count) return false;
      await this.deliver(next.id);
      return true;
    } finally {
      this.processing = false;
    }
  }

  private async deliver(id: string): Promise<void> {
    const job = await this.db.guestNotificationEmailJob.findUnique({
      where: { id },
      include: {
        preference: {
          include: {
            party: {
              include: {
                rsvp: { select: { status: true } },
                event: { select: { status: true, title: true } },
                invitation: true,
              },
            },
          },
        },
      },
    });
    if (!job || job.status !== 'PROCESSING') return;
    const pref = job.preference;
    const party = pref.party;
    // Cancel stale email requests after a change of address/consent, or an RSVP
    // decline. A confirmation request must never send to an unverified newer
    // address or silently reactivate an unsubscribed recipient.
    const invalid = job.preferenceVersion !== pref.version ||
      job.recipient !== pref.email ||
      party.event.status !== 'PUBLISHED' ||
      party.rsvp?.status !== 'ATTENDING' ||
      (job.kind === 'CONFIRM' &&
        (pref.status !== 'PENDING' || pref.verifyExpiresAt <= new Date())) ||
      (job.kind === 'WELCOME' &&
        (pref.status !== 'ACTIVE' || !pref.verifiedAt));
    if (invalid) {
      await this.db.guestNotificationEmailJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: { status: 'CANCELLED', leaseUntil: null, errorCode: 'CONSENT_NO_LONGER_VALID' },
      });
      return;
    }
    let message: ReturnType<typeof notificationEmail>;
    try {
      const confirm = notificationActionToken('CONFIRM', pref.id, pref.nonce);
      const unsubscribe = notificationActionToken('UNSUBSCRIBE', pref.id, pref.nonce);
      if (notificationTokenHash(confirm) !== pref.verificationTokenHash ||
          notificationTokenHash(unsubscribe) !== pref.unsubscribeTokenHash) {
        throw new Error('ROTATED_NOTIFICATION_SIGNING_KEY');
      }
      let invitation: string | null = null;
      if (job.kind === 'WELCOME') {
        const i = party.invitation;
        if (!i || i.revokedAt) throw new Error('INVITATION_INVALID');
        const candidate = invitationToken(i.id, i.nonce);
        if (hashInvitationToken(candidate) !== i.tokenHash) {
          throw new Error('ROTATED_INVITATION_SIGNING_KEY');
        }
        invitation = candidate;
      }
      const links = notificationLinks(pref.id, pref.nonce, invitation);
      if (job.templateSnapshot === null) {
        // Legacy jobs were created before guest workflow templates existed.
        message = notificationEmail(job.kind, party.event.title, party.label, links);
      } else {
        const template = templateFromSnapshot(job.templateSnapshot);
        const expected = job.kind === 'CONFIRM' ? 'GUEST_CONFIRMATION' : 'GUEST_WELCOME';
        if (template.purpose !== expected) throw new Error('INVALID_GUEST_WORKFLOW_TEMPLATE');
        message = renderGuestWorkflowEmail(job.kind, template, {
          guest_name: party.label, event_name: party.event.title,
          event_date: '', venue_name: '', invitation_link: '',
        }, links);
      }
    } catch {
      await this.db.guestNotificationEmailJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: { status: 'FAILED', leaseUntil: null, errorCode: 'INVALID_GUEST_NOTIFICATION_CONFIG' },
      });
      return;
    }
    try {
      const outcome = await this.provider.send({
        idempotencyKey: 'guest-notify:' + job.id,
        to: job.recipient, ...message,
      });
      await this.db.guestNotificationEmailJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: {
          status: outcome.outcome, providerId: outcome.providerId,
          acceptedAt: outcome.outcome === 'ACCEPTED' ? new Date() : null,
          leaseUntil: null, errorCode: null,
        },
      });
    } catch (error) {
      const code = error instanceof EmailProviderError ? error.httpStatus : null;
      if (code === 429 && job.attempts < MAX_ATTEMPTS) {
        await this.db.guestNotificationEmailJob.updateMany({
          where: { id, status: 'PROCESSING' },
          data: {
            status: 'QUEUED', leaseUntil: null, errorCode: 'RATE_LIMIT',
            nextAttemptAt: new Date(Date.now() + 60_000 * job.attempts),
          },
        });
        return;
      }
      const uncertain = code === null || code >= 500 || code === 409;
      await this.db.guestNotificationEmailJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: {
          status: uncertain ? 'REVIEW' : 'FAILED',
          leaseUntil: null,
          nextAttemptAt: uncertain
            ? new Date(Date.now() + Math.min(15, 2 ** job.attempts) * 60_000)
            : job.nextAttemptAt,
          errorCode: code === null ? 'PROVIDER_RESPONSE_UNKNOWN' : 'PROVIDER_HTTP_' + code,
        },
      });
    }
  }
}
