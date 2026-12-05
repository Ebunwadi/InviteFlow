import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TeamModule } from '../team/team.module';
import { EventsModule } from '../events/events.module';
import { EmailDeliveryController } from './email-delivery.controller';
import { EmailDeliveryService } from './email-delivery.service';
import { EmailWorkerService } from './email-worker.service';
import { EmailProvider } from './email-provider';
import { ResendWebhooksController } from './resend-webhooks.controller';
import { ResendReceiptsService } from './resend-receipts.service';

@Module({
  imports: [AuthModule, TeamModule, EventsModule],
  controllers: [EmailDeliveryController, ResendWebhooksController],
  providers: [EmailDeliveryService, EmailWorkerService, EmailProvider, ResendReceiptsService],
})
export class EmailDeliveryModule {}
