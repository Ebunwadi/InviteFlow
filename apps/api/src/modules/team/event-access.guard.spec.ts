import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EventAccessGuard } from './event-access.guard';
import type { TeamAccessService } from './team-access.service';
import { EventsController } from '../events/events.controller';
import { GuestsController } from '../guests/guests.controller';
import { DesignsController } from '../design/designs.controller';
import { EmailDeliveryController } from '../delivery/email-delivery.controller';
import { EmailTemplatesController } from '../email-templates/email-templates.controller';
import { OrganiserRsvpController } from '../rsvp/rsvp.controller';

describe('event API permission guard', () => {
  it('installs the role guard on EVERY event-management controller', () => {
    for (const controller of [
      EventsController, GuestsController, DesignsController,
      EmailDeliveryController, EmailTemplatesController, OrganiserRsvpController,
    ]) {
      const installed = Reflect.getMetadata(GUARDS_METADATA, controller) as unknown[];
      expect(installed).toContain(EventAccessGuard);
    }
  });

  it('resolves the effective owner without forging the authenticated identity', async () => {
    const access = { require: jest.fn().mockResolvedValue({
      ownerId: 'actual-owner', role: 'CO_ORGANISER',
    }) };
    const guard = new EventAccessGuard(
      access as unknown as TeamAccessService, new Reflector(),
    );
    const req = { user: { id: 'signed-in-co' }, params: { eventId: 'event-1' } };
    const ctx = {
      switchToHttp: () => ({ getRequest: () => req }),
      getHandler: () => EventsController.prototype.update,
      getClass: () => EventsController,
    } as unknown as ExecutionContext;
    expect(await guard.canActivate(ctx)).toBe(true);
    expect(access.require).toHaveBeenCalledWith('signed-in-co', 'event-1', 'MANAGE');
    expect(req.user.id).toBe('signed-in-co');
    expect((req as { ownerForEvent?: string }).ownerForEvent).toBe('actual-owner');
  });

  it('passes a denied supervisor operation through as 404', async () => {
    const access = { require: jest.fn().mockRejectedValue(
      new NotFoundException('Event not found'),
    ) };
    const guard = new EventAccessGuard(
      access as unknown as TeamAccessService, new Reflector(),
    );
    const ctx = {
      switchToHttp: () => ({ getRequest: () => ({
        user: { id: 'supervisor-1' }, params: { eventId: 'event-secret' },
      }) }),
      getHandler: () => GuestsController.prototype.list,
      getClass: () => GuestsController,
    } as unknown as ExecutionContext;
    await expect(guard.canActivate(ctx)).rejects.toThrow(NotFoundException);
    expect(access.require).toHaveBeenCalledWith('supervisor-1', 'event-secret', 'MANAGE');
  });
});
