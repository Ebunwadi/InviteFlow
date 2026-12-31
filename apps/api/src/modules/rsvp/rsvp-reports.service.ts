import { seating, tableFor } from '../check-in/pass-display';
import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { RsvpService } from './rsvp.service';
import { rsvpCsv } from './rsvp-csv';

/** Owner-only reporting. Never accepts an owner ID from the query or request body. */
@Injectable()
export class RsvpReportsService {
  constructor(
    private readonly db: PrismaService,
    private readonly events: EventsService,
    private readonly rsvps: RsvpService,
  ) {}

  async analytics(ownerId: string, eventId: string) {
    const summary = await this.rsvps.summary(ownerId, eventId);
    const today = new Date();
    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(),
      today.getUTCDate() - 13));
    const [submissions, corrections, correctionCount] = await Promise.all([
      this.db.rsvpHistory.findMany({
        where: { party: { eventId }, recordedAt: { gte: start } },
        select: { recordedAt: true }, take: 5000,
        orderBy: { recordedAt: 'desc' },
      }),
      this.db.rsvpCorrection.findMany({
        where: { party: { eventId }, recordedAt: { gte: start } },
        select: { recordedAt: true }, take: 5000,
        orderBy: { recordedAt: 'desc' },
      }),
      this.db.rsvpCorrection.count({ where: { party: { eventId } } }),
    ]);
    // UTC day buckets are explicit, avoiding ambiguous per-browser timezone trends.
    const days = Array.from({ length: 14 }, (_, index) => {
      const date = new Date(start.getTime() + index * 86400000).toISOString().slice(0, 10);
      return { date, submissions: 0, corrections: 0 };
    });
    const byDay = new Map(days.map(day => [day.date, day]));
    for (const record of submissions) {
      const day = byDay.get(record.recordedAt.toISOString().slice(0, 10));
      if (day) day.submissions++;
    }
    for (const record of corrections) {
      const day = byDay.get(record.recordedAt.toISOString().slice(0, 10));
      if (day) day.corrections++;
    }
    return {
      ...summary,
      responseRate: summary.invitedParties
        ? Math.round(100 * summary.respondedParties / summary.invitedParties) : 0,
      remainingEventCapacity: summary.capacity === null ? null
        : Math.max(0, summary.capacity - summary.confirmedGuests),
      sessionOccupancy: summary.sessions.map(session => ({
        ...session,
        percentage: session.capacity === null ? null
          : Math.round(100 * session.confirmed / session.capacity),
      })),
      correctionCount,
      activity: days,
      activityNote: 'Last 14 UTC calendar days; activity capped at 5,000 guest submissions and 5,000 corrections',
    };
  }

  /** Server-side, owner-scoped export. Includes PII only in authenticated download. */
  async exportCsv(ownerId: string, eventId: string, kind: string): Promise<string> {
    if (kind !== 'parties' && kind !== 'attendees') {
      throw new BadRequestException('Export must be parties or attendees');
    }
    const event = await this.events.one(ownerId, eventId);
    const parties = await this.db.guestParty.findMany({
      where: { eventId },
      orderBy: { createdAt: 'asc' },
      include: {
        guests: true,
        eligibility: { select: { sessionId: true } },
        rsvp: { include: { attendees: { include: {
          attendance: true, seatingAssignments: seating,
        } } } },
      },
    });
    const sessionById = new Map(event.sessions.map(session => [session.id, session.title]));
    type Attendee = NonNullable<(typeof parties)[number]['rsvp']>['attendees'][number];
    const tables = (guest: Attendee) => guest.attendance.map(({ sessionId }) => {
      const session = sessionById.get(sessionId) ?? 'Removed session';
      return session + ': ' + (tableFor(guest, sessionId) ?? 'Unassigned');
    }).join('; ');
    if (kind === 'parties') {
      return rsvpCsv([
        'Event', 'Party', 'Contact email', 'Contact phone', 'Named invitees',
        'Seat allowance', 'RSVP status', 'Confirmed attendees',
        'Revision', 'Invited sessions', 'Tables by guest and session',
      ], parties.map(party => [
        event.title, party.label, party.contactEmail, party.contactPhone,
        party.guests.map(g => g.fullName).join('; '), party.allowedSeats,
        party.rsvp?.status ?? 'PENDING',
        party.rsvp?.status === 'ATTENDING' ? party.rsvp.attendees.length : 0,
        party.rsvp?.revision ?? 0,
        party.eligibility.map(e => sessionById.get(e.sessionId) ?? 'Removed session').join('; '),
        party.rsvp?.status === 'ATTENDING'
          ? party.rsvp.attendees.map(guest => guest.fullName + ' — ' + tables(guest)).join(' | ')
          : '',
      ]));
    }
    const rows = parties.flatMap(party =>
      party.rsvp?.status === 'ATTENDING'
        ? party.rsvp.attendees.map(attendee => [
            event.title, party.label, attendee.fullName,
            attendee.isPlusOne ? 'Plus-one' : 'Named guest',
            attendee.attendance.map(a =>
              sessionById.get(a.sessionId) ?? 'Removed session').join('; '),
            party.contactEmail, party.contactPhone, tables(attendee),
          ])
        : [],
    );
    return rsvpCsv([
      'Event', 'Party', 'Confirmed guest', 'Guest type', 'Confirmed sessions',
      'Party contact email', 'Party contact phone', 'Tables by session',
    ], rows);
  }
}
