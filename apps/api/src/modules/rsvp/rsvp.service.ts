import { createHash } from 'node:crypto';
import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { invitationIdFromToken, verifyInvitationToken } from '../guests/invitation-token';
import type { SubmitRsvpDto } from './dto/submit-rsvp.dto';

type RsvpResponse = {
  status: 'ATTENDING' | 'DECLINED';
  revision: number;
  attendees: { guestId: string | null; name: string; sessionIds: string[] }[];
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
    const record = await this.db.rsvp.findUnique({
      where: { partyId: invitation.partyId },
      include: { attendees: { include: { attendance: true } } },
    });
    return {
      response: this.serialize(record),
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
    return createHash('sha256').update(JSON.stringify({
      expectedRevision: dto.expectedRevision, status: dto.status, attendees,
    })).digest('hex');
  }

  /** Validate every requested seat and session against the CURRENT event state. */
  private validateAttendees(
    dto: SubmitRsvpDto,
    party: { allowedSeats: number; guests: Array<{ id: string; fullName: string }>;
      eligibility: Array<{ sessionId: string }> },
    sessions: Array<{ id: string; startsAt: Date; capacity: number | null }>,
    publishedSessionIds: string[],
    now: Date,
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
        if (session.startsAt <= now) {
          throw new ConflictException('A selected session has already started');
        }
      }
      return { guestId: a.guestId ?? null, name, sessionIds: a.sessionIds };
    });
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
          if (attendees.length) {
            const countedElsewhere = await tx.rsvpAttendee.count({
              where: {
                rsvp: { party: { eventId: event.id }, status: 'ATTENDING',
                  ...(old ? { id: { not: old.id } } : {}) },
              },
            });
            if (event.capacity !== null && countedElsewhere + attendees.length > event.capacity) {
              throw new ConflictException('This event has insufficient remaining places');
            }
            // Count each person's place at each session; an attendee may attend several.
            for (const session of event.sessions) {
              const requested = attendees.filter(a => a.sessionIds.includes(session.id)).length;
              if (!requested || session.capacity === null) continue;
              const acceptedElsewhere = await tx.rsvpSessionAttendance.count({
                where: {
                  sessionId: session.id,
                  attendee: {
                    rsvp: { status: 'ATTENDING', party: { eventId: event.id },
                      ...(old ? { id: { not: old.id } } : {}) },
                  },
                },
              });
              if (acceptedElsewhere + requested > session.capacity) {
                throw new ConflictException('The session ' + session.title + ' has insufficient remaining places');
              }
            }
          }

          const rsvp = old
            ? await tx.rsvp.update({
                where: { id: old.id },
                data: { status: dto.status, revision: { increment: 1 } },
              })
            : await tx.rsvp.create({
                data: { partyId: party.id, status: dto.status, revision: 1 },
              });
          // Replacing the party's attendance is atomic: a failed write rolls back
          // all deletes, inserts, aggregate counts and history.
          if (old) await tx.rsvpAttendee.deleteMany({ where: { rsvpId: rsvp.id } });
          for (const attendee of attendees) {
            await tx.rsvpAttendee.create({
              data: {
                rsvpId: rsvp.id, guestId: attendee.guestId, fullName: attendee.name,
                isPlusOne: attendee.guestId === null,
                attendance: { create: attendee.sessionIds.map(sessionId => ({ sessionId })) },
              },
            });
          }
          const result: RsvpResponse = {
            status: dto.status, revision: rsvp.revision, attendees,
          };
          await tx.rsvpHistory.create({
            data: {
              partyId: party.id, submissionKey: dto.submissionId,
              payloadHash: fingerprint, revision: rsvp.revision,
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
