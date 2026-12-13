import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import type { FreeformBlockDto, SaveDesignDto } from './dto/save-design.dto';

/** Built-in template catalogue, not user-supplied markup or executable CSS. */
export const INVITATION_TEMPLATES = [
  { key: 'botanical', name: 'Botanical Romance', description: 'Soft garden-inspired elegance' },
  { key: 'modern', name: 'Modern Minimal', description: 'Clean typography and generous space' },
  { key: 'evening', name: 'Evening Soirée', description: 'A refined after-dark invitation' },
] as const;

@Injectable()
export class DesignsService {
  constructor(private readonly db: PrismaService, private readonly events: EventsService) {}

  async templates(ownerId: string, eventId: string) {
    await this.events.one(ownerId, eventId);
    return INVITATION_TEMPLATES;
  }

  /** Every route checks ownership first, including historical versions. */
  async editor(ownerId: string, eventId: string) {
    const event = await this.events.one(ownerId, eventId);
    const [design, latest] = await Promise.all([
      this.db.invitationDesign.findUnique({ where: { eventId } }),
      this.db.designPublication.findFirst({ where: { eventId }, orderBy: { version: 'desc' } }),
    ]);
    // Return only editable fields. The database model also contains id, eventId
    // and timestamps, which the strict SaveDesignDto correctly rejects on PUT.
    const editableDesign = design
      ? {
          templateKey: design.templateKey, headline: design.headline,
          message: design.message, accentColor: design.accentColor,
          layout: design.layout ?? [],
        }
      : {
          templateKey: 'botanical',
          headline: event.title,
          message: event.description || 'We would be delighted to celebrate with you.',
          accentColor: '#315c4a',
          layout: [],
        };
    return {
      design: editableDesign,
      isSaved: !!design,
      latestPublication: latest,
      needsRepublish: !!latest && (
        latest.eventContentRevision !== event.contentRevision ||
        (!!design && design.updatedAt > latest.publishedAt)
      ),
    };
  }

  async save(ownerId: string, eventId: string, dto: SaveDesignDto) {
    const event = await this.events.one(ownerId, eventId);
    if (event.status === 'ARCHIVED') throw new ConflictException('Archived events cannot be redesigned');
    const headline = dto.headline.trim();
    const message = dto.message.trim();
    if (headline.length < 3 || message.length < 5) throw new BadRequestException('Complete the invitation headline and message');
    const layout = dto.layout ?? [];
    if (new Set(layout.map(b => b.id)).size !== layout.length) {
      throw new BadRequestException('Each design block needs a unique ID');
    }
    // Prevent unbounded binary blobs or executable content in published pages.
    if (Buffer.byteLength(JSON.stringify(layout), 'utf8') > 3_000_000 ||
        layout.filter(b => b.type === 'IMAGE').length > 6) {
      throw new BadRequestException('Maximum six images and 3 MB of saved layout data');
    }
    for (const block of layout) {
      if (block.x + block.w > 100 || block.y + block.h > 100) {
        throw new BadRequestException('Design blocks must fit inside the canvas');
      }
      if (block.type === 'IMAGE') {
        this.assertSafeImage(block);
      } else if (block.content.length > 1200) {
        throw new BadRequestException('Text cannot exceed 1200 characters');
      }
    }
    // React escapes plain text; no HTML, external URLs or arbitrary CSS.
    return this.db.invitationDesign.upsert({
      where: { eventId },
      update: { templateKey: dto.templateKey, headline, message,
        accentColor: dto.accentColor.toLowerCase(), layout: layout as unknown as Prisma.InputJsonValue },
      create: { eventId, templateKey: dto.templateKey, headline, message,
        accentColor: dto.accentColor.toLowerCase(), layout: layout as unknown as Prisma.InputJsonValue },
    });
  }

  private assertSafeImage(block: FreeformBlockDto) {
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(block.content);
    if (!match || block.content.length > 500_000) {
      throw new BadRequestException('Images must be compressed PNG, JPEG or WebP files');
    }
    const bytes = Buffer.from(match[2], 'base64');
    if (!bytes.length || bytes.length > 350_000) {
      throw new BadRequestException('Maximum 350 KB per saved design image');
    }
    const mime = match[1];
    const valid = mime === 'png'
      ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : mime === 'jpeg'
        ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        : bytes.subarray(0, 4).toString() === 'RIFF' &&
          bytes.subarray(8, 12).toString() === 'WEBP';
    if (!valid) throw new BadRequestException('Invalid image content');
  }

  /** Produce a full, immutable content + design snapshot in one transaction. */
  async publish(ownerId: string, eventId: string) {
    return this.db.$transaction(async (tx) => {
      const event = await tx.event.findFirst({
        where: { id: eventId, ownerId },
        include: { sessions: { orderBy: { startsAt: 'asc' } }, design: true },
      });
      if (!event) throw new NotFoundException('Event not found');
      if (event.status !== 'PUBLISHED') {
        throw new ConflictException('Publish the event before publishing its invitation');
      }
      if (!event.design) throw new BadRequestException('Save an invitation design before publishing');
      if (!event.sessions.length) throw new BadRequestException('An invitation needs at least one session');
      // Optimistic revision check detects concurrent event modifications.
      const updated = await tx.event.updateMany({
        where: { id: eventId, ownerId, status: 'PUBLISHED', contentRevision: event.contentRevision },
        data: { designVersion: { increment: 1 } },
      });
      if (!updated.count) throw new ConflictException('Event details changed. Review and publish again');
      const latest = await tx.event.findUniqueOrThrow({ where: { id: eventId } });
      const snapshot = {
        event: {
          id: event.id, title: event.title, type: event.type, customType: event.customType,
          description: event.description, timezone: event.timezone,
          rsvpDeadline: event.rsvpDeadline?.toISOString() ?? null,
          capacity: event.capacity, contentRevision: event.contentRevision,
        },
        sessions: event.sessions.map(s => ({
          id: s.id, title: s.title, startsAt: s.startsAt.toISOString(),
          endsAt: s.endsAt?.toISOString() ?? null,
          venueName: s.venueName, venueAddress: s.venueAddress, capacity: s.capacity,
        })),
        design: {
          templateKey: event.design.templateKey, headline: event.design.headline,
          message: event.design.message, accentColor: event.design.accentColor,
          layout: event.design.layout ?? [],
        },
      };
      return tx.designPublication.create({
        data: {
          eventId, version: latest.designVersion, publishedById: ownerId,
          eventContentRevision: event.contentRevision,
          snapshot: snapshot as Prisma.InputJsonValue,
        },
      });
    });
  }

  async publications(ownerId: string, eventId: string) {
    await this.events.one(ownerId, eventId);
    return this.db.designPublication.findMany({
      where: { eventId }, orderBy: { version: 'desc' },
    });
  }

  async publication(ownerId: string, eventId: string, version: number) {
    await this.events.one(ownerId, eventId);
    const record = await this.db.designPublication.findUnique({
      where: { eventId_version: { eventId, version } },
    });
    if (!record) throw new NotFoundException('Invitation publication not found');
    return record;
  }
}
