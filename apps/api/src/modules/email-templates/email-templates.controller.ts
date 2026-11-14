import {
  Body, Controller, Delete, Get, Param, ParseEnumPipe,
  Post, Put, Req, UseGuards,
} from '@nestjs/common';
import { EmailTemplatePurpose } from '../../generated/prisma/client';
import { SessionGuard } from '../auth/session.guard';
import { EventAccessGuard } from '../team/event-access.guard';
import type { RequestWithEventAccess } from '../team/event-access.guard';
import { EmailTemplatesService } from './email-templates.service';
import { SaveEmailTemplateDto } from './dto/save-email-template.dto';
import {
  CreateEmailTemplateDto, UpdateEmailTemplateDto,
} from './dto/manage-email-template.dto';

@Controller('events/:eventId/email-templates')
@UseGuards(SessionGuard, EventAccessGuard)
export class EmailTemplatesController {
  constructor(private readonly templates: EmailTemplatesService) {}

  @Get()
  list(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.templates.list((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Post('saved')
  create(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Body() dto: CreateEmailTemplateDto) {
    return this.templates.create((req.ownerForEvent ?? req.user.id), eventId, dto);
  }

  @Put('saved/:templateId')
  update(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('templateId') templateId: string, @Body() dto: UpdateEmailTemplateDto) {
    return this.templates.update((req.ownerForEvent ?? req.user.id), eventId, templateId, dto);
  }

  @Post('saved/:templateId/activate')
  activate(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('templateId') templateId: string) {
    return this.templates.activate((req.ownerForEvent ?? req.user.id), eventId, templateId);
  }

  @Delete('saved/:templateId')
  remove(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('templateId') templateId: string) {
    return this.templates.remove((req.ownerForEvent ?? req.user.id), eventId, templateId);
  }

  @Put(':purpose')
  save(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('purpose', new ParseEnumPipe(EmailTemplatePurpose)) purpose: EmailTemplatePurpose,
    @Body() dto: SaveEmailTemplateDto) {
    return this.templates.save((req.ownerForEvent ?? req.user.id), eventId, purpose, dto);
  }

  @Post(':purpose/preview')
  preview(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('purpose', new ParseEnumPipe(EmailTemplatePurpose)) purpose: EmailTemplatePurpose,
    @Body() dto: SaveEmailTemplateDto) {
    return this.templates.preview((req.ownerForEvent ?? req.user.id), eventId, purpose, dto);
  }
}
