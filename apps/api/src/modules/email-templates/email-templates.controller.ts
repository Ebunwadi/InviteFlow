import {
  Body, Controller, Get, Param, ParseEnumPipe, Post, Put, Req, UseGuards,
} from '@nestjs/common';
import { EmailTemplatePurpose } from '../../generated/prisma/client';
import { SessionGuard } from '../auth/session.guard';
import type { RequestWithUser } from '../auth/session.guard';
import { EmailTemplatesService } from './email-templates.service';
import { SaveEmailTemplateDto } from './dto/save-email-template.dto';

@Controller('events/:eventId/email-templates')
@UseGuards(SessionGuard)
export class EmailTemplatesController {
  constructor(private readonly templates: EmailTemplatesService) {}

  @Get()
  list(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.templates.list(req.user.id, eventId);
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
