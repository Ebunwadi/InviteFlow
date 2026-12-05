import { createHash } from 'node:crypto';
import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { invitationIdFromToken, verifyInvitationToken } from '../guests/invitation-token';
import type { SubmitRsvpDto } from './dto/submit-rsvp.dto';
import type { CorrectRsvpDto } from './dto/correct-rsvp.dto';

type RsvpResponse = {
  status: 'ATTENDING' | 'DECLINED';
  revision: number;
  attendees: { guestId: string | null; name: string; sessionIds: string[] }[];
  answers?: { questionId: string; value: string }[];
};

type Entry = RsvpResponse['attendees'][number];

/**
 * The invitation link is a bearer credential. Always validate it on the server
 * and never log its raw token or include contact details in public results.
 */
@Injectable()
export class RsvpService {
  constructor(private readonly db: PrismaService, private readonly events: EventsService) {}

  private async invitation(tx: Prisma.TransactionClient, token: string) {
    const id = invitationIdFromToken(token);
    if (!id) throw new NotFoundException('Invitation not found');
    const invitation = await tx.invitation.findUnique({
      where: { id },
      include: {
        publication: true,
        party: {
          include: {
            guests: { orderBy: { createdAt: 'asc' } },
            eligibility: true,
            event: { include: { sessions: true } },
          },
        },
      },
    });
    if (!invitation || invitation.revokedAt || invitation.party.event.status !== 'PUBLISHED' ||
        !verifyInvitationToken(token, invitation.id, invitation.nonce, invitation.tokenHash)) {
      throw new NotFoundException('Invitation not found');
    }
    return invitation;
  }

  private serialize(record: {
    status: 'ATTENDING' | 'DECLINED'; revision: number;
    attendees: Array<{
      guestId: string | null; fullName: string;
      attendance: { sessionId: string }[];
    }>;
  } | null): RsvpResponse | null {
    if (!record) return null;
    return {
      status: record.status,
      revision: record.revision,
      attendees: record.attendees.map(a => ({
        guestId: a.guestId, name: a.fullName,
        sessionIds: a.attendance.map(s => s.sessionId),
      })),
    };
  }

  /** Read the current party response; the token must still be active. */
  async status(token: string) {
    const invitation = await this.invitation(this.db, token);
    const [record, questions] = await Promise.all([
      this.db.rsvp.findUnique({
        where: { partyId: invitation.partyId },
        include: {
          attendees: { include: { attendance: true } },
          questionAnswers: true,
        },
      }),
      this.db.rsvpQuestion.findMany({
        where: { eventId: invitation.party.eventId, isActive: true },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);
    const activeIds = new Set(questions.map(q => q.id));
    return {
      response: record ? {
        ...this.serialize(record)!,
        ...(questions.length ? {
          answers: record.questionAnswers.filter(a => activeIds.has(a.questionId))
            .map(a => ({ questionId: a.questionId, value: a.value })),
        } : {}),
      } : null,
      ...(questions.length ? {
        questions: questions.map(q => ({
          id: q.id, label: q.label, kind: q.kind,
          options: Array.isArray(q.options) ? q.options : [],
          isRequired: q.isRequired,
        })),
      } : {}),
      closed: !!invitation.party.event.rsvpDeadline &&
        invitation.party.event.rsvpDeadline <= new Date(),
    };
  }

  private fingerprint(dto: SubmitRsvpDto): string {
    // Canonical representation means harmless attendee/session ordering is irrelevant.
    const attendees = dto.attendees.map(a => ({
      guestId: a.guestId ?? null, name: a.name.trim(),
      sessionIds: [...a.sessionIds].sort(),
    })).sort((a, b) => (a.guestId ?? a.name).localeCompare(b.guestId ?? b.name));
    const answers = (dto.answers ?? []).map(a => ({
      questionId: a.questionId, value: a.value.trim(),
    })).sort((a, b) => a.questionId.localeCompare(b.questionId));
    // Do not change fingerprints for older events without custom answers;
    // historical idempotency receipts must remain valid after upgrading.
    return createHash('sha256').update(JSON.stringify({
      expectedRevision: dto.expectedRevision, status: dto.status, attendees,
      ...(answers.length ? { answers } : {}),
    })).digest('hex');
  }

  /** Validate every requested seat and session against the CURRENT event state. */
  private validateAttendees(
    dto: Pick<SubmitRsvpDto, 'status' | 'attendees'>,
    party: { allowedSeats: number; guests: Array<{ id: string; fullName: string }>;
      eligibility: Array<{ sessionId: string }> },
    sessions: Array<{ id: string; startsAt: Date; capacity: number | null }>,
    publishedSessionIds: string[],
    now: Date,
    allowStartedSessions = false,
  ): Entry[] {
    if (dto.status === 'DECLINED') {
      if (dto.attendees.length) throw new BadRequestException('Declined responses must not list attendees');
      return [];
    }
    if (!dto.attendees.length || dto.attendees.length > party.allowedSeats) {
      throw new BadRequestException('Select at least one attendee, within the party seat allowance');
    }
    // Unused seats reserved for named invitees do NOT become extra plus-one slots.
    const extraAllowance = Math.max(0, party.allowedSeats - party.guests.length);
    if (dto.attendees.filter(a => !a.guestId).length > extraAllowance) {
      throw new BadRequestException('This invitation does not allow that many plus-ones');
    }
    const named = new Map(party.guests.map(g => [g.id, g.fullName]));
    const allowed = new Set(party.eligibility.map(e => e.sessionId));
    const published = new Set(publishedSessionIds);
    const eventSessions = new Map(sessions.map(s => [s.id, s]));
    const seenGuests = new Set<string>();
    const seenNames = new Set<string>();
    return dto.attendees.map(a => {
      const name = a.guestId ? named.get(a.guestId) : a.name.trim();
      if (!name || name.length < 2 || name.length > 160) {
        throw new BadRequestException('Only named invitees or valid plus-one names can RSVP');
      }
      if (a.guestId && seenGuests.has(a.guestId)) {
        throw new BadRequestException('A named guest can only be included once');
      }
      if (a.guestId) seenGuests.add(a.guestId);
      const norm = name.toLocaleLowerCase('en');
      if (seenNames.has(norm) || (!a.guestId && party.guests.some(g => g.fullName.toLocaleLowerCase('en') === norm))) {
        throw new BadRequestException('Each attendee must have a distinct name');
      }
      seenNames.add(norm);
      if (!a.sessionIds.length || new Set(a.sessionIds).size !== a.sessionIds.length) {
        throw new BadRequestException('Select at least one distinct session for every attendee');
      }
      for (const id of a.sessionIds) {
        const session = eventSessions.get(id);
        if (!allowed.has(id) || !published.has(id) || !session) {
          throw new BadRequestException('A selected session is not available for this invitation');
        }
        if (!allowStartedSessions && session.startsAt <= now) {
          throw new ConflictException('A selected session has already started');
        }
      }
      return { guestId: a.guestId ?? null, name, sessionIds: a.sessionIds };
    });
  }

  /**
   * Count currently confirmed seats excluding the party being replaced.
   * Used by both guest submissions and organiser corrections. The surrounding
   * serializable transaction prevents concurrent requests overbooking seats.
   */
  private async assertCapacities(
    tx: Prisma.TransactionClient,
    event: { id: string; capacity: number | null;
      sessions: Array<{ id: string; title: string; capacity: number | null }> },
    oldId: string | undefined,
    attendees: Entry[],
  ) {
    if (!attendees.length) return;
    const countedElsewhere = await tx.rsvpAttendee.count({
      where: {
        rsvp: { party: { eventId: event.id }, status: 'ATTENDING',
          ...(oldId ? { id: { not: oldId } } : {}) },
      },
    });
    if (event.capacity !== null && countedElsewhere + attendees.length > event.capacity) {
      throw new ConflictException('This event has insufficient remaining places');
    }
    for (const session of event.sessions) {
      const requested = attendees.filter(a => a.sessionIds.includes(session.id)).length;
      if (!requested || session.capacity === null) continue;
      const acceptedElsewhere = await tx.rsvpSessionAttendance.count({
        where: {
          sessionId: session.id,
          attendee: {
            rsvp: { status: 'ATTENDING', party: { eventId: event.id },
              ...(oldId ? { id: { not: oldId } } : {}) },
          },
        },
      });
      if (acceptedElsewhere + requested > session.capacity) {
        throw new ConflictException('The session ' + session.title + ' has insufficient remaining places');
      }
    }
  }

  /** Atomically replace one party's current response and its selected seats. */
  private async writeResponse(
    tx: Prisma.TransactionClient, partyId: string,
    old: { id: string; revision: number } | null,
    status: 'ATTENDING' | 'DECLINED', attendees: Entry[],
  ): Promise<RsvpResponse> {
    const saved = old
      ? await tx.rsvp.update({
          where: { id: old.id },
          data: { status, revision: { increment: 1 } },
        })
      : await tx.rsvp.create({
          data: { partyId, status, revision: 1 },
        });
    if (old) await tx.rsvpAttendee.deleteMany({ where: { rsvpId: saved.id } });
    for (const attendee of attendees) {
      await tx.rsvpAttendee.create({
        data: {
          rsvpId: saved.id, guestId: attendee.guestId,
          fullName: attendee.name, isPlusOne: attendee.guestId === null,
          attendance: { create: attendee.sessionIds.map(sessionId => ({ sessionId })) },
        },
      });
    }
    return { status, revision: saved.revision, attendees };
  }

  /** Serializable transactions prevent two parties taking the same final seat. */
  async submit(dto: SubmitRsvpDto): Promise<RsvpResponse> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.db.$transaction(async tx => {
          const invitation = await this.invitation(tx, dto.token);
          const party = invitation.party;
          const event = party.event;
          const fingerprint = this.fingerprint(dto);
          const prior = await tx.rsvpHistory.findUnique({
            where: { partyId_submissionKey: { partyId: party.id, submissionKey: dto.submissionId } },
          });
          if (prior) {
            if (prior.payloadHash !== fingerprint) {
              throw new ConflictException('This submission ID was already used for different answers');
            }
            return prior.result as unknown as RsvpResponse;
          }

          const now = new Date();
          if (event.rsvpDeadline && event.rsvpDeadline <= now) {
            throw new ConflictException('The RSVP deadline has passed');
          }
          const old = await tx.rsvp.findUnique({ where: { partyId: party.id } });
          if ((old?.revision ?? 0) !== dto.expectedRevision) {
            throw new ConflictException('This invitation has a newer response. Reload before changing it');
          }
          const snap = invitation.publication.snapshot as unknown as { sessions?: { id: string }[] };
          const attendees = this.validateAttendees(
            dto, party, event.sessions, snap.sessions?.map(s => s.id) ?? [], now,
          );
          await this.assertCapacities(tx, event, old?.id, attendees);
          // Only current, event-scoped questions may be answered. Missing
          // required answers are rejected inside the RSVP transaction.
          const questions = await tx.rsvpQuestion.findMany({
            where: { eventId: event.id, isActive: true },
          });
          const allowed = new Map(questions.map(q => [q.id, q]));
          const rawAnswers = dto.answers ?? [];
          if (dto.status === 'DECLINED' && rawAnswers.length) {
            throw new BadRequestException('Declined RSVPs must not provide question answers');
          }
          const values = new Map<string, string>();
          for (const answer of rawAnswers) {
            const q = allowed.get(answer.questionId);
            if (!q || values.has(answer.questionId)) {
              throw new BadRequestException('Duplicate or unknown RSVP question');
            }
            const value = answer.value.trim();
            if (value.length > 500) throw new BadRequestException('Answer exceeds 500 characters');
            const options = Array.isArray(q.options) ? q.options : [];
            if (value && q.kind === 'CHOICE' && !options.includes(value)) {
              throw new BadRequestException('Select one of the configured answer options');
            }
            values.set(q.id, value);
          }
          if (dto.status === 'ATTENDING' && questions.some(q =>
            q.isRequired && !values.get(q.id))) {
            throw new BadRequestException('Answer all required RSVP questions');
          }
          const result = await this.writeResponse(tx, party.id, old, dto.status, attendees);
          const rsvp = await tx.rsvp.findUniqueOrThrow({
            where: { partyId: party.id }, select: { id: true },
          });
          if (dto.status === 'DECLINED') {
            await tx.rsvpQuestionAnswer.deleteMany({ where: { rsvpId: rsvp.id } });
          } else {
            // Disabled questions keep their historical answers, but active
            // answers are replaced when guests update their response.
            await tx.rsvpQuestionAnswer.deleteMany({
              where: { rsvpId: rsvp.id, question: { isActive: true } },
            });
            if (values.size) {
              await tx.rsvpQuestionAnswer.createMany({
                data: [...values].filter(([,value]) => !!value).map(([questionId, value]) =>
                  ({ rsvpId: rsvp.id, questionId, value })),
              });
            }
          }
          if (questions.length) {
            result.answers = dto.status === 'ATTENDING'
              ? [...values].filter(([,value]) => !!value)
                .map(([questionId, value]) => ({ questionId, value }))
              : [];
          }
          await tx.rsvpHistory.create({
            data: {
              partyId: party.id, submissionKey: dto.submissionId,
              payloadHash: fingerprint, revision: result.revision,
              result: result as Prisma.InputJsonValue,
            },
          });
          return result;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2034' && attempt < 2) continue;
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          // Two tabs might submit the SAME idempotency key concurrently. Re-read
          // the committed receipt before treating it as a conflicting update.
          const id = invitationIdFromToken(dto.token);
          if (id) {
            const invitation = await this.db.invitation.findUnique({ where: { id } });
            if (invitation && !invitation.revokedAt &&
                verifyInvitationToken(dto.token, invitation.id, invitation.nonce, invitation.tokenHash)) {
              const receipt = await this.db.rsvpHistory.findUnique({
                where: { partyId_submissionKey: {
                  partyId: invitation.partyId, submissionKey: dto.submissionId,
                } },
              });
              if (receipt && receipt.payloadHash === this.fingerprint(dto)) {
                return receipt.result as unknown as RsvpResponse;
              }
            }
          }
        }
        if (error instanceof Prisma.PrismaClientKnownRequestError &&
            (error.code === 'P2034' || error.code === 'P2002')) {
          throw new ConflictException('Another RSVP updated the available places. Please retry');
        }
        throw error;
      }
    }
    throw new ConflictException('Please retry your RSVP');
  }

  /** Read a single party's current response and its correction history for the owner. */
  async partyForCorrection(ownerId: string, eventId: string, partyId: string) {
    const event = await this.events.one(ownerId, eventId);
    const party = await this.db.guestParty.findFirst({
      where: { id: partyId, eventId },
      include: {
        guests: { orderBy: { createdAt: 'asc' } },
        eligibility: { select: { sessionId: true } },
        rsvp: { include: { attendees: { include: { attendance: true } } } },
        corrections: {
          select: { id: true, actorId: true, reason: true, revision: true,
            recordedAt: true, previous: true, result: true },
          orderBy: { recordedAt: 'desc' }, take: 20,
        },
      },
    });
    if (!party) throw new NotFoundException('Guest party not found');
    return {
      partyId: party.id, label: party.label, eventStatus: event.status,
      allowedSeats: party.allowedSeats,
      members: party.guests.map(g => ({ id: g.id, fullName: g.fullName })),
      sessions: event.sessions
        .filter(session => party.eligibility.some(e => e.sessionId === session.id))
        .map(session => ({ id: session.id, title: session.title, startsAt: session.startsAt })),
      response: this.serialize(party.rsvp),
      corrections: party.corrections,
    };
  }

  /**
   * Only authenticated event owners may correct a party. The RSVP deadline and
   * already-started sessions do not block a justified organiser correction.
   * All other eligibility, seat and revision limits still apply.
   */
  async correct(ownerId: string, eventId: string, partyId: string,
    dto: CorrectRsvpDto): Promise<RsvpResponse> {
    await this.events.one(ownerId, eventId);
    const reason = dto.reason.trim();
    if (reason.length < 10) throw new BadRequestException('Explain the correction in at least 10 characters');
    const normalized = {
      expectedRevision: dto.expectedRevision, status: dto.status, reason,
      attendees: dto.attendees.map(a => ({
        guestId: a.guestId ?? null, name: a.name.trim(),
        sessionIds: [...a.sessionIds].sort(),
      })).sort((a, b) => (a.guestId ?? a.name).localeCompare(b.guestId ?? b.name)),
    };
    const payloadHash = createHash('sha256').update(JSON.stringify(normalized)).digest('hex');

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.db.$transaction(async tx => {
          const party = await tx.guestParty.findFirst({
            where: { id: partyId, eventId, event: { ownerId, status: 'PUBLISHED' } },
            include: {
              guests: true, eligibility: true,
              event: { include: { sessions: true } },
            },
          });
          if (!party) throw new NotFoundException('Active guest party not found');
          const receipt = await tx.rsvpCorrection.findUnique({
            where: { partyId_requestId: { partyId, requestId: dto.requestId } },
          });
          if (receipt) {
            if (receipt.payloadHash !== payloadHash || receipt.actorId !== ownerId) {
              throw new ConflictException('Correction ID was already used for another request');
            }
            return receipt.result as unknown as RsvpResponse;
          }
          const prior = await tx.rsvp.findUnique({
            where: { partyId }, include: { attendees: { include: { attendance: true } } },
          });
          if ((prior?.revision ?? 0) !== dto.expectedRevision) {
            throw new ConflictException('The party has a newer RSVP. Reload before correcting it');
          }
          const attendees = this.validateAttendees(
            dto, party, party.event.sessions,
            party.event.sessions.map(session => session.id), new Date(), true,
          );
          await this.assertCapacities(tx, party.event, prior?.id, attendees);
          const previous = this.serialize(prior) ?? {
            status: 'PENDING', revision: 0, attendees: [],
          };
          const result = await this.writeResponse(tx, partyId, prior, dto.status, attendees);
          await tx.rsvpCorrection.create({
            data: {
              partyId, requestId: dto.requestId, payloadHash,
              actorId: ownerId, reason, revision: result.revision,
              previous: previous as Prisma.InputJsonValue,
              result: result as Prisma.InputJsonValue,
            },
          });
          return result;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2034' && attempt < 2) continue;
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          // A concurrent identical request may already have committed its audit record.
          const replay = await this.db.rsvpCorrection.findUnique({
            where: { partyId_requestId: { partyId, requestId: dto.requestId } },
          });
          if (replay && replay.actorId === ownerId && replay.payloadHash === payloadHash) {
            return replay.result as unknown as RsvpResponse;
          }
        }
        if (error instanceof Prisma.PrismaClientKnownRequestError &&
            (error.code === 'P2034' || error.code === 'P2002')) {
          throw new ConflictException('Concurrent RSVP change. Reload and retry');
        }
        throw error;
      }
    }
    throw new ConflictException('Please retry the organiser correction');
  }

  /** Organiser-only summary, never available from guest bearer URLs. */
  async summary(ownerId: string, eventId: string) {
    const event = await this.events.one(ownerId, eventId);
    const parties = await this.db.guestParty.findMany({
      where: { eventId },
      include: { rsvp: { include: { attendees: { include: { attendance: true } } } } },
      orderBy: { createdAt: 'asc' },
    });
    const sessions = event.sessions.map(session => ({
      id: session.id, title: session.title, capacity: session.capacity,
      confirmed: parties.flatMap(p => p.rsvp?.status === 'ATTENDING'
        ? p.rsvp.attendees : []).reduce((sum, attendee) =>
        sum + Number(attendee.attendance.some(a => a.sessionId === session.id)), 0),
    }));
    const responding = parties.filter(p => !!p.rsvp);
    return {
      invitedParties: parties.length,
      respondedParties: responding.length,
      pendingParties: parties.length - responding.length,
      attendingParties: responding.filter(p => p.rsvp?.status === 'ATTENDING').length,
      declinedParties: responding.filter(p => p.rsvp?.status === 'DECLINED').length,
      confirmedGuests: responding.reduce((sum, p) =>
        sum + (p.rsvp?.status === 'ATTENDING' ? p.rsvp.attendees.length : 0), 0),
      capacity: event.capacity,
      sessions,
      parties: parties.map(p => ({
        id: p.id, label: p.label, allowedSeats: p.allowedSeats,
        status: p.rsvp?.status ?? 'PENDING', revision: p.rsvp?.revision ?? 0,
        confirmedGuests: p.rsvp?.status === 'ATTENDING' ? p.rsvp.attendees.length : 0,
      })),
    };
  }
}
