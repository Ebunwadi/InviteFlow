import {
  Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { SessionGuard } from '../auth/session.guard';
import type { RequestWithUser } from '../auth/session.guard';
import { RsvpService } from './rsvp.service';
import { RsvpTokenDto, SubmitRsvpDto } from './dto/submit-rsvp.dto';

@Controller('public/rsvp')
@UseGuards(ThrottlerGuard)
export class PublicRsvpController {
  constructor(private readonly service: RsvpService) {}

  @Post('status')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  status(@Body() dto: RsvpTokenDto) {
    return this.service.status(dto.token);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  submit(@Body() dto: SubmitRsvpDto) {
    return this.service.submit(dto);
  }
}

@Controller('events/:eventId/rsvps')
@UseGuards(SessionGuard)
export class OrganiserRsvpController {
  constructor(private readonly service: RsvpService) {}

  @Get('summary')
  summary(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.service.summary(req.user.id, eventId);
  }
}
