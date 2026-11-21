import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '../auth/auth.module';
import { TeamModule } from '../team/team.module';
import { EventsModule } from '../events/events.module';
import { PublicRsvpController, OrganiserRsvpController } from './rsvp.controller';
import { RsvpService } from './rsvp.service';
import { RsvpReportsService } from './rsvp-reports.service';

@Module({
  // Module imports intentionally supply SessionGuard / ThrottlerGuard dependencies.
  imports: [AuthModule, TeamModule, EventsModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }])],
  controllers: [PublicRsvpController, OrganiserRsvpController],
  providers: [RsvpService, RsvpReportsService],
})
export class RsvpModule {}
