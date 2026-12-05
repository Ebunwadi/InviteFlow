import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '../auth/auth.module';
import { TeamModule } from '../team/team.module';
import { PublicCheckInController, CheckInController } from './check-in.controller';
import { CheckInService } from './check-in.service';
import { OfflineGateService } from './offline-gate.service';
import { EmailProvider } from '../delivery/email-provider';
import { CheckInDeliveryWorker } from './check-in-delivery.worker';
import { CheckInDeliveryService } from './check-in-delivery.service';

@Module({
  imports: [
    AuthModule, TeamModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }]),
  ],
  controllers: [PublicCheckInController, CheckInController],
  providers: [
    CheckInService, OfflineGateService, CheckInDeliveryWorker, CheckInDeliveryService, EmailProvider,
  ],
})
export class CheckInModule {}
