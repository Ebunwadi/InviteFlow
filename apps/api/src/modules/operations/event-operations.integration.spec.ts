import { randomUUID } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { GuestsService } from '../guests/guests.service';
import { TeamAccessService } from '../team/team-access.service';
import { EventOperationsService } from './event-operations.service';

/** Test against PostgreSQL to cover real event isolation and status queries. */
describe('Sprint 19 operational dashboard (PostgreSQL)', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const guests = new GuestsService(db, events);
  const access = new TeamAccessService(db);
  const ops = new EventOperationsService(db, access);
  const userIds: string[] = [];

  beforeAll(async () => { await db.$connect(); });
  afterAll(async () => {
    if (userIds.length) await db.user.deleteMany({
      where: { id: { in: userIds } },
    });
    await db.$disconnect();
  });

  it('aggregates messages without exposing credentials and rejects non-managers', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({
      data: {
        email: 'ops-owner-' + tag + '@example.test',
        displayName: 'Operations Organiser', passwordHash: 'fixture',
      },
    });
    const outsider = await db.user.create({
      data: {
        email: 'ops-outside-' + tag + '@example.test',
        displayName: 'Outsider', passwordHash: 'fixture',
      },
    });
    userIds.push(owner.id, outsider.id);
    const event = await events.create(owner.id, {
      title: 'Operations Wedding', type: 'WEDDING',
      timezone: 'Europe/London',
    });
    const session = await events.createSession(owner.id, event.id, {
      title: '=HYPERLINK(1,2)',
      startsAt: new Date(Date.now() + 2 * 86400_000).toISOString(),
    });
    const party = await guests.create(owner.id, event.id, {
      label: 'Family Guests', guestNames: ['Ada Guest'],
      allowedSeats: 1, sessionIds: [session.id],
      contactEmail: 'private@example.test',
    });
    await db.emailDelivery.create({
      data: {
        partyId: party.id, requestId: randomUUID(), requestedById: owner.id,
        invitationHash: 'a'.repeat(64), recipient: 'private@example.test',
        status: 'FAILED', errorCode: 'SMTP_REJECTED',
      },
    });
    await db.emailDelivery.create({
      data: {
        partyId: party.id, requestId: randomUUID(), requestedById: owner.id,
        invitationHash: 'b'.repeat(64), recipient: 'private@example.test',
        status: 'REVIEW', errorCode: 'UNCERTAIN_PROVIDER',
      },
    });
    const report = await ops.summary(owner.id, event.id);
    expect(report.counts.INVITATION_EMAIL).toMatchObject({ FAILED: 1, REVIEW: 1 });
    expect(report.issues).toHaveLength(2);
    const failed = report.issues.find(i => i.status === 'FAILED');
    expect(failed?.action).toBe('RETRY_FAILED_EMAIL');
    const review = report.issues.find(i => i.status === 'REVIEW');
    expect(review?.action).toBe('INVESTIGATE');
    expect(report.sessions).toHaveLength(1);
    expect(report.sessions[0]).toMatchObject({ accepted: 0, checkedIn: 0 });
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('private@example.test');
    expect(serialized).not.toContain('a'.repeat(64));
    expect(serialized).not.toContain('b'.repeat(64));
    const csv = await ops.exportCsv(owner.id, event.id);
    expect(csv).toContain('INVITATION_EMAIL');
    expect(csv).toContain("'=HYPERLINK(1,2)");
    expect(csv).not.toContain('private@example.test');
    await expect(ops.summary(outsider.id, event.id))
      .rejects.toThrow(NotFoundException);
    await expect(ops.exportCsv(outsider.id, event.id))
      .rejects.toThrow(NotFoundException);
  });
});
