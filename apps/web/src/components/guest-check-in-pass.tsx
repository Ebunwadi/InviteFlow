'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { qrSvgPath } from '@/lib/check-in-qr';

type GuestPass = {
  sessionId: string;
  sessionTitle: string;
  startsAt: string;
  availableAt: string;
  released: boolean;
  qr?: string;
  code?: string;
  attendeeNames?: string[];
};

/**
 * Private guest portal: a QR and fallback code appear only after the party
 * has accepted this session and its 48-hour release window has started.
 * QR is drawn locally; its credential is never uploaded to an image CDN.
 */
export function GuestCheckInPass({ token, accepted }: {
  token: string; accepted: boolean;
}) {
  const [passes, setPasses] = useState<GuestPass[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!accepted) return;
    let active = true;
    queueMicrotask(() => { if (active) { setLoading(true); setError(''); } });
    void api<{ passes: GuestPass[] }>('/public/check-in/passes', {
      method: 'POST', body: JSON.stringify({ token }),
    }).then(result => {
      if (active) setPasses(result.passes);
    }).catch(cause => {
      if (active) setError(
        cause instanceof Error ? cause.message : 'Could not load your entry passes',
      );
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, accepted]);

  if (!accepted) return null;
  return <section className="panel p-6 sm:p-8 mt-8">
    <p className="eyebrow">At the entrance</p>
    <h2 className="font-serif text-3xl mt-3">Your check-in passes</h2>
    <p className="text-sm mt-3 text-[#718276] leading-6">
      Each session has its own pass for the guests in your party who
      accepted that session. Your QR and backup code become available
      <strong> 48 hours before the session</strong>. Present them to a
      supervisor at the gate. Keep both private.
      Use the button below to check whether a pass has become available;
      it does not create a new pass or invalidate an existing one.
    </p>
    {loading && <p className="mt-4" role="status">Loading your passes…</p>}
    {error && <p className="text-red-700 mt-4" role="alert">{error}</p>}
    {!loading && !error && passes.length === 0 &&
      <p className="mt-4 text-sm text-[#718276]">
        No accepted sessions are available for check-in.
      </p>}
    <div className="grid gap-5 mt-6">
      {passes.map(pass => <article className="rounded-xl border p-5"
        key={pass.sessionId}>
        <h3 className="font-serif text-xl">{pass.sessionTitle}</h3>
        <p className="text-sm mt-1 text-[#718276]">
          {new Date(pass.startsAt).toLocaleString('en-GB', {
            dateStyle: 'full', timeStyle: 'short',
          })}
        </p>
        {!pass.released
          ? <p className="text-sm mt-4 text-[#5c6e5f]">
            Your pass becomes available{' '}
            <strong>{new Date(pass.availableAt).toLocaleString('en-GB', {
              dateStyle: 'medium', timeStyle: 'short',
            })}</strong>. Return here then.
          </p>
          : <>
            <p className="text-sm text-[#718276] mt-3">
              {pass.attendeeNames?.join(', ')}
            </p>
            {pass.qr && <div className="flex justify-center mt-5">
              <svg viewBox="0 0 37 37" width="268" height="268"
                xmlns="http://www.w3.org/2000/svg"
                role="img" aria-label={'QR pass for ' + pass.sessionTitle}
                style={{ maxWidth: '100%', background: 'white' }}>
                <rect width="37" height="37" fill="#fff"/>
                <path d={qrSvgPath(pass.qr)} fill="#111"/>
              </svg>
            </div>}
            {pass.code && <div className="text-center mt-4">
              <p className="text-xs uppercase tracking-widest text-[#718276]">
                Backup special code
              </p>
              <p className="font-mono font-bold text-xl tracking-wider mt-2">
                {pass.code.replace(/(.{4})/g, '$1 ').trim()}
              </p>
            </div>}
          </>}
      </article>)}
    </div>
    <button type="button" className="btn-secondary mt-6"
      disabled={loading} onClick={() => {
        setLoading(true); setError('');
        void api<{ passes: GuestPass[] }>('/public/check-in/passes', {
          method: 'POST', body: JSON.stringify({ token }),
        }).then(result => setPasses(result.passes))
          .catch(cause => setError(cause instanceof Error
            ? cause.message : 'Could not refresh passes'))
          .finally(() => setLoading(false));
      }}>Check for available passes</button>
  </section>;
}
