import { seating, tableFor } from './pass-display';
import {
  ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { TeamAccessService } from '../team/team-access.service';
import { makeCheckInPass } from './check-in-token';

const HOUR_MS = 60 * 60_000;
const MAX_GUESTS = 2500;
const MAX_PARTIES = 1200;

/**
 * Authorised per-session OFFLINE manifest.
 *
 * A manifest is a short-lived, contact-free snapshot of eligible attendees
 * and SHA-256 hashes of QR/special-code credentials, NOT the credential itself.
 * The browser encrypts the snapshot and pending credentials with a passphrase.
 * This does NOT create a second admission authority: every queued scan MUST
 * pass normal, live check-in verification when online again.
 */
@Injectable()
export class OfflineGateService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: TeamAccessService,
  ) {}

  async manifest(actorId: string, eventId: string, sessionId: string) {
    await this.access.require(actorId, eventId, 'ROSTER');
    const session = await this.db.eventSession.findFirst({
      where: { id: sessionId, eventId },
      include: { event: { select: { title: true, status: true } } },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (session.event.status !== 'PUBLISHED') {
      throw new ConflictException('Only a published event can issue offline gate manifests');
    }
    const now = new Date();
    const releaseAt = session.startsAt.getTime() - 48 * HOUR_MS;
    const admissionOpenAt = session.startsAt.getTime() - 12 * HOUR_MS;
    const admissionCloseAt = (session.endsAt ?? session.startsAt).getTime() + 24 * HOUR_MS;
    if (now.getTime() < releaseAt || now.getTime() >= admissionCloseAt) {
      throw new ConflictException('Offline manifests are available only within the 48-hour release period');
    }

    const count = await this.db.guestParty.count({
      where: {
        eventId, eligibility: { some: { sessionId } },
        rsvp: { is: { status: 'ATTENDING' } },
      },
    });
    if (count > MAX_PARTIES) {
      throw new ConflictException('Offline gate roster exceeds supported size');
    }

    const parties = await this.db.guestParty.findMany({
      where: {
        eventId, eligibility: { some: { sessionId } },
        rsvp: { is: { status: 'ATTENDING' } },
      },
      include: {
        invitation: { select: { revokedAt: true, tokenHash: true } },
        rsvp: { include: {
          attendees: { include: { attendance: { select: { sessionId: true } }, seatingAssignments: seating } },
        } },
        checkInPasses: { where: { sessionId } },
      },
      orderBy: { createdAt: 'asc' },
    });

    const accepted: Array<{
      passId: string; qrHash: string; codeHash: string; partyLabel: string;
      attendees: Array<{ id: string; name: string; tableName?: string | null; alreadyCheckedIn: boolean }>;
    }> = [];
    let unavailablePasses = 0;
    const checked = new Set((await this.db.checkInRecord.findMany({
      where: { sessionId }, select: { attendeeId: true },
    })).map(row => row.attendeeId));

    for (const party of parties) {
      const invitation = party.invitation;
      const attendees = party.rsvp?.attendees.filter(a =>
        a.attendance.some(s => s.sessionId === sessionId)) ?? [];
      if (!invitation || invitation.revokedAt || !attendees.length) continue;
      const existing = party.checkInPasses[0];
      if (existing && existing.invitationHash !== invitation.tokenHash) {
        // An old, revoked pass must not be silently resurrected offline.
        unavailablePasses++;
        continue;
      }

      let pass = existing;
      if (!pass) {
        const fresh = makeCheckInPass();
        pass = await this.db.checkInPass.upsert({
          where: { partyId_sessionId: { partyId: party.id, sessionId } },
          create: {
            id: fresh.id, partyId: party.id, sessionId,
            nonce: fresh.nonce, qrHash: fresh.qrHash,
            codeHash: fresh.codeHash, invitationHash: invitation.tokenHash,
          },
          update: {},
        });
      }
      if (pass.invitationHash !== invitation.tokenHash) {
        unavailablePasses++;
        continue;
      }
      accepted.push({
        passId: pass.id, qrHash: pass.qrHash, codeHash: pass.codeHash,
        partyLabel: party.label,
        attendees: attendees.map(a => ({
          id: a.id, name: a.fullName, tableName: tableFor(a, sessionId),
          alreadyCheckedIn: checked.has(a.id),
        })),
      });
    }
    const totalGuests = accepted.reduce((sum, p) => sum + p.attendees.length, 0);
    if (totalGuests > MAX_GUESTS) {
      throw new ConflictException('Offline manifest exceeds 2500 confirmed guests');
    }
    const expiry = Math.min(now.getTime() + 12 * HOUR_MS, admissionCloseAt);
    return {
      eventId, sessionId, eventName: session.event.title,
      sessionTitle: session.title,
      issuedAt: now.toISOString(),
      expiresAt: new Date(expiry).toISOString(),
      entryOpensAt: new Date(admissionOpenAt).toISOString(),
      entryClosesAt: new Date(admissionCloseAt).toISOString(),
      skippedOutdatedPasses: unavailablePasses,
      passes: accepted,
      disclaimer: 'Offline results are provisional until each credential is accepted by the server.',
    };
  }
}
