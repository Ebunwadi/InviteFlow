import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  Prisma, type PhoneDeliveryReceiptStatus, type PhonePassChannel,
} from '../../generated/prisma/client';

const E164 = /^\+[1-9]\d{7,14}$/;
const SID = /^SM[a-f0-9]{32}$/i;
const ACCOUNT = /^AC[a-f0-9]{32}$/i;
const DELIVERY_RANK: Record<PhoneDeliveryReceiptStatus, number> = {
  ACCEPTED: 0, SENT: 1, DELIVERED: 2, READ: 3,
  FAILED: 4, UNDELIVERED: 4,
};
const FINAL_STATES = new Set<PhoneDeliveryReceiptStatus>([
  'READ', 'FAILED', 'UNDELIVERED',
]);

export function deliveryStateFromTwilio(status: string):
  PhoneDeliveryReceiptStatus | null {
  switch (status.toLowerCase()) {
    case 'accepted': case 'queued': case 'sending': case 'scheduled':
      return 'ACCEPTED';
    case 'sent': return 'SENT';
    case 'delivered': return 'DELIVERED';
    case 'read': return 'READ';
    case 'failed': return 'FAILED';
    case 'undelivered': return 'UNDELIVERED';
    default: return null;
  }
}

/** Apply status events only to the message SID, account and recipient that we sent. */
@Injectable()
export class TwilioPhoneWebhooksService {
  constructor(private readonly db: PrismaService) {}

  async status(body: Record<string, string>) {
    if (!ACCOUNT.test(body.AccountSid ?? '') ||
        body.AccountSid !== process.env.TWILIO_ACCOUNT_SID ||
        !SID.test(body.MessageSid ?? '')) return { processed: false };
    const next = deliveryStateFromTwilio(
      body.MessageStatus ?? body.SmsStatus ?? '',
    );
    if (!next) return { processed: false };
    const job = await this.db.phonePassDeliveryJob.findFirst({
      where: { providerId: body.MessageSid, status: 'ACCEPTED' },
      select: {
        id: true, recipient: true, channel: true, deliveryState: true,
      },
    });
    if (!job) return { processed: false };
    const recipient = job.channel === 'WHATSAPP'
      ? 'whatsapp:' + job.recipient : job.recipient;
    // A callback referring to a different recipient cannot mutate this job.
    if (body.To !== recipient) return { processed: false };
    const previous = job.deliveryState;
    if (previous === next || previous === 'DELIVERED' && next !== 'READ' ||
        previous && FINAL_STATES.has(previous) ||
        previous && DELIVERY_RANK[next] < DELIVERY_RANK[previous]) {
      return { processed: false };
    }
    const errorCode = (next === 'FAILED' || next === 'UNDELIVERED') &&
      /^\d{3,6}$/.test(body.ErrorCode ?? '')
      ? body.ErrorCode : null;
    // Receipt and 21610 STOP suppression must commit atomically. Otherwise
    // a worker crash between the writes would make a callback retry look
    // like a duplicate while leaving future sends unblocked.
    const changed = await this.db.$transaction(async tx => {
      const updated = await tx.phonePassDeliveryJob.updateMany({
        where: { id: job.id, status: 'ACCEPTED', deliveryState: previous },
        data: {
          deliveryState: next, deliveryUpdatedAt: new Date(),
          deliveryErrorCode: errorCode,
        },
      });
      if (updated.count === 1 && errorCode === '21610') {
        await this.applyStop(tx, job.recipient, job.channel, new Date());
      }
      return updated.count;
    });
    return { processed: changed === 1 };
  }

  /**
   * STOP is global for the sending channel and sender, across ALL events.
   * START only removes the provider-side suppression; the guest must opt
   * in again through their invitation with a fresh SMS verification.
   */
  async inbound(body: Record<string, string>) {
    if (!ACCOUNT.test(body.AccountSid ?? '') ||
        body.AccountSid !== process.env.TWILIO_ACCOUNT_SID) {
      return { processed: false };
    }
    const whatsapp = body.From?.startsWith('whatsapp:') || false;
    const channel: PhonePassChannel = whatsapp ? 'WHATSAPP' : 'SMS';
    const phone = whatsapp ? body.From.slice('whatsapp:'.length) : body.From;
    const expectedSender = channel === 'SMS'
      ? process.env.TWILIO_SMS_FROM
      : process.env.TWILIO_WHATSAPP_FROM
        ? 'whatsapp:' + process.env.TWILIO_WHATSAPP_FROM
        : undefined;
    if (!phone || !E164.test(phone) || !expectedSender ||
        body.To !== expectedSender) return { processed: false };
    const message = (body.Body ?? '').trim().toUpperCase();
    const hint = (body.OptOutType ?? '').toUpperCase();
    // Advanced Opt-Out provides OptOutType; standard Twilio number
    // webhooks may instead supply only the exact STOP keyword.
    const command = hint === 'STOP' || hint === 'START' ? hint :
      ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'QUIT', 'END', 'CANCEL'].includes(message)
        ? 'STOP' :
        ['START', 'UNSTOP'].includes(message) ? 'START' : null;
    if (!command) return { processed: false };
    const now = new Date();
    const messageSid = body.MessageSid ?? body.SmsMessageSid;
    if (!SID.test(messageSid ?? '')) return { processed: false };

    try {
      // Durable SID dedup and the consent transition are ONE transaction.
      // An old retried STOP can never re-suppress after a later START.
      await this.db.$transaction(async tx => {
        await tx.twilioInboundEvent.create({
          data: { messageSid, channel, command },
        });
        if (command === 'START') {
          // START clears the provider block, not the guest's explicit consent.
          await tx.phoneChannelSuppression.updateMany({
            where: { phone, channel, clearedAt: null },
            data: { clearedAt: now },
          });
        } else {
          await this.applyStop(tx, phone, channel, now);
        }
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002') {
        return { processed: false }; // Duplicate provider message delivery.
      }
      throw error; // Let Twilio retry if a real DB failure prevented processing.
    }
    return { processed: true, action: command };
  }

  /** Safe to call if Twilio rejects a send with opt-out error 21610. */
  async suppress(phone: string, channel: PhonePassChannel, now = new Date()) {
    await this.db.$transaction(tx => this.applyStop(tx, phone, channel, now));
  }

  private async applyStop(
    tx: Prisma.TransactionClient, phone: string,
    channel: PhonePassChannel, now: Date,
  ) {
    await tx.phoneChannelSuppression.upsert({
      where: { phone_channel: { phone, channel } },
      create: { phone, channel, optedOutAt: now },
      update: { optedOutAt: now, clearedAt: null },
    });
    if (channel === 'SMS') {
      // Preserve independently confirmed WhatsApp permission.
      await tx.guestPhonePreference.updateMany({
        where: { phone, smsEnabled: true },
        data: { smsEnabled: false },
      });
    } else {
      await tx.guestPhonePreference.updateMany({
        where: { phone, whatsappEnabled: true },
        data: { whatsappEnabled: false },
      });
    }
    await tx.guestPhonePreference.updateMany({
      where: {
        phone, smsEnabled: false, whatsappEnabled: false,
        status: { in: ['ACTIVE', 'PENDING'] },
      },
      data: { status: 'UNSUBSCRIBED', verifiedAt: null },
    });
    await tx.phonePassDeliveryJob.updateMany({
      where: { recipient: phone, channel, status: 'QUEUED' },
      data: {
        status: 'CANCELLED', leaseUntil: null,
        errorCode: 'TWILIO_CHANNEL_STOP',
      },
    });
  }

  /** Used by the queue and preference flow as an additional safety gate. */
  async isSuppressed(phone: string, channel: PhonePassChannel): Promise<boolean> {
    return !!await this.db.phoneChannelSuppression.findFirst({
      where: { phone, channel, clearedAt: null },
      select: { id: true },
    });
  }
}
