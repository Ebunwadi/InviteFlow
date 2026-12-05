import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import {
  AssignSeatDto, CreateRsvpQuestionDto, CreateSeatingTableDto,
  UpdateRsvpQuestionDto, UpdateSeatingTableDto,
} from './planning.dto';

/** Excel/CSV formula injection must never execute from a guest-provided value. */
export function safeCsv(value: unknown): string {
  let s = String(value ?? '').replace(/\r\n?/g, '\n');
  // Strip leading whitespace/control characters only for checking; retain
  // the original value in the export. Avoid control characters in regexes.
  const stripped = s.trimStart();
  let index = 0;
  while (index < stripped.length &&
      (stripped.charCodeAt(index) < 32 || stripped.charCodeAt(index) === 127)) index++;
  if (index < stripped.length && '=+-@'.includes(stripped.charAt(index))) {
    s = "'" + s;
  }
  return '"' + s.replace(/"/g, '""') + '"';
}

@Injectable()
export class PlanningService {
  constructor(private readonly db: PrismaService, private readonly events: EventsService) {}

  private async editable(ownerId: string, eventId: string) {
    const event = await this.events.one(ownerId, eventId);
    if (event.status === 'ARCHIVED') throw new ConflictException('Restore the event before editing planning data');
    return event;
  }

  /** Management-only: always resolve the real owner via EventAccessGuard. */
  async seating(ownerId: string, eventId: string) {
    const event = await this.events.one(ownerId, eventId);
    const [tables, attendances, assignments] = await Promise.all([
      this.db.seatingTable.findMany({
        where: { eventId },
        include: { _count: { select: { assignments: true } } },
        orderBy: [{ sessionId: 'asc' }, { createdAt: 'asc' }],
      }),
      this.db.rsvpSessionAttendance.findMany({
        where: {
          session: { eventId },
          attendee: { rsvp: { status: 'ATTENDING' } },
        },
        select: {
          attendeeId: true, sessionId: true,
          attendee: { select: {
            fullName: true,
            rsvp: { select: { party: { select: { label: true } } } },
          } },
        },
        orderBy: { attendee: { fullName: 'asc' } },
      }),
      this.db.seatingAssignment.findMany({
        where: { table: { eventId } },
        select: { attendeeId: true, sessionId: true, tableId: true },
      }),
    ]);
    const assigned = new Map(assignments.map(a => [a.attendeeId + ':' + a.sessionId, a.tableId]));
    return {
      archived: event.status === 'ARCHIVED',
      sessions: event.sessions.map(s => ({ id: s.id, title: s.title })),
      tables: tables.map(t => ({
        id: t.id, sessionId: t.sessionId, name: t.name,
        capacity: t.capacity, assigned: t._count.assignments,
      })),
      attendees: attendances.map(a => ({
        attendeeId: a.attendeeId, sessionId: a.sessionId,
        name: a.attendee.fullName, partyLabel: a.attendee.rsvp.party.label,
        tableId: assigned.get(a.attendeeId + ':' + a.sessionId) ?? null,
      })),
    };
  }

  async createTable(ownerId: string, eventId: string, dto: CreateSeatingTableDto) {
    const event = await this.editable(ownerId, eventId);
    if (!dto.name.trim()) throw new BadRequestException('Table name is required');
    if (!event.sessions.some(s => s.id === dto.sessionId)) {
      throw new BadRequestException('Session does not belong to this event');
    }
    if (await this.db.seatingTable.count({ where: { eventId } }) >= 150) {
      throw new BadRequestException('Maximum 150 tables per event');
    }
    try {
      return await this.db.seatingTable.create({
        data: {
          eventId, sessionId: dto.sessionId, name: dto.name.trim(),
          capacity: dto.capacity,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A table with that name already exists for this session');
      }
      throw error;
    }
  }

  async updateTable(ownerId: string, eventId: string, tableId: string,
    dto: UpdateSeatingTableDto) {
    await this.editable(ownerId, eventId);
    if (dto.name !== undefined && !dto.name.trim()) {
      throw new BadRequestException('Table name is required');
    }
    try {
      return await this.db.$transaction(async tx => {
        const table = await tx.seatingTable.findFirst({
          where: { id: tableId, eventId },
          include: { _count: { select: { assignments: true } } },
        });
        if (!table) throw new NotFoundException('Table not found');
        if (dto.capacity !== undefined && dto.capacity < table._count.assignments) {
          throw new ConflictException('Cannot reduce capacity below occupied seats');
        }
        return tx.seatingTable.update({
          where: { id: table.id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
            ...(dto.capacity !== undefined ? { capacity: dto.capacity } : {}),
          },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) { this.translateConflict(error); throw error; }
  }

  async deleteTable(ownerId: string, eventId: string, tableId: string) {
    await this.editable(ownerId, eventId);
    try {
      return await this.db.$transaction(async tx => {
        const table = await tx.seatingTable.findFirst({ where: { id: tableId, eventId } });
        if (!table) throw new NotFoundException('Table not found');
        if (await tx.seatingAssignment.count({ where: { tableId } })) {
          throw new ConflictException('Unassign the attendees before removing this table');
        }
        await tx.seatingTable.delete({ where: { id: tableId } });
        return { removed: true };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) { this.translateConflict(error); throw error; }
  }

  /** Serializable isolation prevents two organisers filling the same final chair. */
  async assign(ownerId: string, eventId: string, dto: AssignSeatDto) {
    await this.editable(ownerId, eventId);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.db.$transaction(async tx => {
          const attendance = await tx.rsvpSessionAttendance.findUnique({
            where: { attendeeId_sessionId: {
              attendeeId: dto.attendeeId, sessionId: dto.sessionId,
            } },
            include: { attendee: { include: { rsvp: { include: { party: true } } } } },
          });
          if (!attendance || attendance.attendee.rsvp.status !== 'ATTENDING' ||
              attendance.attendee.rsvp.party.eventId !== eventId) {
            throw new BadRequestException('Only confirmed attendees in this event can be seated');
          }
          if (!dto.tableId) {
            await tx.seatingAssignment.deleteMany({
              where: { attendeeId: dto.attendeeId, sessionId: dto.sessionId },
            });
            return { assigned: false };
          }
          const table = await tx.seatingTable.findFirst({
            where: { id: dto.tableId, eventId, sessionId: dto.sessionId },
          });
          if (!table) throw new NotFoundException('Table unavailable for this session');
          const current = await tx.seatingAssignment.findUnique({
            where: { attendeeId_sessionId: {
              attendeeId: dto.attendeeId, sessionId: dto.sessionId,
            } },
          });
          if (current?.tableId === table.id) return { assigned: true };
          const occupied = await tx.seatingAssignment.count({ where: { tableId: table.id } });
          if (occupied >= table.capacity) throw new ConflictException('Table is full');
          await tx.seatingAssignment.upsert({
            where: { attendeeId_sessionId: {
              attendeeId: dto.attendeeId, sessionId: dto.sessionId,
            } },
            create: {
              attendeeId: dto.attendeeId, sessionId: dto.sessionId, tableId: table.id,
            },
            update: { tableId: table.id, assignedAt: new Date() },
          });
          return { assigned: true };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2034' && attempt < 2) continue;
        this.translateConflict(error);
        throw error;
      }
    }
    throw new ConflictException('Concurrent seating changes; refresh and retry');
  }

  private translateConflict(error: unknown): void {
    if (error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(error.code)) {
      throw new ConflictException('The plan changed concurrently or a table name already exists. Refresh and try again');
    }
  }

  async seatingCsv(ownerId: string, eventId: string) {
    const plan = await this.seating(ownerId, eventId);
    const sessions = new Map(plan.sessions.map(s => [s.id, s.title]));
    const tables = new Map(plan.tables.map(t => [t.id, t.name]));
    return [
      ['Session', 'Guest', 'Party', 'Table'].map(safeCsv).join(','),
      ...plan.attendees.map(a => [
        sessions.get(a.sessionId), a.name, a.partyLabel,
        a.tableId ? tables.get(a.tableId) : 'Unassigned',
      ].map(safeCsv).join(',')),
    ].join('\r\n') + '\r\n';
  }

  async questions(ownerId: string, eventId: string) {
    await this.events.one(ownerId, eventId);
    return this.db.rsvpQuestion.findMany({
      where: { eventId }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async createQuestion(ownerId: string, eventId: string, dto: CreateRsvpQuestionDto) {
    await this.editable(ownerId, eventId);
    if (dto.label.trim().length < 3) {
      throw new BadRequestException('Question needs at least three characters');
    }
    const count = await this.db.rsvpQuestion.count({ where: { eventId } });
    if (count >= 20) throw new BadRequestException('Maximum 20 RSVP questions per event');
    const options = dto.options.map(o => o.trim()).filter(Boolean);
    if (dto.kind === 'CHOICE' && (options.length < 2 ||
        new Set(options.map(o => o.toLowerCase())).size !== options.length)) {
      throw new BadRequestException('Choice questions require at least two different options');
    }
    if (dto.kind === 'TEXT' && options.length) {
      throw new BadRequestException('Free-text questions cannot have choice options');
    }
    return this.db.rsvpQuestion.create({
      data: {
        eventId, label: dto.label.trim(), kind: dto.kind,
        options: options as Prisma.InputJsonValue, isRequired: dto.isRequired,
        position: count,
      },
    });
  }

  async updateQuestion(ownerId: string, eventId: string, questionId: string,
    dto: UpdateRsvpQuestionDto) {
    await this.editable(ownerId, eventId);
    if (dto.label !== undefined && dto.label.trim().length < 3) {
      throw new BadRequestException('Question needs at least three characters');
    }
    const updated = await this.db.rsvpQuestion.updateMany({
      where: { id: questionId, eventId },
      data: {
        ...(dto.label !== undefined ? { label: dto.label.trim() } : {}),
        ...(dto.isRequired !== undefined ? { isRequired: dto.isRequired } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
    if (!updated.count) throw new NotFoundException('Question not found');
    return this.db.rsvpQuestion.findUniqueOrThrow({ where: { id: questionId } });
  }

  async answersCsv(ownerId: string, eventId: string) {
    await this.events.one(ownerId, eventId);
    const answers = await this.db.rsvpQuestionAnswer.findMany({
      where: { question: { eventId } },
      include: {
        question: { select: { label: true } },
        rsvp: { select: {
          status: true, party: { select: { label: true } },
        } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return [
      ['Party', 'RSVP', 'Question', 'Answer'].map(safeCsv).join(','),
      ...answers.map(a => [
        a.rsvp.party.label, a.rsvp.status, a.question.label, a.value,
      ].map(safeCsv).join(',')),
    ].join('\r\n') + '\r\n';
  }
}
