import {
  Controller, Get, Param, Req, Res, UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { SessionGuard } from '../auth/session.guard';
import { EventAccessGuard, EventPermission } from '../team/event-access.guard';
import type { RequestWithEventAccess } from '../team/event-access.guard';
import { EventOperationsService } from './event-operations.service';

/** A private operational console: supervisors must never see delivery metadata. */
@Controller('events/:eventId/operations')
@UseGuards(SessionGuard, EventAccessGuard)
@EventPermission('MANAGE')
export class EventOperationsController {
  constructor(private readonly operations: EventOperationsService) {}

  @Get('summary')
  summary(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.operations.summary(req.user.id, eventId);
  }

  @Get('export')
  async export(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Res({ passthrough: true }) res: Response) {
    const csv = await this.operations.exportCsv(req.user.id, eventId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition',
      'attachment; filename="inviteflow-event-operations.csv"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return csv;
  }
}
