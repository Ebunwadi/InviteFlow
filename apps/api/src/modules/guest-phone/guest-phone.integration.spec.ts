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
  const owners: string[] = [];
  const previous = {
    invite: process.env.INVITATION_LINK_SECRET,
    mode: process.env.PHONE_MESSAGING_MODE,
    url: process.env.PUBLIC_WEB_URL,
    email: process.env.EMAIL_DELIVERY_MODE,
    from: process.env.TWILIO_SMS_FROM,
    sid: process.env.TWILIO_WHATSAPP_PASS_CONTENT_SID,
    whatsapp: process.env.TWILIO_WHATSAPP_FROM,
  };

  beforeAll(async () => {
    process.env.INVITATION_LINK_SECRET = 'sprint16-phone-invitation-key-1234567890123456789';
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
    process.env.EMAIL_DELIVERY_MODE = 'preview';
    process.env.PHONE_MESSAGING_MODE = 'twilio';
    process.env.TWILIO_SMS_FROM = '+447700900999';
    process.env.TWILIO_WHATSAPP_FROM = '+447700900998';
    process.env.TWILIO_WHATSAPP_PASS_CONTENT_SID = 'HX' + 'a'.repeat(32);
    jest.spyOn(provider, 'beginVerification').mockResolvedValue(undefined);
    jest.spyOn(provider, 'checkVerification').mockResolvedValue(true);
    jest.spyOn(provider, 'sendPass').mockResolvedValue({ providerId: 'SM' + 'b'.repeat(32) });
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
    await db.$disconnect();
    for (const [key, value] of [
      ['INVITATION_LINK_SECRET', previous.invite],
      ['PHONE_MESSAGING_MODE', previous.mode],
      ['PUBLIC_WEB_URL', previous.url],
      ['EMAIL_DELIVERY_MODE', previous.email],
      ['TWILIO_SMS_FROM', previous.from],
      ['TWILIO_WHATSAPP_PASS_CONTENT_SID', previous.sid],
      ['TWILIO_WHATSAPP_FROM', previous.whatsapp],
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
