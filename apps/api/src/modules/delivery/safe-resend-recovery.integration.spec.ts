import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { DesignsService } from '../design/designs.service';
import { GuestsService } from '../guests/guests.service';
import { EmailDeliveryService } from './email-delivery.service';
import { EmailWorkerService } from './email-worker.service';
import { EmailProvider, EmailProviderError } from './email-provider';

/** Real database records verify that REVIEW never becomes a blind resend. */
describe('Sprint 20 Resend recovery (PostgreSQL)', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const designs = new DesignsService(db, events);
  const guests = new GuestsService(db, events);
  const deliveries = new EmailDeliveryService(db, events);
  const provider = new EmailProvider();
  const worker = new EmailWorkerService(db, provider);
  const owners: string[] = [];
  const initial = {
    secret: process.env.INVITATION_LINK_SECRET,
    mode: process.env.EMAIL_DELIVERY_MODE,
    publicUrl: process.env.PUBLIC_WEB_URL,
    safe: process.env.EMAIL_SAFE_RETRY_ENABLED,
  };
  beforeAll(async () => {
    process.env.INVITATION_LINK_SECRET =
      'sprint-20-only-signed-invitation-secret-1234567890123456';
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
    process.env.EMAIL_DELIVERY_MODE = 'preview';
    process.env.EMAIL_SAFE_RETRY_ENABLED = 'false';
    await db.$connect();
  });
  afterAll(async () => {
    if (owners.length) await db.user.deleteMany({ where: { id: { in: owners } } });
    await db.$disconnect();
    const envs = {
      INVITATION_LINK_SECRET: initial.secret,
      EMAIL_DELIVERY_MODE: initial.mode,
      PUBLIC_WEB_URL: initial.publicUrl,
      EMAIL_SAFE_RETRY_ENABLED: initial.safe,
    };
    for (const [key, value] of Object.entries(envs)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  afterEach(() => jest.restoreAllMocks());

  it('reuses one stable key for ambiguous Resend attempts and preserves manual review for expired keys', async () => {
    const owner = await db.user.create({ data: {
      email: 'safe-retry-' + randomUUID() + '@example.test',
      displayName: 'Safe Retry Owner', passwordHash: 'fixture',
    } });
    owners.push(owner.id);
    const event = await events.create(owner.id, {
      title: 'Resend Test Wedding', timezone: 'Europe/London', type: 'WEDDING',
    });
    const session = await events.createSession(owner.id, event.id, {
      title: 'Ceremony', startsAt: new Date(Date.now() + 8 * 86400_000).toISOString(),
    });
    const party = await guests.create(owner.id, event.id, {
      label: 'Family', guestNames: ['Ada'], allowedSeats: 1,
      sessionIds: [session.id], contactEmail: 'ada@example.test',
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'modern', headline: 'Join Us',
      message: 'You are invited!', accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    await guests.issue(owner.id, event.id, party.id);
    const job = await deliveries.queue(owner.id, event.id, party.id, {
      requestId: randomUUID(),
    });

    const send = jest.spyOn(provider, 'send')
      .mockRejectedValueOnce(new EmailProviderError(null, 'UNKNOWN'))
      .mockResolvedValueOnce({ outcome: 'ACCEPTED', providerId: 're-simulated-success' });

    await worker.processNext();
    const review = await db.emailDelivery.findUniqueOrThrow({ where: { id: job.id } });
    expect(review.status).toBe('REVIEW');
    expect(review.firstAttemptAt).toBeInstanceOf(Date);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await worker.processNext()).toBe(false); // Feature off.

    process.env.EMAIL_DELIVERY_MODE = 'resend';
    process.env.EMAIL_SAFE_RETRY_ENABLED = 'true';
    await db.emailDelivery.update({
      where: { id: job.id },
      data: { nextAttemptAt: new Date(Date.now() - 1000) },
    });
    expect(await worker.processNext()).toBe(true);
    const accepted = await db.emailDelivery.findUniqueOrThrow({ where: { id: job.id } });
    expect(accepted.status).toBe('ACCEPTED');
    expect(accepted.attempts).toBe(2);
    expect(accepted.firstAttemptAt).toEqual(review.firstAttemptAt);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].idempotencyKey).toBe(job.id);
    expect(send.mock.calls[1][0].idempotencyKey).toBe(job.id);
    expect(send.mock.calls[1][0]).toEqual(send.mock.calls[0][0]);

    // A 25-hour-old ambiguous job is never automatically sent again.
    await db.emailDelivery.update({
      where: { id: job.id },
      data: {
        status: 'REVIEW', attempts: 1,
        firstAttemptAt: new Date(Date.now() - 25 * 3600_000),
        nextAttemptAt: new Date(Date.now() - 1000),
        errorCode: 'PROVIDER_RESPONSE_UNKNOWN',
      },
    });
    expect(await worker.processNext()).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
