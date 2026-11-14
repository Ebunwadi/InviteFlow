import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { EventAccessGuard } from '../team/event-access.guard';
import type { RequestWithEventAccess } from '../team/event-access.guard';
import { EventsService } from './events.service';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { CreateSessionDto } from './dto/create-session.dto';
import { UpdateSessionDto } from './dto/update-session.dto';

/** Guard applies to every route; event IDs alone never grant access. */
@Controller('events')
@UseGuards(SessionGuard, EventAccessGuard)
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  list(@Req() req: RequestWithEventAccess) {
    return this.events.list(req.user.id);
  }

  @Post()
  create(@Req() req: RequestWithEventAccess, @Body() dto: CreateEventDto) {
    return this.events.create(req.user.id, dto);
  }

  // Register this static path before :eventId, otherwise "overview" could
  // be treated as an event identifier.
  @Get('overview')
  overview(@Req() req: RequestWithEventAccess) {
    return this.events.dashboardSummary(req.user.id);
  }

  @Get(':eventId')
  one(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.events.one((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Patch(':eventId')
  update(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string, @Body() dto: UpdateEventDto) {
    return this.events.update((req.ownerForEvent ?? req.user.id), eventId, dto);
  }

  @Get(':eventId/revisions')
  revisions(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.events.revisions((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Post(':eventId/publish')
  publish(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.events.publish((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Post(':eventId/archive')
  archive(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.events.archive((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Post(':eventId/restore')
  restore(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.events.restore((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Delete(':eventId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.events.remove((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Post(':eventId/sessions')
  createSession(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string, @Body() dto: CreateSessionDto) {
    return this.events.createSession((req.ownerForEvent ?? req.user.id), eventId, dto);
  }

  @Patch(':eventId/sessions/:sessionId')
  updateSession(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('sessionId') sessionId: string, @Body() dto: UpdateSessionDto) {
    return this.events.updateSession((req.ownerForEvent ?? req.user.id), eventId, sessionId, dto);
  }

  @Delete(':eventId/sessions/:sessionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeSession(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('sessionId') sessionId: string) {
    return this.events.removeSession((req.ownerForEvent ?? req.user.id), eventId, sessionId);
  }
}
