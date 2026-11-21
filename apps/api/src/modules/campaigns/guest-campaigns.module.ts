import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TeamModule } from '../team/team.module';
import { EmailProvider } from '../delivery/email-provider';
import { GuestCampaignsController } from './guest-campaigns.controller';
import { GuestCampaignsService } from './guest-campaigns.service';
import { GuestCampaignsWorker } from './guest-campaigns.worker';

@Module({
  imports: [AuthModule, TeamModule],
  controllers: [GuestCampaignsController],
  providers: [GuestCampaignsService, GuestCampaignsWorker, EmailProvider],
})
export class GuestCampaignsModule {}
