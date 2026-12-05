'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import type { PublicInvitation, RsvpState } from '@/lib/guests';
import { RsvpForm } from '@/components/rsvp-form';
import { GuestNotificationPreferences } from '@/components/guest-notification-preferences';
import { GuestPhonePreferences } from '@/components/guest-phone-preferences';
import { GuestCheckInPass } from '@/components/guest-check-in-pass';
import { InvitationPreview } from '@/components/invitation-preview';

/** Guest-facing view: no login, contact details, owner IDs or RSVP mutation. */
export function PublicInvitationPage({ token }: { token: string }) {
  const [invitation, setInvitation] = useState<PublicInvitation | null>(null);
  const [rsvpState, setRsvpState] = useState<RsvpState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<PublicInvitation>('/public/invitations/resolve', {
        method: 'POST', body: JSON.stringify({ token }),
      }),
      api<RsvpState>('/public/rsvp/status', {
        method: 'POST', body: JSON.stringify({ token }),
      }),
    ]).then(([result, state]) => {
      if (active) { setInvitation(result); setRsvpState(state); }
    })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  if (loading) return <main className="shell py-24 text-center" role="status">Opening your invitation…</main>;
  if (error || !invitation || !rsvpState) return <main className="shell py-24 text-center">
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
      <RsvpForm key={token} token={token} invitation={invitation}
        initial={rsvpState} onResponseChange={response =>
          setRsvpState(current => current ? { ...current, response } : current)}/>
      <GuestCheckInPass token={token}
        accepted={rsvpState.response?.status === 'ATTENDING'}/>
      <GuestNotificationPreferences token={token}
        rsvpStatus={rsvpState.response?.status ?? null}/>
      <GuestPhonePreferences token={token}
        rsvpStatus={rsvpState.response?.status ?? null}/>
    </div>
  </main>;
}
