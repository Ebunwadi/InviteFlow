import {
  Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Req, Res, UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { SessionGuard } from '../auth/session.guard';
import { EventAccessGuard } from '../team/event-access.guard';
import type { RequestWithEventAccess } from '../team/event-access.guard';
import { GuestsService } from './guests.service';
import {
  CreateGuestPartyDto, ImportGuestCsvDto, ResolveInvitationDto, UpdateGuestPartyDto,
} from './dto/guest-party.dto';

@Controller('events/:eventId/guest-parties')
@UseGuards(SessionGuard, EventAccessGuard)
export class GuestsController {
  constructor(private readonly guests: GuestsService) {}

  @Get()
  list(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.guests.list((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Post()
  create(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Body() dto: CreateGuestPartyDto) {
    return this.guests.create((req.ownerForEvent ?? req.user.id), eventId, dto);
  }

  @Post('import')
  @HttpCode(HttpStatus.OK)
  importCsv(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Body() dto: ImportGuestCsvDto) {
    return this.guests.importCsv((req.ownerForEvent ?? req.user.id), eventId, dto.csv);
  }

  @Patch(':partyId')
  update(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('partyId') partyId: string, @Body() dto: UpdateGuestPartyDto) {
    return this.guests.update((req.ownerForEvent ?? req.user.id), eventId, partyId, dto);
  }

  @Delete(':partyId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('partyId') partyId: string): Promise<void> {
    await this.guests.remove((req.ownerForEvent ?? req.user.id), eventId, partyId);
  }

  @Post(':partyId/issue')
  @HttpCode(HttpStatus.OK)
  issue(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('partyId') partyId: string) {
    return this.guests.issue((req.ownerForEvent ?? req.user.id), eventId, partyId);
  }

  @Post(':partyId/revoke')
  @HttpCode(HttpStatus.OK)
  revoke(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('partyId') partyId: string) {
    return this.guests.revoke((req.ownerForEvent ?? req.user.id), eventId, partyId);
  }
}

/** Resolves a secret guest token using POST body, never a public API URL query parameter. */
@Controller('public/invitations')
export class PublicInvitationsController {
  constructor(private readonly guests: GuestsService) {}

  @Post('resolve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async resolve(@Body() dto: ResolveInvitationDto, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    return this.guests.resolve(dto.token);
  }
}
