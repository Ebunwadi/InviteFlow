import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma, AccountActionPurpose } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { newActionNonce, actionToken, actionTokenHash } from './account-token';
import { snapshotEmailTemplate } from '../email-templates/email-template-renderer';
import { defaultAccountTemplate } from './account-email.template';

const COOLDOWN_MS = 5 * 60_000;
const VERIFY_LIFETIME_MS = 24 * 60 * 60_000;
const RESET_LIFETIME_MS = 60 * 60_000;

@Injectable()
export class AccountEmailService {
  constructor(private readonly db: PrismaService) {}

  /** The caller may enqueue this inside an existing registration transaction. */
  async createInTransaction(
    tx: Prisma.TransactionClient,
    userId: string,
    recipient: string,
    purpose: AccountActionPurpose,
  ): Promise<void> {
    const id = randomUUID();
    const nonce = newActionNonce();
    const signed = actionToken(purpose, id, nonce);
    const expiresAt = new Date(Date.now() +
      (purpose === 'VERIFY_EMAIL' ? VERIFY_LIFETIME_MS : RESET_LIFETIME_MS));
    // Account verification and password recovery are security-critical
    // platform messages, not event-organiser customisable emails.
    // Previously saved organiser designs remain in legacy storage but
    // are never used for new account actions.
    const snapshot = snapshotEmailTemplate(purpose, 0,
      defaultAccountTemplate(purpose));
    await tx.accountActionToken.create({
      data: { id, userId, recipient, purpose, nonce,
        tokenHash: actionTokenHash(signed), expiresAt,
        emailJob: { create: {
          recipient, templateSnapshot: snapshot as unknown as Prisma.InputJsonValue,
        } } },
    });
  }

  /**
   * Use a user-scoped cooldown and refuse to queue another while a send is
   * queued, processing or awaiting human review. Never return a token.
   * Serializable transaction limits races across API replicas.
   */
  async request(userId: string, recipient: string, purpose: AccountActionPurpose): Promise<void> {
    const now = new Date();
    await this.db.$transaction(async tx => {
      const recent = await tx.accountActionToken.findFirst({
        where: { userId, purpose, createdAt: { gte: new Date(now.getTime() - COOLDOWN_MS) } },
        select: { id: true },
      });
      if (recent) return;
      const pending = await tx.accountEmailJob.findFirst({
        // An expired or consumed account link cannot be reused; do not
        // block recovery indefinitely for a stale uncertain provider result.
        where: { token: { userId, purpose, expiresAt: { gt: now }, consumedAt: null },
          status: { in: ['QUEUED', 'PROCESSING', 'REVIEW'] } },
        select: { id: true },
      });
      if (pending) return;
      // Only the most recently requested link remains actionable.
      await tx.accountActionToken.updateMany({
        where: { userId, purpose, consumedAt: null },
        data: { consumedAt: now },
      });
      await this.createInTransaction(tx, userId, recipient, purpose);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
