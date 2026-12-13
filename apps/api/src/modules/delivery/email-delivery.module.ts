import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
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
  imports: [AuthModule, TeamModule, EventsModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }])],
  controllers: [EmailDeliveryController, ResendWebhooksController],
  providers: [EmailDeliveryService, EmailWorkerService, EmailProvider, ResendReceiptsService],
})
export class EmailDeliveryModule {}
