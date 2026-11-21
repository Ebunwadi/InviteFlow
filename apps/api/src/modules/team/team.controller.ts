import {
  Body, Controller, Delete, Get, HttpCode, HttpStatus,
  Param, Post, Req, Res, UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { SessionGuard } from '../auth/session.guard';
import { AuthService } from '../auth/auth.service';
import { sessionCookieName, sessionCookieOptions } from '../auth/auth.utils';
import type { RequestWithUser } from '../auth/session.guard';
import { TeamService } from './team.service';
import {
  AcceptTeamInviteDto, CompleteTeamSetupDto, InviteTeamMemberDto,
} from './dto/team-invite.dto';

@Controller('events/:eventId/team')
@UseGuards(SessionGuard)
export class EventTeamController {
  constructor(private readonly team: TeamService) {}

  @Get('my-role')
  role(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.team.role(req.user.id, eventId);
  }

  @Get('members')
  members(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.team.list(req.user.id, eventId);
  }

  @Post('invitations')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  invite(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Body() dto: InviteTeamMemberDto) {
    return this.team.invite(req.user.id, eventId, dto);
  }

  @Delete('members/:memberId')
  revoke(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Param('memberId') memberId: string) {
    return this.team.revoke(req.user.id, eventId, memberId);
  }

  @Get('roster')
  roster(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.team.roster(req.user.id, eventId);
  }
}

@Controller('team/invitations')
@UseGuards(SessionGuard)
export class TeamInvitationController {
  constructor(private readonly team: TeamService) {}

  @Post('accept')
  accept(@Req() req: RequestWithUser, @Body() dto: AcceptTeamInviteDto) {
    return this.team.accept(req.user.id, dto.token);
  }
}


/** Public only for token inspection and initial account setup, not event data. */
@Controller('public/team-invitations')
@UseGuards(ThrottlerGuard)
export class PublicTeamInvitationController {
  constructor(
    private readonly team: TeamService,
    private readonly auth: AuthService,
  ) {}

  @Post('inspect')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  inspect(@Body() dto: AcceptTeamInviteDto) {
    return this.team.inspect(dto.token);
  }

  @Post('complete-setup')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async completeSetup(
    @Body() dto: CompleteTeamSetupDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const completed = await this.team.completeSetup(
      dto.token, dto.displayName, dto.password,
    );
    // Normal authentication creates a secure HttpOnly session for the new
    // account; never return a password or session token to the browser.
    const session = await this.auth.login({
      email: completed.email, password: dto.password,
    });
    res.cookie(sessionCookieName(), session.token, sessionCookieOptions());
    return { accepted: true, eventId: completed.eventId,
      role: completed.role, user: session.user };
  }
}
