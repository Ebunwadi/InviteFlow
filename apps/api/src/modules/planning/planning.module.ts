import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TeamModule } from '../team/team.module';
import { EventsModule } from '../events/events.module';
import { PlanningController } from './planning.controller';
import { PlanningService } from './planning.service';

@Module({
  imports: [AuthModule, TeamModule, EventsModule],
  controllers: [PlanningController],
  providers: [PlanningService],
})
export class PlanningModule {}
