import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { isEmail } from 'class-validator';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import type { CreateGuestPartyDto, UpdateGuestPartyDto } from './dto/guest-party.dto';
import { parseGuestCsv } from './csv-parser';
import {
  createInvitationCredential, invitationIdFromToken,
  invitationToken, verifyInvitationToken,
} from './invitation-token';

const partyInclude = {
  guests: { orderBy: { createdAt: 'asc' as const } },
  eligibility: { select: { sessionId: true } },
  invitation: {
    select: { id: true, revokedAt: true, publication: { select: { version: true } } },
  },
} as const;

/** Guest contact details stay on organiser-only endpoints, never in public responses. */
@Injectable()
export class GuestsService {
  constructor(private readonly db: PrismaService, private readonly events: EventsService) {}

  async list(ownerId: string, eventId: string) {
    await this.events.one(ownerId, eventId);
    return this.db.guestParty.findMany({
      where: { eventId }, include: partyInclude, orderBy: { createdAt: 'asc' },
    });
  }

  private async manageEvent(ownerId: string, eventId: string) {
    const event = await this.events.one(ownerId, eventId);
    if (event.status === 'ARCHIVED') {
      throw new ConflictException('Restore this event before changing its guest list');
    }
    return event;
  }

  private async getParty(ownerId: string, eventId: string, partyId: string) {
    await this.events.one(ownerId, eventId);
    const party = await this.db.guestParty.findFirst({
      where: { id: partyId, eventId }, include: partyInclude,
    });
    if (!party) throw new NotFoundException('Guest party not found');
    return party;
  }

  private validateNames(names: string[], seats: number) {
    if (!names.length || names.length > 20 || names.length > seats ||
        names.some(name => name.trim().length < 2 || name.trim().length > 160)) {
      throw new BadRequestException('Provide 1–20 named guests; the number cannot exceed allowed seats');
    }
  }

  private validateContacts(phone?: string | null, email?: string | null) {
    if (phone && (phone.length > 32 || !/^\+?[0-9() .-]{7,32}$/.test(phone))) {
      throw new BadRequestException('Use a valid phone number including country code');
    }
    if (email && (!isEmail(email) || email.length > 320)) {
      throw new BadRequestException('Invalid contact email');
    }
  }

  private validateSessions(eventSessionIds: string[], requested: string[]) {
    if (!requested.length || requested.length > 20 ||
        new Set(requested).size !== requested.length ||
        requested.some(id => !eventSessionIds.includes(id))) {
      throw new BadRequestException('Select at least one session belonging to this event');
    }
  }

  async create(ownerId: string, eventId: string, dto: CreateGuestPartyDto) {
    const event = await this.manageEvent(ownerId, eventId);
    this.validateNames(dto.guestNames, dto.allowedSeats);
    this.validateContacts(dto.contactPhone, dto.contactEmail);
    this.validateSessions(event.sessions.map(s => s.id), dto.sessionIds);
    return this.db.guestParty.create({
      data: {
        eventId, label: dto.label.trim(), allowedSeats: dto.allowedSeats,
        contactPhone: dto.contactPhone?.trim() || null,
        contactEmail: dto.contactEmail?.trim().toLowerCase() || null,
        guests: { create: dto.guestNames.map(name => ({ fullName: name.trim() })) },
        eligibility: { create: dto.sessionIds.map(sessionId => ({ sessionId })) },
      }, include: partyInclude,
    });
  }

  async update(ownerId: string, eventId: string, partyId: string, dto: UpdateGuestPartyDto) {
    const event = await this.manageEvent(ownerId, eventId);
    const party = await this.getParty(ownerId, eventId, partyId);
    const names = dto.guestNames ?? party.guests.map(guest => guest.fullName);
    const seats = dto.allowedSeats ?? party.allowedSeats;
    this.validateNames(names, seats);
    // Validate normalized input, matching the trimmed/lowercased values persisted below.
    this.validateContacts(dto.contactPhone?.trim() ?? party.contactPhone,
      dto.contactEmail?.trim() ?? party.contactEmail);
    if (dto.sessionIds !== undefined) {
      this.validateSessions(event.sessions.map(s => s.id), dto.sessionIds);
    }
    // The edit form may supply unchanged fields. Only *actual* changes to
    // invitation membership/seats should invalidate a guest's private link.
    // Recreating unchanged guest rows would also destroy stable guest IDs
    // referenced by previous RSVPs, so compare values before replacing them.
    const guestNamesChanged = dto.guestNames !== undefined && (
      dto.guestNames.length !== party.guests.length ||
      dto.guestNames.some((name, index) => name.trim() !== party.guests[index]?.fullName)
    );
    const seatsChanged = dto.allowedSeats !== undefined &&
      dto.allowedSeats !== party.allowedSeats;
    // Session eligibility is a set; reordering checkboxes is not a change.
    const sessionsChanged = dto.sessionIds !== undefined && (
      dto.sessionIds.length !== party.eligibility.length ||
      dto.sessionIds.some(id => !party.eligibility.some(s => s.sessionId === id))
    );
    const audienceChanged = guestNamesChanged || seatsChanged || sessionsChanged;
    // RSVP corrections are separate from guest-party metadata. Never change
    // already-confirmed members/seats/sessions via this guest edit endpoint.
    try {
      return await this.db.$transaction(async tx => {
      // This read and the membership replacement use serializable isolation.
      // A concurrent guest RSVP must not race with removal of named invitees.
      if (audienceChanged && await tx.rsvp.count({ where: { partyId } })) {
        throw new ConflictException(
          'This party has responded. You can update contact details or the party label, ' +
          'but changing guest names, seats or sessions is not allowed here. ' +
          'Use RSVP corrections to update attendance.',
        );
      }
      const updated = await tx.guestParty.updateMany({
        where: { id: partyId, eventId, event: { ownerId, status: { in: ['DRAFT', 'PUBLISHED'] } } },
        data: {
          ...(dto.label !== undefined ? { label: dto.label.trim() } : {}),
          ...(dto.allowedSeats !== undefined ? { allowedSeats: dto.allowedSeats } : {}),
          ...(dto.contactPhone !== undefined ? { contactPhone: dto.contactPhone?.trim() || null } : {}),
          ...(dto.contactEmail !== undefined ? { contactEmail: dto.contactEmail?.trim().toLowerCase() || null } : {}),
        },
      });
      if (!updated.count) throw new ConflictException('Event changed; reload and try again');
      if (guestNamesChanged) {
        await tx.guest.deleteMany({ where: { partyId } });
        await tx.guest.createMany({
          data: names.map(name => ({ partyId, fullName: name.trim() })),
        });
      }
      if (sessionsChanged && dto.sessionIds !== undefined) {
        await tx.sessionEligibility.deleteMany({ where: { partyId } });
        await tx.sessionEligibility.createMany({
          data: dto.sessionIds.map(sessionId => ({ partyId, sessionId })),
        });
      }
      if (audienceChanged) {
        await tx.invitation.updateMany({
          where: { partyId, revokedAt: null }, data: { revokedAt: new Date() },
        });
      }
      return tx.guestParty.findUniqueOrThrow({ where: { id: partyId }, include: partyInclude });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Another RSVP updated this party. Reload and try again');
      }
      throw error;
    }
  }

  async remove(ownerId: string, eventId: string, partyId: string) {
    await this.manageEvent(ownerId, eventId);
    try {
      return await this.db.$transaction(async tx => {
        const existing = await tx.guestParty.findFirst({
          where: { id: partyId, eventId, event: { ownerId, status: { in: ['DRAFT', 'PUBLISHED'] } } },
          select: { id: true },
        });
        if (!existing) throw new NotFoundException('Guest party not found');
        // Never delete confirmed attendance or its audit records as a side effect
        // of removing an invited party. Organisers should correct the RSVP instead.
        if (await tx.rsvp.count({ where: { partyId } })) {
          throw new ConflictException('This party has responded. Correct its RSVP instead of deleting its audit history');
        }
        await tx.guestParty.delete({ where: { id: partyId } });
        return { deleted: true };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Guest list changed concurrently; reload before deleting');
      }
      throw error;
    }
  }

  /** CSV import is atomic. One row = one named guest, repeated party names group guests. */
  async importCsv(ownerId: string, eventId: string, csv: string) {
    const event = await this.manageEvent(ownerId, eventId);
    const parties = parseGuestCsv(csv);
    const sessionIds = event.sessions.map(session => session.id);
    if (!sessionIds.length) throw new BadRequestException('Add a session before importing guests');
    for (const party of parties) {
      this.validateNames(party.guestNames, party.allowedSeats);
      this.validateContacts(party.contactPhone, party.contactEmail);
    }
    await this.db.$transaction(async tx => {
      for (const party of parties) {
        await tx.guestParty.create({
          data: {
            eventId, label: party.label, allowedSeats: party.allowedSeats,
            contactPhone: party.contactPhone ?? null, contactEmail: party.contactEmail?.toLowerCase() ?? null,
            guests: { create: party.guestNames.map(fullName => ({ fullName })) },
            eligibility: { create: sessionIds.map(sessionId => ({ sessionId })) },
          },
        });
      }
    });
    return { importedParties: parties.length, importedGuests: parties.reduce((n, p) => n + p.guestNames.length, 0) };
  }

  /**
   * Issue/reissue a link against the current immutable design publication.
   * Existing links remain pinned until an organiser explicitly updates them.
   */
  async issue(ownerId: string, eventId: string, partyId: string) {
    const event = await this.events.one(ownerId, eventId);
    if (event.status !== 'PUBLISHED') {
      throw new ConflictException('Publish the event before issuing guest invitations');
    }
    const party = await this.getParty(ownerId, eventId, partyId);
    const publication = await this.db.designPublication.findFirst({
      where: { eventId }, orderBy: { version: 'desc' },
    });
    if (!publication) throw new ConflictException('Publish an invitation design before creating guest links');
    const snapshot = publication.snapshot as unknown as { sessions?: { id: string }[] };
    const publishedSessions = new Set(snapshot.sessions?.map(s => s.id) ?? []);
    if (!party.eligibility.some(s => publishedSessions.has(s.sessionId))) {
      throw new ConflictException('The selected sessions are not in the published invitation. Republish the design first');
    }

    const existing = await this.db.invitation.findUnique({ where: { partyId } });
    if (existing && !existing.revokedAt && existing.publicationId === publication.id) {
      return { token: invitationToken(existing.id, existing.nonce), version: publication.version };
    }
    const credential = createInvitationCredential(existing?.id);
    if (existing) {
      await this.db.invitation.update({
        where: { id: existing.id },
        data: {
          nonce: credential.nonce, tokenHash: credential.tokenHash,
          publicationId: publication.id, revokedAt: null,
        },
      });
    } else {
      await this.db.invitation.create({
        data: {
          id: credential.id, partyId, publicationId: publication.id,
          nonce: credential.nonce, tokenHash: credential.tokenHash,
        },
      });
    }
    return { token: credential.token, version: publication.version };
  }

  async revoke(ownerId: string, eventId: string, partyId: string) {
    await this.getParty(ownerId, eventId, partyId);
    await this.db.invitation.updateMany({
      where: { partyId, revokedAt: null }, data: { revokedAt: new Date() },
    });
    return { revoked: true };
  }

  /** Resolve only a safe, minimal guest view. No organiser PII or contact data leaks. */
  async resolve(token: string) {
    const id = invitationIdFromToken(token);
    if (!id) throw new NotFoundException('Invitation not found');
    const invitation = await this.db.invitation.findUnique({
      where: { id },
      include: {
        publication: true,
        party: {
          include: {
            guests: { orderBy: { createdAt: 'asc' } },
            eligibility: { select: { sessionId: true } },
            event: { select: { status: true, rsvpDeadline: true } },
          },
        },
      },
    });
    if (!invitation || invitation.revokedAt || invitation.party.event.status !== 'PUBLISHED' ||
        !verifyInvitationToken(token, invitation.id, invitation.nonce, invitation.tokenHash)) {
      throw new NotFoundException('Invitation not found');
    }
    type PublicSnapshot = {
      event: { title: string; timezone: string };
      sessions: Array<{
        id: string; title: string; startsAt: string; endsAt: string | null;
        venueName: string | null; venueAddress: string | null;
      }>;
      design: { templateKey: string; headline: string; message: string; accentColor: string;
        layout?: unknown[] };
    };
    const snapshot = invitation.publication.snapshot as unknown as PublicSnapshot;
    if (!snapshot?.event || !Array.isArray(snapshot.sessions) || !snapshot.design) {
      throw new NotFoundException('Invitation not found');
    }
    const allowed = new Set(invitation.party.eligibility.map(item => item.sessionId));
    return {
      event: { title: snapshot.event.title, timezone: snapshot.event.timezone },
      design: {
        templateKey: snapshot.design.templateKey, headline: snapshot.design.headline,
        message: snapshot.design.message, accentColor: snapshot.design.accentColor,
        layout: snapshot.design.layout ?? [],
      },
      sessions: snapshot.sessions.filter(s => allowed.has(s.id)).map(s => ({
        id: s.id, title: s.title, startsAt: s.startsAt, endsAt: s.endsAt,
        venueName: s.venueName, venueAddress: s.venueAddress,
      })),
      guestParty: {
        label: invitation.party.label,
        guestNames: invitation.party.guests.map(guest => guest.fullName),
        members: invitation.party.guests.map(guest => ({ id: guest.id, fullName: guest.fullName })),
        allowedSeats: invitation.party.allowedSeats,
      },
      publicationVersion: invitation.publication.version,
    };
  }
}
