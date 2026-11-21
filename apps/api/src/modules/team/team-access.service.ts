import {
  Injectable, NotFoundException,
} from '@nestjs/common';
import { Prisma, EventTeamRole } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';

export type EventAccessLevel = 'MANAGE' | 'ROSTER';
export type EventRole = 'OWNER' | EventTeamRole;
export type EventAccessDetails = { ownerId: string; role: EventRole };

/** This check is central to every event-scoped API route. */
@Injectable()
export class TeamAccessService {
  constructor(private readonly db: PrismaService) {}

  async require(
    userId: string, eventId: string, level: EventAccessLevel,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<EventAccessDetails> {
    const event = await tx.event.findUnique({
      where: { id: eventId },
      select: {
        ownerId: true,
        teamMembers: {
          where: { userId, status: 'ACTIVE' },
          select: { role: true },
        },
      },
    });
    if (!event) throw new NotFoundException('Event not found');
    if (event.ownerId === userId) return { ownerId: event.ownerId, role: 'OWNER' };
    const member = event.teamMembers[0];
    // A supervisor never gets the organiser's editing/data-export access,
    // regardless of whether they discover an endpoint's URL.
    if (!member || (level === 'MANAGE' && member.role !== 'CO_ORGANISER')) {
      throw new NotFoundException('Event not found');
    }
    return { ownerId: event.ownerId, role: member.role };
  }
}
