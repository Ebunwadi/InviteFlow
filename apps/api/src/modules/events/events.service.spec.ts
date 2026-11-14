import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { EventsService } from './events.service';
import type { PrismaService } from '../../database/prisma.service';

const draft = { id: 'event-1', ownerId: 'owner-1', title: 'Our Wedding',
  status: 'DRAFT', rsvpDeadline: null, sessions: [] };

describe('EventsService', () => {
  it('requires a custom celebration label for Other events', () => {
    const db = { event: { create: jest.fn() } } as unknown as PrismaService;
    const service = new EventsService(db);
    expect(() => service.create('owner-1', {
      title: 'A lovely gathering', type: 'OTHER', timezone: 'Europe/London',
    })).toThrow(BadRequestException);
    expect(db.event.create).not.toHaveBeenCalled();
  });

  it('saves a trimmed custom label when creating Other events', async () => {
    const create = jest.fn().mockResolvedValue({ id: 'custom-event' });
    const db = { event: { create } } as unknown as PrismaService;
    await new EventsService(db).create('owner-1', {
      title: 'Family gathering', type: 'OTHER', customType: '  Naming Ceremony  ', timezone: 'Africa/Lagos',
    });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'OTHER', customType: 'Naming Ceremony' }),
    }));
  });
  it('aggregates dashboard counts only within the authenticated organiser scope', async () => {
    const eventCount = jest.fn().mockResolvedValue(2);
    const guestCount = jest.fn().mockResolvedValue(5);
    const rsvpCount = jest.fn().mockResolvedValue(3);
    const db = {
      event: { count: eventCount },
      guest: { count: guestCount },
      rsvp: { count: rsvpCount },
    } as unknown as PrismaService;
    expect(await new EventsService(db).dashboardSummary('owner-1')).toEqual({
      eventCount: 2, invitedGuests: 5, rsvpResponses: 3,
    });
    const scope = { OR: [
      { ownerId: 'owner-1' },
      { teamMembers: { some: { userId: 'owner-1', status: 'ACTIVE' } } },
    ] };
    expect(eventCount).toHaveBeenCalledWith({ where: scope });
    expect(guestCount).toHaveBeenCalledWith({ where: { party: { event: scope } } });
    expect(rsvpCount).toHaveBeenCalledWith({ where: { party: { event: scope } } });
  });

  it("never lists another organiser's events", async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const db = { event: { findMany } } as unknown as PrismaService;
    await new EventsService(db).list('owner-1');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [
        { ownerId: 'owner-1' },
        { teamMembers: { some: { userId: 'owner-1', status: 'ACTIVE' } } },
      ] },
    }));
  });

  it("does not reveal other owners' events", async () => {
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

  it('clears a custom label when changing to a preset category', async () => {
    const findFirst = jest.fn().mockResolvedValueOnce({ ...draft, type: 'OTHER', customType: 'Naming Ceremony' })
      .mockResolvedValueOnce({ ...draft, type: 'BIRTHDAY', customType: null });
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const db = { event: { findFirst, updateMany } } as unknown as PrismaService;
    await new EventsService(db).update('owner-1', 'event-1', { type: 'BIRTHDAY' });
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'BIRTHDAY', customType: null }),
    }));
  });

  it('blocks updates to archived events', async () => {
    const db = { event: { findFirst: jest.fn().mockResolvedValue({ ...draft, status: 'ARCHIVED' }) } } as unknown as PrismaService;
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
