import {
  Body, Controller, Get, Param, Post, Req, UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { SessionGuard } from '../auth/session.guard';
import { EventAccessGuard, EventPermission } from '../team/event-access.guard';
import type { RequestWithEventAccess } from '../team/event-access.guard';
import { CreateGuestCampaignDto } from './dto/create-campaign.dto';
import { GuestCampaignsService } from './guest-campaigns.service';

/** Supervisors cannot send messages or see the campaign history. */
@Controller('events/:eventId/notifications')
@UseGuards(SessionGuard, EventAccessGuard, ThrottlerGuard)
@EventPermission('MANAGE')
export class GuestCampaignsController {
  constructor(private readonly campaigns: GuestCampaignsService) {}

  @Get()
  list(@Req() request: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.campaigns.list(request.user.id, eventId);
  }

  @Post()
  @Throttle({ default: { limit: 4, ttl: 60_000 } })
  create(
    @Req() request: RequestWithEventAccess,
    @Param('eventId') eventId: string,
    @Body() dto: CreateGuestCampaignDto,
  ) {
    return this.campaigns.create(request.user.id, eventId, dto);
  }

  @Post(':campaignId/cancel')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  cancel(
    @Req() request: RequestWithEventAccess,
    @Param('eventId') eventId: string,
    @Param('campaignId') campaignId: string,
  ) {
    return this.campaigns.cancel(request.user.id, eventId, campaignId);
  }
}
