import {
  Body, Controller, Delete, Get, HttpCode, HttpStatus,
  Param, Patch, Post, Req, Res, UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { SessionGuard } from '../auth/session.guard';
import { EventAccessGuard } from '../team/event-access.guard';
import type { RequestWithEventAccess } from '../team/event-access.guard';
import { PlanningService } from './planning.service';
import {
  AssignSeatDto, CreateRsvpQuestionDto, CreateSeatingTableDto,
  UpdateRsvpQuestionDto, UpdateSeatingTableDto,
} from './planning.dto';

/** All routes are MANAGE-only; supervisor accounts cannot view private answers. */
@Controller('events/:eventId/planning')
@UseGuards(SessionGuard, EventAccessGuard)
export class PlanningController {
  constructor(private readonly planning: PlanningService) {}

  private owner(req: RequestWithEventAccess): string {
    return req.ownerForEvent ?? req.user.id;
  }

  @Get('seating')
  seating(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.planning.seating(this.owner(req), eventId);
  }

  @Post('tables')
  add(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Body() dto: CreateSeatingTableDto) {
    return this.planning.createTable(this.owner(req), eventId, dto);
  }

  @Patch('tables/:tableId')
  update(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('tableId') tableId: string, @Body() dto: UpdateSeatingTableDto) {
    return this.planning.updateTable(this.owner(req), eventId, tableId, dto);
  }

  @Delete('tables/:tableId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('tableId') tableId: string) {
    await this.planning.deleteTable(this.owner(req), eventId, tableId);
  }

  @Post('assign')
  @HttpCode(HttpStatus.OK)
  assign(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Body() dto: AssignSeatDto) {
    return this.planning.assign(this.owner(req), eventId, dto);
  }

  @Get('seating/export')
  async seatingExport(@Req() req: RequestWithEventAccess,
    @Param('eventId') eventId: string, @Res({ passthrough: true }) res: Response) {
    const csv = await this.planning.seatingCsv(this.owner(req), eventId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'attachment; filename="inviteflow-seating.csv"');
    return csv;
  }

  @Get('questions')
  questions(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.planning.questions(this.owner(req), eventId);
  }

  @Post('questions')
  createQuestion(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Body() dto: CreateRsvpQuestionDto) {
    return this.planning.createQuestion(this.owner(req), eventId, dto);
  }

  @Patch('questions/:questionId')
  updateQuestion(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('questionId') questionId: string, @Body() dto: UpdateRsvpQuestionDto) {
    return this.planning.updateQuestion(this.owner(req), eventId, questionId, dto);
  }

  @Get('answers/export')
  async answersExport(@Req() req: RequestWithEventAccess,
    @Param('eventId') eventId: string, @Res({ passthrough: true }) res: Response) {
    const csv = await this.planning.answersCsv(this.owner(req), eventId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'attachment; filename="inviteflow-rsvp-answers.csv"');
    return csv;
  }
}
