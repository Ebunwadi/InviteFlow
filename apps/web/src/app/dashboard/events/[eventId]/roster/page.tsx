'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { UsersRound, ArrowLeft } from 'lucide-react';
import { OrganiserShell } from '@/components/organiser-shell';
import { api } from '@/lib/api';
import type { TeamAccess, TeamRosterParty } from '@/lib/team';
import { teamRoleLabel } from '@/lib/team';

/** Contact-free, read-only roster for supervisors, owners and co-organisers. */
function Roster({ eventId }: { eventId: string }) {
  const [access, setAccess] = useState<TeamAccess | null>(null);
  const [parties, setParties] = useState<TeamRosterParty[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void Promise.all([
      api<TeamAccess>('/events/' + eventId + '/team/my-role'),
      api<TeamRosterParty[]>('/events/' + eventId + '/team/roster'),
    ]).then(([a, p]) => {
      if (active) { setAccess(a); setParties(p); }
    }).catch(cause => { if (active) setError(
      cause instanceof Error ? cause.message : 'Unable to load invited guests',
    ); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId]);

  if (loading) return <p role="status" className="py-20">Loading invited guests…</p>;
  return <main className="shell py-10 pb-24">
    <Link href="/dashboard" className="inline-flex gap-2 text-sm items-center">
      <ArrowLeft size={16}/> Dashboard
    </Link>
    <p className="eyebrow mt-9">Invited guests · Sprint 13</p>
    <h1 className="font-serif text-4xl mt-3">Invited &amp; accepted guests</h1>
    {access && <p className="mt-3 text-[#718276]">
      Your role: {teamRoleLabel(access.role)}. This roster is read-only.
    </p>}
    {error && <p role="alert" className="mt-5 text-red-700">{error}</p>}
    {!error && <div className="panel p-5 mt-8 text-sm text-[#718276]">
      <UsersRound className="inline-block mr-2 text-[#315c4a]" size={19}/>
      Scan QR passes, enter backup codes and mark individual attendees present
      using the new gate check-in screen.
      <div className="flex flex-wrap gap-2 mt-4">
        <Link href={'/dashboard/events/' + eventId + '/check-in'}
          className="btn-primary">Open gate check-in</Link>
        <Link href={'/dashboard/events/' + eventId + '/check-in/roll-call'}
          className="btn-secondary">Emergency paper roll call</Link>
        <Link href={'/dashboard/events/' + eventId + '/check-in/offline'}
          className="btn-secondary">Encrypted offline scanner</Link>
      </div>
    </div>}
    <div className="mt-7 grid gap-3">
      {!parties.length && !error && <p className="text-[#718276]">
        No guests have been invited to this event yet.
      </p>}
      {parties.map(p => <article key={p.id} className="panel p-6">
        <div className="flex justify-between gap-3 items-start flex-wrap">
          <h2 className="font-serif text-xl">{p.label}</h2>
          <span className="text-xs font-semibold uppercase tracking-wide text-[#315c4a]">
            {p.status === 'ATTENDING' ? 'Accepted' :
              p.status === 'DECLINED' ? 'Declined' : 'Awaiting reply'}
          </span>
        </div>
        <p className="mt-4 text-sm">
          <strong>Invited:</strong> {p.invitedNames.join(', ')}
        </p>
        {p.status === 'ATTENDING' && <p className="mt-2 text-sm text-[#315c4a]">
          <strong>Accepted:</strong> {p.acceptedNames.join(', ') || 'Response received'}
        </p>}
      </article>)}
    </div>
  </main>;
}

export default function GuestRosterPage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <OrganiserShell>{() => <Roster eventId={eventId}/>}</OrganiserShell>;
}
