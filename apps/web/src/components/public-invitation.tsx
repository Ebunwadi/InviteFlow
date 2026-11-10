'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import type { PublicInvitation } from '@/lib/guests';
import { InvitationPreview } from '@/components/invitation-preview';

/** Guest-facing view: no login, contact details, owner IDs or RSVP mutation. */
export function PublicInvitationPage({ token }: { token: string }) {
  const [invitation, setInvitation] = useState<PublicInvitation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    api<PublicInvitation>('/public/invitations/resolve', {
      method: 'POST', body: JSON.stringify({ token }),
    }).then(result => { if (active) setInvitation(result); })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  if (loading) return <main className="shell py-24 text-center" role="status">Opening your invitation…</main>;
  if (error || !invitation) return <main className="shell py-24 text-center">
    <h1 className="font-serif text-3xl">Invitation unavailable</h1>
    <p className="text-[#718176] mt-4" role="alert">
      This private invitation cannot be opened. The link may have been replaced or revoked.
    </p>
    <Link href="/" className="btn-secondary inline-flex mt-7">Go to InviteFlow</Link>
  </main>;

  const additionalSeats = Math.max(0,
    invitation.guestParty.allowedSeats - invitation.guestParty.guestNames.length);
  return <main className="min-h-screen bg-[#f8f7f3] pb-20">
    <div className="shell max-w-3xl pt-9">
      <div className="text-center">
        <p className="brand">InviteFlow<span className="text-[#c18f80]">.</span></p>
        <p className="eyebrow mt-10">A personal invitation</p>
        <h1 className="font-serif text-3xl sm:text-4xl mt-3 break-words">
          Dear {invitation.guestParty.label}
        </h1>
        <p className="text-sm text-[#718176] mt-3">
          For {invitation.guestParty.guestNames.join(', ')}
          {additionalSeats > 0 ? ` · plus ${additionalSeats} additional ${additionalSeats === 1 ? 'guest' : 'guests'}` : ''}
        </p>
      </div>
      <div className="mt-9">
        <InvitationPreview event={invitation.event} sessions={invitation.sessions}
          design={invitation.design}/>
      </div>
      <section className="text-center panel p-6 sm:p-8 mt-8">
        <h2 className="font-serif text-2xl">Your place is reserved for an invitation</h2>
        <p className="text-sm text-[#718176] mt-3">
          RSVP responses will be available soon. For now, please keep this personal link private.
        </p>
        <p className="text-xs text-[#859285] mt-4">
          This invitation shows the event sessions selected for your party.
        </p>
      </section>
    </div>
  </main>;
}
