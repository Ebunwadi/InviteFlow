import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { DesignsService } from '../design/designs.service';
import { GuestsService } from '../guests/guests.service';
import { RsvpService } from './rsvp.service';

/** Real PostgreSQL transactions and constraints, on the disposable CI database. */
describe('RSVP engine (PostgreSQL)', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const designs = new DesignsService(db, events);
  const guests = new GuestsService(db, events);
  const rsvps = new RsvpService(db, events);
  const users: string[] = [];
  const originalSecret = process.env.INVITATION_LINK_SECRET;

  beforeAll(async () => {
    process.env.INVITATION_LINK_SECRET = 'sprint-five-postgres-tests-unique-key-do-not-use-in-production';
    await db.$connect();
  });
  afterAll(async () => {
    if (users.length) {
      // Session-attendance rows deliberately RESTRICT deletion of confirmed
      // event sessions. Remove only THIS test suite's attendance records
      // before cascading the fixture organiser/event rows.
      const ownedEvents = await db.event.findMany({
        where: { ownerId: { in: users } },
        select: { sessions: { select: { id: true } } },
      });
      const sessionIds = ownedEvents.flatMap(event => event.sessions.map(session => session.id));
      if (sessionIds.length) {
        await db.rsvpSessionAttendance.deleteMany({
          where: { sessionId: { in: sessionIds } },
        });
      }
      await db.user.deleteMany({ where: { id: { in: users } } });
    }
    await db.$disconnect();
    if (originalSecret === undefined) delete process.env.INVITATION_LINK_SECRET;
    else process.env.INVITATION_LINK_SECRET = originalSecret;
  });

  it('enforces allowances, session and event limits, idempotency and revisions', async () => {
    const tag = randomUUID();
    const organiser = await db.user.create({ data: {
      email: 'rsvp-owner-' + tag + '@example.test', displayName: 'RSVP Organiser',
      passwordHash: 'fixture-only',
    } });
    const other = await db.user.create({ data: {
      email: 'rsvp-stranger-' + tag + '@example.test', displayName: 'Other Organiser',
      passwordHash: 'fixture-only',
    } });
    users.push(organiser.id, other.id);
    const event = await events.create(organiser.id, {
      title: 'Summer Family Celebration', type: 'WEDDING', timezone: 'Europe/London',
      capacity: 3,
    });
    const ceremony = await events.createSession(organiser.id, event.id, {
      title: 'Ceremony', startsAt: '2027-08-10T12:00:00Z', capacity: 2,
    });
    const dinner = await events.createSession(organiser.id, event.id, {
      title: 'Dinner', startsAt: '2027-08-10T17:00:00Z', capacity: 2,
    });
    const family = await guests.create(organiser.id, event.id, {
      label: 'First family', guestNames: ['Ada Okafor'], allowedSeats: 2,
      sessionIds: [ceremony.id, dinner.id],
    });
    const second = await guests.create(organiser.id, event.id, {
      label: 'Second family', guestNames: ['Chidi Okafor'], allowedSeats: 2,
      sessionIds: [ceremony.id, dinner.id],
    });
    await events.publish(organiser.id, event.id);
    await designs.save(organiser.id, event.id, {
      templateKey: 'modern', headline: 'Our celebration',
      message: 'Come celebrate with us this August.', accentColor: '#315c4a',
    });
    await designs.publish(organiser.id, event.id);
    const a = await guests.issue(organiser.id, event.id, family.id);
    const b = await guests.issue(organiser.id, event.id, second.id);

    const firstRequest = {
      token: a.token, submissionId: randomUUID(), expectedRevision: 0,
      status: 'ATTENDING' as const,
      attendees: [
        { guestId: family.guests[0].id, name: 'Ada Okafor', sessionIds: [ceremony.id, dinner.id] },
        { name: 'Plus Guest', sessionIds: [ceremony.id] },
      ],
    };
    // Named guests do not turn into extra plus-one slots when absent.
    await expect(rsvps.submit({
      token: a.token, submissionId: randomUUID(), expectedRevision: 0,
      status: 'ATTENDING',
      attendees: [
        { name: 'Extra One', sessionIds: [ceremony.id] },
        { name: 'Extra Two', sessionIds: [ceremony.id] },
      ],
    })).rejects.toThrow(BadRequestException);

    const first = await rsvps.submit(firstRequest);
    expect(first.revision).toBe(1);
    expect(first.attendees).toHaveLength(2);
    expect((await rsvps.status(a.token)).response).toMatchObject({ status: 'ATTENDING', revision: 1 });

    // Regression: the old Edit form sent all fields even when only the email
    // changed. A responded party must accept a contact-only edit without
    // deleting guest IDs, changing seats, or revoking the active invitation.
    await expect(guests.update(other.id, event.id, family.id, {
      contactEmail: 'attacker@example.test',
    })).rejects.toThrow(NotFoundException);
    const contactEdit = await guests.update(organiser.id, event.id, family.id, {
      label: 'Updated first family',
      contactEmail: '  NEW.EMAIL@EXAMPLE.TEST ',
      contactPhone: '+447700900000',
      guestNames: ['Ada Okafor'], // unchanged; older clients include this
      allowedSeats: 2,            // unchanged
      sessionIds: [dinner.id, ceremony.id], // unchanged set, different order
    });
    expect(contactEdit.contactEmail).toBe('new.email@example.test');
    expect(contactEdit.contactPhone).toBe('+447700900000');
    expect(contactEdit.label).toBe('Updated first family');
    expect(contactEdit.guests.map(g => g.id)).toEqual([family.guests[0].id]);
    expect(contactEdit.allowedSeats).toBe(2);
    expect(contactEdit.invitation?.revokedAt).toBeNull();
    expect((await guests.resolve(a.token)).guestParty.members[0].id).toBe(family.guests[0].id);
    expect((await rsvps.status(a.token)).response).toMatchObject({
      status: 'ATTENDING', revision: 1,
    });
    const emailOnly = await guests.update(organiser.id, event.id, family.id, {
      contactEmail: 'second-inbox@example.test',
    });
    expect(emailOnly.contactEmail).toBe('second-inbox@example.test');
    expect(emailOnly.invitation?.revokedAt).toBeNull();
    await expect(guests.update(organiser.id, event.id, family.id, {
      allowedSeats: 3,
    })).rejects.toThrow(ConflictException);
    await expect(guests.update(organiser.id, event.id, family.id, {
      sessionIds: [dinner.id],
    })).rejects.toThrow(ConflictException);

    // Replay doesn't insert a second RSVP or consume extra capacity.
    expect(await rsvps.submit(firstRequest)).toEqual(first);
    expect(await db.rsvpHistory.count({ where: { partyId: family.id } })).toBe(1);
    await expect(rsvps.submit({
      ...firstRequest, status: 'DECLINED', attendees: [],
    })).rejects.toThrow(ConflictException);
    await expect(rsvps.submit({
      ...firstRequest, submissionId: randomUUID(), expectedRevision: 0,
    })).rejects.toThrow(ConflictException);

    await expect(rsvps.submit({
      token: b.token, submissionId: randomUUID(), expectedRevision: 0,
      status: 'ATTENDING',
      attendees: [{ guestId: second.guests[0].id, name: 'Chidi Okafor', sessionIds: [ceremony.id] }],
    })).rejects.toThrow(ConflictException); // Ceremony is full.

    const secondResponse = await rsvps.submit({
      token: b.token, submissionId: randomUUID(), expectedRevision: 0,
      status: 'ATTENDING',
      attendees: [{ guestId: second.guests[0].id, name: 'Chidi Okafor', sessionIds: [dinner.id] }],
    });
    expect(secondResponse.revision).toBe(1);
    const stats = await rsvps.summary(organiser.id, event.id);
    expect(stats.confirmedGuests).toBe(3);
    expect(stats.sessions.find(s => s.id === ceremony.id)?.confirmed).toBe(2);
    expect(stats.sessions.find(s => s.id === dinner.id)?.confirmed).toBe(2);
    await expect(rsvps.summary(other.id, event.id)).rejects.toThrow(NotFoundException);
    await expect(events.update(organiser.id, event.id, { capacity: 2 }))
      .rejects.toThrow(ConflictException);
    await expect(events.updateSession(organiser.id, event.id, ceremony.id, { capacity: 1 }))
      .rejects.toThrow(ConflictException);
    await expect(events.removeSession(organiser.id, event.id, ceremony.id))
      .rejects.toThrow(ConflictException);
    await expect(guests.update(organiser.id, event.id, family.id, {
      guestNames: ['New Name'],
    })).rejects.toThrow(ConflictException);

    // A decline replaces accepted attendance and frees both ceremony seats.
    const declined = await rsvps.submit({
      token: a.token, submissionId: randomUUID(), expectedRevision: 1,
      status: 'DECLINED', attendees: [],
    });
    expect(declined).toEqual({ status: 'DECLINED', revision: 2, attendees: [] });
    expect((await rsvps.summary(organiser.id, event.id)).confirmedGuests).toBe(1);

    await expect(rsvps.submit({
      token: b.token, submissionId: randomUUID(), expectedRevision: 1,
      status: 'ATTENDING',
      attendees: [{ name: 'Uninvited Person', guestId: randomUUID(), sessionIds: [ceremony.id] }],
    })).rejects.toThrow(BadRequestException);

    await rsvps.submit({
      token: b.token, submissionId: randomUUID(), expectedRevision: 1,
      status: 'ATTENDING',
      attendees: [
        { guestId: second.guests[0].id, name: 'Chidi Okafor', sessionIds: [ceremony.id, dinner.id] },
        { name: 'Extra Guest', sessionIds: [ceremony.id] },
      ],
    });

    await guests.revoke(organiser.id, event.id, second.id);
    await expect(rsvps.status(b.token)).rejects.toThrow(NotFoundException);
    await expect(rsvps.submit({
      token: b.token, submissionId: randomUUID(), expectedRevision: 2,
      status: 'DECLINED', attendees: [],
    })).rejects.toThrow(NotFoundException);
    const fresh = await guests.issue(organiser.id, event.id, second.id);
    expect((await rsvps.status(fresh.token)).response?.revision).toBe(2);

    await events.archive(organiser.id, event.id);
    await expect(rsvps.status(fresh.token)).rejects.toThrow(NotFoundException);
    await events.restore(organiser.id, event.id);
    expect((await rsvps.status(fresh.token)).response?.revision).toBe(2);
  });

  it('allows only one concurrent party to claim the final event/session seat', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({ data: {
      email: 'rsvp-concurrent-' + tag + '@example.test',
      displayName: 'Race Owner', passwordHash: 'fixture-only',
    } });
    users.push(owner.id);
    const event = await events.create(owner.id, {
      title: 'Limited Dinner', type: 'BIRTHDAY', timezone: 'Europe/London', capacity: 1,
    });
    const session = await events.createSession(owner.id, event.id, {
      title: 'Dinner', startsAt: '2027-09-01T19:00:00Z', capacity: 1,
    });
    const first = await guests.create(owner.id, event.id, {
      label: 'Guest A', guestNames: ['Alice Smith'], allowedSeats: 1,
      sessionIds: [session.id],
    });
    const second = await guests.create(owner.id, event.id, {
      label: 'Guest B', guestNames: ['Bob Smith'], allowedSeats: 1,
      sessionIds: [session.id],
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'modern', headline: 'A dinner together',
      message: 'We would love to celebrate with you.',
      accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    const a = await guests.issue(owner.id, event.id, first.id);
    const b = await guests.issue(owner.id, event.id, second.id);
    const replies = await Promise.allSettled([
      rsvps.submit({
        token: a.token, submissionId: randomUUID(), expectedRevision: 0,
        status: 'ATTENDING',
        attendees: [{ guestId: first.guests[0].id, name: 'Alice Smith', sessionIds: [session.id] }],
      }),
      rsvps.submit({
        token: b.token, submissionId: randomUUID(), expectedRevision: 0,
        status: 'ATTENDING',
        attendees: [{ guestId: second.guests[0].id, name: 'Bob Smith', sessionIds: [session.id] }],
      }),
    ]);
    expect(replies.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(replies.filter(result => result.status === 'rejected')).toHaveLength(1);
    const total = await rsvps.summary(owner.id, event.id);
    expect(total.confirmedGuests).toBe(1);
    expect(total.sessions[0].confirmed).toBe(1);
  });

  it('rejects RSVP requests after the configured deadline', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({ data: {
      email: 'rsvp-deadline-' + tag + '@example.test',
      displayName: 'Deadline Owner', passwordHash: 'fixture-only',
    } });
    users.push(owner.id);
    const event = await events.create(owner.id, {
      title: 'Another Celebration', type: 'BIRTHDAY', timezone: 'Europe/London',
      rsvpDeadline: '2026-10-01T12:00:00Z',
    });
    const session = await events.createSession(owner.id, event.id, {
      title: 'Lunch', startsAt: '2027-08-10T12:00:00Z',
    });
    const party = await guests.create(owner.id, event.id, {
      label: 'One person', guestNames: ['Jane Smith'],
      allowedSeats: 1, sessionIds: [session.id],
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'botanical', headline: 'A birthday',
      message: 'Please celebrate with us.', accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    const invitation = await guests.issue(owner.id, event.id, party.id);
    expect((await rsvps.status(invitation.token)).closed).toBe(true);
    await expect(rsvps.submit({
      token: invitation.token, submissionId: randomUUID(), expectedRevision: 0,
      status: 'ATTENDING',
      attendees: [{ guestId: party.guests[0].id, name: 'Jane Smith', sessionIds: [session.id] }],
    })).rejects.toThrow(ConflictException);
  });
});
