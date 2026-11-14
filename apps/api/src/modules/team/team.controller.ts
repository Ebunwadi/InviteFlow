import {
  Body, Controller, Delete, Get, Param, Post, Req, UseGuards,
} from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import type { RequestWithUser } from '../auth/session.guard';
import { TeamService } from './team.service';
import { AcceptTeamInviteDto, InviteTeamMemberDto } from './dto/team-invite.dto';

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
