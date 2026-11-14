import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '../auth/auth.module';
import { TeamModule } from '../team/team.module';
import { EventsModule } from '../events/events.module';
import { GuestsController, PublicInvitationsController } from './guests.controller';
import { GuestsService } from './guests.service';

@Module({
  // Guards' dependencies are provided by their exporting modules.
  imports: [AuthModule, TeamModule, EventsModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }])],
  controllers: [GuestsController, PublicInvitationsController],
  providers: [GuestsService],
})
export class GuestsModule {}
