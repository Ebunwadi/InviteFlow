import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';
import { PrismaService } from './database/prisma.service';
import { AuthController } from './modules/auth/auth.controller';
import { DesignsController } from './modules/design/designs.controller';
import { EventsController } from './modules/events/events.controller';
import { GuestsController, PublicInvitationsController } from './modules/guests/guests.controller';
import { PublicRsvpController, OrganiserRsvpController } from './modules/rsvp/rsvp.controller';
import { EmailDeliveryController } from './modules/delivery/email-delivery.controller';

/**
 * Build the real Nest application DI graph without connecting to PostgreSQL.
 * Catches missing module imports/exports, including SessionGuard / ThrottlerGuard
 * dependencies that TypeScript and ordinary builds cannot detect.
 */
describe('InviteFlow NestJS application wiring', () => {
  it('resolves all protected and public controllers', async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService).useValue({})
      .compile();
    try {
      expect(module.get(AuthController)).toBeDefined();
      expect(module.get(EventsController)).toBeDefined();
      expect(module.get(DesignsController)).toBeDefined();
      expect(module.get(GuestsController)).toBeDefined();
      expect(module.get(PublicInvitationsController)).toBeDefined();
      expect(module.get(PublicRsvpController)).toBeDefined();
      expect(module.get(OrganiserRsvpController)).toBeDefined();
      expect(module.get(EmailDeliveryController)).toBeDefined();
    } finally {
      await module.close();
    }
  });
});
