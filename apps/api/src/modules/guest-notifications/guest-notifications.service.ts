import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  invitationIdFromToken, verifyInvitationToken,
} from '../guests/invitation-token';
import type { SubscribeGuestNotificationsDto } from './dto/notification-preferences.dto';
import {
  createNotificationCredential, parseNotificationToken, notificationActionToken,
} from './notification-token';
import {
  defaultEmailTemplate, snapshotEmailTemplate,
} from '../email-templates/email-template-renderer';

const VERIFY_MS = 48 * 60 * 60_000;
const RESEND_COOLDOWN_MS = 5 * 60_000;
const MAX_REQUESTS_PER_DAY = 5;

/**
 * Consent is always explicit and separate from the organiser's contactEmail.
 * An invitation link can request a confirmation, but cannot activate an
 * unverified mailbox. No public response includes the subscribed address.
 */
@Injectable()
export class GuestNotificationsService {
  constructor(private readonly db: PrismaService) {}

  private async invitation(tx: Prisma.TransactionClient, token: string) {
    const id = invitationIdFromToken(token);
    if (!id) throw new NotFoundException('Invitation not available');
    const invite = await tx.invitation.findUnique({
      where: { id },
      include: {
        party: {
          include: {
            event: { select: { status: true, title: true } },
            rsvp: { select: { status: true } },
          },
        },
      },
    });
    if (!invite || invite.revokedAt ||
        invite.party.event.status !== 'PUBLISHED' ||
        !verifyInvitationToken(token, invite.id, invite.nonce, invite.tokenHash)) {
      throw new NotFoundException('Invitation not available');
    }
    return invite;
  }

  private async transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.db.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === 'P2034' || error.code === 'P2002')) {
        throw new ConflictException('Another request updated these preferences. Please retry');
      }
      throw error;
    }
  }

  /** Bearer-link holder can view consent status and selected categories, not email. */
  async status(token: string) {
    const invitation = await this.invitation(this.db, token);
    const preference = await this.db.guestNotificationPreference.findUnique({
      where: { partyId: invitation.partyId },
      select: { status: true, remindersEnabled: true, updatesEnabled: true },
    });
    return {
      status: preference?.status ?? 'NONE',
      reminders: preference?.status === 'ACTIVE' && preference.remindersEnabled || false,
      updates: preference?.status === 'ACTIVE' && preference.updatesEnabled || false,
      canSubscribe: invitation.party.rsvp?.status === 'ATTENDING',
    };
  }

  /**
   * Mailbox ownership proof is required. Only attending parties can request
   * opt-in; unwanted email requests are limited per party, across addresses.
   */
  async subscribe(dto: SubscribeGuestNotificationsDto) {
    if (!dto.reminders && !dto.updates) {
      throw new BadRequestException('Choose reminders, updates, or both');
    }
    const email = dto.email?.trim().toLowerCase();
    if (!email) throw new BadRequestException('Provide your email address');
    const now = new Date();
    await this.transaction(async tx => {
      const invite = await this.invitation(tx, dto.token);
      if (invite.party.rsvp?.status !== 'ATTENDING') {
        throw new ConflictException('Accept the invitation before opting in');
      }
      const old = await tx.guestNotificationPreference.findUnique({
        where: { partyId: invite.partyId },
      });
      // Avoid creating a second confirmation for identical, active consent.
      if (old && old.status === 'ACTIVE' && old.email === email &&
          old.remindersEnabled === dto.reminders &&
          old.updatesEnabled === dto.updates) return;

      if (old && now.getTime() - old.lastRequestedAt.getTime() < RESEND_COOLDOWN_MS) {
        // Return the same generic response; don't reveal an existing address.
        return;
      }
      const sentRecently = await tx.guestNotificationEmailJob.count({
        where: {
          preference: { partyId: invite.partyId }, kind: 'CONFIRM',
          createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60_000) },
        },
      });
      if (sentRecently >= MAX_REQUESTS_PER_DAY) return;

      const credential = createNotificationCredential(old?.id);
      const configured = await tx.eventEmailTemplate.findFirst({
        where: { eventId: invite.party.eventId, purpose: 'GUEST_CONFIRMATION', isActive: true },
      });
      const snapshot = snapshotEmailTemplate('GUEST_CONFIRMATION',
        configured?.version ?? 0, configured ?? defaultEmailTemplate('GUEST_CONFIRMATION'));
      const data = {
        email, status: 'PENDING' as const,
        remindersEnabled: dto.reminders, updatesEnabled: dto.updates,
        nonce: credential.nonce,
        verificationTokenHash: credential.verificationTokenHash,
        unsubscribeTokenHash: credential.unsubscribeTokenHash,
        verifyExpiresAt: new Date(now.getTime() + VERIFY_MS),
        lastRequestedAt: now,
        verifiedAt: null,
        unsubscribedAt: null,
      };
      if (old) {
        const updated = await tx.guestNotificationPreference.update({
          where: { id: old.id },
          data: { ...data, version: { increment: 1 } },
        });
        await tx.guestNotificationEmailJob.create({
          data: {
            preferenceId: updated.id, preferenceVersion: updated.version,
            recipient: email, kind: 'CONFIRM',
            templateSnapshot: snapshot as unknown as Prisma.InputJsonValue,
          },
        });
      } else {
        await tx.guestNotificationPreference.create({
          data: {
            id: credential.id, partyId: invite.partyId, ...data,
            emailJobs: { create: { recipient: email, preferenceVersion: 1,
              kind: 'CONFIRM',
              templateSnapshot: snapshot as unknown as Prisma.InputJsonValue } },
          },
        });
      }
    });
    return { requested: true };
  }

  /** Confirm only if the email token matches the newest pending request. */
  async confirm(token: string) {
    const parsed = parseNotificationToken(token, 'CONFIRM');
    if (!parsed) throw new NotFoundException('Confirmation link invalid or expired');
    return this.transaction(async tx => {
      const preference = await tx.guestNotificationPreference.findUnique({
        where: { id: parsed.id },
        include: {
          party: {
            include: {
              rsvp: { select: { status: true } },
              event: { select: { status: true } },
              invitation: { select: { revokedAt: true } },
            },
          },
        },
      });
      // A guest who later declines, whose invitation is revoked, or whose
      // event is archived cannot activate an old pending opt-in request.
      if (!preference || preference.status !== 'PENDING' ||
          preference.verificationTokenHash !== parsed.tokenHash ||
          preference.verifyExpiresAt <= new Date() ||
          preference.party.rsvp?.status !== 'ATTENDING' ||
          preference.party.event.status !== 'PUBLISHED' ||
          !preference.party.invitation || preference.party.invitation.revokedAt) {
        throw new NotFoundException('Confirmation link invalid or expired');
      }
      const now = new Date();
      const updated = await tx.guestNotificationPreference.updateMany({
        where: {
          id: preference.id, status: 'PENDING',
          version: preference.version,
          verificationTokenHash: parsed.tokenHash, verifyExpiresAt: { gt: now },
        },
        data: { status: 'ACTIVE', verifiedAt: now, version: { increment: 1 } },
      });
      if (!updated.count) throw new ConflictException('Link already used. Reload the page');
      const configured = await tx.eventEmailTemplate.findFirst({
        where: { eventId: preference.party.eventId, purpose: 'GUEST_WELCOME', isActive: true },
      });
      const snapshot = snapshotEmailTemplate('GUEST_WELCOME',
        configured?.version ?? 0, configured ?? defaultEmailTemplate('GUEST_WELCOME'));
      await tx.guestNotificationEmailJob.create({
        data: {
          preferenceId: preference.id, preferenceVersion: preference.version + 1,
          recipient: preference.email, kind: 'WELCOME',
          templateSnapshot: snapshot as unknown as Prisma.InputJsonValue,
        },
      });
      return { confirmed: true };
    });
  }

  /** Unsubscribe can be used without an invitation or organiser account. */
  async unsubscribe(token: string) {
    const parsed = parseNotificationToken(token, 'UNSUBSCRIBE');
    if (!parsed) throw new NotFoundException('Unsubscribe link invalid');
    return this.transaction(async tx => {
      const pref = await tx.guestNotificationPreference.findUnique({
        where: { id: parsed.id },
      });
      if (!pref || pref.unsubscribeTokenHash !== parsed.tokenHash) {
        throw new NotFoundException('Unsubscribe link invalid');
      }
      if (pref.status === 'UNSUBSCRIBED') return { unsubscribed: true };
      const rotated = createNotificationCredential(pref.id);
      await tx.guestNotificationPreference.update({
        where: { id: pref.id },
        data: {
          status: 'UNSUBSCRIBED', remindersEnabled: false,
          updatesEnabled: false, unsubscribedAt: new Date(),
          verifiedAt: null, version: { increment: 1 },
          nonce: rotated.nonce,
          verificationTokenHash: rotated.verificationTokenHash,
          unsubscribeTokenHash: rotated.unsubscribeTokenHash,
        },
      });
      return { unsubscribed: true };
    });
  }

  /** Let a guest revoke consent directly from their private invitation. */
  async unsubscribeByInvitation(token: string) {
    const invite = await this.invitation(this.db, token);
    const pref = await this.db.guestNotificationPreference.findUnique({
      where: { partyId: invite.partyId },
    });
    if (!pref || pref.status === 'UNSUBSCRIBED') return { unsubscribed: true };
    // Use the same guarded rotation as the emailed link.
    const oldLink = notificationActionToken('UNSUBSCRIBE', pref.id, pref.nonce);
    return this.unsubscribe(oldLink);
  }
}
