import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { Prisma, User } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { createSessionToken, hashSessionToken, normaliseEmail, sessionCookieOptions } from './auth.utils';
import { PublicUser } from './types';

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  private toPublicUser(user: User): PublicUser {
    return { id: user.id, email: user.email, displayName: user.displayName };
  }

  private async issueSession(user: User): Promise<{ user: PublicUser; token: string }> {
    const token = createSessionToken();
    await this.prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: hashSessionToken(token),
        expiresAt: new Date(Date.now() + sessionCookieOptions().maxAge),
      },
    });
    return { user: this.toPublicUser(user), token };
  }

  async register(dto: RegisterDto): Promise<{ user: PublicUser; token: string }> {
    const email = normaliseEmail(dto.email);
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    try {
      const user = await this.prisma.user.create({
        data: { email, displayName: dto.displayName.trim(), passwordHash },
      });
      // Email verification will be introduced before public/commercial launch.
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
    if (!user || !(await argon2.verify(user.passwordHash, dto.password))) {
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
    if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;
    return this.toPublicUser(session.user);
  }

  async logout(token: string | undefined): Promise<void> {
    if (!token || token.length > 256) return;
    await this.prisma.session.updateMany({
      where: { tokenHash: hashSessionToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
