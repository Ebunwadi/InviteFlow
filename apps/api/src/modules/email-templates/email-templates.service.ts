import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import {
  Prisma, EmailTemplatePurpose, type EventEmailTemplate,
} from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import {
  BUILT_IN_EMAIL_TEMPLATE_PURPOSES, defaultEmailTemplate, exampleTemplateContext,
  renderEventEmail, validateTemplateVariables,
} from './email-template-renderer';
import type { EmailTemplateContent } from './email-template-renderer';
import type { SaveEmailTemplateDto } from './dto/save-email-template.dto';
import type {
  CreateEmailTemplateDto, UpdateEmailTemplateDto,
} from './dto/manage-email-template.dto';
import { renderGuestWorkflowEmail } from '../guest-notifications/guest-email-template';
import { renderCheckInPassEmail } from '../check-in/check-in-delivery.message';

const MAX_TEMPLATES_PER_EVENT = 30;
const DEFAULT_NAMES: Record<Exclude<EmailTemplatePurpose, 'CUSTOM'>, string> = {
  INVITATION: 'Built-in invitation',
  REMINDER: 'Built-in reminder',
  EVENT_UPDATE: 'Built-in event update',
  GUEST_CONFIRMATION: 'Built-in guest confirmation',
  GUEST_WELCOME: 'Built-in guest welcome',
  TEAM_INVITATION: 'Built-in team invitation',
  CHECK_IN_PASS: 'Built-in check-in pass',
};

/**
 * Owner-only template library. Each event can keep multiple named designs
 * per purpose, but exactly one saved design is active for new email requests.
 * Pending jobs already contain a frozen copy and are never modified here.
 */
@Injectable()
export class EmailTemplatesService {
  constructor(private readonly db: PrismaService, private readonly events: EventsService) {}

  private content(input: EmailTemplateContent): EmailTemplateContent {
    // Explicit allowlist: IDs, recipients and invitation tokens must never
    // accidentally enter template JSON, previews or outgoing messages.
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

  private name(value: string): string {
    const name = value.trim();
    if (name.length < 2 || name.length > 120) {
      throw new BadRequestException('Template name must be 2–120 characters');
    }
    return name;
  }

  private row(row: EventEmailTemplate) {
    return {
      id: row.id, purpose: row.purpose, name: row.name,
      isCustom: true, isActive: row.isActive, version: row.version,
      ...this.content(row),
    };
  }

  private async writable(ownerId: string, eventId: string) {
    const event = await this.events.one(ownerId, eventId);
    if (event.status === 'ARCHIVED') {
      throw new ConflictException('Restore this event before editing email templates');
    }
  }

  private async transaction<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.db.$transaction(run, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === 'P2002' || error.code === 'P2034')) {
        throw new ConflictException(
          'A template was changed concurrently or this name is already in use. Reload and retry',
        );
      }
      throw error;
    }
  }

  async list(ownerId: string, eventId: string) {
    await this.events.one(ownerId, eventId);
    const rows = await this.db.eventEmailTemplate.findMany({
      where: { eventId }, orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }],
    });
    // Map, then flatten: default (virtual) and persisted rows have different
    // ID types, so flatMap's single inferred element type would be too narrow.
    // Always display exactly three built-in workflow cards. Additional saved
    // designs and truly independent CUSTOM templates are returned alongside
    // them, rather than appearing as sub-items nested under a category.
    const primary = BUILT_IN_EMAIL_TEMPLATE_PURPOSES.map(purpose => {
      const active = rows.find(row => row.purpose === purpose && row.isActive);
      return active ? this.row(active) : {
        id: null, purpose, name: DEFAULT_NAMES[purpose],
        isCustom: false, isActive: true, version: 0,
        ...this.content(defaultEmailTemplate(purpose)),
      };
    });
    const additional = rows.filter(row =>
      row.purpose === 'CUSTOM' || !row.isActive).map(row => this.row(row));
    return [...primary, ...additional];
  }

  /** Backwards-compatible save for the active template / built-in default. */
  async save(
    ownerId: string, eventId: string, purpose: EmailTemplatePurpose,
    dto: SaveEmailTemplateDto,
  ) {
    if (purpose === 'CUSTOM') {
      throw new BadRequestException('Create custom templates with New template');
    }
    await this.writable(ownerId, eventId);
    const content = this.editable(dto);
    return this.transaction(async tx => {
      const current = await tx.eventEmailTemplate.findFirst({
        where: { eventId, purpose, isActive: true },
      });
      if ((current?.version ?? 0) !== dto.expectedVersion) {
        throw new ConflictException('This template was edited elsewhere. Reload before saving');
      }
      let result: EventEmailTemplate;
      if (current) {
        result = await tx.eventEmailTemplate.update({
          where: { id: current.id, version: dto.expectedVersion },
          data: { ...content, version: { increment: 1 } },
        });
      } else {
        result = await tx.eventEmailTemplate.create({
          data: { eventId, purpose, name: 'My template', isActive: true, ...content },
        });
      }
      return this.row(result);
    });
  }

  /** Create another named design; it starts inactive unless it is the first. */
  async create(ownerId: string, eventId: string, dto: CreateEmailTemplateDto) {
    await this.writable(ownerId, eventId);
    if (dto.expectedVersion !== 0) {
      throw new BadRequestException('New templates start at version 0');
    }
    const name = this.name(dto.name);
    const content = this.editable(dto);
    return this.transaction(async tx => {
      const count = await tx.eventEmailTemplate.count({ where: { eventId } });
      if (count >= MAX_TEMPLATES_PER_EVENT) {
        throw new ConflictException('This event has reached its template limit');
      }
      const active = await tx.eventEmailTemplate.findFirst({
        where: { eventId, purpose: dto.purpose, isActive: true },
        select: { id: true },
      });
      const result = await tx.eventEmailTemplate.create({
        data: {
          eventId, purpose: dto.purpose, name,
          // Custom designs are independent standalone templates, not
          // automatic invitation/reminder/update workflow replacements.
          isActive: dto.purpose !== 'CUSTOM' && !active, ...content,
        },
      });
      return this.row(result);
    });
  }

  /** Only update the selected saved template, not another active design. */
  async update(
    ownerId: string, eventId: string, templateId: string,
    dto: UpdateEmailTemplateDto,
  ) {
    await this.writable(ownerId, eventId);
    const content = this.editable(dto);
    const name = this.name(dto.name);
    return this.transaction(async tx => {
      const current = await tx.eventEmailTemplate.findFirst({
        where: { id: templateId, eventId },
      });
      if (!current) throw new NotFoundException('Saved email template not found');
      if (current.version !== dto.expectedVersion) {
        throw new ConflictException('This template changed. Reload before saving');
      }
      const result = await tx.eventEmailTemplate.update({
        where: { id: current.id, version: dto.expectedVersion },
        data: { ...content, name, version: { increment: 1 } },
      });
      return this.row(result);
    });
  }

  /** Select the design used for newly queued emails of this purpose. */
  async activate(ownerId: string, eventId: string, templateId: string) {
    await this.writable(ownerId, eventId);
    return this.transaction(async tx => {
      const target = await tx.eventEmailTemplate.findFirst({
        where: { id: templateId, eventId },
      });
      if (!target) throw new NotFoundException('Saved email template not found');
      if (target.purpose === 'CUSTOM') {
        throw new ConflictException(
          'Standalone custom templates are not connected to a sending workflow yet',
        );
      }
      if (target.isActive) return this.row(target);
      // Order matters: the partial unique index permits only one active
      // design per event/purpose, even under concurrent requests.
      await tx.eventEmailTemplate.updateMany({
        where: { eventId, purpose: target.purpose, isActive: true },
        data: { isActive: false },
      });
      const selected = await tx.eventEmailTemplate.update({
        where: { id: templateId }, data: { isActive: true },
      });
      return this.row(selected);
    });
  }

  /**
   * Remove a saved design. If it was active, promote the newest alternative
   * or automatically fall back to the virtual built-in template.
   * Queued email snapshots are deliberately unaffected.
   */
  async remove(ownerId: string, eventId: string, templateId: string) {
    await this.writable(ownerId, eventId);
    return this.transaction(async tx => {
      const existing = await tx.eventEmailTemplate.findFirst({
        where: { id: templateId, eventId },
      });
      if (!existing) throw new NotFoundException('Saved email template not found');
      await tx.eventEmailTemplate.delete({ where: { id: templateId } });
      let fallbackId: string | null = null;
      if (existing.isActive) {
        const fallback = await tx.eventEmailTemplate.findFirst({
          where: { eventId, purpose: existing.purpose },
          orderBy: { updatedAt: 'desc' },
        });
        if (fallback) {
          await tx.eventEmailTemplate.update({
            where: { id: fallback.id }, data: { isActive: true },
          });
          fallbackId = fallback.id;
        }
      }
      return { deleted: true, activeId: fallbackId };
    });
  }

  async preview(
    ownerId: string, eventId: string, purpose: EmailTemplatePurpose,
    dto: SaveEmailTemplateDto,
  ) {
    const event = await this.events.one(ownerId, eventId);
    const content = this.editable(dto);
    const context = exampleTemplateContext(event.title);
    const session = event.sessions[0];
    if (session) {
      context.event_date = new Intl.DateTimeFormat('en-GB', {
        timeZone: event.timezone, weekday: 'long',
        day: 'numeric', month: 'long', year: 'numeric',
      }).format(session.startsAt);
      context.venue_name = [session.venueName, session.venueAddress]
        .filter(Boolean).join(' · ') || 'See the invitation for the venue';
    }
    // Preview the same trusted QR + backup sections included in sent mail,
    // using fake credentials and a visual placeholder for the CID image.
    if (purpose === 'CHECK_IN_PASS') {
      const sample = renderCheckInPassEmail(content, {
        guestName: context.guest_name,
        eventName: context.event_name,
        date: context.event_date, venue: context.venue_name,
        invitationUrl: context.invitation_link,
        code: 'G23456789ABCD',
        acceptedNames: ['Ada Okafor', 'Family Guest'],
      });
      return {
        purpose, subject: sample.subject, text: sample.text,
        html: sample.html.replace(
          /<img src="cid:inviteflow-entry-pass"[^>]+\/>/,
          '<div style="width:222px;height:222px;border:1px solid #bbb;' +
          'margin:12px auto;display:flex;align-items:center;' +
          'justify-content:center;font:14px Arial;color:#315c4a">' +
          'QR image appears in the actual email</div>',
        ),
        previewOnly: true,
      };
    }
    // Preview the *same* mandatory confirmation, RSVP and unsubscribe
    // sections that the queued guest workflow email will contain.
    const message = purpose === 'GUEST_CONFIRMATION' || purpose === 'GUEST_WELCOME'
      ? renderGuestWorkflowEmail(
          purpose === 'GUEST_CONFIRMATION' ? 'CONFIRM' : 'WELCOME',
          content, context,
          {
            confirm: 'https://example.invalid/notifications/confirm#token=preview-only',
            rsvp: 'https://example.invalid/invite/preview-only',
            unsubscribe: 'https://example.invalid/notifications/unsubscribe#token=preview-only',
          },
        )
      : renderEventEmail(content, purpose === 'TEAM_INVITATION'
          ? { ...context, expires_in: '7 days',
              invitation_link: 'https://example.invalid/team/accept#token=preview-only',
              action_link: 'https://example.invalid/team/accept#token=preview-only' }
          : context);
    return {
      purpose, subject: message.subject, text: message.text,
      html: message.html, previewOnly: true,
    };
  }
}
