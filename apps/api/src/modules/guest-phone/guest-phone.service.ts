import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  invitationIdFromToken, verifyInvitationToken,
} from '../guests/invitation-token';
import { PhoneProvider } from './phone-provider';
import type { PhoneSubscribeDto, PhoneVerifyDto } from './dto/phone-preferences.dto';

const VERIFY_MS = 10 * 60_000;
const COOLDOWN_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** Guests control phone consent via their current private invitation only. */
@Injectable()
export class GuestPhoneService {
  constructor(private readonly db: PrismaService, private readonly phone: PhoneProvider) {}

  private async invitation(tx: Prisma.TransactionClient, token: string) {
    const id = invitationIdFromToken(token);
    if (!id) throw new NotFoundException('Invitation unavailable');
    const invitation = await tx.invitation.findUnique({
      where: { id },
      include: {
        party: {
          include: {
            event: { select: { status: true } },
            rsvp: { select: { status: true } },
          },
        },
      },
    });
    if (!invitation || invitation.revokedAt ||
        invitation.party.event.status !== 'PUBLISHED' ||
        !verifyInvitationToken(token, invitation.id,
          invitation.nonce, invitation.tokenHash)) {
      throw new NotFoundException('Invitation unavailable');
    }
    return invitation;
  }

  async status(token: string) {
    const invitation = await this.invitation(this.db, token);
    const row = await this.db.guestPhonePreference.findUnique({
      where: { partyId: invitation.partyId },
      select: { status: true, smsEnabled: true, whatsappEnabled: true },
    });
    // Do not return a stored phone number in a bearer-link API response.
    return {
      available: this.phone.enabled(),
      channels: this.phone.channels(),
      status: row?.status ?? 'NONE',
      sms: row?.status === 'ACTIVE' && row.smsEnabled || false,
      whatsapp: row?.status === 'ACTIVE' && row.whatsappEnabled || false,
      canSubscribe: invitation.party.rsvp?.status === 'ATTENDING',
    };
  }

  /** Start a real Twilio SMS Verify challenge, not a locally generated code. */
  async subscribe(dto: PhoneSubscribeDto) {
    if (!this.phone.enabled()) throw new ServiceUnavailableException('Phone notifications not configured');
    if (!dto.sms && !dto.whatsapp) {
      throw new BadRequestException('Choose SMS, WhatsApp, or both');
    }
    const channels = this.phone.channels();
    if ((dto.sms && !channels.sms) || (dto.whatsapp && !channels.whatsapp)) {
      throw new ServiceUnavailableException('Selected phone channel is not configured');
    }
    const phone = dto.phone.trim();
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
      throw new BadRequestException('Use an international E.164 phone number');
    }
    // A reply of STOP to our sender overrides any old or new invitation
    // consent. START only lifts suppression; the guest must explicitly opt in.
    const suppressed = await this.db.phoneChannelSuppression.findFirst({
      where: {
        phone, clearedAt: null,
        channel: { in: [
          ...(dto.sms ? ['SMS' as const] : []),
          ...(dto.whatsapp ? ['WHATSAPP' as const] : []),
        ] },
      },
      select: { id: true },
    });
    if (suppressed) throw new ConflictException(
      'This channel is opted out. Reply START to the original sender, then subscribe again.',
    );
    const now = new Date();
    const started = await this.db.$transaction(async tx => {
      const invitation = await this.invitation(tx, dto.token);
      if (invitation.party.rsvp?.status !== 'ATTENDING') {
        throw new ConflictException('Accept the invitation before subscribing');
      }
      const existing = await tx.guestPhonePreference.findUnique({
        where: { partyId: invitation.partyId },
      });
      if (existing && existing.status === 'ACTIVE' &&
          existing.phone === phone &&
          existing.smsEnabled === dto.sms &&
          existing.whatsappEnabled === dto.whatsapp) return false;
      if (existing && now.getTime() - existing.lastRequestedAt.getTime() < COOLDOWN_MS) {
        throw new ConflictException('Please wait five minutes before requesting another code');
      }
      const withinDay = !!existing &&
        now.getTime() - existing.dailyWindowAt.getTime() < DAY_MS;
      if (withinDay && existing!.dailyRequests >= 5) {
        throw new ConflictException('Daily phone verification limit reached');
      }
      const common = {
        phone, status: 'PENDING' as const,
        smsEnabled: dto.sms, whatsappEnabled: dto.whatsapp,
        verifiedAt: null,
        verifyExpiresAt: new Date(now.getTime() + VERIFY_MS),
        verificationAttempts: 0, lastRequestedAt: now,
      };
      if (existing) {
        await tx.guestPhonePreference.update({
          where: { id: existing.id },
          data: {
            ...common, version: { increment: 1 },
            dailyWindowAt: withinDay ? existing.dailyWindowAt : now,
            dailyRequests: withinDay ? existing.dailyRequests + 1 : 1,
          },
        });
      } else {
        await tx.guestPhonePreference.create({
          data: {
            partyId: invitation.partyId, ...common,
            dailyWindowAt: now, dailyRequests: 1,
          },
        });
      }
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!started) return { requested: false, alreadyVerified: true };
    await this.phone.beginVerification(phone);
    return { requested: true };
  }

  async verify(dto: PhoneVerifyDto) {
    if (!this.phone.enabled()) throw new ServiceUnavailableException('Phone verification is unavailable');
    const invitation = await this.invitation(this.db, dto.token);
    if (invitation.party.rsvp?.status !== 'ATTENDING') {
      throw new ConflictException('RSVP is no longer attending');
    }
    const pref = await this.db.guestPhonePreference.findUnique({
      where: { partyId: invitation.partyId },
    });
    if (!pref || pref.status !== 'PENDING' ||
        pref.verifyExpiresAt <= new Date() ||
        (!pref.smsEnabled && !pref.whatsappEnabled)) {
      throw new BadRequestException('Code expired or no pending request');
    }
    const holds = await this.db.phoneChannelSuppression.findFirst({
      where: {
        phone: pref.phone, clearedAt: null,
        channel: { in: [
          ...(pref.smsEnabled ? ['SMS' as const] : []),
          ...(pref.whatsappEnabled ? ['WHATSAPP' as const] : []),
        ] },
      },
      select: { id: true },
    });
    if (holds) throw new ConflictException('This phone channel has opted out');
    // Increment before asking Twilio, making guessing rate-limited even if
    // a network error or the provider rejects the code.
    const claimed = await this.db.guestPhonePreference.updateMany({
      where: {
        id: pref.id, status: 'PENDING',
        version: pref.version,
        verificationAttempts: { lt: 5 },
        verifyExpiresAt: { gt: new Date() },
      },
      data: { verificationAttempts: { increment: 1 } },
    });
    if (!claimed.count) throw new BadRequestException('Too many code attempts');
    if (!await this.phone.checkVerification(pref.phone, dto.code)) {
      throw new BadRequestException('Code not valid');
    }
    const activated = await this.db.guestPhonePreference.updateMany({
      where: {
        id: pref.id, status: 'PENDING', version: pref.version,
        phone: pref.phone, verifyExpiresAt: { gt: new Date() },
      },
      data: { status: 'ACTIVE', verifiedAt: new Date() },
    });
    if (!activated.count) throw new ConflictException('Preferences changed; request another code');
    return { verified: true };
  }

  async unsubscribe(token: string) {
    const invitation = await this.invitation(this.db, token);
    await this.db.guestPhonePreference.updateMany({
      where: { partyId: invitation.partyId },
      data: {
        status: 'UNSUBSCRIBED', smsEnabled: false, whatsappEnabled: false,
        verifiedAt: null, version: { increment: 1 },
      },
    });
    return { unsubscribed: true };
  }
}
