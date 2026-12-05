import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './modules/auth/auth.module';
import { EventsModule } from './modules/events/events.module';
import { DesignsModule } from './modules/design/designs.module';
import { GuestsModule } from './modules/guests/guests.module';
import { RsvpModule } from './modules/rsvp/rsvp.module';
import { EmailDeliveryModule } from './modules/delivery/email-delivery.module';
import { EmailTemplatesModule } from './modules/email-templates/email-templates.module';
import { GuestNotificationsModule } from './modules/guest-notifications/guest-notifications.module';
import { TeamModule } from './modules/team/team.module';
import { CheckInModule } from './modules/check-in/check-in.module';
import { GuestCampaignsModule } from './modules/campaigns/guest-campaigns.module';
import { GuestPhoneModule } from './modules/guest-phone/guest-phone.module';
import { PlanningModule } from './modules/planning/planning.module';
import { EventOperationsModule } from './modules/operations/event-operations.module';
import { AccountEmailTemplatesModule } from './modules/account-email/account-email-templates.module';
import { HealthController } from './modules/health/health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }]),
    DatabaseModule,
    AuthModule,
    EventsModule,
    DesignsModule,
    GuestsModule,
    RsvpModule,
    EmailDeliveryModule,
    EmailTemplatesModule,
    GuestNotificationsModule,
    TeamModule,
    CheckInModule,
    GuestCampaignsModule,
    GuestPhoneModule,
    PlanningModule,
    EventOperationsModule,
    AccountEmailTemplatesModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
