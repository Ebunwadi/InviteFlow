import {
  Body, Controller, Delete, Get, Param, ParseEnumPipe,
  Post, Put, Req, UseGuards,
} from '@nestjs/common';
import { EmailTemplatePurpose } from '../../generated/prisma/client';
import { SessionGuard } from '../auth/session.guard';
import type { RequestWithUser } from '../auth/session.guard';
import { EmailTemplatesService } from './email-templates.service';
import { SaveEmailTemplateDto } from './dto/save-email-template.dto';
import {
  CreateEmailTemplateDto, UpdateEmailTemplateDto,
} from './dto/manage-email-template.dto';

@Controller('events/:eventId/email-templates')
@UseGuards(SessionGuard)
export class EmailTemplatesController {
  constructor(private readonly templates: EmailTemplatesService) {}

  @Get()
  list(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.templates.list(req.user.id, eventId);
  }

  @Post('saved')
  create(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Body() dto: CreateEmailTemplateDto) {
    return this.templates.create(req.user.id, eventId, dto);
  }

  @Put('saved/:templateId')
  update(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Param('templateId') templateId: string, @Body() dto: UpdateEmailTemplateDto) {
    return this.templates.update(req.user.id, eventId, templateId, dto);
  }

  @Post('saved/:templateId/activate')
  activate(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Param('templateId') templateId: string) {
    return this.templates.activate(req.user.id, eventId, templateId);
  }

  @Delete('saved/:templateId')
  remove(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Param('templateId') templateId: string) {
    return this.templates.remove(req.user.id, eventId, templateId);
  }

  @Put(':purpose')
  save(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Param('purpose', new ParseEnumPipe(EmailTemplatePurpose)) purpose: EmailTemplatePurpose,
    @Body() dto: SaveEmailTemplateDto) {
    return this.templates.save(req.user.id, eventId, purpose, dto);
  }

  @Post(':purpose/preview')
  preview(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Param('purpose', new ParseEnumPipe(EmailTemplatePurpose)) purpose: EmailTemplatePurpose,
    @Body() dto: SaveEmailTemplateDto) {
    return this.templates.preview(req.user.id, eventId, purpose, dto);
  }
}
