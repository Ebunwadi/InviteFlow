'use client';

import { displayDate } from '@/lib/date-format';


import { useCallback, useEffect, useState, type SubmitEventHandler } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Clipboard, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { OrganiserShell } from '@/components/organiser-shell';
import { api } from '@/lib/api';
import type { TeamAccess, TeamInvitation, TeamMember, TeamMemberRole } from '@/lib/team';
import { teamRoleLabel } from '@/lib/team';

function TeamManagement({ eventId }: { eventId: string }) {
  const [access, setAccess] = useState<TeamAccess | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TeamMemberRole>('SUPERVISOR');
  const [created, setCreated] = useState<TeamInvitation | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const [permissions, team] = await Promise.all([
      api<TeamAccess>('/events/' + eventId + '/team/my-role'),
      api<TeamMember[]>('/events/' + eventId + '/team/members'),
    ]);
    setAccess(permissions); setMembers(team);
  }, [eventId]);

  useEffect(() => {
    let mounted = true;
    void Promise.all([
      api<TeamAccess>('/events/' + eventId + '/team/my-role'),
      api<TeamMember[]>('/events/' + eventId + '/team/members'),
    ]).then(([permissions, team]) => {
      if (mounted) { setAccess(permissions); setMembers(team); }
    }).catch(cause => {
      if (mounted) setError(cause instanceof Error ? cause.message : 'Could not load team');
    }).finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [eventId]);

  const invite: SubmitEventHandler<HTMLFormElement> = async event => {
    event.preventDefault();
    if (busy || !access?.canInviteSupervisor) return;
    setBusy(true); setError(''); setNotice(''); setCreated(null);
    try {
      const invited = await api<TeamInvitation>('/events/' + eventId + '/team/invitations', {
        method: 'POST', body: JSON.stringify({ email: email.trim(), role }),
      });
      setCreated(invited); setEmail('');
      await load();
      setNotice('Invitation created. An email has been queued for the invited address. Delivery acceptance will appear in the team list.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Invitation failed');
    } finally { setBusy(false); }
  };

  async function remove(member: TeamMember) {
    if (!window.confirm('Revoke ' + member.displayName + "'s access to this event?")) return;
    setBusy(true); setError(''); setNotice(''); setCreated(null);
    try {
      await api('/events/' + eventId + '/team/members/' + member.id, {
        method: 'DELETE',
      });
      await load();
      setNotice('Team access revoked. This account can no longer access the event.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not revoke access');
    } finally { setBusy(false); }
  }

  if (loading) return <p role="status" className="py-20">Loading team permissions…</p>;

  return <main className="shell py-10 pb-24">
    <Link className="inline-flex gap-2 items-center text-sm text-[#637a6b]"
      href={'/dashboard/events/' + eventId}><ArrowLeft size={16}/> Back to event</Link>
    <p className="eyebrow mt-10">Your event team</p>
    <h1 className="font-serif text-4xl mt-3">Event team</h1>
    <p className="mt-4 max-w-2xl text-[#728276]">
      Co-organisers can manage all event features except inviting co-organisers.
      Supervisors may only view the guest list and who has accepted; check-in
      tools are available to authorised staff. Access is granted only after a signed-in
      recipient accepts their private invitation.
    </p>
    {error && <p className="mt-5 text-red-700" role="alert">{error}</p>}
    {notice && <p className="mt-5 text-[#285d42]" role="status">{notice}</p>}
    {access && <p className="mt-4 text-sm font-semibold">
      Your role: {teamRoleLabel(access.role)}
    </p>}
    {access?.canInviteSupervisor && <section className="panel p-6 sm:p-8 mt-8">
      <h2 className="font-serif text-2xl">Invite a team member</h2>
      <p className="text-sm text-[#728276] mt-2">
        Enter anyone&apos;s email address, even if they have never used InviteFlow.
        We&apos;ll reserve their account and email a private invitation. New users
        choose their name and password when accepting. The link expires in
        seven days, and nobody gets access before accepting.
      </p>
      <form onSubmit={invite} className="mt-5 flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-56">
          <label className="label" htmlFor="team-email">Person&apos;s email address</label>
          <input className="input" id="team-email" type="email" required
            maxLength={320} autoComplete="off" value={email}
            onChange={e => setEmail(e.target.value)} placeholder="teammate@example.com"/>
        </div>
        <div>
          <label className="label" htmlFor="team-role">Access role</label>
          <select id="team-role" className="input" value={role}
            onChange={e => setRole(e.target.value as TeamMemberRole)}>
            {access.canInviteCoOrganiser && <option value="CO_ORGANISER">Co-organiser</option>}
            <option value="SUPERVISOR">Supervisor</option>
          </select>
        </div>
        <button type="submit" className="btn-primary" disabled={busy}>
          <UserPlus size={16}/>{busy ? 'Inviting…' : 'Send invitation email'}
        </button>
      </form>
      {created && <div className="mt-6 p-4 rounded-lg border border-[#bbd1bf]">
        <p className="text-sm font-semibold">
          Invitation email queued for {created.email}
        </p>
        <p className="mt-2 text-xs text-[#718276]">
          The email worker sends the invitation using your event&apos;s
          Team member invitation template. Provider acceptance does not
          guarantee inbox delivery.
        </p>
        {created.previewInvitationUrl && <>
          <p className="mt-3 text-sm font-semibold">
            Preview-only: no real email is sent in PREVIEW mode.
          </p>
          <input className="input mt-2" readOnly value={created.previewInvitationUrl}
            aria-label="Preview invitation link" onFocus={e => e.target.select()}/>
          <button type="button" className="btn-secondary mt-3"
            onClick={() => void navigator.clipboard.writeText(created.previewInvitationUrl!).then(
              () => setNotice('Preview invitation link copied.'),
              () => setError('Copy unavailable. Select the link above.'),
            )}><Clipboard size={16}/> Copy preview link</button>
        </>}
      </div>}
    </section>}

    <section className="panel p-6 sm:p-8 mt-8">
      <div className="flex gap-3 items-center">
        <ShieldCheck className="text-[#315c4a]"/>
        <h2 className="font-serif text-2xl">Team members</h2>
      </div>
      {!members.length && <p className="text-[#728276] mt-4">
        No team invitations yet.
      </p>}
      <div className="mt-4 space-y-3">
        {members.map(member =>
          <div key={member.id} className="rounded-xl border p-4 flex flex-wrap gap-4 items-center justify-between">
            <div>
              <strong className="block">{member.displayName}</strong>
              <span className="block text-xs text-[#718276] mt-1">{member.email}</span>
              <span className="block text-sm mt-2">
                {teamRoleLabel(member.role)} · {member.status.toLowerCase()}
                {member.needsSetup && ' · awaiting account setup'}
              </span>
              {member.status === 'PENDING' && <span className="block text-xs text-[#718276] mt-1">
                Expires {displayDate(member.expiresAt)}
                {member.emailStatus && ' · Email: ' + member.emailStatus.toLowerCase()}
              </span>}
            </div>
            {member.status !== 'REVOKED' &&
              (access?.role === 'OWNER' || member.role === 'SUPERVISOR') &&
              <button className="btn-secondary text-red-700" type="button"
                disabled={busy} onClick={() => void remove(member)}>
                <Trash2 size={15}/> Revoke
              </button>}
          </div>)}
      </div>
    </section>
  </main>;
}

export default function EventTeamPage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <OrganiserShell>{() => <TeamManagement eventId={eventId}/>}</OrganiserShell>;
}
