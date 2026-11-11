import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import type { RequestWithUser } from '../auth/session.guard';
import { EventsService } from './events.service';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { CreateSessionDto } from './dto/create-session.dto';
import { UpdateSessionDto } from './dto/update-session.dto';

/** Guard applies to every route; event IDs alone never grant access. */
@Controller('events')
@UseGuards(SessionGuard)
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  list(@Req() req: RequestWithUser) {
    return this.events.list(req.user.id);
  }

  @Post()
  create(@Req() req: RequestWithUser, @Body() dto: CreateEventDto) {
    return this.events.create(req.user.id, dto);
  }

  // Register this static path before :eventId, otherwise "overview" could
  // be treated as an event identifier.
  @Get('overview')
  overview(@Req() req: RequestWithUser) {
    return this.events.dashboardSummary(req.user.id);
  }

  @Get(':eventId')
  one(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.events.one(req.user.id, eventId);
  }

  @Patch(':eventId')
  update(@Req() req: RequestWithUser, @Param('eventId') eventId: string, @Body() dto: UpdateEventDto) {
    return this.events.update(req.user.id, eventId, dto);
  }

  @Get(':eventId/revisions')
  revisions(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.events.revisions(req.user.id, eventId);
  }

  @Post(':eventId/publish')
  publish(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.events.publish(req.user.id, eventId);
  }

  @Post(':eventId/archive')
  archive(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.events.archive(req.user.id, eventId);
  }

  @Post(':eventId/restore')
  restore(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.events.restore(req.user.id, eventId);
  }

  @Delete(':eventId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.events.remove(req.user.id, eventId);
  }

  @Post(':eventId/sessions')
  createSession(@Req() req: RequestWithUser, @Param('eventId') eventId: string, @Body() dto: CreateSessionDto) {
    return this.events.createSession(req.user.id, eventId, dto);
  }

  @Patch(':eventId/sessions/:sessionId')
  updateSession(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Param('sessionId') sessionId: string, @Body() dto: UpdateSessionDto) {
    return this.events.updateSession(req.user.id, eventId, sessionId, dto);
  }

  @Delete(':eventId/sessions/:sessionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeSession(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Param('sessionId') sessionId: string) {
    return this.events.removeSession(req.user.id, eventId, sessionId);
  }
}
