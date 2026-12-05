import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { DesignsService } from './designs.service';

/** Integration suite uses the isolated PostgreSQL database provisioned in CI. */
describe('InviteFlow design publication and event revisions', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const designs = new DesignsService(db, events);
  const owners: string[] = [];

  beforeAll(async () => { await db.$connect(); });
  afterAll(async () => {
    if (owners.length) await db.user.deleteMany({ where: { id: { in: owners } } });
    await db.$disconnect();
  });

  it('preserves published snapshots after event edits, and isolates organisers', async () => {
    const tag = Date.now().toString(16) + Math.random().toString(16).slice(2);
    const owner = await db.user.create({ data: {
      email: `design-owner-${tag}@example.test`, displayName: 'Event Organiser',
      passwordHash: 'test-fixture-only',
    } });
    const stranger = await db.user.create({ data: {
      email: `design-stranger-${tag}@example.test`, displayName: 'Other Organiser',
      passwordHash: 'test-fixture-only',
    } });
    owners.push(owner.id, stranger.id);
    const event = await events.create(owner.id, {
      title: 'Wedding Celebration', type: 'WEDDING', timezone: 'Africa/Lusaka',
    });
    const session = await events.createSession(owner.id, event.id, {
      title: 'Ceremony', startsAt: '2027-05-01T12:00:00Z',
      venueName: 'Original Venue',
    });

    // A design can be drafted before the event is published.
    await designs.save(owner.id, event.id, {
      templateKey: 'botanical', headline: 'Our Wedding',
      message: 'Please come and celebrate with our families.',
      accentColor: '#315c4a',
    });
    await expect(designs.publish(owner.id, event.id)).rejects.toThrow(ConflictException);
    await expect(designs.editor(stranger.id, event.id)).rejects.toThrow(NotFoundException);

    await events.publish(owner.id, event.id);
    const first = await designs.publish(owner.id, event.id);
    expect(first.version).toBe(1);
    const firstSnapshot = first.snapshot as { event: { title: string }; sessions: { venueName: string }[] };
    expect(firstSnapshot.event.title).toBe('Wedding Celebration');
    expect(firstSnapshot.sessions[0].venueName).toBe('Original Venue');

    // Published-event edits are now allowed, but permanently tracked.
    const edited = await events.update(owner.id, event.id, { title: 'Our Wedding Day' });
    expect(edited.contentRevision).toBe(1);
    await events.updateSession(owner.id, event.id, session.id, { venueName: 'Updated Venue' });
    const latest = await designs.editor(owner.id, event.id);
    expect(latest.needsRepublish).toBe(true);
    expect((await events.revisions(owner.id, event.id)).map(r => r.action))
      .toEqual(['session.updated', 'event.updated']);

    // Republishing creates a new immutable version; v1 is never overwritten.
    const second = await designs.publish(owner.id, event.id);
    expect(second.version).toBe(2);
    expect(second.eventContentRevision).toBe(2);
    const secondSnapshot = second.snapshot as { event: { title: string }; sessions: { venueName: string }[] };
    expect(secondSnapshot.event.title).toBe('Our Wedding Day');
    expect(secondSnapshot.sessions[0].venueName).toBe('Updated Venue');
    const stillFirst = await designs.publication(owner.id, event.id, 1);
    expect(stillFirst.snapshot).toEqual(first.snapshot);
    expect((await designs.publications(owner.id, event.id)).map(v => v.version)).toEqual([2, 1]);
    expect((await designs.editor(owner.id, event.id)).needsRepublish).toBe(false);

    // Knowing an event ID or publication version is never permission to read it.
    await expect(designs.publication(stranger.id, event.id, 1)).rejects.toThrow(NotFoundException);
    await expect(events.revisions(stranger.id, event.id)).rejects.toThrow(NotFoundException);

    // Archived events cannot receive further revisions.
    await events.archive(owner.id, event.id);
    await expect(events.update(owner.id, event.id, { title: 'Cannot Edit' })).rejects.toThrow(ConflictException);
    await expect(designs.save(owner.id, event.id, {
      templateKey: 'modern', headline: 'Closed',
      message: 'This event was archived and is read only.', accentColor: '#315c4a',
    })).rejects.toThrow(ConflictException);
    // Restore without losing earlier invitation versions, then edit normally.
    const restored = await events.restore(owner.id, event.id);
    expect(restored.status).toBe('PUBLISHED');
    expect((await designs.publications(owner.id, event.id)).map(v => v.version)).toEqual([2, 1]);
    expect((await designs.editor(owner.id, event.id)).needsRepublish).toBe(true);
    const updatedAgain = await events.update(owner.id, event.id, { title: 'Restored celebration' });
    expect(updatedAgain.title).toBe('Restored celebration');
  });

  it('rolls back deleting the last published session', async () => {
    const tag = Date.now().toString(16) + Math.random().toString(16).slice(2);
    const owner = await db.user.create({ data: {
      email: `session-owner-${tag}@example.test`, displayName: 'Another Organiser',
      passwordHash: 'test-fixture-only',
    } });
    owners.push(owner.id);
    const event = await events.create(owner.id, {
      title: 'A Birthday', type: 'BIRTHDAY', timezone: 'Europe/London',
    });
    const session = await events.createSession(owner.id, event.id, {
      title: 'Dinner', startsAt: '2027-05-01T18:00:00Z',
    });
    await events.publish(owner.id, event.id);
    await expect(events.removeSession(owner.id, event.id, session.id)).rejects.toThrow();
    expect((await events.one(owner.id, event.id)).sessions).toHaveLength(1);
    expect(await events.revisions(owner.id, event.id)).toHaveLength(0);
  });
  it('persists safe freeform design blocks and preserves immutable publications', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({ data: {
      email: 'freeform-' + tag + '@example.test',
      displayName: 'Canvas Organiser', passwordHash: 'test-fixture',
    } });
    owners.push(owner.id);
    const event = await events.create(owner.id, {
      title: 'A Freeform Wedding', type: 'WEDDING', timezone: 'Europe/London',
    });
    await events.createSession(owner.id, event.id, {
      title: 'Ceremony', startsAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
    });
    await events.publish(owner.id, event.id);
    const block = {
      id: randomUUID(), type: 'HEADING' as const,
      content: '<script>alert("not executable")</script>',
      x: 10, y: 15, w: 80, h: 15, fontSize: 43,
      font: 'serif' as const, align: 'center' as const,
      color: '#315c4a', rotation: 0,
    };
    const draft = {
      templateKey: 'modern' as const, headline: 'Our wedding',
      message: 'Come celebrate our special day', accentColor: '#315c4a',
      layout: [block],
    };
    await designs.save(owner.id, event.id, draft);
    const version1 = await designs.publish(owner.id, event.id);
    const snapshot1 = version1.snapshot as { design: { layout: typeof draft.layout } };
    expect(snapshot1.design.layout).toEqual(draft.layout);
    const updated = { ...draft, layout: [{ ...block, x: 30, w: 70, rotation: 15 }] };
    await designs.save(owner.id, event.id, updated);
    expect((await designs.editor(owner.id, event.id)).needsRepublish).toBe(true);
    const version2 = await designs.publish(owner.id, event.id);
    const snapshot2 = version2.snapshot as { design: { layout: typeof draft.layout } };
    expect(snapshot2.design.layout[0].x).toBe(30);
    expect((await designs.publication(owner.id, event.id, 1)).snapshot)
      .toEqual(version1.snapshot);
    expect((await designs.publication(owner.id, event.id, 2)).snapshot)
      .toEqual(version2.snapshot);

    await expect(designs.save(owner.id, event.id, {
      ...draft, layout: [{ ...block, x: 99, w: 30 }],
    })).rejects.toThrow(BadRequestException);
    await expect(designs.save(owner.id, event.id, {
      ...draft, layout: [{ ...block, id: randomUUID(),
        type: 'IMAGE', content: 'https://other-site.example/image.svg' }],
    })).rejects.toThrow(BadRequestException);
    await expect(designs.save(owner.id, event.id, {
      ...draft, layout: [block, block],
    })).rejects.toThrow(BadRequestException);
    // Real photos may start at up to 10 MB locally but the browser stores a
    // resized image under 350 KB; server must independently enforce that cap.
    const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const encoded = (size: number) => 'data:image/png;base64,' +
      Buffer.concat([pngHeader, Buffer.alloc(size - pngHeader.length)]).toString('base64');
    const imageBlock = { ...block, id: randomUUID(), type: 'IMAGE' as const,
      content: encoded(340_000) };
    await designs.save(owner.id, event.id, { ...draft, layout: [imageBlock] });
    await expect(designs.save(owner.id, event.id, {
      ...draft, layout: [{ ...imageBlock, content: encoded(351_000) }],
    })).rejects.toThrow(BadRequestException);
    await expect(designs.save(owner.id, event.id, {
      ...draft, layout: [{ ...imageBlock, content: 'data:image/svg+xml;base64,PHN2Zz4=' }],
    })).rejects.toThrow(BadRequestException);
  });

});
