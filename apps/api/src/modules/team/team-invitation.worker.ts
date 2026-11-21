import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  EmailProvider, EmailProviderError, publicInvitationUrl,
} from '../delivery/email-provider';
import { templateFromSnapshot } from '../email-templates/email-template-renderer';
import { teamInvitationToken, teamInviteHash } from './team-invite-token';
import { renderTeamInvitationEmail } from './team-invitation-email';

const LEASE_MS = 90_000;
const MAX_ATTEMPTS = 3;

/**
 * Durable invitation mail. Never stores a raw bearer token; reconstructs it
 * only for an ACTIVE pending invitation at delivery time. Do not retry a send
 * with ambiguous provider outcome; human review prevents duplicate emails.
 */
@Injectable()
export class TeamInvitationWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TeamInvitationWorker.name);
  private interval?: ReturnType<typeof setInterval>;
  private processing = false;

  constructor(private readonly db: PrismaService, private readonly provider: EmailProvider) {}

  onModuleInit() {
    if (process.env.EMAIL_WORKER_ENABLED !== 'true') return;
    this.interval = setInterval(() => {
      void this.processNext().catch(() =>
        this.logger.error('Team invitation email worker tick failed'));
    }, 3_000);
    this.interval.unref?.();
  }

  onModuleDestroy() {
    if (this.interval) clearInterval(this.interval);
  }

  async processNext(): Promise<boolean> {
    if (this.processing) return false;
    this.processing = true;
    try {
      await this.db.teamInvitationEmailJob.updateMany({
        where: { status: 'PROCESSING', leaseUntil: { lt: new Date() } },
        data: { status: 'REVIEW', leaseUntil: null, errorCode: 'WORKER_INTERRUPTED' },
      });
      const next = await this.db.teamInvitationEmailJob.findFirst({
        where: { status: 'QUEUED', nextAttemptAt: { lte: new Date() } },
        select: { id: true }, orderBy: { createdAt: 'asc' },
      });
      if (!next) return false;
      const now = new Date();
      const claimed = await this.db.teamInvitationEmailJob.updateMany({
        where: { id: next.id, status: 'QUEUED', nextAttemptAt: { lte: now } },
        data: { status: 'PROCESSING', attempts: { increment: 1 },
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
    const job = await this.db.teamInvitationEmailJob.findUnique({
      where: { id },
      include: {
        member: {
          include: {
            event: { select: { title: true } },
            user: { select: { email: true } },
          },
        },
      },
    });
    if (!job || job.status !== 'PROCESSING') return;
    const membership = job.member;
    if (membership.status !== 'PENDING' ||
        membership.expiresAt <= new Date() ||
        membership.inviteHash !== job.inviteHash ||
        membership.user.email !== job.recipient) {
      await this.db.teamInvitationEmailJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: { status: 'CANCELLED', leaseUntil: null, errorCode: 'INVITE_NO_LONGER_VALID' },
      });
      return;
    }

    let message: ReturnType<typeof renderTeamInvitationEmail>;
    try {
      const signed = teamInvitationToken(membership.id, membership.inviteNonce);
      if (teamInviteHash(signed) !== job.inviteHash) throw new Error('INVALID_SIGNING_KEY');
      const origin = new URL(publicInvitationUrl('origin-check')).origin;
      const link = new URL('/team/accept#token=' + encodeURIComponent(signed), origin).toString();
      const snapshot = templateFromSnapshot(job.templateSnapshot);
      if (snapshot.purpose !== 'TEAM_INVITATION') throw new Error('TEMPLATE_PURPOSE_MISMATCH');
      message = renderTeamInvitationEmail(snapshot, membership.event.title, link);
    } catch {
      await this.db.teamInvitationEmailJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: { status: 'FAILED', leaseUntil: null, errorCode: 'INVALID_TEAM_EMAIL_CONFIG' },
      });
      return;
    }

    try {
      const outcome = await this.provider.send({
        idempotencyKey: 'team-invite:' + job.id, to: job.recipient, ...message,
      });
      await this.db.teamInvitationEmailJob.updateMany({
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
        await this.db.teamInvitationEmailJob.updateMany({
          where: { id, status: 'PROCESSING' },
          data: {
            status: 'QUEUED', leaseUntil: null, errorCode: 'RATE_LIMIT',
            nextAttemptAt: new Date(Date.now() + 60_000 * job.attempts),
          },
        });
        return;
      }
      const uncertain = code === null || code >= 500 || code === 409;
      await this.db.teamInvitationEmailJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: {
          status: uncertain ? 'REVIEW' : 'FAILED',
          leaseUntil: null,
          errorCode: code === null ? 'PROVIDER_RESPONSE_UNKNOWN' : 'PROVIDER_HTTP_' + code,
        },
      });
    }
  }
}
