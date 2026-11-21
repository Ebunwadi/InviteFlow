import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { Prisma, User } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { createSessionToken, hashSessionToken, normaliseEmail, sessionAbsoluteMaxAge, sessionCookieOptions } from './auth.utils';
import { PublicUser } from './types';
import { AccountEmailService } from '../account-email/account-email.service';
import { parseActionToken } from '../account-email/account-token';

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly accountEmails: AccountEmailService) {}

  private toPublicUser(user: User): PublicUser {
    return { id: user.id, email: user.email, displayName: user.displayName, emailVerified: !!user.emailVerifiedAt };
  }

  private async issueSession(user: User): Promise<{ user: PublicUser; token: string }> {
    const token = createSessionToken();
    const now = Date.now();
    // The idle window cannot extend beyond the session's absolute lifetime.
    const expiresAt = new Date(now + Math.min(sessionCookieOptions().maxAge, sessionAbsoluteMaxAge()));
    await this.prisma.session.create({
      data: { userId: user.id, tokenHash: hashSessionToken(token), expiresAt },
    });
    return { user: this.toPublicUser(user), token };
  }

  async register(dto: RegisterDto): Promise<{ user: PublicUser; token: string }> {
    const email = normaliseEmail(dto.email);
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    try {
      // Creating the user and its verification email intent must be atomic.
      const user = await this.prisma.$transaction(async tx => {
        const pending = await tx.user.findUnique({
          where: { email }, select: { id: true, inviteSetupPending: true },
        });
        if (pending?.inviteSetupPending) {
          // An expired/ignored team invitation must never permanently prevent
          // its email owner from creating an ordinary InviteFlow account.
          // This claim does NOT activate a team role: regular email
          // verification is still required before accepting an invite.
          const claimed = await tx.user.updateMany({
            where: { id: pending.id, inviteSetupPending: true },
            data: {
              displayName: dto.displayName.trim(), passwordHash,
              inviteSetupPending: false, emailVerifiedAt: null,
            },
          });
          if (!claimed.count) {
            throw new ConflictException('An account with this email already exists');
          }
          const existing = await tx.user.findUniqueOrThrow({
            where: { id: pending.id },
          });
          await this.accountEmails.createInTransaction(
            tx, existing.id, existing.email, 'VERIFY_EMAIL',
          );
          return existing;
        }
        const created = await tx.user.create({
          data: { email, displayName: dto.displayName.trim(), passwordHash },
        });
        await this.accountEmails.createInTransaction(tx, created.id, created.email, 'VERIFY_EMAIL');
        return created;
      });
      return this.issueSession(user);
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An account with this email already exists');
      }
      throw error;
    }
  }

  async login(dto: LoginDto): Promise<{ user: PublicUser; token: string }> {
    const user = await this.prisma.user.findUnique({ where: { email: normaliseEmail(dto.email) } });
    // Same error for unknown user and incorrect password prevents account enumeration.
    // Provisioned team invites have a deliberately unusable password hash.
    // Never call argon2.verify on those accounts until setup completes.
    if (!user || user.inviteSetupPending ||
        !(await argon2.verify(user.passwordHash, dto.password))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.issueSession(user);
  }

  async getUserByToken(token: string | undefined): Promise<PublicUser | null> {
    if (!token || token.length > 256) return null;
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      include: { user: true },
    });
    const now = Date.now();
    if (!session || session.user.inviteSetupPending || session.revokedAt ||
        session.expiresAt.getTime() <= now ||
        session.createdAt.getTime() + sessionAbsoluteMaxAge() <= now) return null;
    return this.toPublicUser(session.user);
  }

  /**
   * Sliding expiry: renew only an already-valid, unrevoked opaque session.
   * This never creates a second credential or extends past the absolute cap.
   * The browser must make a deliberate authenticated refresh request.
   */
  async refreshSession(token: string | undefined): Promise<Date> {
    if (!token || token.length > 256) throw new UnauthorizedException('Please sign in');
    const now = new Date();
    const tokenHash = hashSessionToken(token);
    const session = await this.prisma.session.findUnique({ where: { tokenHash } });
    if (!session || session.revokedAt || session.expiresAt <= now) {
      throw new UnauthorizedException('Session expired. Please sign in again');
    }
    const absoluteExpiry = session.createdAt.getTime() + sessionAbsoluteMaxAge();
    if (absoluteExpiry <= now.getTime()) {
      throw new UnauthorizedException('Session lifetime reached. Please sign in again');
    }
    const proposedExpiry = new Date(Math.min(
      now.getTime() + sessionCookieOptions().maxAge, absoluteExpiry,
    ));
    // A concurrent tab may already have extended the expiration further.
    if (proposedExpiry > session.expiresAt) {
      const updated = await this.prisma.session.updateMany({
        where: {
          id: session.id,
          tokenHash,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { expiresAt: proposedExpiry },
      });
      if (!updated.count) throw new UnauthorizedException('Session no longer active');
    }
    return proposedExpiry > session.expiresAt ? proposedExpiry : session.expiresAt;
  }

  /** Always return the same public response, including for unknown addresses. */
  async requestPasswordReset(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email: normaliseEmail(email) } });
    if (user && !user.inviteSetupPending) {
      await this.accountEmails.request(user.id, user.email, 'RESET_PASSWORD');
    }
  }

  async resendVerification(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (user && !user.inviteSetupPending && !user.emailVerifiedAt) {
      await this.accountEmails.request(user.id, user.email, 'VERIFY_EMAIL');
    }
  }

  private async validAction(token: string, purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD') {
    const parsed = parseActionToken(token, purpose);
    if (!parsed) throw new BadRequestException('This link is invalid or has expired');
    const record = await this.prisma.accountActionToken.findUnique({
      where: { id: parsed.id }, include: { user: true },
    });
    if (!record || record.tokenHash !== parsed.tokenHash || record.purpose !== purpose ||
        record.consumedAt || record.expiresAt <= new Date() ||
        record.recipient !== record.user.email) {
      throw new BadRequestException('This link is invalid or has expired');
    }
    return record;
  }

  async verifyEmail(token: string): Promise<void> {
    const record = await this.validAction(token, 'VERIFY_EMAIL');
    const now = new Date();
    await this.prisma.$transaction(async tx => {
      // Conditional consume makes simultaneous submissions single-use.
      const claimed = await tx.accountActionToken.updateMany({
        where: { id: record.id, tokenHash: record.tokenHash, purpose: 'VERIFY_EMAIL',
          consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (!claimed.count) throw new BadRequestException('This link is invalid or has expired');
      const updated = await tx.user.updateMany({
        where: { id: record.userId, email: record.recipient },
        data: { emailVerifiedAt: now },
      });
      if (!updated.count) throw new BadRequestException('This link is invalid or has expired');
      await tx.accountActionToken.updateMany({
        where: { userId: record.userId, purpose: 'VERIFY_EMAIL', consumedAt: null },
        data: { consumedAt: now },
      });
    });
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const record = await this.validAction(token, 'RESET_PASSWORD');
    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    const now = new Date();
    await this.prisma.$transaction(async tx => {
      const claimed = await tx.accountActionToken.updateMany({
        where: { id: record.id, tokenHash: record.tokenHash, purpose: 'RESET_PASSWORD',
          consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (!claimed.count) throw new BadRequestException('This link is invalid or has expired');
      const updated = await tx.user.updateMany({
        where: { id: record.userId, email: record.recipient },
        data: { passwordHash },
      });
      if (!updated.count) throw new BadRequestException('This link is invalid or has expired');
      // Password changes revoke every device, not only the browser using the link.
      await tx.session.updateMany({
        where: { userId: record.userId, revokedAt: null }, data: { revokedAt: now },
      });
      await tx.accountActionToken.updateMany({
        where: { userId: record.userId, consumedAt: null }, data: { consumedAt: now },
      });
    });
  }

  async logout(token: string | undefined): Promise<void> {
    if (!token || token.length > 256) return;
    await this.prisma.session.updateMany({
      where: { tokenHash: hashSessionToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
