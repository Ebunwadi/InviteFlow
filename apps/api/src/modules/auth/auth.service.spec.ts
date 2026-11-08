import { UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';
import { PrismaService } from '../../database/prisma.service';

const user = {
  id: 'user-1', email: 'guest@example.com', displayName: 'Example Organiser',
  passwordHash: '', emailVerifiedAt: null, createdAt: new Date(), updatedAt: new Date(),
};

describe('AuthService', () => {
  it('rejects an incorrect password using a generic response', async () => {
    const hashedPassword = await argon2.hash('correct-password-123');
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ ...user, passwordHash: hashedPassword }) },
      session: { create: jest.fn() },
    } as unknown as PrismaService;
    const service = new AuthService(prisma);
    await expect(service.login({ email: user.email, password: 'wrong-password' }))
      .rejects.toThrow(UnauthorizedException);
    expect(prisma.session.create).not.toHaveBeenCalled();
  });

  it('creates a revocable persisted session after valid login', async () => {
    const hashedPassword = await argon2.hash('correct-password-123');
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ ...user, passwordHash: hashedPassword }) },
      session: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    const service = new AuthService(prisma);
    const result = await service.login({ email: ' GUEST@example.com ', password: 'correct-password-123' });
    expect(result.user).toEqual({ id: user.id, email: user.email, displayName: user.displayName });
    expect(prisma.session.create).toHaveBeenCalledTimes(1);
    expect(result.token).toBeDefined();
  });
});
