import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { TeamAccessService } from '../team/team-access.service';
import { invitationToken, hashInvitationToken } from '../guests/invitation-token';
import { publicInvitationUrl } from '../delivery/email-provider';
import { makeCheckInPass } from '../check-in/check-in-token';
import { PhoneProvider, PhoneProviderError } from './phone-provider';
import { TwilioPhoneWebhooksService } from './twilio-webhooks.service';

const WINDOW_MS = 48 * 60 * 60_000;
const LEASE_MS = 90_000;

/**
 * A phone pass is a private link to the locally displayed QR plus a backup
 * code. Plain SMS cannot embed an image; sending an externally hosted image
 * would expose the bearer credential. The server never uploads QR images.
 *
 * WhatsApp uses only a configured approved Content SID; both channels need
 * explicit verified, channel-specific consent for each guest party.
 */
@Injectable()
export class PhonePassWorker implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PhonePassWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly db: PrismaService,
    private readonly provider: PhoneProvider,
    private readonly access: TeamAccessService,
    // Optional for isolated worker tests that construct the class directly.
    @Optional() private readonly hooks?: TwilioPhoneWebhooksService,
  ) {}

  onModuleInit() {
    if (process.env.PHONE_WORKER_ENABLED !== 'true' || !this.provider.enabled()) return;
    void this.processBatch().catch(() => this.log.error('Phone pass worker tick failed'));
    this.timer = setInterval(() => {
      void this.processBatch().catch(() => this.log.error('Phone pass worker tick failed'));
    }, 30_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async history(actorId: string, eventId: string) {
    await this.access.require(actorId, eventId, 'MANAGE');
    const rows = await this.db.phonePassDeliveryJob.findMany({
      where: { party: { eventId } },
      select: {
        id: true, sessionId: true, channel: true, status: true,
        acceptedAt: true, errorCode: true,
        deliveryState: true, deliveryUpdatedAt: true,
        deliveryErrorCode: true,
        recipient: true, party: { select: { label: true } },
      },
      orderBy: { createdAt: 'desc' }, take: 200,
    });
    return rows.map(row => ({
      id: row.id, sessionId: row.sessionId, channel: row.channel,
      recipient: row.recipient, partyLabel: row.party.label,
      status: row.status, acceptedAt: row.acceptedAt, errorCode: row.errorCode,
      deliveryState: row.deliveryState, deliveryUpdatedAt: row.deliveryUpdatedAt,
      deliveryErrorCode: row.deliveryErrorCode,
    }));
  }

  /**
   * Create no earlier than 48 hours before a future session. All three
   * eligibility gates are enforced: RSVP/session, live invitation and
   * separately phone-verified consent.
   */
  async scheduleDue(now = new Date()): Promise<number> {
    const horizon = new Date(now.getTime() + WINDOW_MS);
    let queued = 0;
    let cursor: string | undefined;
    for (;;) {
      const sessions = await this.db.eventSession.findMany({
        where: {
          startsAt: { gt: now, lte: horizon },
          event: { status: 'PUBLISHED' },
        },
        select: { id: true, eventId: true, startsAt: true },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        take: 50, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      });
      if (!sessions.length) break;
      for (const session of sessions) {
        let partyCursor: string | undefined;
        for (;;) {
          const parties = await this.db.guestParty.findMany({
            where: {
              eventId: session.eventId,
              eligibility: { some: { sessionId: session.id } },
              invitation: { is: { revokedAt: null } },
              rsvp: { is: {
                status: 'ATTENDING',
                attendees: { some: {
                  attendance: { some: { sessionId: session.id } },
                } },
              } },
              phonePreference: { is: {
                status: 'ACTIVE', verifiedAt: { not: null },
                OR: [{ smsEnabled: true }, { whatsappEnabled: true }],
              } },
            },
            include: {
              invitation: true,
              phonePreference: true,
            },
            orderBy: { id: 'asc' }, take: 100,
            ...(partyCursor ? { skip: 1, cursor: { id: partyCursor } } : {}),
          });
          if (!parties.length) break;
          for (const party of parties) {
            const pref = party.phonePreference, invite = party.invitation;
            if (!pref || !pref.verifiedAt || pref.status !== 'ACTIVE' ||
                !invite || invite.revokedAt) continue;
            const suppressed = await this.db.phoneChannelSuppression.findMany({
              where: { phone: pref.phone, clearedAt: null },
              select: { channel: true },
            });
            const blocked = new Set(suppressed.map(row => row.channel));
            const channels: Array<'SMS' | 'WHATSAPP'> = [];
            if (pref.smsEnabled && !blocked.has('SMS')) channels.push('SMS');
            if (pref.whatsappEnabled && !blocked.has('WHATSAPP')) channels.push('WHATSAPP');
            if (!channels.length) continue;
            try {
              queued += await this.db.$transaction(async tx => {
                const proposed = makeCheckInPass();
                const pass = await tx.checkInPass.upsert({
                  where: { partyId_sessionId: {
                    partyId: party.id, sessionId: session.id,
                  } },
                  create: {
                    id: proposed.id, partyId: party.id, sessionId: session.id,
                    nonce: proposed.nonce, qrHash: proposed.qrHash,
                    codeHash: proposed.codeHash, invitationHash: invite.tokenHash,
                  },
                  update: {},
                });
                if (pass.invitationHash !== invite.tokenHash) {
                  const rotated = makeCheckInPass(pass.id);
                  await tx.checkInPass.update({
                    where: { id: pass.id },
                    data: {
                      nonce: rotated.nonce, qrHash: rotated.qrHash,
                      codeHash: rotated.codeHash, invitationHash: invite.tokenHash,
                    },
                  });
                }
                const jobs = await tx.phonePassDeliveryJob.createMany({
                  data: channels.map(channel => ({
                    partyId: party.id, sessionId: session.id, passId: pass.id,
                    preferenceId: pref.id, preferenceVersion: pref.version,
                    invitationHash: invite.tokenHash,
                    recipient: pref.phone, channel,
                  })),
                  skipDuplicates: true,
                });
                return jobs.count;
              }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
            } catch (error) {
              if (error instanceof Prisma.PrismaClientKnownRequestError &&
                  ['P2002', 'P2034'].includes(error.code)) continue;
              throw error;
            }
          }
          partyCursor = parties[parties.length - 1].id;
          if (parties.length < 100) break;
        }
      }
      cursor = sessions[sessions.length - 1].id;
      if (sessions.length < 50) break;
    }
    return queued;
  }

  async processBatch(limit = 10): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      await this.scheduleDue();
      await this.db.phonePassDeliveryJob.updateMany({
        where: { status: 'PROCESSING', leaseUntil: { lt: new Date() } },
        data: {
          status: 'REVIEW', leaseUntil: null,
          errorCode: 'WORKER_INTERRUPTED',
        },
      });
      let done = 0;
      for (let attempt = 0; attempt < limit; attempt++) {
        const next = await this.db.phonePassDeliveryJob.findFirst({
          where: { status: 'QUEUED', nextAttemptAt: { lte: new Date() } },
          select: { id: true }, orderBy: { createdAt: 'asc' },
        });
        if (!next) break;
        const now = new Date();
        const claimed = await this.db.phonePassDeliveryJob.updateMany({
          where: { id: next.id, status: 'QUEUED', nextAttemptAt: { lte: now } },
          data: {
            status: 'PROCESSING', attempts: { increment: 1 },
            leaseUntil: new Date(now.getTime() + LEASE_MS),
          },
        });
        if (!claimed.count) continue;
        await this.deliver(next.id);
        done++;
      }
      return done;
    } finally {
      this.running = false;
    }
  }

  private async cancel(id: string, reason: string) {
    await this.db.phonePassDeliveryJob.updateMany({
      where: { id, status: 'PROCESSING' },
      data: {
        status: 'CANCELLED', leaseUntil: null, errorCode: reason,
      },
    });
  }

  private async deliver(id: string) {
    const job = await this.db.phonePassDeliveryJob.findUnique({
      where: { id },
      include: {
        preference: true, pass: true,
        session: {
          include: { event: { select: { title: true, status: true } } },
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
    const pref = job.preference, invite = job.party.invitation;
    // Provider STOP suppression is global across events and must be checked
    // immediately before sending, even for already-queued messages.
    const suppressed = await this.db.phoneChannelSuppression.findFirst({
      where: { phone: job.recipient, channel: job.channel, clearedAt: null },
      select: { id: true },
    });
    const validChannel = job.channel === 'SMS'
      ? pref.smsEnabled : pref.whatsappEnabled;
    const now = new Date();
    const invalid = !this.provider.enabled() || !!suppressed ||
      !invite || invite.revokedAt ||
      invite.tokenHash !== job.invitationHash ||
      job.pass.invitationHash !== job.invitationHash ||
      job.pass.sessionId !== job.sessionId ||
      job.pass.partyId !== job.partyId ||
      job.party.eventId !== job.session.eventId ||
      job.session.event.status !== 'PUBLISHED' ||
      job.session.startsAt <= now ||
      job.session.startsAt.getTime() > now.getTime() + WINDOW_MS ||
      pref.status !== 'ACTIVE' || !pref.verifiedAt || !validChannel ||
      pref.id !== job.preferenceId || pref.version !== job.preferenceVersion ||
      pref.phone !== job.recipient ||
      job.party.rsvp?.status !== 'ATTENDING' ||
      !job.party.eligibility.some(item => item.sessionId === job.sessionId) ||
      !job.party.rsvp?.attendees.some(attendee =>
        attendee.attendance.some(row => row.sessionId === job.sessionId));
    if (invalid) {
      await this.cancel(id, 'PHONE_CONSENT_OR_PASS_NO_LONGER_ELIGIBLE');
      return;
    }
    let code = '', link = '';
    try {
      const candidate = invitationToken(invite!.id, invite!.nonce);
      if (hashInvitationToken(candidate) !== invite!.tokenHash) {
        throw new Error('INVALID_INVITATION_SIGNING_KEY');
      }
      const pass = makeCheckInPass(job.pass.id, job.pass.nonce);
      if (pass.qrHash !== job.pass.qrHash || pass.codeHash !== job.pass.codeHash) {
        throw new Error('INVALID_PASS_SIGNING_KEY');
      }
      code = pass.code;
      link = publicInvitationUrl(candidate);
    } catch {
      await this.db.phonePassDeliveryJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: {
          status: 'FAILED', leaseUntil: null,
          errorCode: 'INVALID_PHONE_PASS_CONFIGURATION',
        },
      });
      return;
    }
    try {
      const sent = await this.provider.sendPass({
        phone: job.recipient, channel: job.channel,
        eventName: job.session.event.title,
        sessionName: job.session.title, code, link,
      });
      await this.db.phonePassDeliveryJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: {
          status: 'ACCEPTED', providerId: sent.providerId,
          acceptedAt: new Date(), leaseUntil: null, errorCode: null,
          deliveryState: 'ACCEPTED', deliveryUpdatedAt: new Date(),
          deliveryErrorCode: null,
        },
      });
    } catch (error) {
      if (error instanceof PhoneProviderError &&
          error.message === 'TWILIO_RECIPIENT_OPTED_OUT') {
        await this.hooks?.suppress(job.recipient, job.channel);
      }
      const status = error instanceof PhoneProviderError ? error.httpStatus : null;
      // A timeout, 429, 5xx or connection reset may happen after Twilio
      // accepted a send. Do not automatically resend a private pass.
      const uncertain = status === null || status === 429 ||
        status === 409 || status >= 500;
      await this.db.phonePassDeliveryJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: {
          status: uncertain ? 'REVIEW' : 'FAILED',
          leaseUntil: null,
          errorCode: status === null ? 'PROVIDER_RESPONSE_UNKNOWN' : 'PROVIDER_HTTP_' + status,
        },
      });
    }
  }
}
