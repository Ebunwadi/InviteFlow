import { ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { DesignsService } from '../design/designs.service';
import { GuestsService } from './guests.service';

/** Use the disposable PostgreSQL instance from GitHub Actions. */
describe('Guest lists and secret invitations (PostgreSQL)', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const designs = new DesignsService(db, events);
  const guests = new GuestsService(db, events);
  const ownerIds: string[] = [];
  const previousSecret = process.env.INVITATION_LINK_SECRET;

  beforeAll(async () => {
    process.env.INVITATION_LINK_SECRET = 'integration-test-only-invitation-signing-key-123456';
    await db.$connect();
  });
  afterAll(async () => {
    if (ownerIds.length) await db.user.deleteMany({ where: { id: { in: ownerIds } } });
    await db.$disconnect();
    if (previousSecret === undefined) delete process.env.INVITATION_LINK_SECRET;
    else process.env.INVITATION_LINK_SECRET = previousSecret;
  });

  it('enforces ownership, invited sessions, revocation, and publication-version pinning', async () => {
    const tag = Date.now().toString(16) + Math.random().toString(16).slice(2);
    const owner = await db.user.create({ data: {
      email: 's4-owner-' + tag + '@example.test', displayName: 'Owner', passwordHash: 'test-hash',
    } });
    const outsider = await db.user.create({ data: {
      email: 's4-outsider-' + tag + '@example.test', displayName: 'Outsider', passwordHash: 'test-hash',
    } });
    ownerIds.push(owner.id, outsider.id);
    const event = await events.create(owner.id, {
      title: 'Wedding in Lusaka', type: 'WEDDING', timezone: 'Africa/Lusaka',
    });
    const ceremony = await events.createSession(owner.id, event.id, {
      title: 'Ceremony', startsAt: '2027-08-10T11:00:00Z', venueName: 'Garden Room',
    });
    await events.createSession(owner.id, event.id, {
      title: 'Private Reception', startsAt: '2027-08-10T16:00:00Z', venueName: 'Private Hall',
    });
    const party = await guests.create(owner.id, event.id, {
      label: 'The Okafors', guestNames: ['Ada Okafor', 'Chidi Okafor'],
      allowedSeats: 3, contactEmail: 'ada@example.test', sessionIds: [ceremony.id],
    });
    await expect(guests.list(outsider.id, event.id)).rejects.toThrow(NotFoundException);
    await expect(guests.issue(outsider.id, event.id, party.id)).rejects.toThrow(NotFoundException);
    await expect(guests.issue(owner.id, event.id, party.id)).rejects.toThrow(ConflictException);

    await events.publish(owner.id, event.id);
    await expect(guests.issue(owner.id, event.id, party.id)).rejects.toThrow(ConflictException);
    await designs.save(owner.id, event.id, {
      templateKey: 'botanical', headline: 'Celebrating with you',
      message: 'We invite you to our special wedding celebration.',
      accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);

    const first = await guests.issue(owner.id, event.id, party.id);
    const safe = await guests.resolve(first.token);
    expect(safe.publicationVersion).toBe(1);
    expect(safe.sessions.map(s => s.title)).toEqual(['Ceremony']);
    expect(safe.guestParty).toMatchObject({
      label: 'The Okafors',
      guestNames: ['Ada Okafor', 'Chidi Okafor'],
      allowedSeats: 3,
      members: [{ id: party.guests[0].id, fullName: 'Ada Okafor' },
        { id: party.guests[1].id, fullName: 'Chidi Okafor' }],
    });
    expect(JSON.stringify(safe)).not.toContain('ada@example.test');
    expect(await guests.issue(owner.id, event.id, party.id)).toEqual(first);
    await expect(guests.resolve(first.token + 'x')).rejects.toThrow(NotFoundException);

    // Updating event details and publishing v2 does not silently change the old guest link.
    await events.update(owner.id, event.id, { title: 'Our Revised Wedding' });
    await designs.publish(owner.id, event.id);
    expect((await guests.resolve(first.token)).event.title).toBe('Wedding in Lusaka');
    const second = await guests.issue(owner.id, event.id, party.id);
    expect(second.version).toBe(2);
    expect(second.token).not.toBe(first.token);
    expect((await guests.resolve(second.token)).event.title).toBe('Our Revised Wedding');
    await expect(guests.resolve(first.token)).rejects.toThrow(NotFoundException);

    await guests.revoke(owner.id, event.id, party.id);
    await expect(guests.resolve(second.token)).rejects.toThrow(NotFoundException);
    const restoredLink = await guests.issue(owner.id, event.id, party.id);
    await guests.update(owner.id, event.id, party.id, {
      guestNames: ['Ada Okafor'], allowedSeats: 1,
    });
    await expect(guests.resolve(restoredLink.token)).rejects.toThrow(NotFoundException);
    const updatedLink = await guests.issue(owner.id, event.id, party.id);
    expect((await guests.resolve(updatedLink.token)).guestParty.guestNames).toEqual(['Ada Okafor']);

    await events.archive(owner.id, event.id);
    await expect(guests.resolve(updatedLink.token)).rejects.toThrow(NotFoundException);
    await events.restore(owner.id, event.id);
    expect((await guests.resolve(updatedLink.token)).publicationVersion).toBe(2);
  });

  it('imports family members atomically from CSV', async () => {
    const tag = Date.now().toString(16) + Math.random().toString(16).slice(2);
    const owner = await db.user.create({ data: {
      email: 's4-csv-' + tag + '@example.test', displayName: 'CSV Owner', passwordHash: 'test-hash',
    } });
    ownerIds.push(owner.id);
    const event = await events.create(owner.id, {
      title: 'Graduation Party', type: 'GRADUATION', timezone: 'Europe/London',
    });
    await events.createSession(owner.id, event.id, { title: 'Party', startsAt: '2027-11-01T15:00:00Z' });
    const result = await guests.importCsv(owner.id, event.id, [
      'party,guest,seats,phone,email',
      'Smith Family,Ada Smith,2,,',
      'Smith Family,James Smith,2,,',
      'Friend,Lina Okeke,1,,',
    ].join('\n'));
    expect(result).toEqual({ importedParties: 2, importedGuests: 3 });
    const listed = await guests.list(owner.id, event.id);
    expect(listed).toHaveLength(2);
    expect(listed.find(p => p.label === 'Smith Family')?.guests).toHaveLength(2);
    await expect(guests.importCsv(owner.id, event.id, 'wrong,guest,seats,phone,email\nA,B,1,,'))
      .rejects.toThrow();
    expect(await guests.list(owner.id, event.id)).toHaveLength(2);
  });
});
