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

  @Get('me')
  @UseGuards(SessionGuard)
  me(@Req() req: RequestWithUser): { user: PublicUser } {
    return { user: req.user };
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(req.cookies?.[sessionCookieName()]);
    res.clearCookie(sessionCookieName(), { path: '/', sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
  }
}
