import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EmailProvider, EmailProviderError, escapeEmailHtml, publicInvitationUrl, deliveryMode } from '../delivery/email-provider';
import {
  RESEND_RECOVERABLE_CODES, SAFE_RESEND_WINDOW_MS,
  safeResendRecovery,
} from '../delivery/safe-resend-recovery';
import { invitationToken, hashInvitationToken } from '../guests/invitation-token';
import { notificationActionToken, notificationTokenHash } from '../guest-notifications/notification-token';
import { notificationActionUrl } from '../guest-notifications/notification-email.message';
import { renderEventEmail, templateFromSnapshot } from '../email-templates/email-template-renderer';

const LEASE_MS = 90_000;
const MAX_ATTEMPTS = 3;

/**
 * Durable scheduled campaigns and opt-in fanout.
 *
 * Campaigns choose their audience at dispatch, not at authoring time.
 * Every worker rechecks current consent and RSVP before every email send.
 * Only an idempotent job key is kept; no raw invitation URLs or action
 * tokens are persisted in the queue.
 */
@Injectable()
export class GuestCampaignsWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GuestCampaignsWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly db: PrismaService,
    private readonly provider: EmailProvider,
  ) {}

  onModuleInit() {
    if (process.env.EMAIL_WORKER_ENABLED !== 'true') return;
    void this.processBatch().catch(() => this.logger.error('Campaign worker tick failed'));
    this.timer = setInterval(() => {
      void this.processBatch().catch(() => this.logger.error('Campaign worker tick failed'));
    }, 5_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Freeze the audience when the configured send time arrives. */
  async scheduleDue(now = new Date()): Promise<number> {
    let queued = 0;
    let cursor: string | undefined;
    for (;;) {
      const campaigns = await this.db.guestCampaign.findMany({
        where: { status: 'SCHEDULED', sendAt: { lte: now } },
        include: {
          event: { select: { status: true } },
          session: { select: { startsAt: true } },
        },
        orderBy: [{ sendAt: 'asc' }, { id: 'asc' }],
        take: 20, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      });
      if (!campaigns.length) break;
      for (const campaign of campaigns) {
        // Schedule changes invalidate a pending campaign rather than sending
        // an outdated venue/time to guests.
        if (campaign.event.status !== 'PUBLISHED' ||
            campaign.session.startsAt <= now ||
            campaign.session.startsAt.getTime() !== campaign.sessionStartsAt.getTime()) {
          await this.db.guestCampaign.updateMany({
            where: { id: campaign.id, status: 'SCHEDULED' },
            data: { status: 'CANCELLED' },
          });
          continue;
        }
        let partyCursor: string | undefined;
        for (;;) {
          const parties = await this.db.guestParty.findMany({
            where: {
              eventId: campaign.eventId,
              eligibility: { some: { sessionId: campaign.sessionId } },
              invitation: { is: { revokedAt: null } },
              rsvp: { is: {
                status: 'ATTENDING',
                attendees: { some: {
                  attendance: { some: { sessionId: campaign.sessionId } },
                } },
              } },
              notificationPreference: { is: {
                status: 'ACTIVE', verifiedAt: { not: null },
                ...(campaign.kind === 'REMINDER'
                  ? { remindersEnabled: true } : { updatesEnabled: true }),
              } },
            },
            include: { invitation: true, notificationPreference: true },
            orderBy: { id: 'asc' },
            take: 100,
            ...(partyCursor ? { skip: 1, cursor: { id: partyCursor } } : {}),
          });
          if (!parties.length) break;
          const data = parties.flatMap(party => {
            const pref = party.notificationPreference, invite = party.invitation;
            if (!pref || !invite || invite.revokedAt || !pref.verifiedAt ||
                pref.status !== 'ACTIVE') return [];
            return [{
              campaignId: campaign.id, partyId: party.id, preferenceId: pref.id,
              preferenceVersion: pref.version, recipient: pref.email,
              invitationHash: invite.tokenHash,
            }];
          });
          if (data.length) {
            const created = await this.db.guestCampaignJob.createMany({
              data, skipDuplicates: true,
            });
            queued += created.count;
          }
          partyCursor = parties[parties.length - 1].id;
          if (parties.length < 100) break;
        }
        await this.db.guestCampaign.updateMany({
          where: { id: campaign.id, status: 'SCHEDULED' },
          data: { status: 'QUEUED', queuedAt: now },
        });
      }
      cursor = campaigns[campaigns.length - 1].id;
      if (campaigns.length < 20) break;
    }
    return queued;
  }

  async processBatch(limit = 10): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      await this.scheduleDue();
      // The remote provider may have accepted mail before a worker crash.
      // A stale lease needs human REVIEW, not an unsafe automatic resend.
      const recoveryNow = new Date();
      await this.db.guestCampaignJob.updateMany({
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
        const review = await this.db.guestCampaignJob.findFirst({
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
          await this.db.guestCampaignJob.updateMany({
            where: {
              id: review.id, status: 'REVIEW',
              attempts: { lt: 3 }, firstAttemptAt: review.firstAttemptAt,
            },
            data: { status: 'QUEUED' },
          });
        }
      }
      let processed = 0;
      for (let attempt = 0; attempt < limit; attempt++) {
        const next = await this.db.guestCampaignJob.findFirst({
          where: { status: 'QUEUED', nextAttemptAt: { lte: new Date() } },
          select: { id: true, firstAttemptAt: true }, orderBy: { createdAt: 'asc' },
        });
        if (!next) break;
        const now = new Date();
        const claim = await this.db.guestCampaignJob.updateMany({
          where: { id: next.id, status: 'QUEUED', nextAttemptAt: { lte: now } },
          data: {
            status: 'PROCESSING', attempts: { increment: 1 },
            firstAttemptAt: next.firstAttemptAt ?? now,
            leaseUntil: new Date(now.getTime() + LEASE_MS),
          },
        });
        if (!claim.count) continue;
        await this.deliver(next.id);
        processed++;
      }
      return processed;
    } finally {
      this.running = false;
    }
  }

  private async cancelJob(id: string, reason: string) {
    await this.db.guestCampaignJob.updateMany({
      where: { id, status: 'PROCESSING' },
      data: { status: 'CANCELLED', errorCode: reason, leaseUntil: null },
    });
  }

  private async deliver(id: string): Promise<void> {
    const job = await this.db.guestCampaignJob.findUnique({
      where: { id },
      include: {
        preference: true,
        campaign: {
          include: {
            event: { select: { status: true, title: true, timezone: true } },
            session: {
              select: { startsAt: true, venueName: true, eventId: true },
            },
          },
        },
        party: {
          include: {
            invitation: true,
            eligibility: { select: { sessionId: true } },
            rsvp: { include: {
              attendees: { include: { attendance: true } },
            } },
          },
        },
      },
    });
    if (!job || job.status !== 'PROCESSING') return;
    const { campaign, party, preference: pref } = job;
    const invite = party.invitation;
    const active = campaign.kind === 'REMINDER'
      ? pref.remindersEnabled : pref.updatesEnabled;
    const invalid = campaign.status !== 'QUEUED' ||
      campaign.event.status !== 'PUBLISHED' ||
      campaign.session.startsAt <= new Date() ||
      campaign.session.startsAt.getTime() !== campaign.sessionStartsAt.getTime() ||
      party.eventId !== campaign.eventId ||
      campaign.session.eventId !== campaign.eventId ||
      job.preferenceId !== pref.id || job.preferenceVersion !== pref.version ||
      job.recipient !== pref.email || pref.status !== 'ACTIVE' ||
      !pref.verifiedAt || !active ||
      !invite || invite.revokedAt || invite.tokenHash !== job.invitationHash ||
      party.rsvp?.status !== 'ATTENDING' ||
      !party.eligibility.some(row => row.sessionId === campaign.sessionId) ||
      !party.rsvp?.attendees.some(a =>
        a.attendance.some(row => row.sessionId === campaign.sessionId));
    if (invalid) {
      await this.cancelJob(id, 'CONSENT_RSVP_OR_CAMPAIGN_CHANGED');
      return;
    }

    let message: ReturnType<typeof renderEventEmail>;
    try {
      const privateToken = invitationToken(invite!.id, invite!.nonce);
      if (hashInvitationToken(privateToken) !== invite!.tokenHash) {
        throw new Error('INVALID_INVITATION_SECRET');
      }
      const unsubscribeToken = notificationActionToken('UNSUBSCRIBE', pref.id, pref.nonce);
      if (notificationTokenHash(unsubscribeToken) !== pref.unsubscribeTokenHash) {
        throw new Error('INVALID_UNSUBSCRIBE_SECRET');
      }
      const link = publicInvitationUrl(privateToken);
      const unsubscribe = notificationActionUrl('UNSUBSCRIBE', unsubscribeToken);
      const template = templateFromSnapshot(campaign.templateSnapshot);
      if (template.purpose !== campaign.kind) throw new Error('INVALID_CAMPAIGN_TEMPLATE');
      const date = new Intl.DateTimeFormat('en-GB', {
        timeZone: campaign.event.timezone,
        dateStyle: 'full', timeStyle: 'short',
      }).format(campaign.session.startsAt);
      const content = renderEventEmail(template, {
        guest_name: party.label, event_name: campaign.event.title,
        event_date: date,
        venue_name: campaign.session.venueName ?? 'See your invitation for the venue',
        invitation_link: link, action_link: link,
      });
      // An organiser's template cannot remove the unsubscribe facility.
      const stop = 'Stop optional event emails';
      message = {
        ...content,
        text: content.text + '\n\n' + stop + ': ' + unsubscribe +
          '\nPlease do not forward your private invitation link.',
        html: content.html.replace('</body></html>',
          '<p style="max-width:600px;margin:16px auto;font:13px Arial,sans-serif">' +
          '<a href="' + escapeEmailHtml(unsubscribe) + '">' + stop + '</a></p>' +
          '</body></html>'),
      };
    } catch {
      await this.db.guestCampaignJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: {
          status: 'FAILED', leaseUntil: null,
          errorCode: 'INVALID_CAMPAIGN_EMAIL_CONFIGURATION',
        },
      });
      return;
    }

    try {
      const result = await this.provider.send({
        idempotencyKey: 'guest-campaign:' + job.id,
        to: job.recipient, ...message,
      });
      await this.db.guestCampaignJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: {
          status: result.outcome, providerId: result.providerId,
          acceptedAt: result.outcome === 'ACCEPTED' ? new Date() : null,
          leaseUntil: null, errorCode: null,
        },
      });
    } catch (error) {
      const code = error instanceof EmailProviderError ? error.httpStatus : null;
      if (code === 429 && job.attempts < MAX_ATTEMPTS) {
        await this.db.guestCampaignJob.updateMany({
          where: { id, status: 'PROCESSING' },
          data: {
            status: 'QUEUED', leaseUntil: null, errorCode: 'RATE_LIMIT',
            nextAttemptAt: new Date(Date.now() + 60_000 * job.attempts),
          },
        });
        return;
      }
      const uncertain = code === null || code >= 500 || code === 409;
      await this.db.guestCampaignJob.updateMany({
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
