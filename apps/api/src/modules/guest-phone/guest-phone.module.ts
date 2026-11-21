import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '../auth/auth.module';
import { TeamModule } from '../team/team.module';
import { PublicGuestPhoneController, PhonePassHistoryController } from './guest-phone.controller';
import { GuestPhoneService } from './guest-phone.service';
import { PhoneProvider } from './phone-provider';
import { PhonePassWorker } from './phone-pass.worker';
import { TwilioWebhooksController } from './twilio-webhooks.controller';
import { TwilioPhoneWebhooksService } from './twilio-webhooks.service';

@Module({
  imports: [
    AuthModule, TeamModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }]),
  ],
  controllers: [PublicGuestPhoneController, PhonePassHistoryController, TwilioWebhooksController],
  providers: [GuestPhoneService, PhonePassWorker, PhoneProvider, TwilioPhoneWebhooksService],
})
export class GuestPhoneModule {}
