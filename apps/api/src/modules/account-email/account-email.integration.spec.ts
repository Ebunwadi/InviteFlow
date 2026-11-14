import { randomUUID } from 'node:crypto';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AuthService } from '../auth/auth.service';
import { AccountEmailService } from './account-email.service';
import { AccountEmailWorker } from './account-email.worker';
import { actionToken } from './account-token';
import { EmailProvider, EmailProviderError } from '../delivery/email-provider';

describe('Account recovery and verification (PostgreSQL)', () => {
  const db = new PrismaService();
  const emails = new AccountEmailService(db);
  const auth = new AuthService(db, emails);
  const provider = new EmailProvider();
  const worker = new AccountEmailWorker(db, provider);
  const owners: string[] = [];
  const old = {
    secret: process.env.ACCOUNT_ACTION_SECRET,
    mode: process.env.EMAIL_DELIVERY_MODE,
    origin: process.env.PUBLIC_WEB_URL,
  };
  beforeAll(async () => {
    process.env.ACCOUNT_ACTION_SECRET = 'integration-test-account-token-secret-456789123456';
    process.env.EMAIL_DELIVERY_MODE = 'preview';
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
    await db.$connect();
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    if (owners.length) await db.user.deleteMany({ where: { id: { in: owners } } });
    await db.$disconnect();
    for (const [key, previous] of [
      ['ACCOUNT_ACTION_SECRET', old.secret],
      ['EMAIL_DELIVERY_MODE', old.mode],
      ['PUBLIC_WEB_URL', old.origin],
    ] as const) {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    }
  });

  it('creates one verification intent, sends in preview, and consumes the link once', async () => {
    const email = 'verification-' + randomUUID() + '@example.test';
    const result = await auth.register({ email, displayName: 'A & B', password: 'long-password-123' });
    owners.push(result.user.id);
    expect(result.user.emailVerified).toBe(false);
    const record = await db.accountActionToken.findFirstOrThrow({
      where: { userId: result.user.id, purpose: 'VERIFY_EMAIL' },
    });
    const signed = actionToken(record.purpose, record.id, record.nonce);
    expect(record.tokenHash).not.toContain(signed);
    const spy = jest.spyOn(provider, 'send').mockResolvedValue({
      outcome: 'PREVIEWED', providerId: null,
    });
    await worker.processNext();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].html).toContain('/verify-email#token=');
    expect(spy.mock.calls[0][0].html).not.toContain('<img');
    expect((await db.accountEmailJob.findUniqueOrThrow({ where: { tokenId: record.id } })).status)
      .toBe('PREVIEWED');
    await auth.verifyEmail(signed);
    expect((await db.user.findUniqueOrThrow({ where: { id: result.user.id } })).emailVerifiedAt)
      .not.toBeNull();
    await expect(auth.verifyEmail(signed)).rejects.toThrow(BadRequestException);
  });

  it('keeps reset requests generic, revokes all sessions and rejects reused/expired tokens', async () => {
    const email = 'recovery-' + randomUUID() + '@example.test';
    const result = await auth.register({ email, displayName: 'Reset Tester', password: 'before-password-123' });
    owners.push(result.user.id);
    await worker.processNext(); // Preview verification email; leaves no queued job.
    expect(await auth.requestPasswordReset('nobody-' + randomUUID() + '@example.test'))
      .toBeUndefined();
    await auth.requestPasswordReset(email.toUpperCase());
    await auth.requestPasswordReset(email);
    expect(await db.accountActionToken.count({
      where: { userId: result.user.id, purpose: 'RESET_PASSWORD' },
    })).toBe(1); // Cooldown prevents floods.

    // Drain this account's reset email so the next test cannot claim it.
    expect(await worker.processNext()).toBe(true);
    const record = await db.accountActionToken.findFirstOrThrow({
      where: { userId: result.user.id, purpose: 'RESET_PASSWORD' },
    });
    const resetToken = actionToken(record.purpose, record.id, record.nonce);
    expect(await auth.getUserByToken(result.token)).not.toBeNull();
    await expect(auth.verifyEmail(resetToken)).rejects.toThrow(BadRequestException);
    await auth.resetPassword(resetToken, 'after-password-456');
    expect(await auth.getUserByToken(result.token)).toBeNull();
    await expect(auth.resetPassword(resetToken, 'another-password-456'))
      .rejects.toThrow(BadRequestException);
    await expect(auth.login({ email, password: 'before-password-123' }))
      .rejects.toThrow(UnauthorizedException);
    const signedIn = await auth.login({ email, password: 'after-password-456' });
    expect(signedIn.user.id).toBe(result.user.id);

    // Expired links are rejected even with a valid HMAC signature.
    await db.accountActionToken.updateMany({
      where: { userId: result.user.id, purpose: 'RESET_PASSWORD' },
      data: { expiresAt: new Date(Date.now() - 1), consumedAt: null },
    });
    await expect(auth.resetPassword(resetToken, 'a-third-password-789'))
      .rejects.toThrow(BadRequestException);
  });

  it('never retries an ambiguous account-email provider response', async () => {
    const email = 'unknown-mail-' + randomUUID() + '@example.test';
    const result = await auth.register({ email, displayName: 'Mail Tester', password: 'before-password-123' });
    owners.push(result.user.id);
    jest.spyOn(provider, 'send').mockRejectedValue(new EmailProviderError(null, 'UNKNOWN'));
    await worker.processNext();
    const job = await db.accountEmailJob.findFirstOrThrow({
      where: { token: { userId: result.user.id } },
    });
    expect(job.status).toBe('REVIEW');
    expect(await worker.processNext()).toBe(false);
  });
});
