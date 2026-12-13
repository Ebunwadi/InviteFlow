import { randomUUID } from 'node:crypto';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { DesignsService } from '../design/designs.service';
import { GuestsService } from '../guests/guests.service';
import { EmailDeliveryService } from './email-delivery.service';
import { EmailWorkerService } from './email-worker.service';
import { EmailProvider, EmailProviderError } from './email-provider';

describe('Invitation email delivery (PostgreSQL)', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const designs = new DesignsService(db, events);
  const guests = new GuestsService(db, events);
  const service = new EmailDeliveryService(db, events);
  const provider = new EmailProvider();
  const worker = new EmailWorkerService(db, provider);
  const owners: string[] = [];
  const original = {
    secret: process.env.INVITATION_LINK_SECRET,
    mode: process.env.EMAIL_DELIVERY_MODE, web: process.env.PUBLIC_WEB_URL,
  };

  beforeAll(async () => {
    process.env.INVITATION_LINK_SECRET = 'sprint-seven-test-only-invitation-signing-secret-123456';
    process.env.EMAIL_DELIVERY_MODE = 'preview';
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
    await db.$connect();
  });
  afterAll(async () => {
    if (owners.length) await db.user.deleteMany({ where: { id: { in: owners } } });
    await db.$disconnect();
    for (const [key, env] of [
      ['INVITATION_LINK_SECRET', original.secret],
      ['EMAIL_DELIVERY_MODE', original.mode],
      ['PUBLIC_WEB_URL', original.web],
    ] as const) {
      if (env === undefined) delete process.env[key];
      else process.env[key] = env;
    }
  });
  afterEach(() => jest.restoreAllMocks());

  it('only an owner can queue, preview and inspect a delivery', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({ data: {
      email: 'delivery-owner-' + tag + '@example.test',
      displayName: 'Owner', passwordHash: 'fixture-only',
    } });
    const outsider = await db.user.create({ data: {
      email: 'delivery-outsider-' + tag + '@example.test',
      displayName: 'Outsider', passwordHash: 'fixture-only',
    } });
    owners.push(owner.id, outsider.id);
    const event = await events.create(owner.id, {
      title: 'Wedding Celebration', timezone: 'Europe/London', type: 'WEDDING',
    });
    await events.createSession(owner.id, event.id, {
      title: 'Ceremony', startsAt: '2027-08-12T12:00:00Z',
    });
    const party = await guests.create(owner.id, event.id, {
      label: 'The Okafors', guestNames: ['Ada Okafor'], allowedSeats: 1,
      contactEmail: 'ada@example.test',
      sessionIds: (await events.one(owner.id, event.id)).sessions.map(s => s.id),
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'modern', headline: 'Welcome to our day',
      message: 'Join us for the wedding celebration.', accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    const invite = await guests.issue(owner.id, event.id, party.id);
    const requestId = randomUUID();
    await expect(service.queue(outsider.id, event.id, party.id, { requestId }))
      .rejects.toThrow(NotFoundException);
    await expect(service.list(outsider.id, event.id)).rejects.toThrow(NotFoundException);

    const queued = await service.queue(owner.id, event.id, party.id, { requestId });
    expect(queued.status).toBe('QUEUED');
    expect(await service.queue(owner.id, event.id, party.id, { requestId })).toEqual(queued);
    await expect(service.queue(owner.id, event.id, party.id, { requestId: randomUUID() }))
      .rejects.toThrow(ConflictException);

    const spy = jest.spyOn(provider, 'send');
    expect(await worker.processNext()).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].to).toBe('ada@example.test');
    expect(spy.mock.calls[0][0].text).toContain('/invite/' + invite.token);
    expect(spy.mock.calls[0][0].idempotencyKey).toBe(queued.id);

    const history = await service.list(owner.id, event.id);
    expect(history[0].status).toBe('PREVIEWED');
    expect(history[0].providerId).toBeNull();
    const eventHistory = await service.history(owner.id, event.id);
    expect(eventHistory.some(item => item.id === queued.id &&
      item.category === 'INVITATION' && item.status === 'PREVIEWED')).toBe(true);
    await expect(service.history(outsider.id, event.id))
      .rejects.toThrow(NotFoundException);
    // Signed provider receipts are joined by provider ID, never inferred
    // merely from an accepted send response.
    const mockProviderId = randomUUID();
    await db.emailDelivery.update({
      where: { id: queued.id },
      data: { status: 'ACCEPTED', providerId: mockProviderId },
    });
    await db.emailProviderReceipt.create({
      data: {
        providerId: mockProviderId, state: 'DELIVERED', priority: 2,
        reportedAt: new Date(),
      },
    });
    const verified = await service.history(owner.id, event.id);
    expect(verified.find(item => item.id === queued.id)?.deliveryState)
      .toBe('DELIVERED');
    await db.emailProviderReceipt.delete({
      where: { providerId: mockProviderId },
    });
    expect(JSON.stringify(history)).not.toContain(invite.token);
    expect(history[0].recipient).toBe('ada@example.test');

    const resendJob = await service.queue(owner.id, event.id, party.id, { requestId: randomUUID() });
    await guests.revoke(owner.id, event.id, party.id);
    await worker.processNext();
    const cancelled = await db.emailDelivery.findUniqueOrThrow({ where: { id: resendJob.id } });
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.errorCode).toBe('INVITATION_CHANGED');

    // A changed contact email invalidates a job previously queued for an old recipient.
    await guests.issue(owner.id, event.id, party.id);
    const oldRecipient = await service.queue(owner.id, event.id, party.id, { requestId: randomUUID() });
    await guests.update(owner.id, event.id, party.id, { contactEmail: 'newaddress@example.test' });
    await worker.processNext();
    expect((await db.emailDelivery.findUniqueOrThrow({ where: { id: oldRecipient.id } })).status)
      .toBe('CANCELLED');

    // Rotating the HMAC signing key without reissuing invitations would create
    // invalid guest links. The worker must fail BEFORE any provider call.
    const rotated = await service.queue(owner.id, event.id, party.id, {
      requestId: randomUUID(),
    });
    const previousKey = process.env.INVITATION_LINK_SECRET;
    const sendsSoFar = spy.mock.calls.length;
    try {
      process.env.INVITATION_LINK_SECRET = 'another-sprint-seven-test-only-signing-secret-654321';
      await worker.processNext();
      const result = await db.emailDelivery.findUniqueOrThrow({ where: { id: rotated.id } });
      expect(result.status).toBe('FAILED');
      expect(result.errorCode).toBe('INVALID_INVITATION_CONFIGURATION');
      expect(spy.mock.calls).toHaveLength(sendsSoFar);
    } finally {
      process.env.INVITATION_LINK_SECRET = previousKey;
    }
  });

  it('never retries ambiguous sends; definite provider failures can be retried', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({ data: {
      email: 'delivery-errors-' + tag + '@example.test',
      displayName: 'Owner', passwordHash: 'fixture-only',
    } });
    owners.push(owner.id);
    const event = await events.create(owner.id, {
      title: 'Graduation Party', timezone: 'Europe/London', type: 'GRADUATION',
    });
    const session = await events.createSession(owner.id, event.id, {
      title: 'Party', startsAt: '2027-08-15T12:00:00Z',
    });
    const party = await guests.create(owner.id, event.id, {
      label: 'The Family', guestNames: ['Chidi'], allowedSeats: 1,
      contactEmail: 'chidi@example.test', sessionIds: [session.id],
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'botanical', headline: 'Graduation',
      message: 'We would like to invite you.', accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    await guests.issue(owner.id, event.id, party.id);

    const first = await service.queue(owner.id, event.id, party.id, { requestId: randomUUID() });
    jest.spyOn(provider, 'send').mockRejectedValueOnce(new EmailProviderError(null, 'UNKNOWN'));
    await worker.processNext();
    expect((await db.emailDelivery.findUniqueOrThrow({ where: { id: first.id } })).status)
      .toBe('REVIEW');
    await expect(service.retry(owner.id, event.id, first.id))
      .rejects.toThrow(ConflictException);
    await expect(service.queue(owner.id, event.id, party.id, { requestId: randomUUID() }))
      .rejects.toThrow(ConflictException);

    // Simulate a verified provider-dashboard review by operations. Only after
    // the ambiguous item is reconciled can another send request be queued.
    await db.emailDelivery.update({
      where: { id: first.id },
      data: { status: 'CANCELLED', errorCode: 'MANUALLY_RECONCILED' },
    });
    const second = await service.queue(owner.id, event.id, party.id, { requestId: randomUUID() });
    jest.spyOn(provider, 'send').mockRejectedValueOnce(new EmailProviderError(422, 'REJECTED'));
    await worker.processNext();
    expect((await db.emailDelivery.findUniqueOrThrow({ where: { id: second.id } })).status)
      .toBe('FAILED');
    jest.spyOn(provider, 'send').mockResolvedValueOnce({ outcome: 'PREVIEWED', providerId: null });
    await service.retry(owner.id, event.id, second.id);
    await worker.processNext();
    expect((await db.emailDelivery.findUniqueOrThrow({ where: { id: second.id } })).status)
      .toBe('PREVIEWED');

    const stale = await service.queue(owner.id, event.id, party.id, { requestId: randomUUID() });
    await db.emailDelivery.update({ where: { id: stale.id }, data: {
      status: 'PROCESSING', leaseUntil: new Date(Date.now() - 10_000),
    } });
    await worker.processNext();
    expect((await db.emailDelivery.findUniqueOrThrow({ where: { id: stale.id } })).status)
      .toBe('REVIEW');
  });
});
