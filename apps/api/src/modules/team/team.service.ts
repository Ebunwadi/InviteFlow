import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { normaliseEmail } from '../auth/auth.utils';
import { publicInvitationUrl } from '../delivery/email-provider';
import { TeamAccessService } from './team-access.service';
import { newTeamNonce, parseTeamInviteToken, teamInvitationToken, teamInviteHash } from './team-invite-token';
import type { InviteTeamMemberDto } from './dto/team-invite.dto';

const EXPIRY_MS = 7 * 24 * 60 * 60_000;

/** Account-bound, explicit invitation and least-privilege team membership. */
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
      include: { user: { select: { email: true, displayName: true } } },
      orderBy: { createdAt: 'asc' },
    });
    // Do not return an invitation token, the nonce, or its verifier hash.
    return rows.map(row => ({
      id: row.id, role: row.role, status: row.status,
      displayName: row.user.displayName, email: row.user.email,
      invitedAt: row.createdAt, expiresAt: row.expiresAt,
      acceptedAt: row.acceptedAt, revokedAt: row.revokedAt,
    }));
  }

  async invite(userId: string, eventId: string, dto: InviteTeamMemberDto) {
    const email = normaliseEmail(dto.email);
    const result = await this.db.$transaction(async tx => {
      const access = await this.access.require(userId, eventId, 'MANAGE', tx);
      if (access.role !== 'OWNER' && dto.role !== 'SUPERVISOR') {
        throw new NotFoundException('Only the organiser can invite co-organisers');
      }
      const user = await tx.user.findUnique({ where: { email } });
      if (!user) {
        throw new BadRequestException(
          'Ask this person to register an InviteFlow account before inviting them',
        );
      }
      if (!user.emailVerifiedAt) {
        throw new ConflictException('This person must verify their account email first');
      }
      if (user.id === access.ownerId) {
        throw new ConflictException('The event owner is already the organiser');
      }
      const existing = await tx.eventTeamMember.findUnique({
        where: { eventId_userId: { eventId, userId: user.id } },
      });
      // An existing ACTIVE membership is never silently upgraded. The owner
      // must revoke it first; all new invitations require recipient acceptance.
      if (existing?.status === 'ACTIVE') {
        throw new ConflictException('This account is already an active team member');
      }
      const id = existing?.id ?? randomUUID();
      const nonce = newTeamNonce();
      const token = teamInvitationToken(id, nonce);
      const data = {
        role: dto.role,
        status: 'PENDING' as const,
        invitedById: userId, inviteNonce: nonce, inviteHash: teamInviteHash(token),
        expiresAt: new Date(Date.now() + EXPIRY_MS),
        acceptedAt: null, revokedAt: null,
      };
      if (existing) {
        await tx.eventTeamMember.update({ where: { id }, data });
      } else {
        await tx.eventTeamMember.create({
          data: { id, eventId, userId: user.id, ...data },
        });
      }
      return { token, id, role: dto.role, email: user.email };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    // An invitation token is returned *only* at creation time.
    // The organiser shares it privately; the recipient signs into the exact
    // registered account before accepting. Never store or log this URL.
    const origin = new URL(publicInvitationUrl('origin-check')).origin;
    const url = new URL('/team/accept#token=' + encodeURIComponent(result.token), origin);
    return { id: result.id, email: result.email, role: result.role,
      status: 'PENDING', invitationUrl: url.toString() };
  }

  async accept(userId: string, token: string) {
    const parsed = parseTeamInviteToken(token);
    if (!parsed) throw new NotFoundException('Invitation link invalid or expired');
    return this.db.$transaction(async tx => {
      const invite = await tx.eventTeamMember.findUnique({
        where: { id: parsed.id },
        include: { user: { select: { emailVerifiedAt: true } } },
      });
      if (!invite || invite.userId !== userId ||
          invite.status !== 'PENDING' || invite.inviteHash !== parsed.tokenHash ||
          invite.expiresAt <= new Date() || !invite.user.emailVerifiedAt) {
        throw new NotFoundException('Invitation link invalid, expired, or for another account');
      }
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
