import {
  CanActivate, ExecutionContext, Injectable, NotFoundException, SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RequestWithUser } from '../auth/session.guard';
import { TeamAccessService } from './team-access.service';
import type { EventAccessLevel, EventRole } from './team-access.service';

export const EVENT_ACCESS_LEVEL = 'inviteflow:event-access-level';

/** Default permissions are MANAGE; roster-only access is opt-in per route. */
export const EventPermission = (level: EventAccessLevel) =>
  SetMetadata(EVENT_ACCESS_LEVEL, level);

export interface RequestWithEventAccess extends RequestWithUser {
  ownerForEvent?: string;
  roleForEvent?: EventRole;
}

/**
 * Always installed *after* SessionGuard. The existing service layer accepts
 * an owner ID for tenant-scoped database predicates; the guard resolves that
 * owner ID without ever altering req.user (the authenticated identity).
 */
@Injectable()
export class EventAccessGuard implements CanActivate {
  constructor(
    private readonly access: TeamAccessService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<RequestWithEventAccess>();
    const eventId = req.params?.eventId;
    if (eventId === undefined) return true; // Unscoped event creation/list/overview.
    if (typeof eventId !== 'string' || !eventId) {
      throw new NotFoundException('Event not found');
    }
    const level = this.reflector.getAllAndOverride<EventAccessLevel>(
      EVENT_ACCESS_LEVEL, [ctx.getHandler(), ctx.getClass()],
    ) ?? 'MANAGE';
    const { ownerId, role } = await this.access.require(req.user.id, eventId, level);
    req.ownerForEvent = ownerId;
    req.roleForEvent = role;
    return true;
  }
}
