import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma, AccountActionPurpose } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { EmailTemplateContent } from '../email-templates/email-template-renderer';
import { snapshotEmailTemplate, validateTemplateVariables } from '../email-templates/email-template-renderer';
import type { SaveEmailTemplateDto } from '../email-templates/dto/save-email-template.dto';
import { defaultAccountTemplate, renderAccountTemplate } from './account-email.template';

/** Account-owned templates: never editable by another organiser. */
@Injectable()
export class AccountEmailTemplatesService {
  constructor(private readonly db: PrismaService) {}

  private editable(dto: SaveEmailTemplateDto): EmailTemplateContent {
    const content = {
      subject: dto.subject.trim(), preheader: dto.preheader.trim(),
      headline: dto.headline.trim(), message: dto.message.trim(),
      buttonText: dto.buttonText.trim(), footerText: dto.footerText.trim(),
      layout: dto.layout,
      accentColor: dto.accentColor.toLowerCase(),
      backgroundColor: dto.backgroundColor.toLowerCase(),
    };
    const error = validateTemplateVariables(content);
    if (error) throw new BadRequestException(error);
    if (content.subject.includes('\r') || content.subject.includes('\n')) {
      throw new BadRequestException('Email subject must be one line');
    }
    return content;
  }

  async list(userId: string) {
    const rows = await this.db.accountEmailTemplate.findMany({ where: { userId } });
    return (['VERIFY_EMAIL', 'RESET_PASSWORD'] as const).map(purpose => {
      const saved = rows.find(row => row.purpose === purpose);
      return {
        purpose, version: saved?.version ?? 0,
        isCustom: !!saved, ...(saved ?? defaultAccountTemplate(purpose)),
      };
    }).map(({purpose, version, isCustom, subject, preheader, headline, message,
      buttonText, footerText, layout, accentColor, backgroundColor}) => ({
      purpose, version, isCustom, subject, preheader, headline,
      message, buttonText, footerText, layout, accentColor, backgroundColor,
    }));
  }

  async save(userId: string, purpose: AccountActionPurpose, dto: SaveEmailTemplateDto) {
    const content = this.editable(dto);
    try {
      return await this.db.$transaction(async tx => {
        const saved = await tx.accountEmailTemplate.findUnique({
          where: { userId_purpose: { userId, purpose } },
        });
        if ((saved?.version ?? 0) !== dto.expectedVersion) {
          throw new ConflictException('Template changed elsewhere. Reload and try again');
        }
        const record = saved
          ? await tx.accountEmailTemplate.update({
              where: { id: saved.id, version: dto.expectedVersion },
              data: { ...content, version: { increment: 1 } },
            })
          : await tx.accountEmailTemplate.create({
              data: { userId, purpose, ...content },
            });
        return { ...snapshotEmailTemplate(purpose, record.version, record), isCustom: true };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === 'P2002' || error.code === 'P2034')) {
        throw new ConflictException('Template was edited concurrently. Reload before saving');
      }
      throw error;
    }
  }

  async reset(userId: string, purpose: AccountActionPurpose) {
    await this.db.accountEmailTemplate.deleteMany({ where: { userId, purpose } });
    return { reset: true };
  }

  async preview(userId: string, purpose: AccountActionPurpose, dto: SaveEmailTemplateDto) {
    const content = this.editable(dto);
    const owner = await this.db.user.findUniqueOrThrow({
      where: { id: userId }, select: { displayName: true },
    });
    const message = renderAccountTemplate(
      purpose, content, owner.displayName,
      'https://example.invalid/' +
        (purpose === 'VERIFY_EMAIL' ? 'verify-email' : 'reset-password') +
        '#token=preview-only',
    );
    return { purpose, ...message, previewOnly: true };
  }
}
