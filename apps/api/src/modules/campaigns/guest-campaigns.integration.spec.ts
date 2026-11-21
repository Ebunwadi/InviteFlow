import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { DesignsService } from '../design/designs.service';
import { GuestsService } from '../guests/guests.service';
import { RsvpService } from '../rsvp/rsvp.service';
import { EmailProvider } from '../delivery/email-provider';
import { TeamAccessService } from '../team/team-access.service';
import { EmailTemplatesService } from '../email-templates/email-templates.service';
import { defaultEmailTemplate } from '../email-templates/email-template-renderer';
import { createNotificationCredential } from '../guest-notifications/notification-token';
import { GuestCampaignsService } from './guest-campaigns.service';
import { GuestCampaignsWorker } from './guest-campaigns.worker';

describe('Sprint 15 consentful reminder and update campaigns (PostgreSQL)', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const designs = new DesignsService(db, events);
  const guests = new GuestsService(db, events);
  const rsvp = new RsvpService(db, events);
  const templates = new EmailTemplatesService(db, events);
  const access = new TeamAccessService(db);
  const campaigns = new GuestCampaignsService(db, access);
  const provider = new EmailProvider();
  const worker = new GuestCampaignsWorker(db, provider);
  const owners: string[] = [];
  const previous = {
    action: process.env.ACCOUNT_ACTION_SECRET,
    invitation: process.env.INVITATION_LINK_SECRET,
    mode: process.env.EMAIL_DELIVERY_MODE,
    url: process.env.PUBLIC_WEB_URL,
  };

  beforeAll(async () => {
    process.env.ACCOUNT_ACTION_SECRET = 'sprint15-campaign-action-signing-secret-123456789';
    process.env.INVITATION_LINK_SECRET = 'sprint15-campaign-invite-signing-secret-123456789';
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
        await db.rsvpSessionAttendance.deleteMany({
          where: { sessionId: { in: ids } },
        });
      }
      await db.user.deleteMany({ where: { id: { in: owners } } });
    }
    await db.$disconnect();
    for (const [key, value] of [
      ['ACCOUNT_ACTION_SECRET', previous.action],
      ['INVITATION_LINK_SECRET', previous.invitation],
      ['EMAIL_DELIVERY_MODE', previous.mode],
      ['PUBLIC_WEB_URL', previous.url],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  afterEach(() => jest.restoreAllMocks());

  it('sends only verified reminder opt-ins, freezes templates and forbids another category', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({ data: {
      email: 's15-owner-' + tag + '@example.test',
      displayName: 'Notification organiser', passwordHash: 'fixture',
    } });
    owners.push(owner.id);
    const event = await events.create(owner.id, {
      title: 'Family celebration', type: 'WEDDING', timezone: 'Europe/London',
    });
    const session = await events.createSession(owner.id, event.id, {
      title: 'Wedding reception',
      startsAt: new Date(Date.now() + 3 * 60 * 60_000).toISOString(),
      venueName: 'The Pavilion',
    });
    const party = await guests.create(owner.id, event.id, {
      label: 'Ada <Family>', guestNames: ['Ada Okafor'], allowedSeats: 1,
      sessionIds: [session.id],
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'modern', headline: 'Celebrate with us',
      message: 'We hope to see you', accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    const invitation = await guests.issue(owner.id, event.id, party.id);
    await rsvp.submit({
      token: invitation.token, submissionId: randomUUID(),
      expectedRevision: 0, status: 'ATTENDING',
      attendees: [{ guestId: party.guests[0].id, name: 'Ada Okafor',
        sessionIds: [session.id] }],
    });
    const credential = createNotificationCredential();
    const pref = await db.guestNotificationPreference.create({ data: {
      id: credential.id, nonce: credential.nonce, partyId: party.id,
      email: 's15-confirmed-' + tag + '@example.test',
      verificationTokenHash: credential.verificationTokenHash,
      unsubscribeTokenHash: credential.unsubscribeTokenHash,
      verifyExpiresAt: new Date(Date.now() + 86400000),
      verifiedAt: new Date(), status: 'ACTIVE',
      remindersEnabled: true, updatesEnabled: false,
    } });
    await templates.save(owner.id, event.id, 'REMINDER', {
      ...defaultEmailTemplate('REMINDER'),
      expectedVersion: 0, subject: 'A friendly reminder for {{event_name}}',
    });
    const reminder = await campaigns.create(owner.id, event.id, {
      title: 'Reception reminder', kind: 'REMINDER', sessionId: session.id,
    });
    await templates.save(owner.id, event.id, 'REMINDER', {
      ...defaultEmailTemplate('REMINDER'),
      expectedVersion: 1, subject: 'Changed after scheduling',
    });
    const update = await campaigns.create(owner.id, event.id, {
      title: 'Venue update', kind: 'EVENT_UPDATE', sessionId: session.id,
    });
    const sends = jest.spyOn(provider, 'send');
    expect(await worker.scheduleDue()).toBe(1);
    expect(await worker.scheduleDue()).toBe(0);
    expect(await db.guestCampaignJob.count({ where: {
      campaignId: update.id,
    } })).toBe(0);
    expect(await worker.processBatch(5)).toBeGreaterThanOrEqual(1);
    const sent = sends.mock.calls.filter(([args]) => args.to === pref.email);
    expect(sent).toHaveLength(1);
    expect(sent[0][0].subject).toBe('A friendly reminder for Family celebration');
    expect(sent[0][0].text).toContain('Stop optional event emails');
    expect(sent[0][0].text).toContain('Ada <Family>');
    expect(sent[0][0].html).toContain('Ada &lt;Family&gt;');
    expect(sent[0][0].html).not.toContain('Ada <Family>');
    expect((await db.guestCampaignJob.findFirstOrThrow({
      where: { campaignId: reminder.id, partyId: party.id },
    })).status).toBe('PREVIEWED');

    // A previous reminder must never reactivate permission after unsubscribe.
    await db.guestNotificationPreference.update({
      where: { id: pref.id }, data: {
        status: 'UNSUBSCRIBED', remindersEnabled: false,
        version: { increment: 1 },
      },
    });
    const again = await campaigns.create(owner.id, event.id, {
      title: 'Second reminder', kind: 'REMINDER', sessionId: session.id,
    });
    expect(await worker.scheduleDue()).toBe(0);
    expect(await db.guestCampaignJob.count({
      where: { campaignId: again.id },
    })).toBe(0);

    const outsider = await db.user.create({ data: {
      email: 's15-outsider-' + tag + '@example.test',
      displayName: 'Other account', passwordHash: 'fixture',
    } });
    owners.push(outsider.id);
    await expect(campaigns.list(outsider.id, event.id)).rejects.toThrow();
    await expect(campaigns.create(outsider.id, event.id, {
      title: 'Unauthorised mail', kind: 'REMINDER', sessionId: session.id,
    })).rejects.toThrow();
    const history = await campaigns.list(owner.id, event.id);
    expect(history).toHaveLength(3);
    expect(history.find(c => c.id === reminder.id)?.deliveryCounts.PREVIEWED).toBe(1);
  });

  it('cancels a future campaign without queueing any email', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({ data: {
      email: 's15-cancel-' + tag + '@example.test',
      displayName: 'Cancellation test', passwordHash: 'fixture',
    } });
    owners.push(owner.id);
    const event = await events.create(owner.id, {
      title: 'Future celebration', type: 'WEDDING', timezone: 'Europe/London',
    });
    const session = await events.createSession(owner.id, event.id, {
      title: 'Ceremony', startsAt: new Date(Date.now() + 7 * 86400000).toISOString(),
    });
    await events.publish(owner.id, event.id);
    const planned = await campaigns.create(owner.id, event.id, {
      title: 'Tomorrow reminder', kind: 'REMINDER', sessionId: session.id,
      sendAt: new Date(Date.now() + 86400000).toISOString(),
    });
    expect(planned.status).toBe('SCHEDULED');
    expect(await campaigns.cancel(owner.id, event.id, planned.id)).toEqual({
      cancelled: true,
    });
    expect(await worker.scheduleDue(new Date(Date.now() + 2 * 86400000))).toBe(0);
    const history = await campaigns.list(owner.id, event.id);
    expect(history[0].status).toBe('CANCELLED');
  });
});
