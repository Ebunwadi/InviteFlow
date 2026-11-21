import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { TeamAccessService } from '../team/team-access.service';

/** Organiser-only status summary. Supervisors see no subscription email PII. */
@Injectable()
export class CheckInDeliveryService {
  constructor(private readonly db: PrismaService, private readonly access: TeamAccessService) {}

  async list(actorId: string, eventId: string) {
    await this.access.require(actorId, eventId, 'MANAGE');
    const rows = await this.db.checkInDeliveryJob.findMany({
      where: { party: { eventId } },
      select: {
        id: true, sessionId: true, recipient: true,
        status: true, acceptedAt: true, errorCode: true, dueAt: true,
        party: { select: { label: true } },
      },
      orderBy: { createdAt: 'desc' }, take: 200,
    });
    return rows.map(row => ({
      id: row.id, sessionId: row.sessionId, partyLabel: row.party.label,
      recipient: row.recipient,
      status: row.status, acceptedAt: row.acceptedAt,
      errorCode: row.errorCode, dueAt: row.dueAt,
    }));
  }
}
