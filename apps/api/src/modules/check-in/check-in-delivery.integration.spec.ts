import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { DesignsService } from '../design/designs.service';
import { GuestsService } from '../guests/guests.service';
import { RsvpService } from '../rsvp/rsvp.service';
import { EmailProvider } from '../delivery/email-provider';
import { EmailTemplatesService } from '../email-templates/email-templates.service';
import { defaultEmailTemplate } from '../email-templates/email-template-renderer';
import { TeamAccessService } from '../team/team-access.service';
import { CheckInService } from './check-in.service';
import { CheckInDeliveryWorker } from './check-in-delivery.worker';
import { CheckInDeliveryService } from './check-in-delivery.service';
import { createNotificationCredential } from '../guest-notifications/notification-token';

describe('Sprint 14 automatic 48h check-in emails (PostgreSQL)', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const designs = new DesignsService(db, events);
  const guests = new GuestsService(db, events);
  const rsvp = new RsvpService(db, events);
  const templates = new EmailTemplatesService(db, events);
  const access = new TeamAccessService(db);
  const passes = new CheckInService(db, access);
  const email = new EmailProvider();
  const worker = new CheckInDeliveryWorker(db, email);
  const history = new CheckInDeliveryService(db, access);
  const owners: string[] = [];
  const previous = {
    secret: process.env.INVITATION_LINK_SECRET,
    action: process.env.ACCOUNT_ACTION_SECRET,
    mode: process.env.EMAIL_DELIVERY_MODE,
    url: process.env.PUBLIC_WEB_URL,
  };

  beforeAll(async () => {
    process.env.INVITATION_LINK_SECRET =
      'sprint14-qr-integration-invitation-secret-123456789';
    process.env.ACCOUNT_ACTION_SECRET =
      'sprint14-notification-integration-secret-123456789';
    process.env.EMAIL_DELIVERY_MODE = 'preview';
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
    await db.$connect();
  });
  afterAll(async () => {
    if (owners.length) {
      const owned = await db.event.findMany({
        where: { ownerId: { in: owners } },
        select: { sessions: { select: { id: true } } },
      });
      const ids = owned.flatMap(e => e.sessions.map(s => s.id));
      if (ids.length) {
        await db.checkInAudit.deleteMany({ where: { sessionId: { in: ids } } });
        await db.checkInRecord.deleteMany({ where: { sessionId: { in: ids } } });
        await db.rsvpSessionAttendance.deleteMany({
          where: { sessionId: { in: ids } },
        });
      }
      await db.user.deleteMany({ where: { id: { in: owners } } });
    }
    await db.$disconnect();
    for (const [key, val] of [
      ['INVITATION_LINK_SECRET', previous.secret],
      ['ACCOUNT_ACTION_SECRET', previous.action],
      ['EMAIL_DELIVERY_MODE', previous.mode],
      ['PUBLIC_WEB_URL', previous.url],
    ] as const) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  });
  afterEach(() => jest.restoreAllMocks());

  it('queues only verified reminder subscribers, freezes content and mails real QR + code once', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({
      data: {
        email: 's14-owner-' + tag + '@example.test',
        displayName: 'Wedding organiser', passwordHash: 'fixture',
      },
    });
    owners.push(owner.id);
    const event = await events.create(owner.id, {
      type: 'WEDDING', title: 'Family gathering', timezone: 'Europe/London',
    });
    const start = new Date(Date.now() + 3 * 60 * 60_000);
    const near = await events.createSession(owner.id, event.id, {
      title: 'Wedding reception', startsAt: start.toISOString(),
      venueName: 'The Pavilion',
    });
    const far = await events.createSession(owner.id, event.id, {
      title: 'Future celebration',
      startsAt: new Date(Date.now() + 7 * 86400000).toISOString(),
    });
    const family = await guests.create(owner.id, event.id, {
      label: 'Ada <Family>', guestNames: ['Ada Okafor'], allowedSeats: 1,
      sessionIds: [near.id, far.id],
      contactEmail: 'not-verified@example.test',
    });
    const other = await guests.create(owner.id, event.id, {
      label: 'Other guest', guestNames: ['John Accepted'], allowedSeats: 1,
      sessionIds: [near.id],
      contactEmail: 'contact-not-verified@example.test',
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'modern', headline: 'The celebration',
      message: 'Please join us.', accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    const issued = await guests.issue(owner.id, event.id, family.id);
    const issuedOther = await guests.issue(owner.id, event.id, other.id);
    await rsvp.submit({
      token: issued.token, submissionId: randomUUID(), expectedRevision: 0,
      status: 'ATTENDING',
      attendees: [{
        guestId: family.guests[0].id, name: 'Ada Okafor',
        sessionIds: [near.id, far.id],
      }],
    });
    await rsvp.submit({
      token: issuedOther.token, submissionId: randomUUID(),
      expectedRevision: 0, status: 'ATTENDING',
      attendees: [{
        guestId: other.guests[0].id, name: 'John Accepted',
        sessionIds: [near.id],
      }],
    });
    const credential = createNotificationCredential();
    const pref = await db.guestNotificationPreference.create({
      data: {
        id: credential.id, nonce: credential.nonce, partyId: family.id,
        email: 'confirmed-recipient@example.test',
        status: 'ACTIVE', remindersEnabled: true, updatesEnabled: false,
        verificationTokenHash: credential.verificationTokenHash,
        unsubscribeTokenHash: credential.unsubscribeTokenHash,
        verifyExpiresAt: new Date(Date.now() + 86400000),
        verifiedAt: new Date(),
      },
    });
    await templates.save(owner.id, event.id, 'CHECK_IN_PASS', {
      ...defaultEmailTemplate('CHECK_IN_PASS'),
      expectedVersion: 0,
      subject: 'Custom entry pass for {{event_name}}',
    });

    expect(await worker.scheduleDue()).toBe(1);
    expect(await worker.scheduleDue()).toBe(0);
    const jobs = await db.checkInDeliveryJob.findMany({
      where: { party: { eventId: event.id } },
    });
    expect(jobs).toHaveLength(1);
    const job = jobs[0];
    expect(job.recipient).toBe(pref.email);
    expect(job.status).toBe('QUEUED');
    expect(JSON.stringify(job)).not.toContain(issued.token);
    expect(JSON.stringify(job)).not.toContain('G23456789');
    expect(JSON.stringify(job.templateSnapshot)).toContain('Custom entry pass');
    const livePasses = await passes.guestPasses(issued.token);
    const nearPass = livePasses.passes.find(p => p.sessionId === near.id)!;
    const laterPass = livePasses.passes.find(p => p.sessionId === far.id)!;
    expect(nearPass.released).toBe(true);
    expect(laterPass.released).toBe(false);
    expect(nearPass.qr).toMatch(/^C1\./);
    expect(laterPass.qr).toBeUndefined();

    await templates.save(owner.id, event.id, 'CHECK_IN_PASS', {
      ...defaultEmailTemplate('CHECK_IN_PASS'),
      expectedVersion: 1, subject: 'Changed after queue — {{event_name}}',
    });

    const send = jest.spyOn(email, 'send');
    for (let i = 0; i < 10; i++) {
      await worker.processNext();
      const current = await db.checkInDeliveryJob.findUniqueOrThrow({
        where: { id: job.id }, select: { status: true },
      });
      if (current.status !== 'QUEUED') break;
    }
    const calls = send.mock.calls.filter(([args]) =>
      args.to === 'confirmed-recipient@example.test');
    expect(calls).toHaveLength(1);
    const outgoing = calls[0][0];
    expect(outgoing.subject).toBe('Custom entry pass for Family gathering');
    expect(outgoing.text).toContain(nearPass.code!);
    expect(outgoing.text).toContain('Ada Okafor');
    expect(outgoing.html).toContain('cid:inviteflow-entry-pass');
    expect(outgoing.attachments).toHaveLength(1);
    expect(outgoing.attachments![0].content.subarray(0, 8).equals(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    )).toBe(true);
    expect(await db.checkInDeliveryJob.count({
      where: { partyId: family.id, sessionId: near.id },
    })).toBe(1);
    const delivered = await db.checkInDeliveryJob.findUniqueOrThrow({
      where: { id: job.id },
    });
    expect(delivered.status).toBe('PREVIEWED');
    expect(await worker.processNext()).toBe(false);
    expect(send.mock.calls.filter(([args]) =>
      args.to === 'confirmed-recipient@example.test')).toHaveLength(1);

    const dashboard = await history.list(owner.id, event.id);
    expect(dashboard).toMatchObject([{
      id: job.id, recipient: pref.email, status: 'PREVIEWED',
    }]);
    const outsider = await db.user.create({ data: {
      email: 's14-outsider-' + tag + '@example.test',
      displayName: 'No access', passwordHash: 'fixture',
    } });
    owners.push(outsider.id);
    await expect(history.list(outsider.id, event.id)).rejects.toThrow();

    // A later session is not scheduled early, even if already RSVP'd.
    expect(await db.checkInDeliveryJob.count({
      where: { sessionId: far.id },
    })).toBe(0);
    expect(await db.checkInDeliveryJob.count({
      where: { partyId: other.id },
    })).toBe(0);

    // A scheduled tick drains a bounded batch rather than leaving every
    // additional wedding guest waiting another 30 seconds.
    const moreParties: string[] = [];
    for (const [index, name] of ['Bianca Ada', 'Chidi Emeka'].entries()) {
      const extraParty = await guests.create(owner.id, event.id, {
        label: name, guestNames: [name], allowedSeats: 1,
        sessionIds: [near.id],
      });
      moreParties.push(extraParty.id);
      const extraInvite = await guests.issue(owner.id, event.id, extraParty.id);
      await rsvp.submit({
        token: extraInvite.token, submissionId: randomUUID(),
        expectedRevision: 0, status: 'ATTENDING',
        attendees: [{
          guestId: extraParty.guests[0].id, name,
          sessionIds: [near.id],
        }],
      });
      const extraCredential = createNotificationCredential();
      await db.guestNotificationPreference.create({ data: {
        id: extraCredential.id, nonce: extraCredential.nonce,
        partyId: extraParty.id, email: `batch-${index}-${tag}@example.test`,
        verificationTokenHash: extraCredential.verificationTokenHash,
        unsubscribeTokenHash: extraCredential.unsubscribeTokenHash,
        verifyExpiresAt: new Date(Date.now() + 86400000),
        verifiedAt: new Date(), status: 'ACTIVE',
        remindersEnabled: true, updatesEnabled: false,
      } });
    }
    expect(await worker.scheduleDue()).toBe(2);
    expect(await worker.processBatch(2)).toBe(2);
    const batchJobs = await db.checkInDeliveryJob.findMany({
      where: { partyId: { in: moreParties } },
      select: { status: true },
    });
    expect(batchJobs).toHaveLength(2);
    expect(batchJobs.every(job => job.status === 'PREVIEWED')).toBe(true);
  });

  it('cancels pending mail after consent withdrawal or invitation revocation', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({ data: {
      email: 's14-cancel-owner-' + tag + '@example.test',
      displayName: 'Organiser', passwordHash: 'fixture',
    } });
    owners.push(owner.id);
    const event = await events.create(owner.id, {
      title: 'Private celebration', timezone: 'Europe/London', type: 'WEDDING',
    });
    const near = await events.createSession(owner.id, event.id, {
      title: 'Dinner',
      startsAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
    });
    const party = await guests.create(owner.id, event.id, {
      label: 'Confirmed family', guestNames: ['Zara Okafor'],
      allowedSeats: 1, sessionIds: [near.id],
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'modern', headline: 'You are invited',
      message: 'Come over', accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    const issued = await guests.issue(owner.id, event.id, party.id);
    await rsvp.submit({
      token: issued.token, submissionId: randomUUID(),
      expectedRevision: 0, status: 'ATTENDING',
      attendees: [{
        guestId: party.guests[0].id, name: 'Zara Okafor',
        sessionIds: [near.id],
      }],
    });
    const token = createNotificationCredential();
    const pref = await db.guestNotificationPreference.create({ data: {
      id: token.id, nonce: token.nonce, partyId: party.id,
      email: 'cancel-mail@example.test',
      verificationTokenHash: token.verificationTokenHash,
      unsubscribeTokenHash: token.unsubscribeTokenHash,
      verifyExpiresAt: new Date(Date.now() + 86400000),
      verifiedAt: new Date(), status: 'ACTIVE',
      remindersEnabled: true, updatesEnabled: false,
    } });
    expect(await worker.scheduleDue()).toBe(1);
    await db.guestNotificationPreference.update({
      where: { id: pref.id },
      data: { status: 'UNSUBSCRIBED', remindersEnabled: false, version: { increment: 1 } },
    });
    const spy = jest.spyOn(email, 'send');
    for (let i = 0; i < 15; i++) {
      await worker.processNext();
      const job = await db.checkInDeliveryJob.findUnique({
        where: { partyId_sessionId: { partyId: party.id, sessionId: near.id } },
      });
      if (job?.status !== 'QUEUED') break;
    }
    const job = await db.checkInDeliveryJob.findUniqueOrThrow({
      where: { partyId_sessionId: { partyId: party.id, sessionId: near.id } },
    });
    expect(job.status).toBe('CANCELLED');
    expect(spy.mock.calls.some(([args]) => args.to === pref.email)).toBe(false);
    await guests.revoke(owner.id, event.id, party.id);
    expect(await worker.scheduleDue()).toBe(0);
  });
});
