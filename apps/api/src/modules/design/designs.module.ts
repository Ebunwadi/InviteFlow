import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TeamModule } from '../team/team.module';
import { EventsModule } from '../events/events.module';
import { DesignsController } from './designs.controller';
import { DesignsService } from './designs.service';

@Module({
  // SessionGuard is exported by AuthModule; the controller needs its AuthService dependency.
  imports: [AuthModule, TeamModule, EventsModule],
  controllers: [DesignsController],
  providers: [DesignsService],
})
export class DesignsModule {}
