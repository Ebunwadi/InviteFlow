import { gateUrl, seating, tableFor } from './pass-display';
import {
  ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { TeamAccessService } from '../team/team-access.service';
import {
  invitationIdFromToken, verifyInvitationToken,
} from '../guests/invitation-token';
import {
  hashCheckInSecret, idFromQr, makeCheckInPass,
  normaliseCheckInCode, verifyQrSecret,
} from './check-in-token';
import type {
  AdmitCheckInDto, LookUpCheckInDto, ReverseCheckInDto,
} from './dto/check-in.dto';

const HOURS = 60 * 60_000;
const PASS_RELEASE_HOURS = 48;
const ENTRY_OPEN_HOURS = 12;
const ENTRY_CLOSE_HOURS = 24;
const unavailable = () => new NotFoundException('Check-in pass unavailable or invalid');

/**
 * A QR / special code authorises lookup only. All admission decisions are
 * made against the LIVE invitation, RSVP, session and staff membership.
 * Never persist the raw token or special code; never expose guest contacts.
 */
@Injectable()
export class CheckInService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: TeamAccessService,
  ) {}

  private entryWindow(session: { startsAt: Date; endsAt: Date | null }, now: Date) {
    const end = session.endsAt ?? session.startsAt;
    return now.getTime() >= session.startsAt.getTime() - ENTRY_OPEN_HOURS * HOURS &&
      now.getTime() <= end.getTime() + ENTRY_CLOSE_HOURS * HOURS;
  }

  /**
   * Guest proves ownership of their invitation link, then may retrieve their
   * pass only inside the 48h release window. One pass covers the party
   * members who accepted that particular session.
   */
  async guestPasses(token: string) {
    const id = invitationIdFromToken(token);
    if (!id) throw unavailable();
    const invitation = await this.db.invitation.findUnique({
      where: { id },
      include: {
        party: {
          include: {
            event: { include: { sessions: { orderBy: { startsAt: 'asc' } } } },
            eligibility: { select: { sessionId: true } },
            rsvp: { include: {
              attendees: { include: { attendance: true, seatingAssignments: seating } },
            } },
          },
        },
      },
    });
    if (!invitation || invitation.revokedAt ||
        invitation.party.event.status !== 'PUBLISHED' ||
        !verifyInvitationToken(token, invitation.id,
          invitation.nonce, invitation.tokenHash)) throw unavailable();
    const party = invitation.party;
    if (party.rsvp?.status !== 'ATTENDING') return { passes: [] };
    const eligible = new Set(party.eligibility.map(e => e.sessionId));
    const now = new Date();
    const passes: Array<{
      sessionId: string; sessionTitle: string; startsAt: Date;
      availableAt: string; released: boolean;
      qrUrl?: string; qr?: string; code?: string; attendeeNames?: string[];
    }> = [];
    for (const session of party.event.sessions) {
      if (!eligible.has(session.id)) continue;
      const attendees = party.rsvp.attendees.filter(a =>
        a.attendance.some(row => row.sessionId === session.id));
      if (!attendees.length) continue;
      const availableAt = new Date(session.startsAt.getTime() -
        PASS_RELEASE_HOURS * HOURS).toISOString();
      if (now.getTime() < session.startsAt.getTime() -
          PASS_RELEASE_HOURS * HOURS) {
        passes.push({
          sessionId: session.id, sessionTitle: session.title,
          startsAt: session.startsAt, availableAt, released: false,
        });
        continue;
      }
      const fresh = makeCheckInPass();
      const record = await this.db.checkInPass.upsert({
        where: { partyId_sessionId: { partyId: party.id, sessionId: session.id } },
        create: {
          id: fresh.id, partyId: party.id, sessionId: session.id,
          nonce: fresh.nonce, qrHash: fresh.qrHash,
          codeHash: fresh.codeHash, invitationHash: invitation.tokenHash,
        },
        update: {},
      });
      // If the original invitation was revoked/replaced, rotate both
      // credentials. A QR from the former invitation is then unusable.
      const active = record.invitationHash !== invitation.tokenHash
        ? await (async () => {
          const regenerated = makeCheckInPass(record.id);
          return this.db.checkInPass.update({
            where: { id: record.id },
            data: {
              nonce: regenerated.nonce, qrHash: regenerated.qrHash,
              codeHash: regenerated.codeHash, invitationHash: invitation.tokenHash,
            },
          });
        })()
        : record;
      const generated = makeCheckInPass(active.id, active.nonce);
      passes.push({
        sessionId: session.id, sessionTitle: session.title,
        startsAt: session.startsAt, availableAt, released: true,
        qrUrl: gateUrl(party.eventId, session.id, generated.qr),
        qr: generated.qr, code: generated.code,
        attendeeNames: attendees.map(a => {
          const table = tableFor(a, session.id);
          return table ? a.fullName + ' · Table: ' + table : a.fullName;
        }),
      });
    }
    return { passes };
  }

  async sessions(actorId: string, eventId: string) {
    await this.access.require(actorId, eventId, 'ROSTER');
    const event = await this.db.event.findUnique({
      where: { id: eventId },
      select: {
        status: true, title: true,
        sessions: { select: {
          id: true, title: true, startsAt: true, endsAt: true,
          venueName: true,
        }, orderBy: { startsAt: 'asc' } },
      },
    });
    if (!event) throw unavailable();
    const rows = await Promise.all(event.sessions.map(async session => ({
      ...session,
      accepted: await this.db.rsvpSessionAttendance.count({
        where: {
          sessionId: session.id,
          attendee: { rsvp: { status: 'ATTENDING' } },
        },
      }),
      checkedIn: await this.db.checkInRecord.count({
        where: { sessionId: session.id },
      }),
      entryOpen: event.status === 'PUBLISHED' &&
        this.entryWindow(session, new Date()),
    })));
    return { eventName: event.title, sessions: rows };
  }

  /**
   * Contact-free emergency roll call. Readable by authorised gate staff, but
   * it contains NO QR credentials, backup codes, contact details or API
   * admission capability. Print before a connectivity outage, then reconcile
   * paper ticks with the normal authenticated pass flow when online.
   */
  async rollCall(actorId: string, eventId: string, sessionId: string) {
    await this.access.require(actorId, eventId, 'ROSTER');
    const session = await this.db.eventSession.findFirst({
      where: { id: sessionId, eventId },
      select: {
        id: true, title: true, startsAt: true,
        event: { select: { title: true, status: true } },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    const [attending, admitted] = await Promise.all([
      this.db.rsvpSessionAttendance.findMany({
        where: {
          sessionId,
          attendee: { rsvp: {
            status: 'ATTENDING', party: { eventId },
          } },
        },
        select: {
          attendeeId: true,
          attendee: { select: {
            fullName: true, isPlusOne: true,
            seatingAssignments: { ...seating, where: { sessionId } },
            rsvp: { select: { party: { select: { label: true } } } },
          } },
        },
        orderBy: { attendee: { fullName: 'asc' } },
      }),
      this.db.checkInRecord.findMany({
        where: { sessionId },
        select: { attendeeId: true, checkedAt: true },
      }),
    ]);
    const checked = new Map(admitted.map(row => [row.attendeeId, row.checkedAt]));
    return {
      eventName: session.event.title,
      sessionTitle: session.title,
      sessionStartsAt: session.startsAt,
      generatedAt: new Date(),
      eventStatus: session.event.status,
      guests: attending.map(row => ({
        attendeeId: row.attendeeId,
        name: row.attendee.fullName,
        party: row.attendee.rsvp.party.label,
        tableName: tableFor(row.attendee, sessionId),
        plusOne: row.attendee.isPlusOne,
        alreadyCheckedAt: checked.get(row.attendeeId) ?? null,
      })),
    };
  }

  private async resolvePass(
    tx: Prisma.TransactionClient, eventId: string,
    sessionId: string, credential: string,
  ) {
    const id = idFromQr(credential);
    const code = id ? null : normaliseCheckInCode(credential);
    if (!id && !code) throw unavailable();
    const record = await tx.checkInPass.findUnique({
      where: id ? { id } : { codeHash: hashCheckInSecret(code!) },
      include: {
        session: true,
        party: {
          include: {
            event: { select: { status: true } },
            eligibility: { select: { sessionId: true } },
            invitation: { select: {
              revokedAt: true, tokenHash: true,
            } },
            rsvp: { include: {
              attendees: {
                include: { attendance: { select: { sessionId: true } }, seatingAssignments: seating },
              },
            } },
          },
        },
      },
    });
    if (!record || record.sessionId !== sessionId ||
        record.session.eventId !== eventId || record.party.eventId !== eventId ||
        record.party.event.status !== 'PUBLISHED' ||
        !record.party.invitation || record.party.invitation.revokedAt ||
        record.invitationHash !== record.party.invitation.tokenHash ||
        record.party.rsvp?.status !== 'ATTENDING' ||
        !record.party.eligibility.some(e => e.sessionId === sessionId) ||
        !this.entryWindow(record.session, new Date())) throw unavailable();
    if (id && !verifyQrSecret(credential, record.id, record.nonce, record.qrHash)) {
      throw unavailable();
    }
    // For fallback, the indexed hash matched; additionally check the
    // deterministic server-side secret so a replaced nonce cannot be used.
    if (code && makeCheckInPass(record.id, record.nonce).code !== code) {
      throw unavailable();
    }
    return record;
  }

  async lookUp(actorId: string, eventId: string, dto: LookUpCheckInDto) {
    await this.access.require(actorId, eventId, 'ROSTER');
    const record = await this.resolvePass(
      this.db, eventId, dto.sessionId, dto.credential,
    );
    const attendees = record.party.rsvp!.attendees.filter(a =>
      a.attendance.some(s => s.sessionId === dto.sessionId));
    const checked = await this.db.checkInRecord.findMany({
      where: { sessionId: dto.sessionId, attendeeId: {
        in: attendees.map(a => a.id),
      } },
      select: { attendeeId: true, checkedAt: true },
    });
    const checkedById = new Map(checked.map(row => [row.attendeeId, row.checkedAt]));
    return {
      passId: record.id, partyLabel: record.party.label,
      sessionTitle: record.session.title,
      attendees: attendees.map(a => ({
        id: a.id, name: a.fullName, plusOne: a.isPlusOne,
        tableName: tableFor(a, dto.sessionId), checkedAt: checkedById.get(a.id) ?? null,
      })),
    };
  }

  /** Check in one attendee, not the whole party, with server-enforced uniqueness. */
  async admit(actorId: string, eventId: string, dto: AdmitCheckInDto) {
    await this.access.require(actorId, eventId, 'ROSTER');
    try {
      return await this.db.$transaction(async tx => {
        const record = await this.resolvePass(
          tx, eventId, dto.sessionId, dto.credential,
        );
        const valid = record.party.rsvp!.attendees.some(a =>
          a.id === dto.attendeeId &&
          a.attendance.some(row => row.sessionId === dto.sessionId));
        if (!valid) throw unavailable();
        const existing = await tx.checkInRecord.findUnique({
          where: { attendeeId_sessionId: {
            attendeeId: dto.attendeeId, sessionId: dto.sessionId,
          } },
        });
        if (existing) return {
          admitted: false, alreadyCheckedIn: true, checkedAt: existing.checkedAt,
        };
        const entered = await tx.checkInRecord.create({
          data: {
            attendeeId: dto.attendeeId, sessionId: dto.sessionId,
            passId: record.id, actorId,
          },
        });
        await tx.checkInAudit.create({
          data: {
            attendeeId: dto.attendeeId, sessionId: dto.sessionId,
            passId: record.id, actorId, action: 'CHECKED_IN',
          },
        });
        return {
          admitted: true, alreadyCheckedIn: false, checkedAt: entered.checkedAt,
        };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      // Independent guards prevent two simultaneous scanners from adding
      // duplicate rows; the UNIQUE constraint is the final safety net.
      if (error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === 'P2002' || error.code === 'P2034')) {
        const current = await this.db.checkInRecord.findUnique({
          where: { attendeeId_sessionId: {
            attendeeId: dto.attendeeId, sessionId: dto.sessionId,
          } },
        });
        if (current) return {
          admitted: false, alreadyCheckedIn: true, checkedAt: current.checkedAt,
        };
        throw new ConflictException('Another check-in is in progress. Retry');
      }
      throw error;
    }
  }

  /** Only an organiser/co-organiser can undo a mistaken scan, with a reason. */
  async reverse(actorId: string, eventId: string, dto: ReverseCheckInDto) {
    await this.access.require(actorId, eventId, 'MANAGE');
    return this.db.$transaction(async tx => {
      const pass = await this.resolvePass(tx, eventId, dto.sessionId, dto.credential);
      const existing = await tx.checkInRecord.findUnique({
        where: { attendeeId_sessionId: {
          attendeeId: dto.attendeeId, sessionId: dto.sessionId,
        } },
      });
      if (!existing || existing.passId !== pass.id) {
        throw new ConflictException('This attendee has not been checked in');
      }
      await tx.checkInRecord.delete({ where: { id: existing.id } });
      await tx.checkInAudit.create({
        data: {
          attendeeId: dto.attendeeId, sessionId: dto.sessionId,
          passId: pass.id, actorId, action: 'REVERSED',
          reason: dto.reason.trim(),
        },
      });
      return { reversed: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
