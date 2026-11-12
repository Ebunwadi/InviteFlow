import { randomUUID } from 'node:crypto';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { DesignsService } from '../design/designs.service';
import { GuestsService } from '../guests/guests.service';
import { RsvpService } from './rsvp.service';
import { RsvpReportsService } from './rsvp-reports.service';

/** All ownership/capacity tests use the real disposable CI PostgreSQL database. */
describe('Sprint 6 correction audits and reporting (PostgreSQL)', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const designs = new DesignsService(db, events);
  const guests = new GuestsService(db, events);
  const rsvps = new RsvpService(db, events);
  const reports = new RsvpReportsService(db, events, rsvps);
  const users: string[] = [];
  const beforeSecret = process.env.INVITATION_LINK_SECRET;

  beforeAll(async () => {
    process.env.INVITATION_LINK_SECRET = 'sprint-six-postgres-test-only-signing-secret-never-production';
    await db.$connect();
  });
  afterAll(async () => {
    if (users.length) {
      const ownedEvents = await db.event.findMany({
        where: { ownerId: { in: users } },
        select: { sessions: { select: { id: true } } },
      });
      const sessionIds = ownedEvents.flatMap(event => event.sessions.map(s => s.id));
      if (sessionIds.length) await db.rsvpSessionAttendance.deleteMany({
        where: { sessionId: { in: sessionIds } },
      });
      await db.user.deleteMany({ where: { id: { in: users } } });
    }
    await db.$disconnect();
    if (beforeSecret === undefined) delete process.env.INVITATION_LINK_SECRET;
    else process.env.INVITATION_LINK_SECRET = beforeSecret;
  });

  it('corrects seats, stores old/new audit snapshots, and protects owner and retries', async () => {
    const nonce = randomUUID();
    const owner = await db.user.create({ data: {
      email: `s6owner-${nonce}@example.test`,
      displayName: 'Reporting Owner', passwordHash: 'test-fixture',
    } });
    const outsider = await db.user.create({ data: {
      email: `s6other-${nonce}@example.test`,
      displayName: 'Other Organiser', passwordHash: 'test-fixture',
    } });
    users.push(owner.id, outsider.id);
    const event = await events.create(owner.id, {
      title: 'Wedding Reports', type: 'WEDDING', timezone: 'Africa/Lusaka', capacity: 2,
    });
    const ceremony = await events.createSession(owner.id, event.id, {
      title: 'Ceremony', startsAt: '2027-10-01T12:00:00Z', capacity: 1,
    });
    const reception = await events.createSession(owner.id, event.id, {
      title: 'Reception', startsAt: '2027-10-01T16:00:00Z', capacity: 1,
    });
    const first = await guests.create(owner.id, event.id, {
      label: '=HYPERLINK("https://bad.test")', guestNames: ['Ada Okafor'],
      allowedSeats: 1, contactEmail: 'ada@example.test',
      sessionIds: [ceremony.id, reception.id],
    });
    const second = await guests.create(owner.id, event.id, {
      label: 'Chidi Family', guestNames: ['Chidi Okafor'], allowedSeats: 1,
      sessionIds: [ceremony.id, reception.id],
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'modern', headline: 'Come celebrate',
      message: 'A family celebration', accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    const invite = await guests.issue(owner.id, event.id, first.id);
    const submitted = await rsvps.submit({
      token: invite.token, submissionId: randomUUID(), expectedRevision: 0,
      status: 'ATTENDING',
      attendees: [{ guestId: first.guests[0].id, name: 'Ada Okafor', sessionIds: [ceremony.id] }],
    });
    expect(submitted.revision).toBe(1);
    await expect(rsvps.partyForCorrection(outsider.id, event.id, first.id))
      .rejects.toThrow(NotFoundException);
    await expect(reports.analytics(outsider.id, event.id))
      .rejects.toThrow(NotFoundException);
    await expect(reports.exportCsv(outsider.id, event.id, 'parties'))
      .rejects.toThrow(NotFoundException);

    const correction = {
      requestId: randomUUID(), expectedRevision: 1,
      status: 'ATTENDING' as const,
      attendees: [{ guestId: first.guests[0].id, name: 'Ada Okafor', sessionIds: [reception.id] }],
      reason: 'Guest called and confirmed reception instead of ceremony.',
    };
    const saved = await rsvps.correct(owner.id, event.id, first.id, correction);
    expect(saved.revision).toBe(2);
    expect(saved.attendees[0].sessionIds).toEqual([reception.id]);
    expect(await rsvps.correct(owner.id, event.id, first.id, correction)).toEqual(saved);
    expect(await db.rsvpCorrection.count({ where: { partyId: first.id } })).toBe(1);
    const detail = await rsvps.partyForCorrection(owner.id, event.id, first.id);
    expect(detail.corrections[0].actorId).toBe(owner.id);
    expect(detail.corrections[0].reason).toBe(correction.reason);
    expect(detail.corrections[0].previous).toMatchObject({ revision: 1 });
    expect(detail.corrections[0].result).toMatchObject({ revision: 2 });
    expect((await rsvps.status(invite.token)).response?.revision).toBe(2);
    await expect(rsvps.correct(owner.id, event.id, first.id, {
      ...correction, reason: 'Different reason for this same request ID',
    })).rejects.toThrow(ConflictException);
    await expect(rsvps.correct(owner.id, event.id, first.id, {
      ...correction, requestId: randomUUID(),
    })).rejects.toThrow(ConflictException); // stale revision
    await expect(rsvps.correct(outsider.id, event.id, first.id, {
      ...correction, requestId: randomUUID(), expectedRevision: 2,
    })).rejects.toThrow(NotFoundException);
    await expect(guests.remove(owner.id, event.id, first.id))
      .rejects.toThrow(ConflictException); // never delete historical RSVP/audit data

    // The one remaining reception seat is already taken.
    await expect(rsvps.correct(owner.id, event.id, second.id, {
      requestId: randomUUID(), expectedRevision: 0,
      status: 'ATTENDING',
      attendees: [{ guestId: second.guests[0].id, name: 'Chidi Okafor', sessionIds: [reception.id] }],
      reason: 'Organiser entered the correct attendance for Chidi.',
    })).rejects.toThrow(ConflictException);

    // Declining frees the confirmed seat, and another guest can now be corrected in.
    await rsvps.correct(owner.id, event.id, first.id, {
      requestId: randomUUID(), expectedRevision: 2,
      status: 'DECLINED', attendees: [],
      reason: 'Guest has confirmed they can no longer attend.',
    });
    await rsvps.correct(owner.id, event.id, second.id, {
      requestId: randomUUID(), expectedRevision: 0,
      status: 'ATTENDING',
      attendees: [{ guestId: second.guests[0].id, name: 'Chidi Okafor', sessionIds: [reception.id] }],
      reason: 'Confirmed personally with the second family.',
    });
    const analytics = await reports.analytics(owner.id, event.id);
    expect(analytics.confirmedGuests).toBe(1);
    expect(analytics.respondedParties).toBe(2);
    expect(analytics.correctionCount).toBe(3);
    expect(analytics.sessionOccupancy.find(x => x.id === reception.id)?.percentage).toBe(100);
    expect(analytics.activity).toHaveLength(14);

    const partyCsv = await reports.exportCsv(owner.id, event.id, 'parties');
    expect(partyCsv.startsWith('\uFEFF')).toBe(true);
    expect(partyCsv).toContain("'=HYPERLINK");
    expect(partyCsv).toContain('ada@example.test');
    expect(partyCsv).toContain('DECLINED');
    const attendeeCsv = await reports.exportCsv(owner.id, event.id, 'attendees');
    expect(attendeeCsv).toContain('Chidi Okafor');
    expect(attendeeCsv).not.toContain('Ada Okafor'); // declined attendees excluded

    await events.archive(owner.id, event.id);
    await expect(rsvps.correct(owner.id, event.id, second.id, {
      requestId: randomUUID(), expectedRevision: 1,
      status: 'DECLINED', attendees: [],
      reason: 'Trying to correct an archived event is not permitted.',
    })).rejects.toThrow(NotFoundException);
  });

  it('rejects unsupported report formats and works with empty events', async () => {
    const nonce = randomUUID();
    const owner = await db.user.create({ data: {
      email: `s6empty-${nonce}@example.test`,
      displayName: 'Empty Report', passwordHash: 'fixture-only',
    } });
    users.push(owner.id);
    const event = await events.create(owner.id, {
      title: 'No Guests Yet', type: 'GRADUATION', timezone: 'Europe/London',
    });
    const analytics = await reports.analytics(owner.id, event.id);
    expect(analytics.responseRate).toBe(0);
    expect(analytics.activity).toHaveLength(14);
    const csv = await reports.exportCsv(owner.id, event.id, 'parties');
    expect(csv).toContain('Seat allowance');
    await expect(reports.exportCsv(owner.id, event.id, 'passwords'))
      .rejects.toThrow();
  });
});
