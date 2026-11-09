import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { DesignsController } from './designs.controller';
import { DesignsService } from './designs.service';

@Module({
  imports: [EventsModule],
  controllers: [DesignsController],
  providers: [DesignsService],
})
export class DesignsModule {}
