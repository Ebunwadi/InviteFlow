import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import type { RequestWithUser } from '../auth/session.guard';
import { DesignsService } from './designs.service';
import { SaveDesignDto } from './dto/save-design.dto';

/** All editor/history endpoints are private to the authenticated organiser. */
@Controller('events/:eventId/design')
@UseGuards(SessionGuard)
export class DesignsController {
  constructor(private readonly designs: DesignsService) {}

  @Get('templates')
  templates(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.designs.templates(req.user.id, eventId);
  }

  @Get()
  editor(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.designs.editor(req.user.id, eventId);
  }

  @Put()
  save(@Req() req: RequestWithUser, @Param('eventId') eventId: string, @Body() dto: SaveDesignDto) {
    return this.designs.save(req.user.id, eventId, dto);
  }

  @Post('publish')
  publish(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.designs.publish(req.user.id, eventId);
  }

  @Get('publications')
  publications(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.designs.publications(req.user.id, eventId);
  }

  @Get('publications/:version')
  publication(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Param('version', ParseIntPipe) version: number) {
    return this.designs.publication(req.user.id, eventId, version);
  }
}
