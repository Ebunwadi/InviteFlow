import {
  Body, Controller, Delete, Get, Param, ParseEnumPipe, Post, Put,
  Req, UseGuards,
} from '@nestjs/common';
import { AccountActionPurpose } from '../../generated/prisma/client';
import { SessionGuard } from '../auth/session.guard';
import type { RequestWithUser } from '../auth/session.guard';
import { SaveEmailTemplateDto } from '../email-templates/dto/save-email-template.dto';
import { AccountEmailTemplatesService } from './account-email-templates.service';

/**
 * One account's email-verification and reset-password copy only.
 * Imported from a separate module that depends on AuthModule to avoid
 * a circular dependency (AuthModule already imports AccountEmailModule).
 */
@Controller('account/email-templates')
@UseGuards(SessionGuard)
export class AccountEmailTemplatesController {
  constructor(private readonly templates: AccountEmailTemplatesService) {}

  @Get()
  list(@Req() req: RequestWithUser) {
    return this.templates.list(req.user.id);
  }

  @Put(':purpose')
  save(@Req() req: RequestWithUser,
    @Param('purpose', new ParseEnumPipe(AccountActionPurpose)) purpose: AccountActionPurpose,
    @Body() dto: SaveEmailTemplateDto) {
    return this.templates.save(req.user.id, purpose, dto);
  }

  @Post(':purpose/preview')
  preview(@Req() req: RequestWithUser,
    @Param('purpose', new ParseEnumPipe(AccountActionPurpose)) purpose: AccountActionPurpose,
    @Body() dto: SaveEmailTemplateDto) {
    return this.templates.preview(req.user.id, purpose, dto);
  }

  @Delete(':purpose')
  reset(@Req() req: RequestWithUser,
    @Param('purpose', new ParseEnumPipe(AccountActionPurpose)) purpose: AccountActionPurpose) {
    return this.templates.reset(req.user.id, purpose);
  }
}
