import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TeamModule } from '../team/team.module';
import { EventsController } from './events.controller';
import { EventsService } from './events.service';

@Module({
  imports: [AuthModule, TeamModule],
  controllers: [EventsController],
  providers: [EventsService],
  exports: [EventsService, TeamModule],
})
export class EventsModule {}
