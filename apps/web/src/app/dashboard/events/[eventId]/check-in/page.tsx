'use client';

import { displayDateTime } from '@/lib/date-format';


import { useCallback, useEffect, useRef, useState, type SubmitEventHandler } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Camera, CameraOff, Check, ScanLine, ShieldCheck, Undo2 } from 'lucide-react';
import { OrganiserShell } from '@/components/organiser-shell';
import { api } from '@/lib/api';
import type { TeamAccess } from '@/lib/team';

type CheckInSession = {
  id: string; title: string; startsAt: string; endsAt: string | null;
  venueName: string | null; accepted: number; checkedIn: number; entryOpen: boolean;
};
type SessionList = { eventName: string; sessions: CheckInSession[] };
type Attendee = { id: string; name: string; tableName?: string | null; plusOne: boolean; checkedAt: string | null };
type Lookup = {
  passId: string; partyLabel: string; sessionTitle: string;
  attendees: Attendee[];
};
type CheckInDelivery = {
  id: string; sessionId: string; partyLabel: string; recipient: string;
  status: string; dueAt: string; acceptedAt: string | null; errorCode: string | null;
};
type PhoneDelivery = {
  id: string; sessionId: string; partyLabel: string; recipient: string;
  channel: 'SMS' | 'WHATSAPP'; status: string;
  acceptedAt: string | null; errorCode: string | null;
  deliveryState: 'ACCEPTED' | 'SENT' | 'DELIVERED' | 'READ' |
    'FAILED' | 'UNDELIVERED' | null;
  deliveryUpdatedAt: string | null;
  deliveryErrorCode: string | null;
};
type Admission = { admitted: boolean; alreadyCheckedIn: boolean; checkedAt: string };
import { gateCamera } from '@/lib/gate-camera';
import { gateCredential, gateLink } from '@/lib/gate-link';

/** Event-scoped live entrance screen for owners, co-organisers and supervisors. */
function GateCheckIn({ eventId }: { eventId: string }) {
  const [data, setData] = useState<SessionList | null>(null);
  const [deliveries, setDeliveries] = useState<CheckInDelivery[]>([]);
  const [phoneDeliveries, setPhoneDeliveries] = useState<PhoneDelivery[]>([]);
  const [access, setAccess] = useState<TeamAccess | null>(null);
  const [sessionId, setSessionId] = useState('');
  const [credential, setCredential] = useState('');
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanBusyRef = useRef(false);
  const scanResolvedRef = useRef(false);

  const showResult = useCallback((node: HTMLElement | null) => {
    node?.scrollIntoView({ block: 'nearest' });
  }, []);

  const refreshSessions = useCallback(async () => {
    const response = await api<SessionList>('/events/' + eventId + '/check-in/sessions');
    setData(response);
    setSessionId(current => current || response.sessions[0]?.id || '');
  }, [eventId]);

  useEffect(() => {
    let live = true;
    void Promise.all([
      api<SessionList>('/events/' + eventId + '/check-in/sessions'),
      api<TeamAccess>('/events/' + eventId + '/team/my-role'),
    ]).then(([result, role]) => {
      if (!live) return;
      setData(result); setAccess(role);
      const link = gateLink(window.location.pathname + window.location.hash);
      if (link && link.eventId === eventId) {
        window.history.replaceState(window.history.state, '', window.location.pathname);
        const session = result.sessions.find(item => item.id === link.sessionId);
        if (session) {
          setSessionId(session.id);
          if (session.entryOpen) {
            setBusy(true);
            void api<Lookup>('/events/' + eventId + '/check-in/lookup', {
              method: 'POST', body: JSON.stringify({ sessionId: session.id, credential: link.credential }),
            }).then(found => {
              if (!live) return;
              setCredential(link.credential);
              setLookup(found);
              setNotice('Pass recognised. Select each guest who has arrived.');
            }).catch(() => { if (live) setError('This pass is invalid or no longer available.'); })
              .finally(() => { if (live) setBusy(false); });
          } else setError('Entry is closed for this session. Scan again during the entry window.');
        } else setError('Session unavailable.');
      } else setSessionId(result.sessions[0]?.id || '');
      if (role.canManage) {
        void api<CheckInDelivery[]>('/events/' + eventId + '/check-in/deliveries')
          .then(rows => { if (live) setDeliveries(rows); })
          .catch(() => { /* Check-in remains usable if email history is unavailable. */ });
        void api<PhoneDelivery[]>('/events/' + eventId + '/phone-passes/deliveries')
          .then(rows => { if (live) setPhoneDeliveries(rows); })
          .catch(() => { /* Gate remains usable if phone history is unavailable. */ });
      }
    }).catch(cause => {
      if (live) setError(cause instanceof Error ? cause.message : 'Unable to load gate');
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [eventId]);

  // Email delivery follows the existing real-time-style status pattern:
  // quick refresh while queued/processing, quieter checks afterwards.
  useEffect(() => {
    if (!access?.canManage) return;
    const unsettled = deliveries.some(row =>
      row.status === 'QUEUED' || row.status === 'PROCESSING',
    );
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void api<CheckInDelivery[]>(
        '/events/' + eventId + '/check-in/deliveries',
      ).then(setDeliveries).catch(() => {
        // Retain last known status if a background request fails.
      });
    }, unsettled ? 2500 : 15000);
    return () => clearInterval(timer);
  }, [access?.canManage, deliveries, eventId]);

  // Phone delivery status follows the same live refresh pattern as email.
  useEffect(() => {
    if (!access?.canManage) return;
    const unsettled = phoneDeliveries.some(row =>
      row.status === 'QUEUED' || row.status === 'PROCESSING');
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void api<PhoneDelivery[]>('/events/' + eventId + '/phone-passes/deliveries')
        .then(setPhoneDeliveries).catch(() => {});
    }, unsettled ? 2500 : 15000);
    return () => clearInterval(timer);
  }, [access?.canManage, phoneDeliveries, eventId]);

  function stopCamera() {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    scanBusyRef.current = false;
    setCameraOn(false);
  }

  // Always turn the camera off on page exit, even if no QR was found.
  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    streamRef.current?.getTracks().forEach(track => track.stop());
  }, []);

  async function performLookup(value: string) {
    const scanned = gateCredential(value) ?? value.trim();
    if (!sessionId || !scanned) return;
    setBusy(true); setError(''); setNotice(''); setLookup(null);
    try {
      const result = await api<Lookup>('/events/' + eventId + '/check-in/lookup', {
        method: 'POST', body: JSON.stringify({
          sessionId, credential: scanned,
        }),
      });
      setCredential(scanned);
      setLookup(result);
      setNotice('Pass recognised. Select each guest who has arrived.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Pass not recognised');
    } finally { setBusy(false); }
  }

  const inspect: SubmitEventHandler<HTMLFormElement> = event => {
    event.preventDefault();
    if (!busy) void performLookup(credential);
  };

  async function startCamera() {
    setError(''); setNotice('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera unavailable. Open this site over HTTPS or localhost.');
      return;
    }
    stopCamera();
    scanResolvedRef.current = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } }, audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      video.srcObject = stream;
      // Make the preview visible before starting playback; some mobile
      // browsers refuse to start an element hidden with display:none.
      setCameraOn(true);
      await video.play();
      const decode = gateCamera();
      const frame = async () => {
        if (!streamRef.current || scanResolvedRef.current) return;
        if (!scanBusyRef.current && video.readyState >= 2) {
          scanBusyRef.current = true;
          try {
            const scanned = decode(video);
            if (scanned && !scanResolvedRef.current) {
              scanResolvedRef.current = true;
              stopCamera();
              void performLookup(scanned);
              return;
            }
          } catch {
            // A single bad/blurred frame is not a fatal scanner error.
          } finally { scanBusyRef.current = false; }
        }
        if (streamRef.current && !scanResolvedRef.current) {
          frameRef.current = requestAnimationFrame(() => void frame());
        }
      };
      frameRef.current = requestAnimationFrame(() => void frame());
    } catch {
      stopCamera();
      setError('Camera permission was not granted or the device is unavailable. ' +
        'Use the backup special code instead.');
    }
  }

  async function admit(attendeeId: string) {
    if (!lookup || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const outcome = await api<Admission>('/events/' + eventId + '/check-in/admit', {
        method: 'POST',
        body: JSON.stringify({ credential, sessionId, attendeeId }),
      });
      if (outcome.alreadyCheckedIn) {
        setNotice('Already checked in. No duplicate entry was recorded.');
      } else {
        setNotice('Guest checked in successfully.');
      }
      const refreshed = await api<Lookup>('/events/' + eventId + '/check-in/lookup', {
        method: 'POST', body: JSON.stringify({ credential, sessionId }),
      });
      setLookup(refreshed);
      await refreshSessions();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to check guest in');
    } finally { setBusy(false); }
  }

  async function reverse(attendeeId: string) {
    if (!lookup || busy || !access?.canManage) return;
    const reason = window.prompt('Why are you undoing this check-in?');
    if (!reason || reason.trim().length < 5) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/events/' + eventId + '/check-in/reverse', {
        method: 'POST', body: JSON.stringify({
          credential, sessionId, attendeeId, reason: reason.trim(),
        }),
      });
      setNotice('Check-in reversed and recorded in the audit trail.');
      setLookup(await api<Lookup>('/events/' + eventId + '/check-in/lookup', {
        method: 'POST', body: JSON.stringify({ credential, sessionId }),
      }));
      await refreshSessions();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reverse check-in');
    } finally { setBusy(false); }
  }

  if (loading) return <p className="py-20" role="status">Opening gate check-in…</p>;
  const selected = data?.sessions.find(s => s.id === sessionId);
  return <main className="shell py-10 pb-24">
    <Link href={'/dashboard/events/' + eventId + '/roster'}
      className="inline-flex gap-2 items-center text-sm text-[#637a6b]">
      <ArrowLeft size={16}/> Guest roster
    </Link>
    <p className="eyebrow mt-9">Guest entry</p>
    <h1 className="font-serif text-4xl mt-3">Gate check-in</h1>
    <div className="mt-4 flex flex-wrap gap-3">
      <Link className="btn-secondary" href={'/dashboard/events/' + eventId + '/check-in/roll-call'}>
        Emergency paper roll call
      </Link>
      <Link className="btn-secondary" href={'/dashboard/events/' + eventId + '/check-in/offline'}>
        Offline digital scanner
      </Link>
      {access?.canManage && <Link className="btn-secondary"
        href={'/dashboard/events/' + eventId + '/operations'}>
        Message health &amp; reporting
      </Link>}
    </div>
    <p className="text-sm text-[#718276] mt-3">
      {data?.eventName} · Scans are linked to the selected session and
      your authenticated team account.
    </p>
    {error && <p role="alert" className="text-red-700 mt-5">{error}</p>}
    {notice && <p role="status" className="text-[#315c4a] mt-5">{notice}</p>}

    <section className="panel p-6 sm:p-8 mt-8">
      <label className="label" htmlFor="check-in-session">Event session</label>
      <select className="input mt-2" value={sessionId} id="check-in-session" disabled={busy}
        onChange={e => {
          stopCamera(); setSessionId(e.target.value);
          setLookup(null); setCredential(''); setError(''); setNotice('');
        }}>
        {data?.sessions.map(s => <option value={s.id} key={s.id}>
          {s.title} — {displayDateTime(s.startsAt)}
        </option>)}
      </select>
      {!data?.sessions.length && <p className="text-sm mt-4">
        Add event sessions before using gate check-in.
      </p>}
      {selected && <div className="grid grid-cols-2 gap-4 mt-6">
        <div className="rounded-xl border p-4">
          <p className="text-xs text-[#718276]">Accepted seats</p>
          <p className="text-3xl font-serif mt-2">{selected.accepted}</p>
        </div>
        <div className="rounded-xl border p-4">
          <p className="text-xs text-[#718276]">Checked in</p>
          <p className="text-3xl font-serif mt-2">{selected.checkedIn}</p>
        </div>
      </div>}
      {selected && !selected.entryOpen && <p className="text-sm text-amber-800 mt-5">
        Entry is not open yet. Scanning is allowed from 12 hours before
        the session until 24 hours after it ends.
      </p>}
      <form onSubmit={inspect} className="mt-7">
        <label className="label" htmlFor="check-in-credential">
          QR contents or backup special code
        </label>
        <div className="flex gap-3 flex-wrap mt-2 items-center">
          <input id="check-in-credential" className="input flex-1 min-w-52"
            autoComplete="off" value={lookup ? '' : credential} onChange={e => { setLookup(null); setCredential(e.target.value); }}
            placeholder="GXXXX... or C1.…" disabled={busy}/>
          <button type="submit" disabled={busy || !sessionId}
            className="btn-primary"><ScanLine size={17}/>
            {busy ? 'Checking…' : 'Find guest'}
          </button>
        </div>
      </form>
      <div className="mt-5">
        <button type="button" className="btn-secondary" disabled={busy || !sessionId}
          onClick={() => cameraOn ? stopCamera() : void startCamera()}>
          {cameraOn ? <><CameraOff size={17}/> Stop camera</> :
            <><Camera size={17}/> Scan using camera</>}
        </button>
        <p className="text-xs mt-2 text-[#718276]">
          Allow camera access and centre the QR code. Scanning happens on this device.
        </p>
        <video ref={videoRef} playsInline muted autoPlay
          className={cameraOn ? 'rounded-xl w-full max-w-sm mt-4' : 'hidden'}/>
      </div>
    </section>

    {lookup && <section ref={showResult} className="panel p-6 sm:p-8 mt-7">
      <div className="flex items-center gap-3">
        <ShieldCheck size={24} className="text-[#315c4a]"/>
        <div>
          <h2 className="font-serif text-2xl">{lookup.partyLabel}</h2>
          <p className="text-xs text-[#718276] mt-1">
            {lookup.sessionTitle} · Accepted party members
          </p>
        </div>
      </div>
      <div className="space-y-3 mt-6">
        {lookup.attendees.map(attendee => <div key={attendee.id}
          className="rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <strong>{attendee.name}</strong>
            {attendee.tableName && <p className="font-semibold text-[#315c4a]">Table: {attendee.tableName}</p>}
            {attendee.plusOne && <span className="text-xs text-[#718276] ml-2">
              Plus-one
            </span>}
            {attendee.checkedAt && <p className="text-xs text-[#315c4a] mt-1">
              Checked in {displayDateTime(attendee.checkedAt)}
            </p>}
          </div>
          {!attendee.checkedAt
            ? <button type="button" disabled={busy} className="btn-primary"
              onClick={() => void admit(attendee.id)}>
              <Check size={16}/> Check in
            </button>
            : access?.canManage && <button type="button" disabled={busy}
              className="btn-secondary" onClick={() => void reverse(attendee.id)}>
              <Undo2 size={16}/> Undo
            </button>}
          {attendee.checkedAt && !access?.canManage &&
            <span className="text-sm font-semibold text-[#315c4a]">Already checked in</span>}
        </div>)}
      </div>
      <p className="text-xs text-[#718276] mt-5">
        If a party has multiple accepted guests, mark only those who
        physically arrive. Supervisors cannot undo check-ins; an organiser
        or co-organiser must give a reason for a correction.
      </p>
    </section>}

    {access?.canManage && <section className="panel p-6 sm:p-8 mt-7">
      <div className="flex items-start gap-4 justify-between flex-wrap">
        <div>
          <p className="eyebrow">48-hour entry-pass email</p>
          <h2 className="font-serif text-2xl mt-2">Scheduled QR pass emails</h2>
        </div>
        <button className="btn-secondary" type="button"
          onClick={() => void api<CheckInDelivery[]>(
            '/events/' + eventId + '/check-in/deliveries',
          ).then(setDeliveries).catch(cause =>
            setError(cause instanceof Error ? cause.message : 'Delivery history unavailable')
          )}>Refresh email status</button>
      </div>
      <p className="text-sm text-[#718276] mt-3">
        Pass emails are queued automatically within 48 hours of each session,
        only for accepted guests who verified their reminder email.
        Configure the wording under Event → Email templates → Guest QR entry pass.
        Provider acceptance does not confirm inbox delivery.
      </p>
      {!deliveries.length && <p className="text-sm text-[#718276] mt-4">
        No pass email jobs yet. These appear once eligible sessions
        enter their final 48 hours and reminders are enabled.
      </p>}
      <div className="mt-4 space-y-3">
        {deliveries.map(row => <article key={row.id}
          className="rounded-xl border p-4 text-sm">
          <div className="flex gap-3 justify-between flex-wrap">
            <strong>{row.partyLabel}</strong>
            <span className="font-semibold">{row.status}</span>
          </div>
          <p className="text-[#718276] mt-1">{row.recipient}</p>
          <p className="text-xs text-[#718276] mt-1">
            {data?.sessions.find(session => session.id === row.sessionId)?.title}
            {' · '}Release {displayDateTime(row.dueAt)}
          </p>
          {row.errorCode && <p className="text-amber-800 mt-2">
            Delivery needs attention: {row.errorCode}
          </p>}
        </article>)}
      </div>
    </section>}

    {access?.canManage && <section className="panel p-6 sm:p-8 mt-7">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="eyebrow">Verified phone notifications</p>
          <h2 className="font-serif text-2xl mt-2">Phone entry-pass messages</h2>
        </div>
        <button className="btn-secondary" type="button"
          onClick={() => void api<PhoneDelivery[]>(
            '/events/' + eventId + '/phone-passes/deliveries',
          ).then(setPhoneDeliveries).catch(cause =>
            setError(cause instanceof Error ? cause.message : 'Phone status unavailable')
          )}>Refresh phone status</button>
      </div>
      <p className="text-sm text-[#718276] mt-3">
        SMS and WhatsApp entry-pass links are sent only to guests who verified
        their phone and explicitly opted into each channel. Actual delivery
        requires Twilio configuration; an accepted status is not handset delivery proof.
      </p>
      {!phoneDeliveries.length && <p className="text-sm text-[#718276] mt-4">
        No eligible phone delivery jobs yet.</p>}
      <div className="mt-4 space-y-3">
        {phoneDeliveries.map(row => <article className="rounded-xl border p-4 text-sm"
          key={row.id}>
          <div className="flex gap-3 justify-between flex-wrap">
            <strong>{row.partyLabel} · {row.channel}</strong>
            <span className="font-semibold">{row.status}</span>
          </div>
          <p className="text-[#718276] mt-1">{row.recipient}</p>
          <p className="text-xs text-[#718276] mt-1">
            {data?.sessions.find(session => session.id === row.sessionId)?.title}
          </p>
          {row.deliveryState && <p className="mt-2 text-xs text-[#526e5c]">
            Twilio delivery report: <strong>{row.deliveryState}</strong>
            {row.deliveryUpdatedAt ? ' · ' +
              displayDateTime(row.deliveryUpdatedAt) : ''}
          </p>}
          {row.deliveryErrorCode && <p className="text-amber-800 mt-2">
            Twilio delivery error: {row.deliveryErrorCode}</p>}
          {row.errorCode && <p className="text-amber-800 mt-2">
            Delivery needs attention: {row.errorCode}</p>}
        </article>)}
      </div>
    </section>}


  </main>;
}

export default function GatePage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <OrganiserShell>{() => <GateCheckIn eventId={eventId}/>}</OrganiserShell>;
}
