import {
  Body, Controller, Get, HttpCode, HttpStatus,
  Param, Post, Req, Res, UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { SessionGuard } from '../auth/session.guard';
import { EventAccessGuard, EventPermission } from '../team/event-access.guard';
import type { RequestWithEventAccess } from '../team/event-access.guard';
import { GuestPhoneService } from './guest-phone.service';
import { PhonePassWorker } from './phone-pass.worker';
import { PhoneSubscribeDto, PhoneTokenDto, PhoneVerifyDto } from './dto/phone-preferences.dto';

/** Private invitation token is always in a POST body, never query string. */
@Controller('public/guest-phone')
@UseGuards(ThrottlerGuard)
export class PublicGuestPhoneController {
  constructor(private readonly preferences: GuestPhoneService) {}

  @Post('status')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  status(@Body() dto: PhoneTokenDto, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    return this.preferences.status(dto.token);
  }

  @Post('subscribe')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  subscribe(@Body() dto: PhoneSubscribeDto, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    return this.preferences.subscribe(dto);
  }

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  verify(@Body() dto: PhoneVerifyDto, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    return this.preferences.verify(dto);
  }

  @Post('unsubscribe')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  unsubscribe(@Body() dto: PhoneTokenDto, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    return this.preferences.unsubscribe(dto.token);
  }
}

/** Only organiser/co-organiser can inspect recipient phone delivery outcomes. */
@Controller('events/:eventId/phone-passes')
@UseGuards(SessionGuard, EventAccessGuard, ThrottlerGuard)
@EventPermission('MANAGE')
export class PhonePassHistoryController {
  constructor(private readonly worker: PhonePassWorker) {}

  @Get('deliveries')
  deliveries(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.worker.history(req.user.id, eventId);
  }
}
