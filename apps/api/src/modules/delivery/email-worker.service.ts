import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { hashInvitationToken, invitationToken } from '../guests/invitation-token';
import {
  EmailProvider, EmailProviderError, invitationEmail, publicInvitationUrl, deliveryMode,
} from './email-provider';
import {
  RESEND_RECOVERABLE_CODES, SAFE_RESEND_WINDOW_MS,
  safeResendRecovery,
} from './safe-resend-recovery';
import {
  renderEventEmail, templateFromSnapshot,
} from '../email-templates/email-template-renderer';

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
      // A worker may crash after the provider accepted a message.
      // A stable Resend idempotency key makes a replay within 24h safe.
      // Gmail and older jobs without an attempt timestamp remain REVIEW.
      const now = new Date();
      await this.db.emailDelivery.updateMany({
        where: { status: 'PROCESSING', leaseUntil: { lt: now } },
        data: {
          status: 'REVIEW', leaseUntil: null,
          errorCode: 'WORKER_INTERRUPTED',
          nextAttemptAt: new Date(now.getTime() + 120_000),
        },
      });
      if (deliveryMode() === 'resend' &&
          process.env.EMAIL_SAFE_RETRY_ENABLED === 'true') {
        const review = await this.db.emailDelivery.findFirst({
          where: {
            status: 'REVIEW', attempts: { lt: 3 },
            firstAttemptAt: {
              gte: new Date(now.getTime() - SAFE_RESEND_WINDOW_MS),
              lte: now,
            },
            nextAttemptAt: { lte: now },
            errorCode: { in: RESEND_RECOVERABLE_CODES },
          },
          orderBy: { nextAttemptAt: 'asc' },
          select: {
            id: true, status: true, attempts: true,
            firstAttemptAt: true, nextAttemptAt: true, errorCode: true,
          },
        });
        if (review && safeResendRecovery(review, deliveryMode(), true, now)) {
          await this.db.emailDelivery.updateMany({
            where: {
              id: review.id, status: 'REVIEW',
              attempts: { lt: 3 }, firstAttemptAt: review.firstAttemptAt,
            },
            data: { status: 'QUEUED' },
          });
        }
      }
      const next = await this.db.emailDelivery.findFirst({
        where: { status: 'QUEUED', nextAttemptAt: { lte: now } },
        select: { id: true, firstAttemptAt: true },
        orderBy: { createdAt: 'asc' },
      });
      if (!next) return false;
      const claim = await this.db.emailDelivery.updateMany({
        where: { id: next.id, status: 'QUEUED', nextAttemptAt: { lte: now } },
        data: {
          status: 'PROCESSING', attempts: { increment: 1 },
          firstAttemptAt: next.firstAttemptAt ?? now,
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
            event: { select: {
              status: true, title: true, timezone: true,
              sessions: {
                orderBy: { startsAt: 'asc' }, take: 1,
                select: { startsAt: true, venueName: true, venueAddress: true },
              },
            } },
            invitation: { include: { publication: { select: { snapshot: true } } } },
            eligibility: { select: { sessionId: true } },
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
      if (delivery.templateSnapshot === null) {
        // Backwards-compatible default for jobs queued before Sprint 10.
        message = invitationEmail(delivery.party.event.title, delivery.party.label, url);
      } else {
        const snapshot = templateFromSnapshot(delivery.templateSnapshot);
        if (snapshot.purpose !== 'INVITATION') throw new Error('INVALID_TEMPLATE_PURPOSE');
        // Resolve dynamic event copy from the PUBLICATION pinned to this
        // guest's private link, not a newer organiser edit. Only include
        // sessions this party is actually invited to attend.
        type Published = {
          event?: { title?: string; timezone?: string };
          sessions?: Array<{
            id: string; startsAt: string;
            venueName: string | null; venueAddress: string | null;
          }>;
        };
        const published = invitation.publication.snapshot as unknown as Published;
        const event = delivery.party.event;
        const eventName = published.event?.title || event.title;
        const eventTimeZone = published.event?.timezone || event.timezone;
        const allowedSessions = new Set(delivery.party.eligibility.map(s => s.sessionId));
        const firstSession = published.sessions?.find(s => allowedSessions.has(s.id));
        let eventDate = 'See your invitation';
        if (firstSession) {
          try {
            eventDate = new Intl.DateTimeFormat('en-GB', {
              timeZone: eventTimeZone, weekday: 'long',
              day: 'numeric', month: 'long', year: 'numeric',
            }).format(new Date(firstSession.startsAt));
          } catch {
            throw new Error('INVALID_PUBLISHED_EVENT_DATE');
          }
        }
        const venue = firstSession
          ? [firstSession.venueName, firstSession.venueAddress].filter(Boolean).join(' · ')
          : '';
        message = renderEventEmail(snapshot, {
          guest_name: delivery.party.label,
          event_name: eventName, event_date: eventDate,
          venue_name: venue || 'See your invitation',
          invitation_link: url,
        });
      }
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
          nextAttemptAt: uncertain
            ? new Date(Date.now() + Math.min(15, 2 ** delivery.attempts) * 60_000)
            : delivery.nextAttemptAt,
          errorCode: code === null ? 'PROVIDER_RESPONSE_UNKNOWN' : 'PROVIDER_HTTP_' + code,
        },
      });
    }
  }
}
