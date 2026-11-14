import { Body, Controller, HttpCode, HttpStatus, Post, Res, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import type {
  GuestNotificationTokenDto, SubscribeGuestNotificationsDto,
} from './dto/notification-preferences.dto';
import { GuestNotificationsService } from './guest-notifications.service';

/** Private bearer invitation links and action tokens are accepted in POST bodies only. */
@Controller('public/guest-notifications')
@UseGuards(ThrottlerGuard)
export class PublicGuestNotificationsController {
  constructor(private readonly service: GuestNotificationsService) {}

  @Post('status')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  status(@Body() dto: GuestNotificationTokenDto, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    return this.service.status(dto.token);
  }

  @Post('subscribe')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  subscribe(@Body() dto: SubscribeGuestNotificationsDto,
    @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.service.subscribe(dto);
  }

  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  confirm(@Body() dto: GuestNotificationTokenDto, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.service.confirm(dto.token);
  }

  @Post('unsubscribe')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  unsubscribe(@Body() dto: GuestNotificationTokenDto,
    @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.service.unsubscribe(dto.token);
  }

  @Post('unsubscribe-invitation')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  unsubscribeInvitation(@Body() dto: GuestNotificationTokenDto,
    @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.service.unsubscribeByInvitation(dto.token);
  }
}
