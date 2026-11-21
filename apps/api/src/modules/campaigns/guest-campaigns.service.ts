import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { TeamAccessService } from '../team/team-access.service';
import {
  defaultEmailTemplate, snapshotEmailTemplate,
} from '../email-templates/email-template-renderer';
import type { CreateGuestCampaignDto } from './dto/create-campaign.dto';

const DAY_MS = 24 * 60 * 60_000;

/** Campaign creation and history are exclusively for event managers. */
@Injectable()
export class GuestCampaignsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: TeamAccessService,
  ) {}

  async create(actorId: string, eventId: string, dto: CreateGuestCampaignDto) {
    await this.access.require(actorId, eventId, 'MANAGE');
    const now = new Date();
    const sendAt = dto.sendAt ? new Date(dto.sendAt) : now;
    if (!Number.isFinite(sendAt.getTime()) ||
        sendAt.getTime() < now.getTime() - 60_000) {
      throw new BadRequestException('Choose a valid future send time');
    }
    const event = await this.db.event.findUnique({
      where: { id: eventId }, select: { status: true },
    });
    if (event?.status !== 'PUBLISHED') {
      throw new ConflictException('Publish the event before scheduling messages');
    }
    const session = await this.db.eventSession.findFirst({
      where: { id: dto.sessionId, eventId },
      select: { id: true, startsAt: true },
    });
    if (!session) throw new NotFoundException('Event session not found');
    if (session.startsAt <= now || sendAt >= session.startsAt) {
      throw new BadRequestException('Messages must be sent before the session begins');
    }

    // Bound unsolicited mail volume even if an organiser repeats the action.
    const recent = await this.db.guestCampaign.count({
      where: { eventId, createdAt: { gte: new Date(now.getTime() - DAY_MS) } },
    });
    if (recent >= 10) throw new ConflictException('Daily limit of 10 campaigns reached');
    const sessionCount = await this.db.guestCampaign.count({
      where: { sessionId: session.id, status: { not: 'CANCELLED' } },
    });
    if (sessionCount >= 8) {
      throw new ConflictException('Maximum of eight active campaigns per session');
    }
    const purpose = dto.kind;
    const active = await this.db.eventEmailTemplate.findFirst({
      where: { eventId, purpose, isActive: true },
    });
    const snapshot = snapshotEmailTemplate(
      purpose, active?.version ?? 0,
      active ?? defaultEmailTemplate(purpose),
    );
    return this.db.guestCampaign.create({
      data: {
        eventId, sessionId: session.id, createdById: actorId,
        kind: dto.kind, title: dto.title.trim(), sendAt,
        sessionStartsAt: session.startsAt,
        templateSnapshot: snapshot as unknown as Prisma.InputJsonValue,
      },
      select: {
        id: true, title: true, kind: true, status: true,
        sessionId: true, sendAt: true, createdAt: true,
      },
    });
  }

  async list(actorId: string, eventId: string) {
    await this.access.require(actorId, eventId, 'MANAGE');
    const rows = await this.db.guestCampaign.findMany({
      where: { eventId },
      select: {
        id: true, kind: true, title: true, status: true,
        sendAt: true, createdAt: true, queuedAt: true,
        session: { select: { id: true, title: true, startsAt: true } },
      },
      take: 100, orderBy: { createdAt: 'desc' },
    });
    if (!rows.length) return [];
    // Aggregate in SQL, not by returning a potentially huge address list.
    const counts = await this.db.guestCampaignJob.groupBy({
      by: ['campaignId', 'status'],
      where: { campaignId: { in: rows.map(row => row.id) } },
      _count: { _all: true },
    });
    return rows.map(row => ({
      ...row,
      deliveryCounts: Object.fromEntries(
        counts.filter(count => count.campaignId === row.id)
          .map(count => [count.status, count._count._all]),
      ),
    }));
  }

  async cancel(actorId: string, eventId: string, campaignId: string) {
    await this.access.require(actorId, eventId, 'MANAGE');
    const campaign = await this.db.guestCampaign.findFirst({
      where: { id: campaignId, eventId }, select: { id: true },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');
    await this.db.$transaction(async tx => {
      await tx.guestCampaign.updateMany({
        where: { id: campaignId, status: { in: ['SCHEDULED', 'QUEUED'] } },
        data: { status: 'CANCELLED' },
      });
      // Already-accepted messages cannot be unsent. Worker rechecks status
      // before attempting to send any remaining pending jobs.
      await tx.guestCampaignJob.updateMany({
        where: { campaignId, status: 'QUEUED' },
        data: { status: 'CANCELLED', errorCode: 'CAMPAIGN_CANCELLED' },
      });
    });
    return { cancelled: true };
  }
}
