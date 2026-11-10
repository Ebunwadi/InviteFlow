import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from './events.service';

/** Real-PostgreSQL smoke test. Only run with a disposable CI/local test database. */
describe('EventsService PostgreSQL integration', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const ownerIds: string[] = [];

  beforeAll(async () => { await db.$connect(); });
  afterAll(async () => {
    if (ownerIds.length) await db.user.deleteMany({ where: { id: { in: ownerIds } } });
    await db.$disconnect();
  });

  it('creates, lists, protects, publishes and archives an event with a session', async () => {
    const suffix = Date.now().toString() + Math.random().toString(16).slice(2);
    const owner = await db.user.create({ data: {
      email: `first-${suffix}@example.test`, displayName: 'First Organiser', passwordHash: 'test-only',
    } });
    const stranger = await db.user.create({ data: {
      email: `second-${suffix}@example.test`, displayName: 'Second Organiser', passwordHash: 'test-only',
    } });
    ownerIds.push(owner.id, stranger.id);
    const event = await events.create(owner.id, {
      title: 'Family Naming Ceremony', type: 'OTHER', customType: 'Naming Ceremony', timezone: 'Europe/London',
    });
    expect(event.customType).toBe('Naming Ceremony');
    expect(event.status).toBe('DRAFT');
    expect((await events.list(owner.id)).some(e => e.id === event.id)).toBe(true);
    expect((await events.list(stranger.id)).some(e => e.id === event.id)).toBe(false);
    await expect(events.one(stranger.id, event.id)).rejects.toThrow(NotFoundException);

    const session = await events.createSession(owner.id, event.id, {
      title: 'Dinner', startsAt: '2027-12-01T18:30:00Z',
      venueName: 'The Garden Room',
    });
    expect(session.eventId).toBe(event.id);
    const published = await events.publish(owner.id, event.id);
    expect(published.status).toBe('PUBLISHED');
    expect(published.sessions).toHaveLength(1);
    const archived = await events.archive(owner.id, event.id);
    expect(archived.status).toBe('ARCHIVED');
    await expect(events.restore(stranger.id, event.id)).rejects.toThrow(NotFoundException);
    const restored = await events.restore(owner.id, event.id);
    expect(restored.status).toBe('PUBLISHED');
    expect(restored.sessions).toHaveLength(1);
    expect((await events.revisions(owner.id, event.id)).map(item => item.action))
      .toEqual(['event.restored', 'event.archived']);
    // Restoring a published event does not reset its original publication timestamp.
    expect(restored.publishedAt).toEqual(published.publishedAt);
    await expect(events.restore(owner.id, event.id)).rejects.toThrow();
  });
});
