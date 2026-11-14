import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EventTeamController, TeamInvitationController } from './team.controller';
import { TeamService } from './team.service';
import { TeamAccessService } from './team-access.service';
import { EventAccessGuard } from './event-access.guard';

@Module({
  imports: [AuthModule],
  controllers: [EventTeamController, TeamInvitationController],
  providers: [TeamService, TeamAccessService, EventAccessGuard],
  exports: [TeamAccessService, EventAccessGuard],
})
export class TeamModule {}
