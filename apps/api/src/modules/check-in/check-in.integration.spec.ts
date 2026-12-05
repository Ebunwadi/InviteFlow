import { randomBytes, randomUUID } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EventsService } from '../events/events.service';
import { DesignsService } from '../design/designs.service';
import { GuestsService } from '../guests/guests.service';
import { RsvpService } from '../rsvp/rsvp.service';
import { TeamAccessService } from '../team/team-access.service';
import { CheckInService } from './check-in.service';
import { OfflineGateService } from './offline-gate.service';

describe('Sprint 13 QR, special code and individual admissions — PostgreSQL', () => {
  const db = new PrismaService();
  const events = new EventsService(db);
  const designs = new DesignsService(db, events);
  const guests = new GuestsService(db, events);
  const rsvp = new RsvpService(db, events);
  const access = new TeamAccessService(db);
  const gate = new CheckInService(db, access);
  const offline = new OfflineGateService(db, access);
  const users: string[] = [];
  const previous = process.env.INVITATION_LINK_SECRET;

  beforeAll(async () => {
    process.env.INVITATION_LINK_SECRET =
      'sprint-13-qr-gate-signing-secret-test-only-1234567890';
    await db.$connect();
  });
  afterAll(async () => {
    if (users.length) {
      const owned = await db.event.findMany({
        where: { ownerId: { in: users } },
        select: { sessions: { select: { id: true } } },
      });
      const sessionIds = owned.flatMap(e => e.sessions.map(s => s.id));
      if (sessionIds.length) {
        await db.checkInAudit.deleteMany({
          where: { sessionId: { in: sessionIds } },
        });
        await db.checkInRecord.deleteMany({
          where: { sessionId: { in: sessionIds } },
        });
        await db.rsvpSessionAttendance.deleteMany({
          where: { sessionId: { in: sessionIds } },
        });
      }
      await db.eventTeamMember.deleteMany({
        where: { userId: { in: users } },
      });
      await db.user.deleteMany({ where: { id: { in: users } } });
    }
    await db.$disconnect();
    if (previous === undefined) delete process.env.INVITATION_LINK_SECRET;
    else process.env.INVITATION_LINK_SECRET = previous;
  });

  it('releases passes at 48h, scans only the correct session and audits unique admissions', async () => {
    const tag = randomUUID();
    async function person(role: string) {
      const user = await db.user.create({
        data: {
          email: 'gate-' + role + '-' + tag + '@example.test',
          displayName: role, passwordHash: 'fixture',
          emailVerifiedAt: new Date(),
        },
      });
      users.push(user.id);
      return user;
    }
    const owner = await person('owner');
    const supervisor = await person('supervisor');
    const outsider = await person('outsider');
    const otherOwner = await person('other');
    const startsAt = new Date(Date.now() + 3 * 60 * 60_000);
    const endsAt = new Date(startsAt.getTime() + 60 * 60_000);
    const farFuture = new Date(Date.now() + 6 * 24 * 60 * 60_000);
    const event = await events.create(owner.id, {
      title: 'Our happy day', type: 'WEDDING', timezone: 'Europe/London',
    });
    const ceremony = await events.createSession(owner.id, event.id, {
      title: 'Ceremony', startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(), venueName: 'Village Hall',
    });
    const later = await events.createSession(owner.id, event.id, {
      title: 'After-party', startsAt: farFuture.toISOString(),
    });
    const family = await guests.create(owner.id, event.id, {
      label: 'The Okafor family', guestNames: ['Ada Okafor'], allowedSeats: 2,
      sessionIds: [ceremony.id, later.id],
      contactEmail: 'private@example.test',
    });
    await events.publish(owner.id, event.id);
    await designs.save(owner.id, event.id, {
      templateKey: 'modern', headline: 'You are invited',
      message: 'Please join us.', accentColor: '#315c4a',
    });
    await designs.publish(owner.id, event.id);
    const issued = await guests.issue(owner.id, event.id, family.id);
    // Make one named guest plus one accept ceremony; only Ada attends later.
    await rsvp.submit({
      token: issued.token, submissionId: randomUUID(), expectedRevision: 0,
      status: 'ATTENDING',
      attendees: [
        { guestId: family.guests[0].id, name: 'Ada Okafor',
          sessionIds: [ceremony.id, later.id] },
        { name: 'Plus One', sessionIds: [ceremony.id] },
      ],
    });

    // Supervisor explicitly has only a ROSTER role; event manager endpoints
    // stay inaccessible, while the check-in API authorises the gate.
    await db.eventTeamMember.create({
      data: {
        eventId: event.id, userId: supervisor.id, invitedById: owner.id,
        role: 'SUPERVISOR', status: 'ACTIVE',
        inviteNonce: randomBytes(32).toString('base64url'),
        inviteHash: 'a'.repeat(64),
        expiresAt: new Date(Date.now() + 7 * 86400000),
        acceptedAt: new Date(),
      },
    });
    const sessions = await gate.sessions(supervisor.id, event.id);
    expect(sessions.sessions).toHaveLength(2);
    expect(sessions.sessions.find(s => s.id === ceremony.id)).toMatchObject({
      accepted: 2, checkedIn: 0, entryOpen: true,
    });
    expect(sessions.sessions.find(s => s.id === later.id)?.entryOpen).toBe(false);
    await expect(gate.sessions(outsider.id, event.id)).rejects.toThrow(NotFoundException);
    const rollCall = await gate.rollCall(supervisor.id, event.id, ceremony.id);
    expect(rollCall.guests).toHaveLength(2);
    expect(rollCall.guests.map(row => row.name)).toContain('Plus One');
    expect(rollCall.guests.every(row => row.alreadyCheckedAt === null)).toBe(true);
    const rosterText = JSON.stringify(rollCall);
    expect(rosterText).not.toContain('private@example.test');
    expect(rosterText).not.toContain(issued.token);
    expect(rosterText).not.toContain('qrHash');
    await expect(gate.rollCall(outsider.id, event.id, ceremony.id))
      .rejects.toThrow(NotFoundException);
    await expect(gate.rollCall(supervisor.id, event.id, randomUUID()))
      .rejects.toThrow(NotFoundException);

    // An authenticated snapshot can preload pass hashes for local matching.
    // It never contains bearer secrets or contact information.
    const manifest = await offline.manifest(supervisor.id, event.id, ceremony.id);
    expect(manifest.passes).toHaveLength(1);
    expect(manifest.passes[0].attendees.map(a => a.name))
      .toEqual(expect.arrayContaining(['Ada Okafor', 'Plus One']));
    expect(manifest.passes[0].qrHash).toMatch(/^[a-f0-9]{64}$/);
    expect(manifest.passes[0].codeHash).toMatch(/^[a-f0-9]{64}$/);
    expect(manifest.passes[0].attendees.every(a => a.alreadyCheckedIn === false)).toBe(true);
    const encoded = JSON.stringify(manifest);
    expect(encoded).not.toContain('private@example.test');
    expect(encoded).not.toContain(issued.token);
    await expect(offline.manifest(outsider.id, event.id, ceremony.id))
      .rejects.toThrow(NotFoundException);
    await expect(offline.manifest(supervisor.id, event.id, randomUUID()))
      .rejects.toThrow(NotFoundException);
    const ticket = await gate.guestPasses(issued.token);
    const current = ticket.passes.find(s => s.sessionId === ceremony.id)!;
    const upcoming = ticket.passes.find(s => s.sessionId === later.id)!;
    expect(current.released).toBe(true);
    expect(current.qr).toMatch(/^C1\./);
    expect(current.code).toMatch(/^G/);
    expect(current.attendeeNames).toEqual(['Ada Okafor', 'Plus One']);
    expect(upcoming.released).toBe(false);
    expect(upcoming.qr).toBeUndefined();
    const repeated = await gate.guestPasses(issued.token);
    expect(repeated.passes[0].qr).toBe(current.qr);

    const view = await gate.lookUp(supervisor.id, event.id, {
      sessionId: ceremony.id, credential: current.qr!,
    });
    expect(view.partyLabel).toBe('The Okafor family');
    expect(view.attendees).toHaveLength(2);
    expect(JSON.stringify(view)).not.toContain('private@example.test');
    expect(view.attendees.every(a => a.checkedAt === null)).toBe(true);
    const byCode = await gate.lookUp(supervisor.id, event.id, {
      sessionId: ceremony.id, credential: current.code!.slice(0, 5) +
        '-' + current.code!.slice(5).toLowerCase(),
    });
    expect(byCode.passId).toBe(view.passId);
    await expect(gate.lookUp(supervisor.id, event.id, {
      sessionId: later.id, credential: current.qr!,
    })).rejects.toThrow(NotFoundException);
    await expect(gate.lookUp(otherOwner.id, event.id, {
      sessionId: ceremony.id, credential: current.qr!,
    })).rejects.toThrow(NotFoundException);
    await expect(gate.lookUp(supervisor.id, event.id, {
      sessionId: ceremony.id, credential: current.qr!.slice(0, -1) + '!',
    })).rejects.toThrow(NotFoundException);

    const adaId = view.attendees.find(a => a.name === 'Ada Okafor')!.id;
    const plusId = view.attendees.find(a => a.name === 'Plus One')!.id;
    const entered = await gate.admit(supervisor.id, event.id, {
      sessionId: ceremony.id, credential: current.code!, attendeeId: adaId,
    });
    expect(entered).toMatchObject({ admitted: true, alreadyCheckedIn: false });
    // Replaying a scan never adds a second admission (only Ada, not Plus One).
    const duplicate = await gate.admit(supervisor.id, event.id, {
      sessionId: ceremony.id, credential: current.qr!, attendeeId: adaId,
    });
    expect(duplicate).toMatchObject({ admitted: false, alreadyCheckedIn: true });
    expect(await db.checkInRecord.count({ where: { sessionId: ceremony.id } })).toBe(1);
    const updatedRollCall = await gate.rollCall(supervisor.id, event.id, ceremony.id);
    expect(updatedRollCall.guests.find(row => row.name === 'Ada Okafor')?.alreadyCheckedAt)
      .not.toBeNull();
    expect(updatedRollCall.guests.find(row => row.name === 'Plus One')?.alreadyCheckedAt)
      .toBeNull();
    expect((await gate.lookUp(supervisor.id, event.id, {
      sessionId: ceremony.id, credential: current.qr!,
    })).attendees.find(a => a.id === plusId)?.checkedAt).toBeNull();
    expect((await gate.sessions(supervisor.id, event.id)).sessions[0].checkedIn).toBe(1);
    const afterOffline = await offline.manifest(supervisor.id, event.id, ceremony.id);
    expect(afterOffline.passes[0].attendees.find(a => a.name === 'Ada Okafor')?.alreadyCheckedIn)
      .toBe(true);
    await expect(gate.admit(supervisor.id, event.id, {
      sessionId: later.id, credential: current.qr!, attendeeId: adaId,
    })).rejects.toThrow(NotFoundException);

    // Supervisors cannot reverse: only owner/co-organiser with an audit reason.
    await expect(gate.reverse(supervisor.id, event.id, {
      sessionId: ceremony.id, credential: current.qr!, attendeeId: adaId,
      reason: 'Wrong entry',
    })).rejects.toThrow(NotFoundException);
    expect(await gate.reverse(owner.id, event.id, {
      sessionId: ceremony.id, credential: current.qr!, attendeeId: adaId,
      reason: 'Security mistakenly marked the guest as present',
    })).toEqual({ reversed: true });
    expect(await db.checkInRecord.count({ where: { sessionId: ceremony.id } })).toBe(0);
    expect(await db.checkInAudit.findMany({
      where: { sessionId: ceremony.id }, orderBy: { recordedAt: 'asc' },
    })).toMatchObject([
      { actorId: supervisor.id, attendeeId: adaId, action: 'CHECKED_IN' },
      { actorId: owner.id, attendeeId: adaId, action: 'REVERSED' },
    ]);
    expect((await gate.admit(supervisor.id, event.id, {
      sessionId: ceremony.id, credential: current.qr!, attendeeId: adaId,
    })).admitted).toBe(true);
    expect(await db.checkInAudit.count({
      where: { sessionId: ceremony.id },
    })).toBe(3);

    // Revoked invitations invalidate QR and special code on the gate.
    await guests.revoke(owner.id, event.id, family.id);
    await expect(gate.lookUp(supervisor.id, event.id, {
      sessionId: ceremony.id, credential: current.qr!,
    })).rejects.toThrow(NotFoundException);
    await expect(gate.guestPasses(issued.token)).rejects.toThrow(NotFoundException);
  });
});
