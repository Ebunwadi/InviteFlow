import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { DesignsService } from '../design/designs.service';
import { GuestsService } from '../guests/guests.service';
import { RsvpService } from '../rsvp/rsvp.service';
import { PlanningService, safeCsv } from './planning.service';

describe('Sprint 18 event planning: real PostgreSQL invariants', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const designs = new DesignsService(db, events);
  const guests = new GuestsService(db, events);
  const rsvps = new RsvpService(db, events);
  const planning = new PlanningService(db, events);
  const users: string[] = [];
  const secret = process.env.INVITATION_LINK_SECRET;

  beforeAll(async () => {
    process.env.INVITATION_LINK_SECRET = 'sprint-eighteen-test-key-0123456789abcdef0123456789';
    await db.$connect();
  });

  afterAll(async () => {
    if (users.length) {
      const rows = await db.event.findMany({
        where: { ownerId: { in: users } },
        select: { sessions: { select: { id: true } } },
      });
      const ids = rows.flatMap(row => row.sessions.map(s => s.id));
      if (ids.length) {
        await db.rsvpSessionAttendance.deleteMany({ where: { sessionId: { in: ids } } });
      }
      await db.user.deleteMany({ where: { id: { in: users } } });
    }
    await db.$disconnect();
    if (secret === undefined) delete process.env.INVITATION_LINK_SECRET;
    else process.env.INVITATION_LINK_SECRET = secret;
  });

  it('escapes formulas and line breaks in exported guest information', () => {
    expect(safeCsv('=SUM(A1:A2)')).toBe('"\'=SUM(A1:A2)"');
    expect(safeCsv('A "family"')).toBe('"A ""family"""');
    expect(safeCsv('+cmd')).toBe('"\' +cmd"'.replace(' ', ''));
  });

  it('supports configurable RSVP answers and enforces table capacity across sessions', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({
      data: {
        email: 'planner-' + tag + '@example.test',
        displayName: 'Planning Organiser', passwordHash: 'fixture',
      },
    });
    const outsider = await db.user.create({
      data: {
        email: 'planner-stranger-' + tag + '@example.test',
        displayName: 'Another Organiser', passwordHash: 'fixture',
      },
    });
    users.push(owner.id, outsider.id);
    const event = await events.create(owner.id, {
      type: 'WEDDING', title: 'Family Wedding', timezone: 'Europe/London',
    });
    const ceremony = await events.createSession(owner.id, event.id, {
      title: 'Ceremony', startsAt: new Date(Date.now() + 72 * 3600_000).toISOString(),
    });
    const reception = await events.createSession(owner.id, event.id, {
      title: 'Reception', startsAt: new Date(Date.now() + 76 * 3600_000).toISOString(),
    });
    const party = await guests.create(owner.id, event.id, {
      label: 'Kalu Family', guestNames: ['Ada Kalu', 'Chi Kalu'],
      allowedSeats: 2, sessionIds: [ceremony.id, reception.id],
    });
    const question = await planning.createQuestion(owner.id, event.id, {
      label: 'Any dietary requirements?', kind: 'TEXT',
      options: [], isRequired: true,
    });
    const choice = await planning.createQuestion(owner.id, event.id, {
      label: 'Preferred menu', kind: 'CHOICE',
      options: ['Vegetarian', 'Standard'], isRequired: false,
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'modern', headline: 'Join us',
      message: 'Our wedding celebration', accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    const invitation = await guests.issue(owner.id, event.id, party.id);
    const attendee = party.guests[0];

    const base = {
      token: invitation.token,
      status: 'ATTENDING' as const,
      expectedRevision: 0,
      attendees: [{
        guestId: attendee.id, name: attendee.fullName,
        sessionIds: [ceremony.id, reception.id],
      }],
    };
    const initial = await rsvps.status(invitation.token);
    expect(initial.questions.map(q => q.id)).toContain(question.id);
    await expect(rsvps.submit({
      ...base, submissionId: randomUUID(),
    })).rejects.toThrow('required RSVP questions');
    await expect(rsvps.submit({
      ...base, submissionId: randomUUID(),
      answers: [
        { questionId: question.id, value: 'No allergies' },
        { questionId: choice.id, value: 'Not on the menu' },
      ],
    })).rejects.toThrow('configured answer options');

    const saved = await rsvps.submit({
      ...base, submissionId: randomUUID(),
      answers: [
        { questionId: question.id, value: '=2+3' },
        { questionId: choice.id, value: 'Vegetarian' },
      ],
    });
    expect(saved.revision).toBe(1);
    expect((await rsvps.status(invitation.token)).response?.answers)
      .toEqual(expect.arrayContaining([
        { questionId: question.id, value: '=2+3' },
      ]));
    expect(await planning.answersCsv(owner.id, event.id)).toContain("'=2+3");
    await expect(planning.answersCsv(outsider.id, event.id)).rejects.toThrow();

    const cTable = await planning.createTable(owner.id, event.id, {
      sessionId: ceremony.id, name: 'Family Table', capacity: 1,
    });
    const rTable = await planning.createTable(owner.id, event.id, {
      sessionId: reception.id, name: 'Family Table', capacity: 2,
    });
    const plan = await planning.seating(owner.id, event.id);
    expect(plan.attendees).toHaveLength(2); // Same guest in two sessions.
    const guest = plan.attendees.find(row => row.sessionId === ceremony.id)!;
    expect(await planning.assign(owner.id, event.id, {
      sessionId: ceremony.id, attendeeId: guest.attendeeId, tableId: cTable.id,
    })).toEqual({ assigned: true });
    const receptionGuest = plan.attendees.find(row => row.sessionId === reception.id)!;
    expect(await planning.assign(owner.id, event.id, {
      sessionId: reception.id, attendeeId: receptionGuest.attendeeId, tableId: rTable.id,
    })).toEqual({ assigned: true });
    await expect(planning.assign(owner.id, event.id, {
      sessionId: ceremony.id, attendeeId: guest.attendeeId, tableId: rTable.id,
    })).rejects.toThrow('Table unavailable');
    await expect(planning.updateTable(owner.id, event.id, cTable.id, {
      capacity: 0,
    })).rejects.toThrow();
    await expect(planning.deleteTable(owner.id, event.id, cTable.id))
      .rejects.toThrow('Unassign');
    expect(await planning.seatingCsv(owner.id, event.id)).toContain('Family Table');
    await expect(planning.seating(outsider.id, event.id)).rejects.toThrow();

    await planning.updateQuestion(owner.id, event.id, question.id, { isActive: false });
    const updatedStatus = await rsvps.status(invitation.token);
    expect(updatedStatus.questions.some(q => q.id === question.id)).toBe(false);
    // Disabled questions retain their historical answer for organiser reports.
    expect(await planning.answersCsv(owner.id, event.id)).toContain('=2+3');

    const revised = await rsvps.submit({
      token: invitation.token, submissionId: randomUUID(), status: 'DECLINED',
      expectedRevision: 1, attendees: [], answers: [],
    });
    expect(revised.status).toBe('DECLINED');
    // Replacing an RSVP cascades away its obsolete seating assignment.
    const after = await planning.seating(owner.id, event.id);
    expect(after.attendees).toHaveLength(0);
    expect(after.tables.every(t => t.assigned === 0)).toBe(true);
  });
});
