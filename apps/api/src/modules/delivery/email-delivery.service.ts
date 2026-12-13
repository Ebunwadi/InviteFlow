import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import type { QueueEmailDto } from './dto/queue-email.dto';
import { deliveryMode } from './email-provider';
import {
  defaultEmailTemplate, snapshotEmailTemplate,
} from '../email-templates/email-template-renderer';

/** Do not return private invitation tokens, token hashes or provider credentials. */
const publicJob = {
  id: true, partyId: true, recipient: true, status: true,
  attempts: true, nextAttemptAt: true, providerId: true,
  errorCode: true, acceptedAt: true, createdAt: true,
} as const;

@Injectable()
export class EmailDeliveryService {
  constructor(private readonly db: PrismaService, private readonly events: EventsService) {}

  async settings(ownerId: string, eventId: string) {
    await this.events.one(ownerId, eventId);
    return {
      mode: deliveryMode(),
      workerEnabled: process.env.EMAIL_WORKER_ENABLED === 'true',
    };
  }

  async list(ownerId: string, eventId: string) {
    await this.events.one(ownerId, eventId);
    return this.db.emailDelivery.findMany({
      where: { party: { eventId } }, select: publicJob,
      orderBy: { createdAt: 'desc' }, take: 200,
    });
  }

  /**
   * Event-wide delivery journal. Earlier "Email Delivery" only showed manual
   * invitations, hiding worker-generated QR passes and campaign messages.
   * Every query is scoped by event ownership; contacts are visible to event
   * managers only. Never expose token hashes, credential URLs or message bodies.
   */
  async history(ownerId: string, eventId: string) {
    await this.events.one(ownerId, eventId);
    const select = {
      id: true, recipient: true, status: true, attempts: true,
      createdAt: true, providerId: true, errorCode: true,
    } as const;
    const [invitations, passes, campaigns, notifications, teamInvites] =
      await Promise.all([
        this.db.emailDelivery.findMany({
          where: { party: { eventId } }, select,
          orderBy: { createdAt: 'desc' }, take: 200,
        }),
        this.db.checkInDeliveryJob.findMany({
          where: { party: { eventId } }, select,
          orderBy: { createdAt: 'desc' }, take: 200,
        }),
        this.db.guestCampaignJob.findMany({
          where: { party: { eventId } },
          select: {
            ...select, campaign: { select: { kind: true } },
          },
          orderBy: { createdAt: 'desc' }, take: 200,
        }),
        this.db.guestNotificationEmailJob.findMany({
          where: { preference: { party: { eventId } } },
          select: { ...select, kind: true },
          orderBy: { createdAt: 'desc' }, take: 200,
        }),
        this.db.teamInvitationEmailJob.findMany({
          where: { member: { eventId } }, select,
          orderBy: { createdAt: 'desc' }, take: 200,
        }),
      ]);
    const rows = [
      ...invitations.map(item => ({ ...item, category: 'INVITATION' })),
      ...passes.map(item => ({ ...item, category: 'QR_PASS' })),
      ...campaigns.map(item => ({
        ...item, category: item.campaign.kind, campaign: undefined,
      })),
      ...notifications.map(item => ({
        ...item, category: item.kind === 'CONFIRM' ? 'SUBSCRIPTION_CONFIRMATION'
          : 'SUBSCRIPTION_WELCOME', kind: undefined,
      })),
      ...teamInvites.map(item => ({ ...item, category: 'TEAM_INVITATION' })),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 200);

    const providerIds = [...new Set(rows.map(row => row.providerId)
      .filter((id): id is string => !!id))];
    const receipts = providerIds.length
      ? await this.db.emailProviderReceipt.findMany({
        where: { providerId: { in: providerIds } },
        select: { providerId: true, state: true, reportedAt: true },
      })
      : [];
    const byProvider = new Map(receipts.map(receipt => [
      receipt.providerId, receipt,
    ]));
    return rows.map(row => ({
      id: row.id, category: row.category,
      recipient: row.recipient, status: row.status,
      attempts: row.attempts, createdAt: row.createdAt,
      errorCode: row.errorCode,
      // Provider acceptance is not recipient-server delivery.
      deliveryState: row.providerId
        ? byProvider.get(row.providerId)?.state ?? null : null,
      deliveryUpdatedAt: row.providerId
        ? byProvider.get(row.providerId)?.reportedAt ?? null : null,
    }));
  }

  async queue(ownerId: string, eventId: string, partyId: string, dto: QueueEmailDto) {
    const event = await this.events.one(ownerId, eventId);
    if (event.status !== 'PUBLISHED') {
      throw new ConflictException('Publish the event before sending invitations');
    }
    const party = await this.db.guestParty.findFirst({
      where: { id: partyId, eventId },
      include: { invitation: true },
    });
    if (!party) throw new NotFoundException('Guest party not found');
    const invitation = party.invitation;
    if (!invitation || invitation.revokedAt) {
      throw new ConflictException('Generate a current private invitation link first');
    }
    if (!party.contactEmail || !isEmail(party.contactEmail)) {
      throw new ConflictException('Add a valid contact email to this guest party');
    }
    const already = await this.db.emailDelivery.findUnique({
      where: { partyId_requestId: { partyId, requestId: dto.requestId } },
      select: publicJob,
    });
    if (already) return already;
    const pending = await this.db.emailDelivery.findFirst({
      where: { partyId, status: { in: ['QUEUED', 'PROCESSING', 'REVIEW'] } },
      select: publicJob,
    });
    if (pending) {
      throw new ConflictException(pending.status === 'REVIEW'
        ? 'A previous send has an uncertain outcome. Check your provider before sending again'
        : 'An invitation email is already waiting to send for this party');
    }
    // Snapshot the custom invitation design now, not when the worker runs.
    // A pending email must never silently change because the organiser later
    // edits its template. No bearer link or recipient token lives in this JSON.
    const configured = await this.db.eventEmailTemplate.findFirst({
      where: { eventId, purpose: 'INVITATION', isActive: true },
    });
    const snapshot = snapshotEmailTemplate(
      'INVITATION', configured?.version ?? 0,
      configured ?? defaultEmailTemplate('INVITATION'),
    );
    try {
      return await this.db.emailDelivery.create({
        data: {
          partyId, requestId: dto.requestId, requestedById: ownerId,
          recipient: party.contactEmail.toLowerCase(), invitationHash: invitation.tokenHash,
          templateSnapshot: snapshot as unknown as Prisma.InputJsonValue,
        }, select: publicJob,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const replay = await this.db.emailDelivery.findUnique({
          where: { partyId_requestId: { partyId, requestId: dto.requestId } },
          select: publicJob,
        });
        if (replay) return replay;
      }
      throw error;
    }
  }

  async cancel(ownerId: string, eventId: string, deliveryId: string) {
    await this.events.one(ownerId, eventId);
    const job = await this.db.emailDelivery.updateMany({
      where: { id: deliveryId, party: { eventId }, status: 'QUEUED' },
      data: { status: 'CANCELLED' },
    });
    if (!job.count) throw new ConflictException('Only queued emails can be cancelled');
    return { cancelled: true };
  }

  /** Only definite failures may be retried. REVIEW requires checking with the provider. */
  async retry(ownerId: string, eventId: string, deliveryId: string) {
    const event = await this.events.one(ownerId, eventId);
    if (event.status !== 'PUBLISHED') {
      throw new ConflictException('Restore or publish this event first');
    }
    const candidate = await this.db.emailDelivery.findFirst({
      where: { id: deliveryId, party: { eventId } },
      select: { partyId: true },
    });
    if (!candidate) throw new NotFoundException('Email delivery not found');
    const uncertain = await this.db.emailDelivery.count({
      where: { partyId: candidate.partyId, status: 'REVIEW' },
    });
    if (uncertain) {
      throw new ConflictException('Review the uncertain email outcome before retrying');
    }
    const job = await this.db.emailDelivery.updateMany({
      where: {
        id: deliveryId, partyId: candidate.partyId,
        party: { eventId }, status: 'FAILED',
      },
      data: { status: 'QUEUED', attempts: 0, nextAttemptAt: new Date(),
        leaseUntil: null, errorCode: null },
    });
    if (!job.count) throw new ConflictException('Only definitively failed emails can be retried');
    return { queued: true };
  }
}
