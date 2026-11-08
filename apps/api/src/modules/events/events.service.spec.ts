import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { EventsService } from './events.service';
import type { PrismaService } from '../../database/prisma.service';

const draft = { id: 'event-1', ownerId: 'owner-1', title: 'Our Wedding',
  status: 'DRAFT', rsvpDeadline: null, sessions: [] };

describe('EventsService', () => {
  it("never lists another organiser\'s events", async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const db = { event: { findMany } } as unknown as PrismaService;
    await new EventsService(db).list('owner-1');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { ownerId: 'owner-1' } }));
  });

  it("does not reveal other owners\' events", async () => {
    const db = { event: { findFirst: jest.fn().mockResolvedValue(null) } } as unknown as PrismaService;
    await expect(new EventsService(db).one('other-owner', 'event-1')).rejects.toThrow(NotFoundException);
    expect(db.event.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'event-1', ownerId: 'other-owner' },
    }));
  });

  it('only publishes an event containing sessions', async () => {
    const db = { $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn({
      event: { findFirst: jest.fn().mockResolvedValue(draft) },
    })) } as unknown as PrismaService;
    await expect(new EventsService(db).publish('owner-1', 'event-1')).rejects.toThrow(BadRequestException);
  });

  it('blocks updates after publication', async () => {
    const db = { event: { findFirst: jest.fn().mockResolvedValue({ ...draft, status: 'PUBLISHED' }) } } as unknown as PrismaService;
    await expect(new EventsService(db).update('owner-1', 'event-1', { title: 'Changed' })).rejects.toThrow(ConflictException);
  });

  it('refuses a session with an end before its start', async () => {
    const db = { event: { findFirst: jest.fn().mockResolvedValue(draft) },
      eventSession: { create: jest.fn() } } as unknown as PrismaService;
    await expect(new EventsService(db).createSession('owner-1', 'event-1', {
      title: 'Reception', startsAt: '2027-01-01T19:00:00Z', endsAt: '2027-01-01T18:00:00Z',
    })).rejects.toThrow(BadRequestException);
    expect(db.eventSession.create).not.toHaveBeenCalled();
  });
});
