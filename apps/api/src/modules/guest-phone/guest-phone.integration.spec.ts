import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { DesignsService } from '../design/designs.service';
import { GuestsService } from '../guests/guests.service';
import { RsvpService } from '../rsvp/rsvp.service';
import { TeamAccessService } from '../team/team-access.service';
import { GuestPhoneService } from './guest-phone.service';
import { PhoneProvider } from './phone-provider';
import { PhonePassWorker } from './phone-pass.worker';
import { TwilioPhoneWebhooksService } from './twilio-webhooks.service';

describe('Sprint 16 verified phone subscriptions and 48h message delivery (PostgreSQL)', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const designs = new DesignsService(db, events);
  const guests = new GuestsService(db, events);
  const rsvp = new RsvpService(db, events);
  const access = new TeamAccessService(db);
  const provider = new PhoneProvider();
  const service = new GuestPhoneService(db, provider);
  const worker = new PhonePassWorker(db, provider, access);
  const hooks = new TwilioPhoneWebhooksService(db);
  const owners: string[] = [];
  const previous = {
    invite: process.env.INVITATION_LINK_SECRET,
    mode: process.env.PHONE_MESSAGING_MODE,
    url: process.env.PUBLIC_WEB_URL,
    email: process.env.EMAIL_DELIVERY_MODE,
    from: process.env.TWILIO_SMS_FROM,
    sid: process.env.TWILIO_WHATSAPP_PASS_CONTENT_SID,
    whatsapp: process.env.TWILIO_WHATSAPP_FROM,
    account: process.env.TWILIO_ACCOUNT_SID,
  };

  beforeAll(async () => {
    process.env.INVITATION_LINK_SECRET = 'sprint16-phone-invitation-key-1234567890123456789';
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
    process.env.EMAIL_DELIVERY_MODE = 'preview';
    process.env.PHONE_MESSAGING_MODE = 'twilio';
    process.env.TWILIO_SMS_FROM = '+447700900999';
    process.env.TWILIO_ACCOUNT_SID = 'AC' + 'a'.repeat(32);
    process.env.TWILIO_WHATSAPP_FROM = '+447700900998';
    process.env.TWILIO_WHATSAPP_PASS_CONTENT_SID = 'HX' + 'a'.repeat(32);
    jest.spyOn(provider, 'beginVerification').mockResolvedValue(undefined);
    jest.spyOn(provider, 'checkVerification').mockResolvedValue(true);
    jest.spyOn(provider, 'sendPass').mockImplementation(async args => ({
      providerId: args.channel === 'SMS' ? 'SM' + 'b'.repeat(32) : 'SM' + 'c'.repeat(32),
    }));
    await db.$connect();
  });

  afterAll(async () => {
    if (owners.length) {
      const all = await db.event.findMany({
        where: { ownerId: { in: owners } },
        select: { sessions: { select: { id: true } } },
      });
      const ids = all.flatMap(e => e.sessions.map(s => s.id));
      if (ids.length) {
        await db.checkInAudit.deleteMany({ where: { sessionId: { in: ids } } });
        await db.checkInRecord.deleteMany({ where: { sessionId: { in: ids } } });
        await db.rsvpSessionAttendance.deleteMany({ where: { sessionId: { in: ids } } });
      }
      await db.user.deleteMany({ where: { id: { in: owners } } });
    }
    // Provider-wide suppression and inbound receipt SIDs are independent of
    // event cascade deletion. Clean fixtures so local repeated test runs
    // cannot inherit a previous run's STOP or replay marker.
    await db.phoneChannelSuppression.deleteMany({
      where: { phone: '+447700900222' },
    });
    await db.twilioInboundEvent.deleteMany({
      where: { messageSid: { in: [
        'SM' + 'd'.repeat(32),
        'SM' + 'e'.repeat(32),
        'SM' + 'f'.repeat(32),
      ] } },
    });
    await db.$disconnect();
    for (const [key, value] of [
      ['INVITATION_LINK_SECRET', previous.invite],
      ['PHONE_MESSAGING_MODE', previous.mode],
      ['PUBLIC_WEB_URL', previous.url],
      ['EMAIL_DELIVERY_MODE', previous.email],
      ['TWILIO_SMS_FROM', previous.from],
      ['TWILIO_WHATSAPP_PASS_CONTENT_SID', previous.sid],
      ['TWILIO_WHATSAPP_FROM', previous.whatsapp],
      ['TWILIO_ACCOUNT_SID', previous.account],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    jest.restoreAllMocks();
  });

  it('does not deliver before phone verification, sends one job per selected channel, cancels on opt-out', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({ data: {
      email: 's16-owner-' + tag + '@example.test',
      displayName: 'Phone event organiser', passwordHash: 'fixture',
    } });
    owners.push(owner.id);
    const event = await events.create(owner.id, {
      type: 'WEDDING', title: 'Wedding & Reception', timezone: 'Europe/London',
    });
    const session = await events.createSession(owner.id, event.id, {
      title: 'Wedding reception', startsAt: new Date(Date.now() + 3 * 3600000).toISOString(),
      venueName: 'The Hall',
    });
    const guest = await guests.create(owner.id, event.id, {
      label: 'Zara <Family>', guestNames: ['Zara Okafor'],
      allowedSeats: 1, sessionIds: [session.id],
      contactPhone: '+447700900111', // organiser's number is never evidence of consent
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'modern', headline: 'Celebrate with us',
      message: 'You are invited', accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    const invitation = await guests.issue(owner.id, event.id, guest.id);
    await rsvp.submit({
      token: invitation.token, submissionId: randomUUID(),
      expectedRevision: 0, status: 'ATTENDING',
      attendees: [{
        guestId: guest.guests[0].id, name: 'Zara Okafor',
        sessionIds: [session.id],
      }],
    });

    expect(await service.status(invitation.token)).toMatchObject({
      status: 'NONE', canSubscribe: true, sms: false, whatsapp: false,
    });
    expect(await worker.scheduleDue()).toBe(0);
    await service.subscribe({
      token: invitation.token, phone: '+447700900222', sms: true, whatsapp: true,
    });
    expect(await service.status(invitation.token)).toMatchObject({
      status: 'PENDING', sms: false, whatsapp: false,
    });
    expect(await worker.scheduleDue()).toBe(0);
    expect(await service.verify({ token: invitation.token, code: '123456' })).toEqual({
      verified: true,
    });
    expect(await service.status(invitation.token)).toMatchObject({
      status: 'ACTIVE', sms: true, whatsapp: true,
    });
    expect(JSON.stringify(await service.status(invitation.token)))
      .not.toContain('+447700900222');
    expect(await worker.scheduleDue()).toBe(2);
    expect(await worker.scheduleDue()).toBe(0);
    const rows = await db.phonePassDeliveryJob.findMany({
      where: { partyId: guest.id },
    });
    expect(rows).toHaveLength(2);
    expect(rows.map(row => row.channel).sort()).toEqual(['SMS', 'WHATSAPP']);
    expect(JSON.stringify(rows)).not.toContain(invitation.token);
    expect(await worker.processBatch(2)).toBe(2);
    const sent = jest.mocked(provider.sendPass).mock.calls
      .filter(([args]) => args.phone === '+447700900222');
    expect(sent).toHaveLength(2);
    for (const [args] of sent) {
      expect(args.link).toContain('/invite/');
      expect(args.code).toMatch(/^G/);
      expect(args.eventName).toBe('Wedding & Reception');
    }
    expect((await db.phonePassDeliveryJob.count({
      where: { partyId: guest.id, status: 'ACCEPTED' },
    }))).toBe(2);
    const history = await worker.history(owner.id, event.id);
    expect(history).toHaveLength(2);
    expect(history.every(row => row.deliveryState === 'ACCEPTED')).toBe(true);
    const smsJob = rows.find(row => row.channel === 'SMS')!;
    const waJob = rows.find(row => row.channel === 'WHATSAPP')!;
    const accountSid = 'AC' + 'a'.repeat(32);
    const delivered = {
      AccountSid: accountSid, MessageSid: 'SM' + 'b'.repeat(32),
      MessageStatus: 'delivered', To: '+447700900222',
    };
    expect(await hooks.status(delivered)).toEqual({ processed: true });
    expect(await hooks.status(delivered)).toEqual({ processed: false });
    expect(await hooks.status({ ...delivered, MessageStatus: 'sent' }))
      .toEqual({ processed: false }); // An out-of-order callback cannot regress.
    expect(await hooks.status({
      ...delivered, To: '+447700900777', MessageStatus: 'read',
    })).toEqual({ processed: false }); // SID alone does not authorise mutation.
    expect((await db.phonePassDeliveryJob.findUniqueOrThrow({
      where: { id: smsJob.id },
    })).deliveryState).toBe('DELIVERED');

    const failed = {
      AccountSid: accountSid, MessageSid: 'SM' + 'c'.repeat(32),
      MessageStatus: 'undelivered', ErrorCode: '30005',
      To: 'whatsapp:+447700900222',
    };
    expect(await hooks.status(failed)).toEqual({ processed: true });
    expect((await db.phonePassDeliveryJob.findUniqueOrThrow({
      where: { id: waJob.id },
    })).deliveryErrorCode).toBe('30005');
    expect(await hooks.status({ ...failed, MessageStatus: 'delivered' }))
      .toEqual({ processed: false }); // Terminal failure must not regress.

    expect(await hooks.inbound({
      AccountSid: accountSid, MessageSid: 'SM' + 'd'.repeat(32),
      From: '+447700900222',
      To: '+447700900999', Body: 'STOP',
      OptOutType: 'STOP',
    })).toMatchObject({ processed: true, action: 'STOP' });
    expect(await hooks.isSuppressed('+447700900222', 'SMS')).toBe(true);
    expect(await service.status(invitation.token)).toMatchObject({
      status: 'ACTIVE', sms: false, whatsapp: true,
    });
    await expect(service.subscribe({
      token: invitation.token, phone: '+447700900222',
      sms: true, whatsapp: true,
    })).rejects.toThrow(); // STOP cannot be bypassed by an invitation.
    expect(await hooks.inbound({
      AccountSid: accountSid, MessageSid: 'SM' + 'e'.repeat(32),
      From: '+447700900222',
      To: '+447700900999', Body: 'START',
      OptOutType: 'START',
    })).toMatchObject({ processed: true, action: 'START' });
    expect(await hooks.isSuppressed('+447700900222', 'SMS')).toBe(false);
    expect(await hooks.inbound({
      AccountSid: accountSid, MessageSid: 'SM' + 'd'.repeat(32),
      From: '+447700900222', To: '+447700900999',
      Body: 'STOP', OptOutType: 'STOP',
    })).toEqual({ processed: false }); // Old STOP retry after START is ignored.
    expect(await hooks.isSuppressed('+447700900222', 'SMS')).toBe(false);
    // START clears the block, but deliberately does not re-enable SMS consent.
    expect((await service.status(invitation.token)).sms).toBe(false);
    expect(await hooks.inbound({
      AccountSid: accountSid, MessageSid: 'SM' + 'f'.repeat(32),
      From: 'whatsapp:+447700900222',
      To: 'whatsapp:+447700900998', Body: 'STOP',
      OptOutType: 'STOP',
    })).toMatchObject({ processed: true, action: 'STOP' });
    expect(await hooks.isSuppressed('+447700900222', 'WHATSAPP')).toBe(true);
    expect(await service.status(invitation.token)).toMatchObject({
      status: 'UNSUBSCRIBED', sms: false, whatsapp: false,
    });
    const outsider = await db.user.create({ data: {
      email: 's16-stranger-' + tag + '@example.test',
      displayName: 'Outsider', passwordHash: 'fixture',
    } });
    owners.push(outsider.id);
    await expect(worker.history(outsider.id, event.id)).rejects.toThrow();
    await service.unsubscribe(invitation.token);
    expect((await service.status(invitation.token)).status).toBe('UNSUBSCRIBED');
    expect(await worker.scheduleDue()).toBe(0);
  });
});
