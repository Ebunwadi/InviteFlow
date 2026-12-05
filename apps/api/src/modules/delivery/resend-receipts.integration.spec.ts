import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { ResendReceiptsService } from './resend-receipts.service';

describe('Resend delivery receipt journal (PostgreSQL)', () => {
  const db = new PrismaService();
  const receipts = new ResendReceiptsService(db);
  const providerIds: string[] = [];

  beforeAll(async () => { await db.$connect(); });
  afterAll(async () => {
    await db.emailProviderReceipt.deleteMany({
      where: { providerId: { in: providerIds } },
    });
    await db.$disconnect();
  });

  it('stores verified provider status independently from queue acceptance', async () => {
    const id = randomUUID();
    providerIds.push(id);
    const delivered = {
      type: 'email.delivered', created_at: '2026-12-05T12:00:00.000Z',
      data: { email_id: id },
    };
    expect(await receipts.record(delivered)).toEqual({ acknowledged: true });
    expect((await db.emailProviderReceipt.findUniqueOrThrow({
      where: { providerId: id },
    })).state).toBe('DELIVERED');

    // Replays and delayed events never overwrite a confirmed delivery.
    await receipts.record(delivered);
    await receipts.record({
      ...delivered, type: 'email.delivery_delayed',
      created_at: '2026-12-05T12:04:00.000Z',
    });
    expect((await db.emailProviderReceipt.findUniqueOrThrow({
      where: { providerId: id },
    })).state).toBe('DELIVERED');

    await receipts.record({
      ...delivered, type: 'email.bounced',
      created_at: '2026-12-05T12:05:00.000Z',
    });
    await receipts.record({
      ...delivered, created_at: '2026-12-05T12:06:00.000Z',
    });
    expect((await db.emailProviderReceipt.findUniqueOrThrow({
      where: { providerId: id },
    })).state).toBe('BOUNCED');
    await receipts.record({
      ...delivered, type: 'email.complained',
      created_at: '2026-12-05T12:07:00.000Z',
    });
    expect((await db.emailProviderReceipt.findUniqueOrThrow({
      where: { providerId: id },
    })).state).toBe('COMPLAINED');
  });

  it('does not persist unrelated Resend webhook events', async () => {
    const id = randomUUID();
    providerIds.push(id);
    await receipts.record({
      type: 'email.opened', created_at: '2026-12-05T12:00:00Z',
      data: { email_id: id },
    });
    expect(await db.emailProviderReceipt.findUnique({
      where: { providerId: id },
    })).toBeNull();
  });
});
