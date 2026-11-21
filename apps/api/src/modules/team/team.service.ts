import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { normaliseEmail } from '../auth/auth.utils';
import { deliveryMode, publicInvitationUrl } from '../delivery/email-provider';
import {
  defaultEmailTemplate, snapshotEmailTemplate,
} from '../email-templates/email-template-renderer';
import { TeamAccessService } from './team-access.service';
import { newTeamNonce, parseTeamInviteToken, teamInvitationToken, teamInviteHash } from './team-invite-token';
import type { InviteTeamMemberDto } from './dto/team-invite.dto';

const EXPIRY_MS = 7 * 24 * 60 * 60_000;
const unavailable = () => new NotFoundException('Invitation link invalid or expired');

/**
 * Invitations are delivered by durable email jobs, and only the verified
 * mailbox holder can activate a provisional account. An invited person does
 * not need a pre-existing InviteFlow account.
 */
@Injectable()
export class TeamService {
  constructor(
    private readonly db: PrismaService, private readonly access: TeamAccessService,
  ) {}

  async role(userId: string, eventId: string) {
    const details = await this.access.require(userId, eventId, 'ROSTER');
    return { role: details.role, canManage: details.role !== 'SUPERVISOR',
      canInviteCoOrganiser: details.role === 'OWNER',
      canInviteSupervisor: details.role !== 'SUPERVISOR' };
  }

  async list(userId: string, eventId: string) {
    await this.access.require(userId, eventId, 'MANAGE');
    const rows = await this.db.eventTeamMember.findMany({
      where: { eventId },
      include: {
        user: { select: { email: true, displayName: true, inviteSetupPending: true } },
        emailJobs: {
          orderBy: { createdAt: 'desc' }, take: 1,
          select: { status: true, acceptedAt: true, errorCode: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(row => ({
      id: row.id, role: row.role, status: row.status,
      displayName: row.user.inviteSetupPending ? 'Awaiting account setup' : row.user.displayName,
      email: row.user.email, needsSetup: row.user.inviteSetupPending,
      emailStatus: row.emailJobs[0]?.status ?? null,
      invitedAt: row.createdAt, expiresAt: row.expiresAt,
      acceptedAt: row.acceptedAt, revokedAt: row.revokedAt,
    }));
  }

  async invite(userId: string, eventId: string, dto: InviteTeamMemberDto) {
    const email = normaliseEmail(dto.email);
    // The sender's real delivery mode and origin are validated BEFORE
    // provisioning an account, so a bad SMTP/URL setup leaves no orphan user.
    const origin = new URL(publicInvitationUrl('origin-check')).origin;
    const created = await this.db.$transaction(async tx => {
      const access = await this.access.require(userId, eventId, 'MANAGE', tx);
      if (access.role !== 'OWNER' && dto.role !== 'SUPERVISOR') {
        throw new NotFoundException('Only the organiser can invite co-organisers');
      }
      const event = await tx.event.findUniqueOrThrow({
        where: { id: eventId }, select: { title: true },
      });
      // An unregistered address receives a harmless, unloginable account.
      // The user chooses their own name/password after clicking the email.
      let account = await tx.user.findUnique({ where: { email } });
      if (!account) {
        account = await tx.user.create({
          data: {
            email, displayName: 'Invited team member',
            passwordHash: '!invite-only:' + randomBytes(32).toString('hex'),
            inviteSetupPending: true, emailVerifiedAt: null,
          },
        });
      }
      if (account.id === access.ownerId) {
        throw new ConflictException('The event owner is already the organiser');
      }
      const existing = await tx.eventTeamMember.findUnique({
        where: { eventId_userId: { eventId, userId: account.id } },
      });
      if (existing?.status === 'ACTIVE') {
        throw new ConflictException('This account is already an active team member');
      }
      const id = existing?.id ?? randomUUID();
      const nonce = newTeamNonce();
      const token = teamInvitationToken(id, nonce);
      const hash = teamInviteHash(token);
      const template = await tx.eventEmailTemplate.findFirst({
        where: { eventId, purpose: 'TEAM_INVITATION', isActive: true },
      });
      const snapshot = snapshotEmailTemplate('TEAM_INVITATION',
        template?.version ?? 0, template ?? defaultEmailTemplate('TEAM_INVITATION'));
      const data = {
        role: dto.role, status: 'PENDING' as const,
        invitedById: userId, inviteNonce: nonce, inviteHash: hash,
        expiresAt: new Date(Date.now() + EXPIRY_MS),
        acceptedAt: null, revokedAt: null,
      };
      if (existing) {
        await tx.eventTeamMember.update({ where: { id }, data });
        // Old queued mail must not deliver a superseded invite.
        await tx.teamInvitationEmailJob.updateMany({
          where: { memberId: id, status: 'QUEUED' },
          data: { status: 'CANCELLED', errorCode: 'INVITE_REPLACED' },
        });
      } else {
        await tx.eventTeamMember.create({
          data: { id, eventId, userId: account.id, ...data },
        });
      }
      await tx.teamInvitationEmailJob.create({
        data: {
          memberId: id, inviteHash: hash, recipient: email,
          templateSnapshot: snapshot as unknown as Prisma.InputJsonValue,
        },
      });
      return { id, recipient: email, role: dto.role, token, eventTitle: event.title };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    // Never return a live bearer invitation in Gmail/Resend mode: it is sent
    // privately by the worker. PREVIEW mode permits a localhost test link.
    const testUrl = new URL('/team/accept#token=' + encodeURIComponent(created.token), origin).toString();
    return {
      id: created.id, email: created.recipient, role: created.role,
      status: 'PENDING' as const, emailStatus: 'QUEUED' as const,
      ...(deliveryMode() === 'preview' ? { previewInvitationUrl: testUrl } : {}),
    };
  }

  private async pending(token: string) {
    const parsed = parseTeamInviteToken(token);
    if (!parsed) throw unavailable();
    const invite = await this.db.eventTeamMember.findUnique({
      where: { id: parsed.id },
      include: {
        user: {
          select: { email: true, inviteSetupPending: true, emailVerifiedAt: true },
        },
        event: { select: { title: true } },
      },
    });
    if (!invite || invite.status !== 'PENDING' ||
        invite.inviteHash !== parsed.tokenHash || invite.expiresAt <= new Date()) {
      throw unavailable();
    }
    return invite;
  }

  /** A read-only POST. No account/membership state changes on email link open. */
  async inspect(token: string) {
    const invite = await this.pending(token);
    return {
      eventName: invite.event.title, role: invite.role,
      requiresSetup: invite.user.inviteSetupPending,
      requiresEmailVerification: !invite.user.inviteSetupPending &&
        !invite.user.emailVerifiedAt,
    };
  }

  async accept(userId: string, token: string) {
    const parsed = parseTeamInviteToken(token);
    if (!parsed) throw unavailable();
    return this.db.$transaction(async tx => {
      const invite = await tx.eventTeamMember.findUnique({
        where: { id: parsed.id },
        include: { user: {
          select: { emailVerifiedAt: true, inviteSetupPending: true },
        } },
      });
      if (!invite || invite.userId !== userId ||
          invite.status !== 'PENDING' || invite.inviteHash !== parsed.tokenHash ||
          invite.expiresAt <= new Date() || !invite.user.emailVerifiedAt ||
          invite.user.inviteSetupPending) throw unavailable();
      const changed = await tx.eventTeamMember.updateMany({
        where: {
          id: invite.id, userId, status: 'PENDING',
          inviteHash: parsed.tokenHash, expiresAt: { gt: new Date() },
        },
        data: { status: 'ACTIVE', acceptedAt: new Date() },
      });
      if (!changed.count) throw new ConflictException('Invitation changed. Please reload');
      return { accepted: true, eventId: invite.eventId, role: invite.role };
    });
  }

  /**
   * Only for accounts provisioned by an email invitation. The signed token
   * proves access to the invited mailbox. No arbitrary existing account
   * can have its name/password overwritten through this endpoint.
   */
  async completeSetup(token: string, displayName: string, password: string) {
    const invite = await this.pending(token);
    if (!invite.user.inviteSetupPending) throw unavailable();
    const name = displayName.trim();
    if (name.length < 2) throw new BadRequestException('Enter your full name');
    const hash = await argon2.hash(password, { type: argon2.argon2id });
    const parsed = parseTeamInviteToken(token);
    if (!parsed) throw unavailable();
    return this.db.$transaction(async tx => {
      const current = await tx.eventTeamMember.findUnique({
        where: { id: parsed.id },
        include: { user: { select: { inviteSetupPending: true, email: true } } },
      });
      if (!current || current.status !== 'PENDING' ||
          current.inviteHash !== parsed.tokenHash ||
          current.expiresAt <= new Date() || !current.user.inviteSetupPending) {
        throw unavailable();
      }
      const now = new Date();
      const changed = await tx.user.updateMany({
        where: { id: current.userId, inviteSetupPending: true },
        data: {
          displayName: name, passwordHash: hash, emailVerifiedAt: now,
          inviteSetupPending: false,
        },
      });
      if (!changed.count) throw unavailable();
      const activated = await tx.eventTeamMember.updateMany({
        where: {
          id: current.id, status: 'PENDING', inviteHash: parsed.tokenHash,
          expiresAt: { gt: now },
        },
        data: { status: 'ACTIVE', acceptedAt: now },
      });
      if (!activated.count) throw unavailable();
      // The controller issues an HttpOnly session cookie after the commit.
      return {
        accepted: true, userId: current.userId, email: current.user.email,
        eventId: current.eventId, role: current.role,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async revoke(userId: string, eventId: string, memberId: string) {
    return this.db.$transaction(async tx => {
      const requester = await this.access.require(userId, eventId, 'MANAGE', tx);
      const member = await tx.eventTeamMember.findFirst({
        where: { eventId, id: memberId },
      });
      if (!member) throw new NotFoundException('Team member not found');
      if (requester.role !== 'OWNER' && member.role !== 'SUPERVISOR') {
        throw new NotFoundException('Only the organiser can remove a co-organiser');
      }
      await tx.eventTeamMember.updateMany({
        where: { id: memberId, eventId, status: { not: 'REVOKED' } },
        data: { status: 'REVOKED', revokedAt: new Date(), acceptedAt: null },
      });
      await tx.teamInvitationEmailJob.updateMany({
        where: { memberId, status: 'QUEUED' },
        data: { status: 'CANCELLED', errorCode: 'INVITE_REVOKED' },
      });
      return { revoked: true };
    });
  }

  /** A limited, contact-free roster is the supervisor's *only* guest read. */
  async roster(userId: string, eventId: string) {
    await this.access.require(userId, eventId, 'ROSTER');
    const parties = await this.db.guestParty.findMany({
      where: { eventId },
      select: {
        id: true, label: true,
        guests: { select: { id: true, fullName: true }, orderBy: { createdAt: 'asc' } },
        rsvp: {
          select: {
            status: true,
            attendees: { select: { guestId: true, fullName: true } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return parties.map(party => ({
      id: party.id, label: party.label,
      status: party.rsvp?.status ?? 'PENDING',
      invitedNames: party.guests.map(g => g.fullName),
      acceptedNames: party.rsvp?.status === 'ATTENDING'
        ? party.rsvp.attendees.map(g => g.fullName) : [],
    }));
  }
}
