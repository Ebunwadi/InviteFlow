import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, EmailReceiptState } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';

type ResendEvent = {
  type?: unknown;
  created_at?: unknown;
  data?: { email_id?: unknown };
};

const STATES: Record<string, { state: EmailReceiptState; priority: number }> = {
  'email.delivery_delayed': { state: 'DELAYED', priority: 1 },
  'email.delivered': { state: 'DELIVERED', priority: 2 },
  'email.failed': { state: 'FAILED', priority: 3 },
  'email.bounced': { state: 'BOUNCED', priority: 4 },
  'email.complained': { state: 'COMPLAINED', priority: 5 },
};

/**
 * Idempotent, monotonic receipt updates keyed by Resend's email_id.
 * Persists a receipt even if webhook arrives before the original email
 * worker stores its providerId. Never persists or logs email addresses.
 */
@Injectable()
export class ResendReceiptsService {
  constructor(private readonly db: PrismaService) {}

  async record(input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Invalid webhook event');
    }
    const payload = input as ResendEvent;
    if (typeof payload.type !== 'string') {
      throw new BadRequestException('Invalid event type');
    }
    const value = STATES[payload.type];
    if (!value) return { acknowledged: true };

    const id = payload.data?.email_id;
    if (typeof id !== 'string' || id.length < 8 || id.length > 120 ||
        !/^[A-Za-z0-9_-]+$/.test(id)) {
      throw new BadRequestException('Invalid message identifier');
    }
    if (typeof payload.created_at !== 'string') {
      throw new BadRequestException('Missing event timestamp');
    }
    const reportedAt = new Date(payload.created_at);
    if (Number.isNaN(reportedAt.getTime())) {
      throw new BadRequestException('Invalid event timestamp');
    }
    try {
      await this.db.emailProviderReceipt.create({
        data: { providerId: id, ...value, reportedAt },
      });
      return { acknowledged: true };
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== 'P2002') throw error;
    }

    // A replay or out-of-order event cannot downgrade a delivered, bounced
    // or complained state to "delayed". Serious outcomes take precedence.
    await this.db.emailProviderReceipt.updateMany({
      where: {
        providerId: id,
        OR: [
          { priority: { lt: value.priority } },
          { priority: value.priority, reportedAt: { lt: reportedAt } },
        ],
      },
      data: { ...value, reportedAt },
    });
    return { acknowledged: true };
  }
}
