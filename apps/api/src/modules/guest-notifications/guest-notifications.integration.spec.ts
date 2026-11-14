import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { DesignsService } from '../design/designs.service';
import { GuestsService } from '../guests/guests.service';
import { RsvpService } from '../rsvp/rsvp.service';
import { EmailProvider } from '../delivery/email-provider';
import { GuestNotificationsService } from './guest-notifications.service';
import { GuestNotificationsWorker } from './guest-notifications.worker';
import { notificationActionToken } from './notification-token';
import { EmailTemplatesService } from '../email-templates/email-templates.service';
import { defaultEmailTemplate } from '../email-templates/email-template-renderer';

describe('guest notification opt-in / unsubscribe (PostgreSQL)', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const designs = new DesignsService(db, events);
  const guests = new GuestsService(db, events);
  const rsvp = new RsvpService(db, events);
  const service = new GuestNotificationsService(db);
  const emailTemplates = new EmailTemplatesService(db, events);
  const provider = new EmailProvider();
  const worker = new GuestNotificationsWorker(db, provider);
  const owners: string[] = [];
  const previous = {
    action: process.env.ACCOUNT_ACTION_SECRET,
    invitation: process.env.INVITATION_LINK_SECRET,
    mode: process.env.EMAIL_DELIVERY_MODE,
    url: process.env.PUBLIC_WEB_URL,
  };

  beforeAll(async () => {
    process.env.ACCOUNT_ACTION_SECRET = 'guest-notifications-integration-action-key-123456789';
    process.env.INVITATION_LINK_SECRET = 'guest-notifications-integration-invite-key-123456789';
    process.env.EMAIL_DELIVERY_MODE = 'preview';
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
    await db.$connect();
  });
  afterAll(async () => {
    if (owners.length) {
      const eventsToClean = await db.event.findMany({
        where: { ownerId: { in: owners } },
        select: { sessions: { select: { id: true } } },
      });
      const sessionIds = eventsToClean.flatMap(e => e.sessions.map(s => s.id));
      if (sessionIds.length) {
        await db.rsvpSessionAttendance.deleteMany({
          where: { sessionId: { in: sessionIds } },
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

  it('requires an attending RSVP, email ownership proof, and durable opt-in before welcome mail', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({ data: {
      email: 's11-owner-' + tag + '@example.test',
      displayName: 'Guest notification owner', passwordHash: 'fixture',
    } });
    owners.push(owner.id);
    const event = await events.create(owner.id, {
      title: 'Wedding & Celebration', timezone: 'Europe/London', type: 'WEDDING',
    });
    const ceremony = await events.createSession(owner.id, event.id, {
      title: 'Ceremony', startsAt: '2027-08-01T12:00:00Z',
    });
    const party = await guests.create(owner.id, event.id, {
      label: 'Ada <Family>', guestNames: ['Ada Okafor'], allowedSeats: 1,
      sessionIds: [ceremony.id], contactEmail: 'organiser-guest@example.test',
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'modern', headline: 'Please join us',
      message: 'A family celebration', accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    const invitation = await guests.issue(owner.id, event.id, party.id);

    expect(await service.status(invitation.token)).toMatchObject({
      status: 'NONE', canSubscribe: false,
    });
    await expect(service.subscribe({
      token: invitation.token, email: 'ada@example.test',
      reminders: true, updates: true,
    })).rejects.toThrow(ConflictException);
    await rsvp.submit({
      token: invitation.token, submissionId: randomUUID(),
      expectedRevision: 0, status: 'ATTENDING',
      attendees: [{ guestId: party.guests[0].id, name: 'Ada Okafor',
        sessionIds: [ceremony.id] }],
    });
    await expect(service.subscribe({
      token: invitation.token, email: 'ada@example.test',
      reminders: false, updates: false,
    })).rejects.toThrow(BadRequestException);
    await emailTemplates.save(owner.id, event.id, 'GUEST_CONFIRMATION', {
      ...defaultEmailTemplate('GUEST_CONFIRMATION'), expectedVersion: 0,
      subject: 'Custom RSVP confirmation for {{event_name}}',
    });
    await emailTemplates.save(owner.id, event.id, 'GUEST_WELCOME', {
      ...defaultEmailTemplate('GUEST_WELCOME'), expectedVersion: 0,
      subject: 'Our special welcome for {{event_name}}',
    });
    const request = {
      token: invitation.token, email: '  ADA@EXAMPLE.TEST  ',
      reminders: true, updates: false,
    };
    expect(await service.subscribe(request)).toEqual({ requested: true });
    const pref = await db.guestNotificationPreference.findUniqueOrThrow({
      where: { partyId: party.id },
    });
    const confirmJob = await db.guestNotificationEmailJob.findFirstOrThrow({
      where: { preferenceId: pref.id, kind: 'CONFIRM' },
    });
    expect(JSON.stringify(confirmJob.templateSnapshot)).toContain('Custom RSVP confirmation');
    // Editing now cannot change the already queued email.
    await emailTemplates.save(owner.id, event.id, 'GUEST_CONFIRMATION', {
      ...defaultEmailTemplate('GUEST_CONFIRMATION'), expectedVersion: 1,
      subject: 'Second confirmation for {{event_name}}',
    });

    expect(pref.email).toBe('ada@example.test');
    expect(pref.status).toBe('PENDING');
    expect(pref.verifiedAt).toBeNull();
    expect(pref.remindersEnabled).toBe(true);
    expect(pref.updatesEnabled).toBe(false);
    expect(JSON.stringify(pref)).not.toContain(invitation.token);
    const confirmToken = notificationActionToken('CONFIRM', pref.id, pref.nonce);
    const unsubscribeToken = notificationActionToken('UNSUBSCRIBE', pref.id, pref.nonce);
    expect(pref.verificationTokenHash).not.toBe(confirmToken);
    expect(pref.unsubscribeTokenHash).not.toBe(unsubscribeToken);
    expect((await service.status(invitation.token)).status).toBe('PENDING');
    const send = jest.spyOn(provider, 'send');
    expect(await worker.processNext()).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].to).toBe('ada@example.test');
    expect(send.mock.calls[0][0].subject).toBe('Custom RSVP confirmation for Wedding & Celebration');
    expect(send.mock.calls[0][0].text).toContain('48 hours');

    expect(send.mock.calls[0][0].text).toContain('/notifications/confirm#token=');
    expect(send.mock.calls[0][0].text).toContain('/notifications/unsubscribe#token=');
    expect(send.mock.calls[0][0].html).toContain('Ada &lt;Family&gt;');
    expect(send.mock.calls[0][0].text).not.toContain('/invite/' + invitation.token);
    expect((await db.guestNotificationEmailJob.findFirstOrThrow({
      where: { preferenceId: pref.id, kind: 'CONFIRM' },
    })).status).toBe('PREVIEWED');

    await expect(service.confirm(confirmToken.slice(0, -1) + '!'))
      .rejects.toThrow(NotFoundException);
    expect(await service.confirm(confirmToken)).toEqual({ confirmed: true });
    await expect(service.confirm(confirmToken)).rejects.toThrow(NotFoundException);
    const active = await service.status(invitation.token);
    expect(active).toMatchObject({
      status: 'ACTIVE', reminders: true, updates: false, canSubscribe: true,
    });
    expect(JSON.stringify(active)).not.toContain('ada@example.test');
    const activePref = await db.guestNotificationPreference.findUniqueOrThrow({
      where: { partyId: party.id },
    });
    expect(activePref.version).toBe(pref.version + 1);
    expect(activePref.verifiedAt).toBeTruthy();
    const queuedWelcome = await db.guestNotificationEmailJob.findFirstOrThrow({
      where: { preferenceId: pref.id, kind: 'WELCOME' },
    });
    expect(JSON.stringify(queuedWelcome.templateSnapshot)).toContain('Our special welcome');
    await emailTemplates.save(owner.id, event.id, 'GUEST_WELCOME', {
      ...defaultEmailTemplate('GUEST_WELCOME'), expectedVersion: 1,
      subject: 'Later welcome for {{event_name}}',
    });


    expect(await worker.processNext()).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].text).toContain('/invite/' + invitation.token);
    expect(send.mock.calls[1][0].text).toContain('/notifications/unsubscribe#token=');
    expect(send.mock.calls[1][0].text).toContain('Thank you for accepting');
    expect(send.mock.calls[1][0].subject).toBe('Our special welcome for Wedding & Celebration');
    expect(send.mock.calls[1][0].subject).not.toContain('Later welcome');


    // An identical active choice does not send duplicate mail.
    await service.subscribe({
      token: invitation.token, email: 'ada@example.test',
      reminders: true, updates: false,
    });
    expect(await db.guestNotificationEmailJob.count({
      where: { preferenceId: pref.id },
    })).toBe(2);

    expect(await service.unsubscribe(unsubscribeToken)).toEqual({ unsubscribed: true });
    expect((await service.status(invitation.token)).status).toBe('UNSUBSCRIBED');
    expect((await db.guestNotificationPreference.findUniqueOrThrow({
      where: { partyId: party.id },
    })).remindersEnabled).toBe(false);
    await expect(service.unsubscribe(unsubscribeToken)).rejects.toThrow(NotFoundException);

    // A fresh request can be made after cooldown; old emailed tokens stay dead.
    await db.guestNotificationPreference.update({
      where: { partyId: party.id },
      data: { lastRequestedAt: new Date(Date.now() - 6 * 60_000) },
    });
    await service.subscribe({
      token: invitation.token, email: 'other@example.test',
      reminders: false, updates: true,
    });
    const changed = await db.guestNotificationPreference.findUniqueOrThrow({
      where: { partyId: party.id },
    });
    expect(changed.status).toBe('PENDING');
    expect(changed.email).toBe('other@example.test');
    expect(changed.version).toBe(activePref.version + 2);
    await expect(service.confirm(confirmToken)).rejects.toThrow(NotFoundException);
    const newerConfirm = notificationActionToken('CONFIRM', changed.id, changed.nonce);
    await expect(service.confirm(newerConfirm.replace(/.$/, '!')))
      .rejects.toThrow(NotFoundException);
    // Direct invitation-link unsubscribe cancels pending opt-ins.
    await service.unsubscribeByInvitation(invitation.token);
    expect((await service.status(invitation.token)).status).toBe('UNSUBSCRIBED');
    await expect(service.confirm(newerConfirm)).rejects.toThrow(NotFoundException);
    expect(await worker.processNext()).toBe(true);
    const cancelled = await db.guestNotificationEmailJob.findFirstOrThrow({
      where: { preferenceId: pref.id, kind: 'CONFIRM', preferenceVersion: changed.version },
    });
    expect(cancelled.status).toBe('CANCELLED');
    expect(send).toHaveBeenCalledTimes(2);
    expect((await rsvp.status(invitation.token)).response?.status).toBe('ATTENDING');

    // Reconfirming after changing RSVP to Declined must NOT activate consent.
    await db.guestNotificationPreference.update({
      where: { partyId: party.id },
      data: { lastRequestedAt: new Date(Date.now() - 6 * 60_000) },
    });
    await service.subscribe({
      token: invitation.token, email: 'third@example.test',
      reminders: true, updates: true,
    });
    const pendingBeforeDecline = await db.guestNotificationPreference.findUniqueOrThrow({
      where: { partyId: party.id },
    });
    await rsvp.submit({
      token: invitation.token, submissionId: randomUUID(),
      expectedRevision: 1, status: 'DECLINED', attendees: [],
    });
    await expect(service.confirm(notificationActionToken(
      'CONFIRM', pendingBeforeDecline.id, pendingBeforeDecline.nonce,
    ))).rejects.toThrow(NotFoundException);
    expect(await worker.processNext()).toBe(true);
    expect((await db.guestNotificationEmailJob.findFirstOrThrow({
      where: { preferenceId: pref.id, preferenceVersion: pendingBeforeDecline.version,
        kind: 'CONFIRM' },
    })).status).toBe('CANCELLED');
    expect((await rsvp.status(invitation.token)).response?.status).toBe('DECLINED');
  });
});
