'use client';

import { useState } from 'react';
import { CalendarDays, Heart, MapPin, MailOpen, Sparkles } from 'lucide-react';
import { eventDate } from '@/lib/events';
import { INVITATION_TEMPLATES } from '@/lib/design';
import { FreeformCanvas } from '@/components/freeform-canvas';
import type { InvitationDraft, InvitationSnapshot } from '@/lib/design';

type PreviewEvent = Pick<InvitationSnapshot['event'], 'title' | 'timezone'>;
type PreviewSession = Pick<InvitationSnapshot['sessions'][number],
  'title' | 'startsAt' | 'endsAt' | 'venueName' | 'venueAddress'> & { id?: string };

export function InvitationPreview({ event, sessions, design, animate = true }: {
  event: PreviewEvent;
  sessions: PreviewSession[];
  design: InvitationDraft;
  animate?: boolean;
}) {
  const [opened, setOpened] = useState(false);
  const template = INVITATION_TEMPLATES.find(item => item.key === design.templateKey) ??
    INVITATION_TEMPLATES[0];
  return (
    <section aria-label="Invitation preview" className="w-full">
      {animate && !opened && (
        <div className="min-h-[540px] flex flex-col justify-center items-center rounded-3xl border border-[#e5e6df] bg-[#f8f4ed] px-6 py-12 text-center">
          <p className="eyebrow mb-7">A personal invitation awaits</p>
          <button type="button" onClick={() => setOpened(true)} className="invitation-envelope group"
            aria-label="Open invitation envelope">
            <span className="invitation-envelope-flap" aria-hidden="true"/>
            <MailOpen size={42} strokeWidth={1.25} className="relative z-10 text-[#3e705a] transition-transform group-hover:scale-110"/>
          </button>
          <h3 className="font-serif text-3xl mt-10">You are invited</h3>
          <p className="mt-2 text-sm text-[#718175]">Select the envelope to see your invitation.</p>
          <button type="button" className="btn-secondary mt-6" onClick={() => setOpened(true)}>
            Open invitation
          </button>
        </div>
      )}
      {(!animate || opened) && (
        <div className={animate ? 'invitation-reveal' : ''}>
          {design.layout?.length ? <FreeformCanvas event={event} sessions={sessions} design={design}/> : <article className="rounded-3xl overflow-hidden border shadow-xl" style={{
            backgroundColor: template.paper, color: template.ink,
            borderColor: design.accentColor,
          }}>
            <div className="px-6 py-10 sm:px-11 sm:py-14 text-center">
              <div className="mx-auto max-w-[470px] border p-7 sm:p-10" style={{ borderColor: design.accentColor }}>
                <div className="flex justify-center mb-7" style={{ color: design.accentColor }}>
                  {design.templateKey === 'botanical' ? <Heart size={29} strokeWidth={1.3}/> :
                   design.templateKey === 'evening' ? <Sparkles size={29} strokeWidth={1.3}/> :
                   <span aria-hidden="true" className="text-xl tracking-[.5em]">✦ ✦ ✦</span>}
                </div>
                <p className="uppercase tracking-[.28em] text-[10px] font-semibold opacity-75 mb-7">
                  Together we celebrate
                </p>
                <h2 className={design.templateKey === 'modern'
                  ? 'font-sans text-4xl sm:text-5xl tracking-tight font-light leading-tight break-words'
                  : 'font-serif text-4xl sm:text-5xl tracking-tight italic leading-tight break-words'}>
                  {design.headline || event.title}
                </h2>
                <div className="w-20 h-px mx-auto my-8" style={{ backgroundColor: design.accentColor }}/>
                <p className="text-base leading-8 whitespace-pre-wrap break-words">{design.message}</p>
                {sessions.length > 0 && <div className="mt-10 space-y-7">
                  {sessions.map((session, index) => (
                    <div key={session.id || index} className="space-y-2">
                      <h3 className="font-serif text-xl">{session.title}</h3>
                      <p className="flex items-center justify-center gap-2 text-sm opacity-85">
                        <CalendarDays size={15}/>
                        {eventDate(session.startsAt, event.timezone)}
                      </p>
                      {(session.venueName || session.venueAddress) &&
                        <p className="flex justify-center items-start gap-2 text-sm opacity-85">
                          <MapPin size={15} className="shrink-0 mt-0.5"/>
                          <span>{[session.venueName, session.venueAddress].filter(Boolean).join(' · ')}</span>
                        </p>}
                    </div>
                  ))}
                </div>}
                <p className="mt-11 text-xs uppercase tracking-[.23em] opacity-70">
                  We look forward to celebrating with you
                </p>
              </div>
            </div>
          </article>}
          {animate && <button type="button" className="text-sm text-[#607c6b] mt-4 underline underline-offset-4"
            onClick={() => setOpened(false)}>Close envelope</button>}
        </div>
      )}
    </section>
  );
}
