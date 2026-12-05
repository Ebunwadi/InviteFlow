'use client';

import { displayDateTime } from '@/lib/date-format';


import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft, RefreshCw, Download, AlertTriangle, ShieldCheck,
} from 'lucide-react';
import { OrganiserShell } from '@/components/organiser-shell';
import { api } from '@/lib/api';

type Channel = 'INVITATION_EMAIL' | 'PASS_EMAIL' | 'CAMPAIGN_EMAIL' | 'SMS' | 'WHATSAPP';
type Issue = {
  id: string;
  channel: Channel;
  status: string;
  party: string;
  code: string | null;
  recordedAt: string;
  action: 'RETRY_FAILED_EMAIL' | 'INVESTIGATE';
};
type Report = {
  eventName: string;
  eventStatus: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  generatedAt: string;
  counts: Record<Channel, Record<string, number>>;
  phoneDeliveryReceipts: { SMS: Record<string, number>; WHATSAPP: Record<string, number> };
  sessions: Array<{ id: string; title: string; accepted: number; checkedIn: number }>;
  issues: Issue[];
  workerConfiguration: Record<string, boolean>;
};

const labels: Record<Channel, string> = {
  INVITATION_EMAIL: 'Invitation email',
  PASS_EMAIL: '48-hour QR pass email',
  CAMPAIGN_EMAIL: 'Reminder / update email',
  SMS: 'SMS pass',
  WHATSAPP: 'WhatsApp pass',
};
const channels: Channel[] = [
  'INVITATION_EMAIL', 'PASS_EMAIL', 'CAMPAIGN_EMAIL', 'SMS', 'WHATSAPP',
];
const needsAttention = new Set(['FAILED', 'REVIEW', 'UNDELIVERED']);

function Operations({ eventId }: { eventId: string }) {
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    const next = await api<Report>('/events/' + eventId + '/operations/summary');
    setReport(next);
  }, [eventId]);

  useEffect(() => {
    let active = true;
    api<Report>('/events/' + eventId + '/operations/summary')
      .then(next => { if (active) setReport(next); })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load delivery health');
      }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId]);

  async function update() {
    setBusy(true); setError(''); setNotice('');
    try { await refresh(); }
    catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to refresh');
    } finally { setBusy(false); }
  }

  async function retry(issue: Issue) {
    if (issue.channel !== 'INVITATION_EMAIL' || issue.status !== 'FAILED' ||
        issue.action !== 'RETRY_FAILED_EMAIL') return;
    if (!window.confirm(
      'Retry this definitively FAILED invitation email? A delivery under REVIEW ' +
      'must be reconciled with the provider and cannot be retried here.',
    )) return;
    setBusy(true); setNotice(''); setError('');
    try {
      await api('/events/' + eventId + '/email-deliveries/' + issue.id + '/retry', {
        method: 'POST',
      });
      await refresh();
      setNotice('Failed invitation email requeued. Acceptance is not proof of delivery.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Retry was refused');
    } finally { setBusy(false); }
  }

  async function download() {
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await fetch('/api/v1/events/' + eventId + '/operations/export', {
        credentials: 'include', cache: 'no-store',
      });
      if (!res.ok) throw new Error('Could not export operational report');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = 'inviteflow-' + eventId.slice(0, 8) + '-operations.csv';
      document.body.append(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Operational report saved. Do not share event-specific metrics publicly.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Export failed');
    } finally { setBusy(false); }
  }

  if (loading) return <p role="status" className="shell py-20">Loading event operations…</p>;
  if (!report) return <div className="shell py-20">
    <p role="alert" className="text-red-700">{error || 'Event operations unavailable.'}</p>
    <Link href={'/dashboard/events/' + eventId} className="underline">Return to event</Link>
  </div>;

  return <div className="shell py-10 pb-24 space-y-9">
    <Link href={'/dashboard/events/' + eventId}
      className="inline-flex items-center gap-2 text-sm text-[#56755f]">
      <ArrowLeft size={16}/> Back to event
    </Link>
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="eyebrow">Event-day operations</p>
        <h1 className="font-serif text-4xl mt-2">{report.eventName}</h1>
        <p className="text-sm mt-3 text-[#718276]">
          Delivery monitoring, exception review and attendance reporting.
          Generated {displayDateTime(report.generatedAt)}.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <button className="btn-secondary" type="button" disabled={busy}
          onClick={() => void update()}><RefreshCw size={16}/> Refresh</button>
        <button className="btn-secondary" type="button" disabled={busy}
          onClick={() => void download()}><Download size={16}/> Export report</button>
      </div>
    </header>
    {error && <p role="alert" className="rounded-lg bg-red-50 text-red-700 p-4">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-[#edf6ef] text-[#315c4a] p-4">{notice}</p>}

    <section className="panel p-6 space-y-4">
      <h2 className="font-serif text-2xl">Delivery channels</h2>
      <p className="text-sm text-[#718276]">
        “ACCEPTED” means a provider accepted the request, not that the
        guest received or read it. SMS/WhatsApp delivery receipts are shown separately.
      </p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {channels.map(channel => {
          const states = report.counts[channel] ?? {};
          const total = Object.values(states).reduce((a, b) => a + b, 0);
          const attention = Object.entries(states).filter(([state]) => needsAttention.has(state))
            .reduce((sum, [,count]) => sum + count, 0);
          return <div className="rounded-xl border p-4 space-y-2" key={channel}>
            <h3 className="font-semibold">{labels[channel]}</h3>
            <div className="text-2xl font-semibold">{total} <span className="text-sm font-normal">jobs</span></div>
            <div className="text-sm text-[#718276]">{attention} needing review</div>
            {Object.entries(states).sort(([a], [b]) => a.localeCompare(b)).map(([state, count]) =>
              <div key={state} className="text-xs flex justify-between gap-2">
                <span>{state}</span><strong>{count}</strong>
              </div>)}
            {(channel === 'SMS' || channel === 'WHATSAPP') && <div className="border-t pt-2 mt-2">
              <p className="text-xs font-semibold">Provider delivery receipts</p>
              {Object.entries(report.phoneDeliveryReceipts[channel] ?? {}).map(([state, count]) =>
                <div key={state} className="text-xs flex justify-between gap-2 mt-1">
                  <span>{state}</span><strong>{count}</strong>
                </div>)}
            </div>}
          </div>;
        })}
      </div>
    </section>

    <section className="panel p-6 space-y-5">
      <h2 className="font-serif text-2xl">Exceptions to investigate</h2>
      <p className="text-sm text-[#718276]">
        Only configured Resend email jobs may automatically retry uncertain
        sends inside a short, provider-deduplicated window using the original
        idempotency key. Gmail and ambiguous phone sends require provider
        reconciliation. Definitively failed invitations can still be retried manually.
      </p>
      {!report.issues.length && <p className="text-sm text-[#315c4a] flex gap-2 items-center">
        <ShieldCheck size={18}/> No recent recorded failures or uncertain outcomes.
      </p>}
      {report.issues.length > 0 && <div className="overflow-x-auto">
        <table className="text-sm w-full text-left">
          <thead><tr className="border-b text-[#56725f]">
            <th className="py-3 pr-3">Channel</th><th className="pr-3">Party</th>
            <th className="pr-3">Problem</th><th className="pr-3">Recorded</th>
            <th className="pr-3">Action</th>
          </tr></thead>
          <tbody>{report.issues.map(issue => <tr key={issue.channel + issue.id}
            className="border-b border-[#e1e9e2]">
            <td className="py-3 pr-3">{labels[issue.channel]}</td>
            <td className="py-3 pr-3">{issue.party}</td>
            <td className="py-3 pr-3">
              <span className="inline-flex gap-1 items-center text-amber-800">
                <AlertTriangle size={14}/>{issue.status}
              </span>
              {issue.code && <div className="text-xs text-[#718276]">{issue.code}</div>}
            </td>
            <td className="py-3 pr-3 text-xs">{displayDateTime(issue.recordedAt)}</td>
            <td className="py-3">
              {issue.action === 'RETRY_FAILED_EMAIL' && report.eventStatus === 'PUBLISHED'
                ? <button type="button" className="btn-secondary" disabled={busy}
                  onClick={() => void retry(issue)}>Retry failed email</button>
                : <span className="text-xs text-[#718276]">Investigate provider</span>}
            </td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>

    <section className="panel p-6 space-y-4">
      <h2 className="font-serif text-2xl">Check-in overview</h2>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {report.sessions.map(s => <div key={s.id} className="rounded-xl border p-4">
          <h3 className="font-semibold">{s.title}</h3>
          <div className="mt-2 text-sm">{s.checkedIn} checked in / {s.accepted} confirmed</div>
          <div className="h-2 bg-[#ebf1eb] rounded-full mt-3 overflow-hidden">
            <div className="h-full bg-[#416b50]" style={{
              width: (s.accepted ? Math.min(100, 100 * s.checkedIn / s.accepted) : 0) + '%',
            }}/>
          </div>
        </div>)}
      </div>
      <Link className="btn-secondary inline-flex" href={'/dashboard/events/' + eventId + '/check-in'}>
        Open gate check-in
      </Link>
    </section>
    <section className="panel p-6 space-y-2">
      <h2 className="font-serif text-xl">Worker configuration</h2>
      <p className="text-sm text-[#718276]">
        These are configuration indicators, not a live worker heartbeat.
        Check deployment logs and health monitoring for actual availability.
      </p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {Object.entries(report.workerConfiguration).map(([name, enabled]) =>
          <div className="rounded-lg border p-3 text-sm" key={name}>
            <strong>{name}</strong> · {enabled ? 'Enabled' : 'Not enabled'}
          </div>)}
      </div>
    </section>
  </div>;
}

export default function OperationsPage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <OrganiserShell>{() => <Operations eventId={eventId}/>}</OrganiserShell>;
}
