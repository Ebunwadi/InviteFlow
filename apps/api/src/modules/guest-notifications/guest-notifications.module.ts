import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { EmailProvider } from '../delivery/email-provider';
import { PublicGuestNotificationsController } from './guest-notifications.controller';
import { GuestNotificationsService } from './guest-notifications.service';
import { GuestNotificationsWorker } from './guest-notifications.worker';

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }])],
  controllers: [PublicGuestNotificationsController],
  providers: [GuestNotificationsService, GuestNotificationsWorker, EmailProvider],
})
export class GuestNotificationsModule {}
