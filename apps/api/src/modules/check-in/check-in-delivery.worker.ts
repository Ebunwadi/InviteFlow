import { gateUrl, seating, tableFor } from './pass-display';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { EmailProvider, EmailProviderError, publicInvitationUrl, deliveryMode } from '../delivery/email-provider';
import {
  RESEND_RECOVERABLE_CODES, SAFE_RESEND_WINDOW_MS,
  safeResendRecovery,
} from '../delivery/safe-resend-recovery';
import { invitationToken, hashInvitationToken } from '../guests/invitation-token';
import {
  defaultEmailTemplate, snapshotEmailTemplate, templateFromSnapshot,
} from '../email-templates/email-template-renderer';
import { makeCheckInPass } from './check-in-token';
import { checkInQrPng } from './check-in-qr-png';
import { CHECK_IN_QR_CID, renderCheckInPassEmail } from './check-in-delivery.message';

const MS_HOUR = 60 * 60_000;
const WINDOW_MS = 48 * MS_HOUR;
const LEASE_MS = 90_000;
const MAX_ATTEMPTS = 3;

@Injectable()
export class CheckInDeliveryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(CheckInDeliveryWorker.name);
  private interval?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(private readonly db: PrismaService, private readonly mail: EmailProvider) {}

  onModuleInit() {
    if (process.env.EMAIL_WORKER_ENABLED !== 'true') return;
    // A delayed process start must not miss passes whose release time has
    // already arrived. The first tick also finds newly accepted RSVPs.
    void this.processBatch().catch(() => this.log.error('Check-in delivery tick failed'));
    this.interval = setInterval(() => {
      void this.processBatch().catch(() => this.log.error('Check-in delivery tick failed'));
    }, 30_000);
    this.interval.unref?.();
  }

  onModuleDestroy() {
    if (this.interval) clearInterval(this.interval);
  }

  /**
   * Generate idempotent email intents as sessions enter their final 48 hours.
   * Never mail unconfirmed addresses. A guest must explicitly confirm
   * reminder opt-in; an organiser's contactEmail is NOT proof of ownership.
   *
   * Sessions and party membership are paginated. Every job is protected by
   * a unique (partyId, sessionId) constraint even across multiple workers.
   */
  async scheduleDue(now = new Date()): Promise<number> {
    const horizon = new Date(now.getTime() + WINDOW_MS);
    let created = 0;
    let cursor: string | undefined;
    for (;;) {
      const sessions = await this.db.eventSession.findMany({
        where: {
          startsAt: { gt: now, lte: horizon },
          event: { status: 'PUBLISHED' },
        },
        select: {
          id: true, eventId: true, startsAt: true,
          event: { select: { title: true } },
        },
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
              rsvp: { is: {
                status: 'ATTENDING',
                attendees: { some: {
                  attendance: { some: { sessionId: session.id } },
                } },
              } },
              invitation: { is: { revokedAt: null } },
              notificationPreference: { is: {
                status: 'ACTIVE', remindersEnabled: true,
                verifiedAt: { not: null },
              } },
            },
            include: {
              invitation: true,
              notificationPreference: true,
            },
            orderBy: { id: 'asc' }, take: 100,
            ...(partyCursor ? { skip: 1, cursor: { id: partyCursor } } : {}),
          });
          if (!parties.length) break;
          for (const party of parties) {
            const pref = party.notificationPreference;
            const invite = party.invitation;
            if (!pref || !invite || invite.revokedAt || !pref.verifiedAt ||
                pref.status !== 'ACTIVE' || !pref.remindersEnabled) continue;
            // No job is created when there is no way to safely mail this
            // recipient. The normal email configuration may be disabled.
            try {
              const made = await this.db.$transaction(async tx => {
                // The existing key is reused when a guest previously viewed
                // their pass, keeping QR and manual portal in sync.
                const candidate = makeCheckInPass();
                const pass = await tx.checkInPass.upsert({
                  where: { partyId_sessionId: {
                    partyId: party.id, sessionId: session.id,
                  } },
                  create: {
                    id: candidate.id, partyId: party.id,
                    sessionId: session.id, nonce: candidate.nonce,
                    qrHash: candidate.qrHash, codeHash: candidate.codeHash,
                    invitationHash: invite.tokenHash,
                  },
                  update: {},
                });
                if (pass.invitationHash !== invite.tokenHash) {
                  const rotated = makeCheckInPass(pass.id);
                  await tx.checkInPass.update({
                    where: { id: pass.id },
                    data: {
                      nonce: rotated.nonce, qrHash: rotated.qrHash,
                      codeHash: rotated.codeHash,
                      invitationHash: invite.tokenHash,
                    },
                  });
                }
                const configured = await tx.eventEmailTemplate.findFirst({
                  where: {
                    eventId: session.eventId,
                    purpose: 'CHECK_IN_PASS', isActive: true,
                  },
                });
                const snapshot = snapshotEmailTemplate('CHECK_IN_PASS',
                  configured?.version ?? 0,
                  configured ?? defaultEmailTemplate('CHECK_IN_PASS'));
                await tx.checkInDeliveryJob.create({
                  data: {
                    partyId: party.id, sessionId: session.id, passId: pass.id,
                    invitationHash: invite.tokenHash,
                    preferenceId: pref.id, preferenceVersion: pref.version,
                    recipient: pref.email,
                    dueAt: new Date(session.startsAt.getTime() - WINDOW_MS),
                    templateSnapshot: snapshot as unknown as Prisma.InputJsonValue,
                  },
                });
                return true;
              }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
              if (made) created++;
            } catch (error) {
              // Duplicated jobs are expected when many workers run.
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
    return created;
  }

  /** Testable single-job tick (preserved for existing integration tests). */
  async processNext(): Promise<boolean> {
    return (await this.processBatch(1)) > 0;
  }

  /**
   * Schedule once, then deliver a bounded batch. A single email every 30s
   * would leave hundreds of wedding guests waiting unnecessarily, especially
   * after a restart. Each job is still claimed atomically by status, and
   * ambiguous provider outcomes are not retried.
   */
  async processBatch(maxJobs = 10): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      await this.scheduleDue();
      // An interrupted network request may have been accepted by the ESP.
      // Never retry a leased-but-unknown outcome automatically.
      const recoveryNow = new Date();
      await this.db.checkInDeliveryJob.updateMany({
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
        const review = await this.db.checkInDeliveryJob.findFirst({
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
          await this.db.checkInDeliveryJob.updateMany({
            where: {
              id: review.id, status: 'REVIEW',
              attempts: { lt: 3 }, firstAttemptAt: review.firstAttemptAt,
            },
            data: { status: 'QUEUED' },
          });
        }
      }

      let handled = 0;
      for (let attempt = 0; attempt < maxJobs; attempt++) {
        const next = await this.db.checkInDeliveryJob.findFirst({
          where: { status: 'QUEUED', nextAttemptAt: { lte: new Date() } },
          select: { id: true, firstAttemptAt: true },
          orderBy: { createdAt: 'asc' },
        });
        if (!next) break;
        const now = new Date();
        const claimed = await this.db.checkInDeliveryJob.updateMany({
          where: { id: next.id, status: 'QUEUED', nextAttemptAt: { lte: now } },
          data: {
            status: 'PROCESSING', attempts: { increment: 1 },
            firstAttemptAt: next.firstAttemptAt ?? now,
            leaseUntil: new Date(now.getTime() + LEASE_MS),
          },
        });
        if (!claimed.count) continue;
        await this.deliver(next.id);
        handled++;
      }
      return handled;
    } finally {
      this.running = false;
    }
  }

  private async cancel(id: string, code: string) {
    await this.db.checkInDeliveryJob.updateMany({
      where: { id, status: 'PROCESSING' },
      data: { status: 'CANCELLED', leaseUntil: null, errorCode: code },
    });
  }

  private async deliver(id: string): Promise<void> {
    const job = await this.db.checkInDeliveryJob.findUnique({
      where: { id },
      include: {
        preference: true,
        pass: true,
        session: {
          include: { event: { select: {
            title: true, status: true, timezone: true,
          } } },
        },
        party: {
          include: {
            invitation: true,
            rsvp: { include: {
              attendees: { include: { attendance: true, seatingAssignments: seating } },
            } },
            eligibility: { select: { sessionId: true } },
          },
        },
      },
    });
    if (!job || job.status !== 'PROCESSING') return;
    const now = new Date();
    const pref = job.preference, party = job.party, invite = party.invitation;
    const invalid = !invite || invite.revokedAt ||
      invite.tokenHash !== job.invitationHash ||
      job.pass.invitationHash !== job.invitationHash ||
      job.pass.partyId !== party.id || job.pass.sessionId !== job.sessionId ||
      party.eventId !== job.session.eventId ||
      job.session.event.status !== 'PUBLISHED' ||
      job.session.startsAt <= now ||
      job.session.startsAt.getTime() > now.getTime() + WINDOW_MS ||
      job.recipient !== pref.email ||
      job.preferenceId !== pref.id || job.preferenceVersion !== pref.version ||
      pref.status !== 'ACTIVE' || !pref.verifiedAt || !pref.remindersEnabled ||
      party.rsvp?.status !== 'ATTENDING' ||
      !party.eligibility.some(row => row.sessionId === job.sessionId);
    if (invalid) { await this.cancel(id, 'RECIPIENT_OR_PASS_NO_LONGER_ELIGIBLE'); return; }
    const attendees = party.rsvp!.attendees.filter(a =>
      a.attendance.some(row => row.sessionId === job.sessionId));
    if (!attendees.length) { await this.cancel(id, 'NO_ACCEPTED_ATTENDEES'); return; }

    let message: ReturnType<typeof renderCheckInPassEmail>;
    let qrPng: Buffer;
    try {
      const token = invitationToken(invite!.id, invite!.nonce);
      if (hashInvitationToken(token) !== invite!.tokenHash) {
        throw new Error('INVALID_INVITATION_SECRET');
      }
      const pass = makeCheckInPass(job.pass.id, job.pass.nonce);
      if (pass.qrHash !== job.pass.qrHash || pass.codeHash !== job.pass.codeHash) {
        throw new Error('INVALID_CHECKIN_SECRET');
      }
      const template = templateFromSnapshot(job.templateSnapshot);
      if (template.purpose !== 'CHECK_IN_PASS') {
        throw new Error('INVALID_CHECKIN_TEMPLATE');
      }
      const date = new Intl.DateTimeFormat('en-GB', {
        timeZone: job.session.event.timezone,
        dateStyle: 'full', timeStyle: 'short',
      }).format(job.session.startsAt);
      message = renderCheckInPassEmail(template, {
        guestName: party.label, eventName: job.session.event.title,
        date, venue: job.session.venueName ?? 'Your event venue',
        invitationUrl: publicInvitationUrl(token),
        code: pass.code, acceptedNames: attendees.map(a => {
          const table = tableFor(a, job.sessionId);
          return table ? a.fullName + ' (Table: ' + table + ')' : a.fullName;
        }),
      });
      qrPng = checkInQrPng(gateUrl(party.eventId, job.sessionId, pass.qr));
    } catch {
      await this.db.checkInDeliveryJob.updateMany({
        where: { id, status: 'PROCESSING' },
        data: { status: 'FAILED', leaseUntil: null,
          errorCode: 'INVALID_QR_OR_EMAIL_CONFIGURATION' },
      });
      return;
    }

    try {
      const result = await this.mail.send({
        idempotencyKey: 'check-in:' + job.id,
        to: job.recipient, ...message,
        attachments: [{
          filename: 'inviteflow-entry-qr.png',
          content: qrPng, contentType: 'image/png', cid: CHECK_IN_QR_CID,
        }],
      });
      await this.db.checkInDeliveryJob.updateMany({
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
        await this.db.checkInDeliveryJob.updateMany({
          where: { id, status: 'PROCESSING' },
          data: {
            status: 'QUEUED', leaseUntil: null, errorCode: 'RATE_LIMIT',
            nextAttemptAt: new Date(Date.now() + 60_000 * job.attempts),
          },
        });
        return;
      }
      const uncertain = code === null || code >= 500 || code === 409;
      await this.db.checkInDeliveryJob.updateMany({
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
