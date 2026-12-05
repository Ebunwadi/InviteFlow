import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { TeamAccessService } from '../team/team-access.service';
import { safeCsv } from '../planning/planning.service';
import { deliveryMode } from '../delivery/email-provider';

type Channel = 'INVITATION_EMAIL' | 'PASS_EMAIL' | 'CAMPAIGN_EMAIL' | 'SMS' | 'WHATSAPP';
type Issue = {
  id: string;
  channel: Channel;
  status: string;
  party: string;
  code: string | null;
  recordedAt: Date;
  action: 'RETRY_FAILED_EMAIL' | 'INVESTIGATE';
};

/**
 * Read-only operational summary. Never retries uncertain sends automatically,
 * leaks a private invitation/pass, or claims provider acceptance = delivery.
 * The sender's existing verified-FAILED-only retry route is reused by the UI.
 */
@Injectable()
export class EventOperationsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: TeamAccessService,
  ) {}

  async summary(actorId: string, eventId: string) {
    await this.access.require(actorId, eventId, 'MANAGE');
    const scoped = { party: { eventId } };
    const bad = ['FAILED', 'REVIEW'] as const;
    const [invitationCounts, passCounts, campaignCounts, phoneCounts,
      phoneReceipts, invitations, passes, campaigns, phone,
      sessions, event] = await Promise.all([
      this.db.emailDelivery.groupBy({
        by: ['status'], where: scoped, _count: { _all: true },
      }),
      this.db.checkInDeliveryJob.groupBy({
        by: ['status'], where: scoped, _count: { _all: true },
      }),
      this.db.guestCampaignJob.groupBy({
        by: ['status'], where: scoped, _count: { _all: true },
      }),
      this.db.phonePassDeliveryJob.groupBy({
        by: ['channel', 'status'], where: scoped, _count: { _all: true },
      }),
      this.db.phonePassDeliveryJob.groupBy({
        by: ['channel', 'deliveryState'],
        where: { party: { eventId }, deliveryState: { not: null } },
        _count: { _all: true },
      }),
      this.db.emailDelivery.findMany({
        where: { party: { eventId }, status: { in: [...bad] } },
        select: {
          id: true, status: true, errorCode: true, updatedAt: true,
          party: { select: { label: true } },
        },
        orderBy: { updatedAt: 'desc' }, take: 12,
      }),
      this.db.checkInDeliveryJob.findMany({
        where: { party: { eventId }, status: { in: [...bad] } },
        select: {
          id: true, status: true, errorCode: true, updatedAt: true,
          party: { select: { label: true } },
        },
        orderBy: { updatedAt: 'desc' }, take: 12,
      }),
      this.db.guestCampaignJob.findMany({
        where: { party: { eventId }, status: { in: [...bad] } },
        select: {
          id: true, status: true, errorCode: true, updatedAt: true,
          party: { select: { label: true } },
        },
        orderBy: { updatedAt: 'desc' }, take: 12,
      }),
      this.db.phonePassDeliveryJob.findMany({
        where: { party: { eventId },
          OR: [
            { status: { in: [...bad] } },
            { deliveryState: { in: ['FAILED', 'UNDELIVERED'] } },
          ],
        },
        select: {
          id: true, status: true, channel: true, errorCode: true,
          deliveryState: true, deliveryErrorCode: true, updatedAt: true,
          party: { select: { label: true } },
        },
        orderBy: { updatedAt: 'desc' }, take: 20,
      }),
      this.db.eventSession.findMany({
        where: { eventId },
        select: { id: true, title: true, startsAt: true },
        orderBy: { startsAt: 'asc' },
      }),
      this.db.event.findUnique({
        where: { id: eventId },
        select: { title: true, status: true },
      }),
    ]);

    const issueList: Issue[] = [
      ...invitations.map(j => ({
        id: j.id, channel: 'INVITATION_EMAIL' as const, status: j.status,
        code: j.errorCode, party: j.party.label, recordedAt: j.updatedAt,
        action: j.status === 'FAILED' ?
          'RETRY_FAILED_EMAIL' as const : 'INVESTIGATE' as const,
      })),
      ...passes.map(j => ({
        id: j.id, channel: 'PASS_EMAIL' as const, status: j.status,
        code: j.errorCode, party: j.party.label, recordedAt: j.updatedAt,
        action: 'INVESTIGATE' as const,
      })),
      ...campaigns.map(j => ({
        id: j.id, channel: 'CAMPAIGN_EMAIL' as const, status: j.status,
        code: j.errorCode, party: j.party.label, recordedAt: j.updatedAt,
        action: 'INVESTIGATE' as const,
      })),
      ...phone.map(j => ({
        id: j.id, channel: j.channel, status: j.deliveryState === 'FAILED' ||
          j.deliveryState === 'UNDELIVERED' ? j.deliveryState : j.status,
        code: j.deliveryErrorCode ?? j.errorCode,
        party: j.party.label, recordedAt: j.updatedAt,
        action: 'INVESTIGATE' as const,
      })),
    ].sort((a, b) => b.recordedAt.getTime() - a.recordedAt.getTime()).slice(0, 45);

    const counts = {
      INVITATION_EMAIL: Object.fromEntries(invitationCounts.map(r => [r.status, r._count._all])),
      PASS_EMAIL: Object.fromEntries(passCounts.map(r => [r.status, r._count._all])),
      CAMPAIGN_EMAIL: Object.fromEntries(campaignCounts.map(r => [r.status, r._count._all])),
      SMS: Object.fromEntries(phoneCounts.filter(r => r.channel === 'SMS')
        .map(r => [r.status, r._count._all])),
      WHATSAPP: Object.fromEntries(phoneCounts.filter(r => r.channel === 'WHATSAPP')
        .map(r => [r.status, r._count._all])),
    };
    const phoneDeliveryReceipts = {
      SMS: Object.fromEntries(phoneReceipts.filter(r => r.channel === 'SMS')
        .map(r => [r.deliveryState ?? 'UNKNOWN', r._count._all])),
      WHATSAPP: Object.fromEntries(phoneReceipts.filter(r => r.channel === 'WHATSAPP')
        .map(r => [r.deliveryState ?? 'UNKNOWN', r._count._all])),
    };

    const sessionAttendance = await Promise.all(sessions.map(async session => ({
      id: session.id, title: session.title, startsAt: session.startsAt,
      accepted: await this.db.rsvpSessionAttendance.count({
        where: {
          sessionId: session.id,
          attendee: { rsvp: { status: 'ATTENDING' } },
        },
      }),
      checkedIn: await this.db.checkInRecord.count({
        where: { sessionId: session.id },
      }),
    })));

    return {
      eventName: event?.title ?? 'Event', eventStatus: event?.status ?? 'DRAFT',
      generatedAt: new Date(),
      counts, phoneDeliveryReceipts,
      issues: issueList, sessions: sessionAttendance,
      workerConfiguration: {
        email: process.env.EMAIL_WORKER_ENABLED === 'true',
        passEmail: process.env.EMAIL_WORKER_ENABLED === 'true',
        campaigns: process.env.EMAIL_WORKER_ENABLED === 'true',
        phone: process.env.PHONE_WORKER_ENABLED === 'true' &&
          process.env.PHONE_MESSAGING_MODE === 'twilio',
        safeResendRetry: deliveryMode() === 'resend' &&
          process.env.EMAIL_SAFE_RETRY_ENABLED === 'true',
      },
    };
  }

  async exportCsv(actorId: string, eventId: string) {
    const report = await this.summary(actorId, eventId);
    const rows: string[][] = [['Category', 'Channel or session', 'Metric', 'Count']];
    for (const [channel, states] of Object.entries(report.counts)) {
      for (const [status, count] of Object.entries(states)) {
        rows.push(['Message queue', channel, status, String(count)]);
      }
    }
    for (const [channel, states] of Object.entries(report.phoneDeliveryReceipts)) {
      for (const [status, count] of Object.entries(states)) {
        rows.push(['Phone delivery receipt', channel, status, String(count)]);
      }
    }
    for (const session of report.sessions) {
      rows.push(['Session check-in', session.title, 'Confirmed attendees', String(session.accepted)]);
      rows.push(['Session check-in', session.title, 'Checked in', String(session.checkedIn)]);
    }
    return rows.map(row => row.map(safeCsv).join(',')).join('\r\n') + '\r\n';
  }
}
