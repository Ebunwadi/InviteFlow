import { UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';
import { PrismaService } from '../../database/prisma.service';

const user = {
  id: 'user-1', email: 'guest@example.com', displayName: 'Example Organiser',
  passwordHash: '', emailVerifiedAt: null, createdAt: new Date(), updatedAt: new Date(),
};

describe('AuthService', () => {
  it('extends a valid session without exceeding its absolute lifetime', async () => {
    const now = Date.now();
    const createdAt = new Date(now - 8 * 24 * 60 * 60 * 1000);
    const existingExpiry = new Date(now + 2 * 24 * 60 * 60 * 1000);
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const db = { session: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'session-1', createdAt, expiresAt: existingExpiry, revokedAt: null,
      }),
      updateMany,
    } } as unknown as PrismaService;
    const expiresAt = await new AuthService(db, {} as never).refreshSession('an-active-token');
    expect(expiresAt.getTime()).toBeGreaterThan(existingExpiry.getTime());
    expect(expiresAt.getTime()).toBeLessThanOrEqual(createdAt.getTime() + 30 * 86400000);
    expect(updateMany).toHaveBeenCalledTimes(1);
  });

  it('does not renew a revoked or expired session', async () => {
    const db = { session: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'session-1', createdAt: new Date(), expiresAt: new Date(Date.now() - 1000),
        revokedAt: null,
      }),
      updateMany: jest.fn(),
    } } as unknown as PrismaService;
    await expect(new AuthService(db).refreshSession('expired-token')).rejects.toThrow(UnauthorizedException);
    expect(db.session.updateMany).not.toHaveBeenCalled();
  });

  it('disallows protected API access after the absolute lifetime', async () => {
    const db = { session: {
      findUnique: jest.fn().mockResolvedValue({
        createdAt: new Date(Date.now() - 31 * 86400000),
        expiresAt: new Date(Date.now() + 86400000),
        revokedAt: null, user,
      }),
    } } as unknown as PrismaService;
    expect(await new AuthService(db).getUserByToken('a-valid-format-token')).toBeNull();
  });

  it('refuses renewal after the 30-day absolute limit', async () => {
    const db = { session: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'session-1', createdAt: new Date(Date.now() - 31 * 86400000),
        expiresAt: new Date(Date.now() + 86400000), revokedAt: null,
      }),
      updateMany: jest.fn(),
    } } as unknown as PrismaService;
    await expect(new AuthService(db).refreshSession('old-token')).rejects.toThrow(UnauthorizedException);
    expect(db.session.updateMany).not.toHaveBeenCalled();
  });

  it('rejects an incorrect password using a generic response', async () => {
    const hashedPassword = await argon2.hash('correct-password-123');
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ ...user, passwordHash: hashedPassword }) },
      session: { create: jest.fn() },
    } as unknown as PrismaService;
    const service = new AuthService(prisma, {} as never);
    await expect(service.login({ email: user.email, password: 'wrong-password' }))
      .rejects.toThrow(UnauthorizedException);
    expect(prisma.session.create).not.toHaveBeenCalled();
  });

  it('never signs in a provisional team invite before the recipient chooses a password', async () => {
    const db = {
      user: { findUnique: jest.fn().mockResolvedValue({
        ...user, passwordHash: '!invite-only:random-placeholder',
        inviteSetupPending: true,
      }) },
      session: { create: jest.fn() },
    } as unknown as PrismaService;
    await expect(new AuthService(db, {} as never).login({
      email: user.email, password: 'any-password',
    })).rejects.toThrow(UnauthorizedException);
    expect(db.session.create).not.toHaveBeenCalled();
  });

  it('lets a provisional invitee register normally without activating their team role', async () => {
    const pending = { ...user, passwordHash: '!invite-only:safely-unusable',
      inviteSetupPending: true };
    const tx = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: user.id, inviteSetupPending: true,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          ...pending, inviteSetupPending: false,
          displayName: 'Real Name', passwordHash: '$argon2id$placeholder',
        }),
        create: jest.fn(),
      },
    };
    const db = {
      $transaction: jest.fn(async (fn: (database: typeof tx) => unknown) => fn(tx)),
      session: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    const send = jest.fn();
    const svc = new AuthService(db, { createInTransaction: send } as never);
    const result = await svc.register({
      email: user.email, displayName: 'Real Name', password: 'real-password-123',
    });
    expect(result.user.displayName).toBe('Real Name');
    expect(tx.user.create).not.toHaveBeenCalled();
    expect(tx.user.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: user.id, inviteSetupPending: true },
      data: expect.objectContaining({ inviteSetupPending: false,
        emailVerifiedAt: null }),
    }));
    expect(send).toHaveBeenCalledWith(tx, user.id, user.email, 'VERIFY_EMAIL');
  });

  it('creates a revocable persisted session after valid login', async () => {
    const hashedPassword = await argon2.hash('correct-password-123');
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ ...user, passwordHash: hashedPassword }) },
      session: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    const service = new AuthService(prisma, {} as never);
    const result = await service.login({ email: ' GUEST@example.com ', password: 'correct-password-123' });
    expect(result.user).toEqual({ id: user.id, email: user.email, displayName: user.displayName, emailVerified: false });
    expect(prisma.session.create).toHaveBeenCalledTimes(1);
    expect(result.token).toBeDefined();
  });
});
