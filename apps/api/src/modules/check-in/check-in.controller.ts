import {
  Body, Controller, Get, HttpCode, HttpStatus,
  Param, Post, Req, Res, UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { SessionGuard } from '../auth/session.guard';
import { EventAccessGuard, EventPermission } from '../team/event-access.guard';
import type { RequestWithEventAccess } from '../team/event-access.guard';
import { CheckInService } from './check-in.service';
import { OfflineGateService } from './offline-gate.service';
import { CheckInDeliveryService } from './check-in-delivery.service';
import {
  GuestPassRequestDto, LookUpCheckInDto,
  AdmitCheckInDto, ReverseCheckInDto,
} from './dto/check-in.dto';

@Controller('public/check-in')
@UseGuards(ThrottlerGuard)
export class PublicCheckInController {
  constructor(private readonly service: CheckInService) {}

  @Post('passes')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  passes(@Body() dto: GuestPassRequestDto,
    @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    return this.service.guestPasses(dto.token);
  }
}

@Controller('events/:eventId/check-in')
@UseGuards(SessionGuard, EventAccessGuard, ThrottlerGuard)
@EventPermission('ROSTER')
export class CheckInController {
  constructor(
    private readonly service: CheckInService,
    private readonly deliveries: CheckInDeliveryService,
    private readonly offline: OfflineGateService,
  ) {}

  /** Manage-only: read recipient and delivery status, not available to supervisors. */
  @Get('deliveries')
  @EventPermission('MANAGE')
  deliveryHistory(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.deliveries.list(req.user.id, eventId);
  }

  @Get('sessions')
  sessions(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.service.sessions(req.user.id, eventId);
  }

  /** This endpoint offers no offline check-in authority: printable names only. */
  @Get('roll-call/:sessionId')
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  rollCall(@Req() req: RequestWithEventAccess,
    @Param('eventId') eventId: string,
    @Param('sessionId') sessionId: string) {
    return this.service.rollCall(req.user.id, eventId, sessionId);
  }

  /** Authenticated, contact-free hashed-pass manifest. Never cache in proxies. */
  @Get('offline-manifest/:sessionId')
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  offlineManifest(@Req() req: RequestWithEventAccess,
    @Param('eventId') eventId: string,
    @Param('sessionId') sessionId: string,
    @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    return this.offline.manifest(req.user.id, eventId, sessionId);
  }

  @Post('lookup')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  lookUp(
    @Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Body() dto: LookUpCheckInDto,
  ) {
    return this.service.lookUp(req.user.id, eventId, dto);
  }

  @Post('admit')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 50, ttl: 60_000 } })
  admit(
    @Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Body() dto: AdmitCheckInDto,
  ) {
    return this.service.admit(req.user.id, eventId, dto);
  }

  @Post('reverse')
  @HttpCode(HttpStatus.OK)
  @EventPermission('MANAGE')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  reverse(
    @Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Body() dto: ReverseCheckInDto,
  ) {
    return this.service.reverse(req.user.id, eventId, dto);
  }
}
