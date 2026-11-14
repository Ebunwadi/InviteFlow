import { randomUUID } from 'node:crypto';
import {
  BadRequestException, ConflictException, NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { DesignsService } from '../design/designs.service';
import { GuestsService } from '../guests/guests.service';
import { EmailDeliveryService } from '../delivery/email-delivery.service';
import { EmailWorkerService } from '../delivery/email-worker.service';
import { EmailProvider } from '../delivery/email-provider';
import { EmailTemplatesService } from './email-templates.service';
import { defaultEmailTemplate } from './email-template-renderer';

describe('Sprint 10 event email templates (PostgreSQL)', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const designs = new DesignsService(db, events);
  const guests = new GuestsService(db, events);
  const service = new EmailTemplatesService(db, events);
  const delivery = new EmailDeliveryService(db, events);
  const provider = new EmailProvider();
  const worker = new EmailWorkerService(db, provider);
  const owners: string[] = [];
  const original = {
    secret: process.env.INVITATION_LINK_SECRET,
    mode: process.env.EMAIL_DELIVERY_MODE, url: process.env.PUBLIC_WEB_URL,
  };

  beforeAll(async () => {
    process.env.INVITATION_LINK_SECRET = 'sprint-ten-template-signing-secret-test-only-123456789';
    process.env.EMAIL_DELIVERY_MODE = 'preview';
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
    await db.$connect();
  });
  afterAll(async () => {
    if (owners.length) await db.user.deleteMany({ where: { id: { in: owners } } });
    await db.$disconnect();
    for (const [key, value] of [
      ['INVITATION_LINK_SECRET', original.secret],
      ['EMAIL_DELIVERY_MODE', original.mode],
      ['PUBLIC_WEB_URL', original.url],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  afterEach(() => jest.restoreAllMocks());

  it('isolates templates by event owner, versions edits, and freezes pending invitation copy', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({ data: {
      email: 's10-owner-' + tag + '@example.test',
      displayName: 'Template Owner', passwordHash: 'fixture',
    } });
    const outsider = await db.user.create({ data: {
      email: 's10-outsider-' + tag + '@example.test',
      displayName: 'Other Owner', passwordHash: 'fixture',
    } });
    owners.push(owner.id, outsider.id);
    const event = await events.create(owner.id, {
      title: 'April Wedding', type: 'WEDDING', timezone: 'Europe/London',
    });
    await events.createSession(owner.id, event.id, {
      title: 'Private meal', startsAt: '2027-04-09T11:00:00Z',
      venueName: 'Not For This Guest',
    });
    const session = await events.createSession(owner.id, event.id, {
      title: 'Ceremony', startsAt: '2027-04-10T11:00:00Z',
      venueName: 'Garden Hall',
    });
    const templates = await service.list(owner.id, event.id);
    expect(templates).toHaveLength(5);
    expect(templates.every(t => !t.isCustom && t.version === 0)).toBe(true);
    await expect(service.list(outsider.id, event.id)).rejects.toThrow(NotFoundException);
    await expect(service.save(outsider.id, event.id, 'INVITATION', {
      ...defaultEmailTemplate('INVITATION'), expectedVersion: 0,
    })).rejects.toThrow(NotFoundException);
    const first = await service.save(owner.id, event.id, 'INVITATION', {
      ...defaultEmailTemplate('INVITATION'),
      expectedVersion: 0, subject: 'A special invitation — {{event_name}}',
      message: 'Hello {{guest_name}}!\n\nPlease celebrate with us on {{event_date}} at {{venue_name}}.',
    });
    expect(first.isCustom).toBe(true);
    expect(first.version).toBe(1);
    await expect(service.save(owner.id, event.id, 'INVITATION', {
      ...first, expectedVersion: 0,
    })).rejects.toThrow(ConflictException);
    const preview = await service.preview(owner.id, event.id, 'INVITATION', {
      ...first, expectedVersion: first.version, headline: 'Hello <b>guest</b>',
    });
    expect(preview.previewOnly).toBe(true);
    expect(preview.html).toContain('Hello &lt;b&gt;guest&lt;/b&gt;');
    expect(preview.html).not.toContain('Hello <b>guest</b>');
    await expect(service.preview(owner.id, event.id, 'INVITATION', {
      ...first, expectedVersion: first.version, message: 'Hello {{unknown}}',
    })).rejects.toThrow(BadRequestException);
    const versionTwo = await service.save(owner.id, event.id, 'INVITATION', {
      ...first, expectedVersion: 1, subject: 'Version two — {{event_name}}',
    });
    expect(versionTwo.version).toBe(2);
    const eventParty = await guests.create(owner.id, event.id, {
      label: 'A & B <Family>', guestNames: ['Ada Okafor'], allowedSeats: 1,
      contactEmail: 'template-guest@example.test', sessionIds: [session.id],
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'modern', headline: 'Wedding Invite',
      message: 'Come and celebrate.', accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    const invite = await guests.issue(owner.id, event.id, eventParty.id);
    const queued = await delivery.queue(owner.id, event.id, eventParty.id, {
      requestId: randomUUID(),
    });
    const frozen = await db.emailDelivery.findUniqueOrThrow({ where: { id: queued.id } });
    expect(JSON.stringify(frozen.templateSnapshot)).toContain('Version two');
    expect(JSON.stringify(frozen.templateSnapshot)).not.toContain(invite.token);
    // Editing to v3 MUST NOT change the already queued message.
    await service.save(owner.id, event.id, 'INVITATION', {
      ...versionTwo, expectedVersion: 2, subject: 'Version three — {{event_name}}',
    });
    const send = jest.spyOn(provider, 'send');
    expect(await worker.processNext()).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    const sent = send.mock.calls[0][0];
    expect(sent.subject).toBe('Version two — April Wedding');
    expect(sent.text).toContain('A & B <Family>');
    expect(sent.html).toContain('A &amp; B &lt;Family&gt;');
    expect(sent.text).toContain(invite.token);
    expect(sent.text).toContain('Garden Hall');
    expect(sent.text).toContain('10 April 2027');
    expect(sent.text).not.toContain('Not For This Guest');
    expect(sent.text).not.toContain('9 April 2027');
    expect((await db.emailDelivery.findUniqueOrThrow({ where: { id: queued.id } })).status)
      .toBe('PREVIEWED');
    expect((await service.list(owner.id, event.id)).find(t => t.purpose === 'INVITATION')?.version)
      .toBe(3);

    // Multiple named templates can coexist for one event and purpose.
    const alternative = await service.create(owner.id, event.id, {
      ...defaultEmailTemplate('INVITATION'), expectedVersion: 0,
      purpose: 'INVITATION', name: 'Evening Gold',
      subject: 'Golden invitation to {{event_name}}',
    });
    expect(alternative.version).toBe(1);
    expect(alternative.isActive).toBe(false);
    expect((await service.list(owner.id, event.id)).filter(t => t.purpose === 'INVITATION'))
      .toHaveLength(2);
    await expect(service.create(owner.id, event.id, {
      ...defaultEmailTemplate('INVITATION'), expectedVersion: 0,
      purpose: 'INVITATION', name: 'Evening Gold',
    })).rejects.toThrow(ConflictException);
    await expect(service.update(outsider.id, event.id, alternative.id, {
      ...defaultEmailTemplate('INVITATION'), expectedVersion: 1,
      name: 'Not mine',
    })).rejects.toThrow(NotFoundException);
    const renamed = await service.update(owner.id, event.id, alternative.id, {
      ...defaultEmailTemplate('INVITATION'), expectedVersion: 1,
      name: 'Gold & Green',
      subject: 'Our favourite design for {{event_name}}',
    });
    expect(renamed.version).toBe(2);
    expect(renamed.name).toBe('Gold & Green');
    await expect(service.update(owner.id, event.id, alternative.id, {
      ...defaultEmailTemplate('INVITATION'), expectedVersion: 1,
      name: 'Stale update',
    })).rejects.toThrow(ConflictException);

    const chosen = await service.activate(owner.id, event.id, alternative.id);
    expect(chosen.isActive).toBe(true);
    const afterActivation = await service.list(owner.id, event.id);
    expect(afterActivation.filter(t => t.purpose === 'INVITATION' && t.isActive))
      .toHaveLength(1);
    expect(afterActivation.find(t => t.id === versionTwo.id)?.isActive).toBe(false);

    // New queues use the active design. Deleting that design afterwards does
    // not alter the queued content; another design is promoted automatically.
    const nextParty = await guests.create(owner.id, event.id, {
      label: 'Second family', guestNames: ['Another Person'], allowedSeats: 1,
      contactEmail: 'second-family@example.test', sessionIds: [session.id],
    });
    await guests.issue(owner.id, event.id, nextParty.id);
    const queuedNext = await delivery.queue(owner.id, event.id, nextParty.id, {
      requestId: randomUUID(),
    });
    const frozenNext = await db.emailDelivery.findUniqueOrThrow({
      where: { id: queuedNext.id },
    });
    expect(JSON.stringify(frozenNext.templateSnapshot)).toContain('Our favourite design');
    await expect(service.remove(outsider.id, event.id, alternative.id))
      .rejects.toThrow(NotFoundException);
    const removed = await service.remove(owner.id, event.id, alternative.id);
    expect(removed.deleted).toBe(true);
    expect(removed.activeId).toBe(versionTwo.id);
    expect((await service.list(owner.id, event.id))
      .find(t => t.purpose === 'INVITATION')?.isActive).toBe(true);
    expect((await db.emailDelivery.findUniqueOrThrow({
      where: { id: queuedNext.id },
    })).templateSnapshot).toEqual(frozenNext.templateSnapshot);
    expect(await worker.processNext()).toBe(true);
    expect(send.mock.calls[1][0].subject).toBe('Our favourite design for April Wedding');

    // Deleting the final saved design restores the built-in invitation.
    const last = await service.remove(owner.id, event.id, versionTwo.id);
    expect(last.activeId).toBeNull();
    const defaultsAgain = await service.list(owner.id, event.id);
    expect(defaultsAgain.find(t => t.purpose === 'INVITATION')).toMatchObject({
      id: null, version: 0, isActive: true, isCustom: false,
    });

    // Custom templates must be additional top-level cards, not children of
    // Invitation, Reminder, or Event Update. Their workflow is preview-only.
    const standalone = await service.create(owner.id, event.id, {
      ...defaultEmailTemplate('CUSTOM'), expectedVersion: 0,
      purpose: 'CUSTOM', name: 'Thank you email',
    });
    const announcement = await service.create(owner.id, event.id, {
      ...defaultEmailTemplate('CUSTOM'), expectedVersion: 0,
      purpose: 'CUSTOM', name: 'Special announcement',
    });
    expect(standalone.isActive).toBe(false);
    expect(announcement.isActive).toBe(false);
    const standaloneList = await service.list(owner.id, event.id);
    expect(standaloneList.map(t => t.name)).toEqual(expect.arrayContaining([
      'Built-in invitation', 'Thank you email', 'Special announcement',
    ]));
    expect(standaloneList.filter(t => t.purpose === 'CUSTOM')).toHaveLength(2);
    expect(standaloneList.filter(t => t.purpose !== 'CUSTOM')).toHaveLength(5);
    await expect(service.activate(owner.id, event.id, standalone.id))
      .rejects.toThrow(ConflictException);
    await expect(service.save(owner.id, event.id, 'CUSTOM', {
      ...defaultEmailTemplate('CUSTOM'), expectedVersion: 0,
    })).rejects.toThrow(BadRequestException);
    await expect(service.create(owner.id, event.id, {
      ...defaultEmailTemplate('CUSTOM'), expectedVersion: 0,
      purpose: 'CUSTOM', name: 'Thank you email',
    })).rejects.toThrow(ConflictException);
    const updatedCustom = await service.update(owner.id, event.id, standalone.id, {
      ...defaultEmailTemplate('CUSTOM'), expectedVersion: standalone.version,
      name: 'Thank you for joining us',
      subject: 'We appreciate you, {{guest_name}}',
    });
    expect(updatedCustom.purpose).toBe('CUSTOM');
    expect(updatedCustom.version).toBe(2);
    expect(updatedCustom.name).toBe('Thank you for joining us');
    await expect(service.remove(outsider.id, event.id, announcement.id))
      .rejects.toThrow(NotFoundException);
    await service.remove(owner.id, event.id, announcement.id);
    expect((await service.list(owner.id, event.id))
      .filter(t => t.purpose === 'CUSTOM').map(t => t.name))
      .toEqual(['Thank you for joining us']);
    // Standalone edits do not replace the default invitation template.
    expect((await service.list(owner.id, event.id))
      .find(t => t.purpose === 'INVITATION')).toMatchObject({
        isActive: true, isCustom: false, id: null,
      });

    const reminder = await service.save(owner.id, event.id, 'REMINDER', {
      ...defaultEmailTemplate('REMINDER'), expectedVersion: 0,
    });
    expect(reminder.version).toBe(1);
    const update = await service.save(owner.id, event.id, 'EVENT_UPDATE', {
      ...defaultEmailTemplate('EVENT_UPDATE'), expectedVersion: 0,
    });
    expect(update.version).toBe(1);
    await events.archive(owner.id, event.id);
    await expect(service.save(owner.id, event.id, 'INVITATION', {
      ...defaultEmailTemplate('INVITATION'), expectedVersion: 0,
    })).rejects.toThrow(ConflictException);
    await expect(service.create(owner.id, event.id, {
      ...defaultEmailTemplate('REMINDER'), expectedVersion: 0,
      purpose: 'REMINDER', name: 'After archive',
    })).rejects.toThrow(ConflictException);
  });
});
