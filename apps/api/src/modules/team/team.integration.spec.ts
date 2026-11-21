import { randomUUID } from 'node:crypto';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { GuestsService } from '../guests/guests.service';
import { EmailTemplatesService } from '../email-templates/email-templates.service';
import { defaultEmailTemplate } from '../email-templates/email-template-renderer';
import { TeamAccessService } from './team-access.service';
import { TeamService } from './team.service';

describe('Sprint 12 team RBAC — real PostgreSQL', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const guests = new GuestsService(db, events);
  const access = new TeamAccessService(db);
  const team = new TeamService(db, access);
  const created: string[] = [];
  const original = {
    accountSecret: process.env.ACCOUNT_ACTION_SECRET,
    mode: process.env.EMAIL_DELIVERY_MODE,
    publicUrl: process.env.PUBLIC_WEB_URL,
  };
  beforeAll(async () => {
    process.env.ACCOUNT_ACTION_SECRET = 'team-rbac-integration-unique-signed-invite-secret-12345';
    process.env.EMAIL_DELIVERY_MODE = 'preview';
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
    await db.$connect();
  });
  afterAll(async () => {
    if (created.length) {
      await db.eventTeamMember.deleteMany({
        where: { OR: [
          { userId: { in: created } },
          { invitedById: { in: created } },
        ] },
      });
      await db.user.deleteMany({ where: { id: { in: created } } });
    }
    await db.$disconnect();
    for (const [key, value] of [
      ['ACCOUNT_ACTION_SECRET', original.accountSecret],
      ['EMAIL_DELIVERY_MODE', original.mode],
      ['PUBLIC_WEB_URL', original.publicUrl],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('grants owner/co-management, supervisor roster-only, and revocable invitations', async () => {
    const tag = randomUUID();
    async function account(name: string) {
      const user = await db.user.create({ data: {
        email: name + '-' + tag + '@example.test',
        displayName: name, passwordHash: 'fixture',
        emailVerifiedAt: new Date(),
      } });
      created.push(user.id);
      return user;
    }
    const owner = await account('owner');
    const co = await account('co');
    const supervisor = await account('supervisor');
    const other = await account('outsider');
    const rival = await account('rival');
    const event = await events.create(owner.id, {
      title: 'Family wedding', type: 'WEDDING', timezone: 'Europe/London',
    });
    const foreign = await events.create(rival.id, {
      title: 'Other wedding', type: 'WEDDING', timezone: 'Europe/London',
    });
    const session = await events.createSession(owner.id, event.id, {
      title: 'Wedding ceremony', startsAt: '2027-12-01T11:00:00Z',
    });
    await guests.create(owner.id, event.id, {
      label: 'Example family', guestNames: ['Ada One', 'Zara Two'],
      allowedSeats: 2, contactEmail: 'private@example.test',
      contactPhone: '+441234567890', sessionIds: [session.id],
    });

    // Owner can manage; an outsider and an unaccepted invitation cannot.
    expect(await access.require(owner.id, event.id, 'MANAGE')).toMatchObject({
      ownerId: owner.id, role: 'OWNER',
    });
    await expect(access.require(other.id, event.id, 'ROSTER'))
      .rejects.toThrow(NotFoundException);
    await expect(access.require(co.id, foreign.id, 'MANAGE'))
      .rejects.toThrow(NotFoundException);

    const pendingCo = await team.invite(owner.id, event.id, {
      email: co.email, role: 'CO_ORGANISER',
    });
    expect(pendingCo.previewInvitationUrl!).toContain('/team/accept#token=');
    const coToken = decodeURIComponent(
      new URL(pendingCo.previewInvitationUrl!).hash.slice('#token='.length),
    );
    expect(await team.list(owner.id, event.id)).toMatchObject([
      { email: co.email, status: 'PENDING', role: 'CO_ORGANISER' },
    ]);
    expect(JSON.stringify(await team.list(owner.id, event.id))).not.toContain(coToken);
    await expect(access.require(co.id, event.id, 'MANAGE'))
      .rejects.toThrow(NotFoundException);
    await expect(team.accept(other.id, coToken)).rejects.toThrow(NotFoundException);
    await expect(team.accept(co.id, coToken.slice(0, -1) + '!'))
      .rejects.toThrow(NotFoundException);
    expect(await team.accept(co.id, coToken)).toEqual({
      accepted: true, eventId: event.id, role: 'CO_ORGANISER',
    });
    await expect(team.accept(co.id, coToken)).rejects.toThrow(NotFoundException);
    expect(await access.require(co.id, event.id, 'MANAGE')).toMatchObject({
      ownerId: owner.id, role: 'CO_ORGANISER',
    });
    const shared = await events.list(co.id);
    expect(shared.find(e => e.id === event.id)?.myRole).toBe('CO_ORGANISER');
    expect(shared.some(e => e.id === foreign.id)).toBe(false);

    // A co-organiser may invite supervisors but cannot invite co-organisers.
    await expect(team.invite(co.id, event.id, {
      email: other.email, role: 'CO_ORGANISER',
    })).rejects.toThrow(NotFoundException);
    const pendingSupervisor = await team.invite(co.id, event.id, {
      email: supervisor.email, role: 'SUPERVISOR',
    });
    const supervisorToken = decodeURIComponent(
      new URL(pendingSupervisor.previewInvitationUrl!).hash.slice('#token='.length),
    );
    await expect(access.require(supervisor.id, event.id, 'ROSTER'))
      .rejects.toThrow(NotFoundException);
    expect(await team.accept(supervisor.id, supervisorToken)).toMatchObject({
      accepted: true, role: 'SUPERVISOR',
    });
    expect(await access.require(supervisor.id, event.id, 'ROSTER')).toMatchObject({
      ownerId: owner.id, role: 'SUPERVISOR',
    });
    await expect(access.require(supervisor.id, event.id, 'MANAGE'))
      .rejects.toThrow(NotFoundException);
    await expect(team.list(supervisor.id, event.id)).rejects.toThrow(NotFoundException);
    await expect(team.invite(supervisor.id, event.id, {
      email: other.email, role: 'SUPERVISOR',
    })).rejects.toThrow(NotFoundException);

    const roster = await team.roster(supervisor.id, event.id);
    expect(roster).toHaveLength(1);
    expect(roster[0]).toMatchObject({
      label: 'Example family', invitedNames: ['Ada One', 'Zara Two'],
      acceptedNames: [], status: 'PENDING',
    });
    const exposed = JSON.stringify(roster);
    expect(exposed).not.toContain('private@example.test');
    expect(exposed).not.toContain('+441234567890');
    expect(exposed).not.toContain('tokenHash');
    expect(exposed).not.toContain('invitation');

    // Only owner may revoke co; co may revoke supervisor.
    await expect(team.revoke(co.id, event.id, pendingCo.id))
      .rejects.toThrow(NotFoundException);
    await team.revoke(co.id, event.id, pendingSupervisor.id);
    await expect(access.require(supervisor.id, event.id, 'ROSTER'))
      .rejects.toThrow(NotFoundException);
    await team.revoke(owner.id, event.id, pendingCo.id);
    await expect(access.require(co.id, event.id, 'MANAGE'))
      .rejects.toThrow(NotFoundException);
    expect(await events.list(co.id)).toEqual([]);

    // A revoked role can be reissued but cannot use its old consumed token.
    const renewed = await team.invite(owner.id, event.id, {
      email: co.email, role: 'CO_ORGANISER',
    });
    const renewedToken = decodeURIComponent(
      new URL(renewed.previewInvitationUrl!).hash.slice('#token='.length),
    );
    expect(renewedToken).not.toBe(coToken);
    await expect(team.accept(co.id, coToken)).rejects.toThrow(NotFoundException);
    await expect(team.accept(co.id, renewedToken)).resolves.toMatchObject({
      accepted: true,
    });
    await expect(team.invite(owner.id, event.id, {
      email: co.email, role: 'CO_ORGANISER',
    })).rejects.toThrow(ConflictException);
  });

  it('provisions an unregistered account, emails a safe one-time invitation and activates only after password setup', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({ data: {
      email: 'invite-owner-' + tag + '@example.test',
      displayName: 'Organiser', passwordHash: 'fixture', emailVerifiedAt: new Date(),
    } });
    created.push(owner.id);
    const event = await events.create(owner.id, {
      title: 'Our happy celebration', type: 'WEDDING', timezone: 'Europe/London',
    });
    const eventTemplates = new EmailTemplatesService(db, events);
    await eventTemplates.save(owner.id, event.id, 'TEAM_INVITATION', {
      ...defaultEmailTemplate('TEAM_INVITATION'),
      expectedVersion: 0,
      subject: 'Custom team invite — {{event_name}}',
    });
    const newEmail = 'brand-new-' + tag + '@example.test';
    expect(await db.user.findUnique({ where: { email: newEmail } })).toBeNull();
    const pending = await team.invite(owner.id, event.id, {
      email: newEmail, role: 'SUPERVISOR',
    });
    expect(pending).toMatchObject({
      email: newEmail, status: 'PENDING', emailStatus: 'QUEUED',
    });
    const provisioned = await db.user.findUniqueOrThrow({
      where: { email: newEmail },
    });
    created.push(provisioned.id);
    expect(provisioned.inviteSetupPending).toBe(true);
    expect(provisioned.emailVerifiedAt).toBeNull();
    expect(provisioned.passwordHash).toMatch(/^!invite-only:/);
    const raw = decodeURIComponent(
      new URL(pending.previewInvitationUrl!).hash.slice('#token='.length),
    );
    expect(await team.inspect(raw)).toMatchObject({
      eventName: 'Our happy celebration', role: 'SUPERVISOR',
      requiresSetup: true,
    });
    await expect(access.require(provisioned.id, event.id, 'ROSTER'))
      .rejects.toThrow(NotFoundException);
    await expect(team.accept(provisioned.id, raw))
      .rejects.toThrow(NotFoundException);

    const job = await db.teamInvitationEmailJob.findFirstOrThrow({
      where: { memberId: pending.id },
    });
    expect(job.status).toBe('QUEUED');
    expect(JSON.stringify(job.templateSnapshot)).toContain('TEAM_INVITATION');
    expect(JSON.stringify(job.templateSnapshot)).toContain('Custom team invite');
    // Pending email content is immutable even if the organiser edits the
    // design while this queue item is waiting to be delivered.
    await eventTemplates.save(owner.id, event.id, 'TEAM_INVITATION', {
      ...defaultEmailTemplate('TEAM_INVITATION'),
      expectedVersion: 1,
      subject: 'Changed later — {{event_name}}',
    });
    expect(JSON.stringify(job)).not.toContain(raw);
    const provider = new (await import('../delivery/email-provider')).EmailProvider();
    const worker = new (await import('./team-invitation.worker')).TeamInvitationWorker(db, provider);
    const spy = jest.spyOn(provider, 'send');
    try {
      // Other tests in this suite may have earlier QUEUED team invites.
      // Drain in queue order until this specific job is processed.
      for (let attempt = 0; attempt < 20; attempt++) {
        await worker.processNext();
        const state = await db.teamInvitationEmailJob.findUniqueOrThrow({
          where: { id: job.id }, select: { status: true },
        });
        if (state.status !== 'QUEUED') break;
      }
      const addressed = spy.mock.calls.filter(([email]) => email.to === newEmail);
      expect(addressed).toHaveLength(1);
      expect(addressed[0][0].subject).toBe('Custom team invite — Our happy celebration');
      expect(addressed[0][0].subject).not.toContain('Changed later');
      expect(addressed[0][0].text).toContain('/team/accept#token=');
      expect(addressed[0][0].text).toContain('choose a name and password');
      expect((await db.teamInvitationEmailJob.findUniqueOrThrow({
        where: { id: job.id },
      })).status).toBe('PREVIEWED');
    } finally { jest.restoreAllMocks(); }

    const completed = await team.completeSetup(raw, '  Guest Supervisor  ', 'my-new-passphrase-123');
    expect(completed).toMatchObject({
      accepted: true, email: newEmail, eventId: event.id, role: 'SUPERVISOR',
    });
    const updated = await db.user.findUniqueOrThrow({ where: { id: provisioned.id } });
    expect(updated.inviteSetupPending).toBe(false);
    expect(updated.displayName).toBe('Guest Supervisor');
    expect(updated.emailVerifiedAt).toBeTruthy();
    expect(updated.passwordHash).toMatch(/^\$argon2id/);
    expect(updated.passwordHash).not.toBe('my-new-passphrase-123');
    expect(await team.role(updated.id, event.id)).toMatchObject({
      role: 'SUPERVISOR', canManage: false,
    });
    await expect(team.completeSetup(raw, 'Other', 'another-passphrase-123'))
      .rejects.toThrow(NotFoundException);
    await expect(team.accept(updated.id, raw)).rejects.toThrow(NotFoundException);
  });

  it('enforces expiration and requires a verified recipient account', async () => {
    const tag = randomUUID();
    const owner = await db.user.create({ data: {
      email: 'owner-expiry-' + tag + '@example.test',
      displayName: 'Owner', passwordHash: 'fixture', emailVerifiedAt: new Date(),
    } });
    created.push(owner.id);
    const target = await db.user.create({ data: {
      email: 'target-expiry-' + tag + '@example.test',
      displayName: 'Target', passwordHash: 'fixture',
    } });
    created.push(target.id);
    const event = await events.create(owner.id, {
      title: 'Invite expiry', type: 'OTHER', customType: 'Anniversary', timezone: 'Europe/London',
    });
    const pending = await team.invite(owner.id, event.id, {
      email: target.email, role: 'SUPERVISOR',
    });
    const raw = decodeURIComponent(new URL(pending.previewInvitationUrl!).hash.slice('#token='.length));
    await db.eventTeamMember.update({
      where: { id: pending.id }, data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    await expect(team.accept(target.id, raw)).rejects.toThrow(NotFoundException);
    await db.user.update({
      where: { id: target.id }, data: { emailVerifiedAt: new Date() },
    });
    await expect(access.require(target.id, event.id, 'ROSTER'))
      .rejects.toThrow(NotFoundException);
    // Reissue after expiration rotates the nonce and hash.
    const reissued = await team.invite(owner.id, event.id, {
      email: target.email, role: 'SUPERVISOR',
    });
    expect(reissued.previewInvitationUrl!).not.toBe(pending.previewInvitationUrl!);
  });
});
