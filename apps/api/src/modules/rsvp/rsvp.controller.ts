import {
  Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, Res, UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { SessionGuard } from '../auth/session.guard';
import { EventAccessGuard } from '../team/event-access.guard';
import type { RequestWithEventAccess } from '../team/event-access.guard';
import { RsvpService } from './rsvp.service';
import { RsvpTokenDto, SubmitRsvpDto } from './dto/submit-rsvp.dto';
import { CorrectRsvpDto } from './dto/correct-rsvp.dto';
import { RsvpReportsService } from './rsvp-reports.service';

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
@UseGuards(SessionGuard, EventAccessGuard)
export class OrganiserRsvpController {
  constructor(
    private readonly service: RsvpService,
    private readonly reports: RsvpReportsService,
  ) {}

  @Get('summary')
  summary(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.service.summary((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Get('analytics')
  analytics(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.reports.analytics((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Get('export/:kind')
  async exportCsv(
    @Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('kind') kind: string, @Res({ passthrough: true }) response: Response,
  ) {
    const csv = await this.reports.exportCsv((req.ownerForEvent ?? req.user.id), eventId, kind);
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    // The filename is independent of user-supplied text.
    response.setHeader('Content-Disposition',
      `attachment; filename="inviteflow-${eventId.slice(0, 8)}-${kind}.csv"`);
    return csv;
  }

  @Get('parties/:partyId')
  correctionDetail(@Req() req: RequestWithEventAccess,
    @Param('eventId') eventId: string, @Param('partyId') partyId: string) {
    return this.service.partyForCorrection((req.ownerForEvent ?? req.user.id), eventId, partyId);
  }

  @Post('parties/:partyId/corrections')
  @HttpCode(HttpStatus.OK)
  correct(@Req() req: RequestWithEventAccess,
    @Param('eventId') eventId: string, @Param('partyId') partyId: string,
    @Body() dto: CorrectRsvpDto) {
    return this.service.correct((req.ownerForEvent ?? req.user.id), eventId, partyId, dto);
  }
}
