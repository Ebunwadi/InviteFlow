import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { Prisma, EmailTemplatePurpose } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import {
  EMAIL_TEMPLATE_PURPOSES, defaultEmailTemplate, exampleTemplateContext,
  renderEventEmail, validateTemplateVariables,
} from './email-template-renderer';
import type { EmailTemplateContent } from './email-template-renderer';
import type { SaveEmailTemplateDto } from './dto/save-email-template.dto';

/** Owner-only event-scoped editor. A version check prevents lost updates. */
@Injectable()
export class EmailTemplatesService {
  constructor(private readonly db: PrismaService, private readonly events: EventsService) {}

  private content(input: EmailTemplateContent): EmailTemplateContent {
    // Explicit field whitelist: do not spread database IDs/timestamps into
    // delivery snapshots, previews, or PUT responses.
    return {
      subject: input.subject.trim(),
      preheader: input.preheader.trim(),
      headline: input.headline.trim(),
      message: input.message.trim(),
      buttonText: input.buttonText.trim(),
      footerText: input.footerText.trim(),
      layout: input.layout,
      accentColor: input.accentColor.toLowerCase(),
      backgroundColor: input.backgroundColor.toLowerCase(),
    };
  }

  private editable(input: SaveEmailTemplateDto): EmailTemplateContent {
    const content = this.content(input);
    const error = validateTemplateVariables(content);
    if (error) throw new BadRequestException(error);
    if (content.subject.includes('\n') || content.subject.includes('\r')) {
      throw new BadRequestException('The email subject must be a single line');
    }
    return content;
  }

  async list(ownerId: string, eventId: string) {
    await this.events.one(ownerId, eventId);
    const rows = await this.db.eventEmailTemplate.findMany({ where: { eventId } });
    return EMAIL_TEMPLATE_PURPOSES.map(purpose => {
      const saved = rows.find(row => row.purpose === purpose);
      return {
        purpose,
        version: saved?.version ?? 0,
        isCustom: !!saved,
        ...this.content(saved ?? defaultEmailTemplate(purpose)),
      };
    });
  }

  async save(
    ownerId: string, eventId: string, purpose: EmailTemplatePurpose,
    dto: SaveEmailTemplateDto,
  ) {
    const content = this.editable(dto);
    const event = await this.events.one(ownerId, eventId);
    if (event.status === 'ARCHIVED') {
      throw new ConflictException('Restore this event before editing email templates');
    }
    try {
      return await this.db.$transaction(async tx => {
        const currentEvent = await tx.event.findFirst({
          where: { id: eventId, ownerId, status: { in: ['DRAFT', 'PUBLISHED'] } },
          select: { id: true },
        });
        if (!currentEvent) throw new NotFoundException('Editable event not found');
        const current = await tx.eventEmailTemplate.findUnique({
          where: { eventId_purpose: { eventId, purpose } },
        });
        if ((current?.version ?? 0) !== dto.expectedVersion) {
          throw new ConflictException('This template was edited elsewhere. Reload before saving');
        }
        if (current) {
          const updated = await tx.eventEmailTemplate.updateMany({
            where: { id: current.id, version: dto.expectedVersion },
            data: { ...content, version: { increment: 1 } },
          });
          if (!updated.count) throw new ConflictException('Reload this template before saving');
        } else {
          await tx.eventEmailTemplate.create({
            data: { eventId, purpose, ...content },
          });
        }
        const latest = await tx.eventEmailTemplate.findUniqueOrThrow({
          where: { eventId_purpose: { eventId, purpose } },
        });
        return { purpose, version: latest.version, isCustom: true, ...this.content(latest) };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === 'P2002' || error.code === 'P2034')) {
        throw new ConflictException('This template changed concurrently. Reload and retry');
      }
      throw error;
    }
  }

  async preview(
    ownerId: string, eventId: string, purpose: EmailTemplatePurpose,
    dto: SaveEmailTemplateDto,
  ) {
    const event = await this.events.one(ownerId, eventId);
    const content = this.editable(dto);
    const context = exampleTemplateContext(event.title);
    // Use the real event's current first session in the preview, while the
    // guest identity and invitation credential remain fictional.
    const session = event.sessions[0];
    if (session) {
      context.event_date = new Intl.DateTimeFormat('en-GB', {
        timeZone: event.timezone, weekday: 'long',
        day: 'numeric', month: 'long', year: 'numeric',
      }).format(session.startsAt);
      context.venue_name = [session.venueName, session.venueAddress]
        .filter(Boolean).join(' · ') || 'See the invitation for the venue';
    }
    const message = renderEventEmail(content, context);
    return {
      purpose,
      subject: message.subject,
      text: message.text,
      html: message.html,
      // A preview is not an actual email delivery, even in Gmail mode.
      previewOnly: true,
    };
  }
}
