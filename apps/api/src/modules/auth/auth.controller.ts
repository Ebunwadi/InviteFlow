import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { sessionCookieName, sessionCookieOptions } from './auth.utils';
import { SessionGuard } from './session.guard';
import type { RequestWithUser } from './session.guard';
import type { PublicUser } from './types';
import { EmailDto } from './dto/email.dto';
import { AccountTokenDto } from './dto/account-token.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response): Promise<{ user: PublicUser }> {
    const result = await this.auth.register(dto);
    res.cookie(sessionCookieName(), result.token, sessionCookieOptions());
    return { user: result.user };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response): Promise<{ user: PublicUser }> {
    const result = await this.auth.login(dto);
    res.cookie(sessionCookieName(), result.token, sessionCookieOptions());
    return { user: result.user };
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  async forgotPassword(@Body() dto: EmailDto): Promise<{ message: string }> {
    await this.auth.requestPasswordReset(dto.email);
    // Never reveal if the address belongs to a registered organiser.
    return { message: 'If an account exists, password recovery instructions will be sent.' };
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async resetPassword(@Body() dto: ResetPasswordDto): Promise<{ message: string }> {
    await this.auth.resetPassword(dto.token, dto.newPassword);
    return { message: 'Password updated. Sign in with your new password.' };
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async verifyEmail(@Body() dto: AccountTokenDto): Promise<{ message: string }> {
    await this.auth.verifyEmail(dto.token);
    return { message: 'Your email address has been verified.' };
  }

  @Post('verification/resend')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  async resendVerification(@Req() req: RequestWithUser): Promise<{ message: string }> {
    await this.auth.resendVerification(req.user.id);
    return { message: 'If verification is needed, a new email will be sent.' };
  }

  @Get('me')
  @UseGuards(SessionGuard)
  me(@Req() req: RequestWithUser): { user: PublicUser } {
    return { user: req.user };
  }

  /**
   * Renews a currently active opaque session without creating a JWT refresh token.
   * The server enforces the idle expiry and absolute maximum.
   */
  @Post('refresh')
  @UseGuards(SessionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async refresh(@Req() req: RequestWithUser, @Res({ passthrough: true }) res: Response): Promise<void> {
    const token: string | undefined = req.cookies?.[sessionCookieName()];
    const expiresAt = await this.auth.refreshSession(token);
    // Reissue the same HttpOnly cookie to keep browser and database expiry aligned.
    const remainingMs = Math.max(1, expiresAt.getTime() - Date.now());
    res.cookie(sessionCookieName(), token, { ...sessionCookieOptions(), maxAge: remainingMs });
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(req.cookies?.[sessionCookieName()]);
    res.clearCookie(sessionCookieName(), { path: '/', sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
  }
}
