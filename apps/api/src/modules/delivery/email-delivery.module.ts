import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EventsModule } from '../events/events.module';
import { EmailDeliveryController } from './email-delivery.controller';
import { EmailDeliveryService } from './email-delivery.service';
import { EmailWorkerService } from './email-worker.service';
import { EmailProvider } from './email-provider';

@Module({
  imports: [AuthModule, EventsModule],
  controllers: [EmailDeliveryController],
  providers: [EmailDeliveryService, EmailWorkerService, EmailProvider],
})
export class EmailDeliveryModule {}
