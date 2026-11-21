import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ThrottlerModule } from '@nestjs/throttler';
import { EmailProvider } from '../delivery/email-provider';
import {
  EventTeamController, TeamInvitationController, PublicTeamInvitationController,
} from './team.controller';
import { TeamInvitationWorker } from './team-invitation.worker';
import { TeamService } from './team.service';
import { TeamAccessService } from './team-access.service';
import { EventAccessGuard } from './event-access.guard';

@Module({
  imports: [AuthModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }])],
  controllers: [
    EventTeamController, TeamInvitationController, PublicTeamInvitationController,
  ],
  providers: [
    TeamService, TeamAccessService, EventAccessGuard,
    TeamInvitationWorker, EmailProvider,
  ],
  exports: [TeamAccessService, EventAccessGuard],
})
export class TeamModule {}
