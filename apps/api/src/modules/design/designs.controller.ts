import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { EventAccessGuard } from '../team/event-access.guard';
import type { RequestWithEventAccess } from '../team/event-access.guard';
import { DesignsService } from './designs.service';
import { SaveDesignDto } from './dto/save-design.dto';

/** All editor/history endpoints are private to the authenticated organiser. */
@Controller('events/:eventId/design')
@UseGuards(SessionGuard, EventAccessGuard)
export class DesignsController {
  constructor(private readonly designs: DesignsService) {}

  @Get('templates')
  templates(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.designs.templates((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Get()
  editor(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.designs.editor((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Put()
  save(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string, @Body() dto: SaveDesignDto) {
    return this.designs.save((req.ownerForEvent ?? req.user.id), eventId, dto);
  }

  @Post('publish')
  publish(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.designs.publish((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Get('publications')
  publications(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.designs.publications((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Get('publications/:version')
  publication(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('version', ParseIntPipe) version: number) {
    return this.designs.publication((req.ownerForEvent ?? req.user.id), eventId, version);
  }
}
