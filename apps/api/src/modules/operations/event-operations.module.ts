import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TeamModule } from '../team/team.module';
import { EventOperationsController } from './event-operations.controller';
import { EventOperationsService } from './event-operations.service';

@Module({
  imports: [AuthModule, TeamModule],
  controllers: [EventOperationsController],
  providers: [EventOperationsService],
})
export class EventOperationsModule {}
