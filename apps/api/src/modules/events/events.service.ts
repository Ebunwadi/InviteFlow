import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { CreateEventDto } from './dto/create-event.dto';
import type { UpdateEventDto } from './dto/update-event.dto';
import type { CreateSessionDto } from './dto/create-session.dto';
import type { UpdateSessionDto } from './dto/update-session.dto';
import { assertTimeZone, instant, titleSlug, validateWindow } from './event-validation';

@Injectable()
export class EventsService {
  constructor(private readonly db: PrismaService) {}

  /**
   * The dashboard includes events owned by the user AND events whose team
   * invitations they explicitly accepted. Pending/revoked members have no
   * access. Membership role is returned for safe frontend navigation.
   */
  async list(userId: string) {
    const rows = await this.db.event.findMany({
      where: { OR: [
        { ownerId: userId },
        { teamMembers: { some: { userId, status: 'ACTIVE' } } },
      ] },
      include: {
        _count: { select: { sessions: true } },
        teamMembers: {
          where: { userId, status: 'ACTIVE' }, select: { role: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map(({ teamMembers, ...event }) => ({
      ...event,
      myRole: event.ownerId === userId ? 'OWNER' : teamMembers[0]?.role,
    }));
  }

  /** Aggregate only this organiser's records for the dashboard cards.
   * Invitees = named guests, not unclaimed plus-one allowances.
   * RSVPs = parties with a current response (attending OR declined).
   */
  async dashboardSummary(ownerId: string) {
    const availableEvents = {
      OR: [
        { ownerId },
        { teamMembers: { some: { userId: ownerId, status: 'ACTIVE' as const } } },
      ],
    };
    const [eventCount, invitedGuests, rsvpResponses] = await Promise.all([
      this.db.event.count({ where: availableEvents }),
      this.db.guest.count({ where: { party: { event: availableEvents } } }),
      this.db.rsvp.count({ where: { party: { event: availableEvents } } }),
    ]);
    return { eventCount, invitedGuests, rsvpResponses };
  }

  async one(ownerId: string, eventId: string) {
    const event = await this.db.event.findFirst({
      where: { id: eventId, ownerId },
      include: { sessions: { orderBy: { startsAt: 'asc' } } },
    });
    // 404 instead of 403 avoids leaking whether another organiser owns this ID.
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  create(ownerId: string, dto: CreateEventDto) {
    assertTimeZone(dto.timezone);
    const customType = this.normaliseCustomType(dto.type, dto.customType);
    const title = dto.title.trim();
    if (title.length < 3) throw new BadRequestException('Event title must be at least 3 characters');
    // A random suffix makes slugs safe for similarly-named celebrations.
    const slug = `${titleSlug(title)}-${randomBytes(8).toString('hex')}`;
    return this.db.event.create({
      data: {
        ownerId, title, slug, type: dto.type, customType, timezone: dto.timezone,
        description: dto.description?.trim() ?? null,
        rsvpDeadline: dto.rsvpDeadline ? instant(dto.rsvpDeadline) : null,
        capacity: dto.capacity ?? null,
      },
      include: { sessions: true },
    });
  }

  async update(ownerId: string, eventId: string, dto: UpdateEventDto) {
    const event = await this.one(ownerId, eventId);
    this.assertEditable(event.status);
    if (dto.timezone !== undefined) assertTimeZone(dto.timezone);
    if (dto.title !== undefined && dto.title.trim().length < 3) throw new BadRequestException('Event title must be at least 3 characters');
    // If the category changes away from OTHER, clear any old custom description.
    // If a draft is already OTHER, a patch to an unrelated property keeps its label.
    const type = dto.type ?? event.type;
    const proposedCustomType = type === 'OTHER'
      ? (dto.customType !== undefined ? dto.customType : event.customType)
      : (dto.customType ?? null);
    const customType = this.normaliseCustomType(type, proposedCustomType);
    const data = {
      ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
      ...(dto.description !== undefined ? { description: dto.description?.trim() ?? null } : {}),
      ...(dto.type !== undefined ? { type: dto.type } : {}),
      ...((dto.type !== undefined || dto.customType !== undefined) ? { customType } : {}),
      ...(dto.timezone !== undefined ? { timezone: dto.timezone } : {}),
      ...(dto.rsvpDeadline !== undefined ? { rsvpDeadline: dto.rsvpDeadline ? instant(dto.rsvpDeadline) : null } : {}),
      ...(dto.capacity !== undefined ? { capacity: dto.capacity } : {}),
    };
    if (event.status === 'PUBLISHED') {
      await this.mutatePublished(ownerId, eventId, 'event.updated', async (tx) =>
        tx.event.updateMany({ where: { id: eventId, ownerId, status: 'PUBLISHED' }, data }));
      return this.one(ownerId, eventId);
    }
    const result = await this.db.event.updateMany({ where: { id: eventId, ownerId, status: 'DRAFT' }, data });
    if (!result.count) throw new ConflictException('Event changed; refresh and retry');
    return this.one(ownerId, eventId);
  }

  /** Publish only after at least one ceremony/session is configured. */
  async publish(ownerId: string, eventId: string) {
    return this.db.$transaction(async (tx) => {
      const event = await tx.event.findFirst({
        where: { id: eventId, ownerId },
        include: { sessions: { orderBy: { startsAt: 'asc' } } },
      });
      if (!event) throw new NotFoundException('Event not found');
      this.assertDraft(event.status);
      if (!event.sessions.length) throw new BadRequestException('Add at least one session before publishing');
      if (event.rsvpDeadline && event.rsvpDeadline >= event.sessions[0].startsAt) {
        throw new BadRequestException('RSVP deadline must precede the first session');
      }
      const updated = await tx.event.updateMany({
        where: { id: eventId, ownerId, status: 'DRAFT' },
        data: { status: 'PUBLISHED', publishedAt: new Date() },
      });
      if (!updated.count) throw new ConflictException('Event changed; refresh and retry');
      return tx.event.findUniqueOrThrow({
        where: { id: eventId }, include: { sessions: { orderBy: { startsAt: 'asc' } } },
      });
    });
  }

  /** Archiving suspends editing without deleting designs or publication history. */
  async archive(ownerId: string, eventId: string) {
    const event = await this.one(ownerId, eventId);
    if (event.status !== 'PUBLISHED') throw new ConflictException('Only published events can be archived');
    await this.mutatePublished(ownerId, eventId, 'event.archived', async tx => {
      const updated = await tx.event.updateMany({
        where: { id: eventId, ownerId, status: 'PUBLISHED' }, data: { status: 'ARCHIVED' },
      });
      if (!updated.count) throw new ConflictException('Event changed; refresh and retry');
    });
    return this.one(ownerId, eventId);
  }

  /** Restoring a previously published event keeps its sessions, versions and history. */
  async restore(ownerId: string, eventId: string) {
    const event = await this.one(ownerId, eventId);
    if (event.status !== 'ARCHIVED') throw new ConflictException('Only archived events can be restored');
    await this.mutatePublished(ownerId, eventId, 'event.restored', async tx => {
      const updated = await tx.event.updateMany({
        where: { id: eventId, ownerId, status: 'ARCHIVED' }, data: { status: 'PUBLISHED' },
      });
      if (!updated.count) throw new ConflictException('Event changed; refresh and retry');
    }, 'ARCHIVED');
    return this.one(ownerId, eventId);
  }

  async remove(ownerId: string, eventId: string): Promise<void> {
    await this.one(ownerId, eventId);
    const result = await this.db.event.deleteMany({ where: { id: eventId, ownerId, status: 'DRAFT' } });
    if (!result.count) throw new ConflictException('Only drafts can be deleted');
  }

  async createSession(ownerId: string, eventId: string, dto: CreateSessionDto) {
    const event = await this.one(ownerId, eventId);
    this.assertEditable(event.status);
    if (dto.title.trim().length < 2) throw new BadRequestException('Session title must be at least 2 characters');
    const startsAt = instant(dto.startsAt);
    const endsAt = dto.endsAt ? instant(dto.endsAt) : null;
    validateWindow(startsAt, endsAt);
    const data = {
      eventId, title: dto.title.trim(), startsAt, endsAt,
      venueName: dto.venueName?.trim() ?? null,
      venueAddress: dto.venueAddress?.trim() ?? null,
      capacity: dto.capacity ?? null,
    };
    if (event.status === 'PUBLISHED') {
      return this.mutatePublished(ownerId, eventId, 'session.created', tx => tx.eventSession.create({ data }));
    }
    return this.db.eventSession.create({ data });
  }

  async updateSession(ownerId: string, eventId: string, sessionId: string, dto: UpdateSessionDto) {
    const event = await this.one(ownerId, eventId);
    this.assertEditable(event.status);
    const old = await this.db.eventSession.findFirst({ where: { id: sessionId, eventId } });
    if (!old) throw new NotFoundException('Session not found');
    if (dto.title !== undefined && dto.title.trim().length < 2) throw new BadRequestException('Session title must be at least 2 characters');
    const startsAt = dto.startsAt === undefined ? old.startsAt : instant(dto.startsAt);
    const endsAt = dto.endsAt === undefined ? old.endsAt : dto.endsAt ? instant(dto.endsAt) : null;
    validateWindow(startsAt, endsAt);
    const data = {
      ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
      ...(dto.startsAt !== undefined ? { startsAt } : {}),
      ...(dto.endsAt !== undefined ? { endsAt } : {}),
      ...(dto.venueName !== undefined ? { venueName: dto.venueName?.trim() ?? null } : {}),
      ...(dto.venueAddress !== undefined ? { venueAddress: dto.venueAddress?.trim() ?? null } : {}),
      ...(dto.capacity !== undefined ? { capacity: dto.capacity } : {}),
    };
    if (event.status === 'PUBLISHED') {
      return this.mutatePublished(ownerId, eventId, 'session.updated', async tx => {
        const updated = await tx.eventSession.updateMany({
          where: { id: sessionId, eventId, event: { ownerId, status: 'PUBLISHED' } },
          data,
        });
        if (!updated.count) throw new NotFoundException('Session not found');
        return tx.eventSession.findFirstOrThrow({ where: { id: sessionId, eventId } });
      });
    }
    // Relationship predicate rechecks owner and lifecycle at the write boundary.
    const result = await this.db.eventSession.updateMany({
      where: { id: sessionId, eventId, event: { ownerId, status: 'DRAFT' } }, data,
    });
    if (!result.count) throw new ConflictException('Event changed; refresh and retry');
    return this.db.eventSession.findFirstOrThrow({ where: { id: sessionId, eventId } });
  }

  async removeSession(ownerId: string, eventId: string, sessionId: string): Promise<void> {
    const event = await this.one(ownerId, eventId);
    this.assertEditable(event.status);
    if (event.status === 'PUBLISHED') {
      await this.mutatePublished(ownerId, eventId, 'session.deleted', async tx => {
        const confirmed = await tx.rsvpSessionAttendance.count({ where: { sessionId } });
        if (confirmed) {
          throw new ConflictException('Guests have RSVP’d to this session. Changes require an organiser correction workflow');
        }
        const result = await tx.eventSession.deleteMany({
          where: { id: sessionId, eventId, event: { ownerId, status: 'PUBLISHED' } },
        });
        if (!result.count) throw new NotFoundException('Session not found');
      });
      return;
    }
    const result = await this.db.eventSession.deleteMany({
      where: { id: sessionId, eventId, event: { ownerId, status: 'DRAFT' } },
    });
    if (!result.count) throw new NotFoundException('Session not found');
  }

  /** Only OTHER events carry a human-readable custom category label. */
  private normaliseCustomType(type: string, value: string | null | undefined): string | null {
    const customType = value?.trim() ?? '';
    if (type === 'OTHER') {
      if (customType.length < 2 || customType.length > 100) {
        throw new BadRequestException('Enter a celebration type between 2 and 100 characters when choosing Other');
      }
      return customType;
    }
    if (customType) throw new BadRequestException('Custom celebration type is only allowed for Other');
    return null;
  }

  async revisions(ownerId: string, eventId: string) {
    await this.one(ownerId, eventId);
    return this.db.eventRevision.findMany({ where: { eventId }, orderBy: { revision: 'desc' } });
  }

  /**
   * Every published-event edit is transactional and leaves a durable revision.
   * A failed validation rolls back the change, avoiding silent guest-visible drift.
   */
  private async mutatePublished<T>(
    ownerId: string, eventId: string, action: string,
    mutation: (tx: Prisma.TransactionClient) => Promise<T>,
    expectedStatus: 'PUBLISHED' | 'ARCHIVED' = 'PUBLISHED',
  ): Promise<T> {
    try {
      return await this.db.$transaction(async tx => {
        const existing = await tx.event.findFirst({ where: { id: eventId, ownerId, status: expectedStatus } });
        if (!existing) throw new ConflictException('Event status changed; refresh and retry');
        // Optimistic revision predicate prevents competing updates from losing history.
        const bumped = await tx.event.updateMany({
          where: { id: eventId, ownerId, status: expectedStatus, contentRevision: existing.contentRevision },
          data: { contentRevision: { increment: 1 } },
        });
        if (!bumped.count) throw new ConflictException('Event changed; refresh and retry');
        const result = await mutation(tx);
        const updated = await tx.event.findUniqueOrThrow({
          where: { id: eventId }, include: { sessions: { orderBy: { startsAt: 'asc' } } },
        });
        if (!updated.sessions.length) {
          throw new BadRequestException('A published event must keep at least one session');
        }
        if (updated.rsvpDeadline && updated.rsvpDeadline >= updated.sessions[0].startsAt) {
          throw new BadRequestException('RSVP deadline must precede the first session');
        }
        // Capacity changes must never evict seats already confirmed. Running this
        // inside the serializable transaction prevents races with guest submissions.
        const confirmedGuests = await tx.rsvpAttendee.count({
          where: { rsvp: { party: { eventId }, status: 'ATTENDING' } },
        });
        if (updated.capacity !== null && confirmedGuests > updated.capacity) {
          throw new ConflictException('Event capacity cannot be lower than confirmed RSVPs');
        }
        for (const session of updated.sessions) {
          if (session.capacity === null) continue;
          const confirmed = await tx.rsvpSessionAttendance.count({
            where: { sessionId: session.id },
          });
          if (confirmed > session.capacity) {
            throw new ConflictException('Session capacity cannot be lower than confirmed RSVPs');
          }
        }
        // Snapshot contains only event/session data, never authentication credentials.
        const snapshot = {
          status: updated.status,
          title: updated.title, description: updated.description, type: updated.type,
          customType: updated.customType, timezone: updated.timezone,
          rsvpDeadline: updated.rsvpDeadline?.toISOString() ?? null,
          capacity: updated.capacity,
          sessions: updated.sessions.map(s => ({
            id: s.id, title: s.title, startsAt: s.startsAt.toISOString(),
            endsAt: s.endsAt?.toISOString() ?? null, venueName: s.venueName,
            venueAddress: s.venueAddress, capacity: s.capacity,
          })),
        };
        await tx.eventRevision.create({
          data: {
            eventId, revision: updated.contentRevision, action, actorId: ownerId,
            snapshot: snapshot as Prisma.InputJsonValue,
          },
        });
        return result;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Concurrent edit detected; refresh and retry');
      }
      throw error;
    }
  }

  private assertEditable(status: string) {
    if (status === 'ARCHIVED') throw new ConflictException('Archived events cannot be edited');
  }

  private assertDraft(status: string) {
    if (status !== 'DRAFT') throw new ConflictException('Only draft events can be published');
  }
}
