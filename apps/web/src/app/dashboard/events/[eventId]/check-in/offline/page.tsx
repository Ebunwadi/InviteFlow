'use client';

import { displayDateTime } from '@/lib/date-format';


import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Camera, CameraOff, CloudUpload, LockKeyhole, ScanLine } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import {
  findOfflinePass, listOfflinePackages, loadOfflinePackage,
  removeOfflinePackage, saveOfflinePackage,
} from '@/lib/offline-gate';
import type { OfflinePackage, OfflineManifest, QueuedAdmission } from '@/lib/offline-gate';

type SessionList = {
  eventName: string;
  sessions: Array<{ id: string; title: string }>;
};
type Scanner = { detect(video: HTMLVideoElement): Promise<Array<{ rawValue: string }>> };
type DetectorWindow = Window & {
  BarcodeDetector?: new (settings: { formats: string[] }) => Scanner;
};

/**
 * Offline mode is provisional only. Hash-matched passes and locally queued
 * attendees must be revalidated by the ordinary live admit endpoint on sync.
 * No automatic admissions, no unauthenticated server mutations, no plaintext
 * local credential storage.
 */
function OfflineGate({ eventId }: { eventId: string }) {
  const [onlineSessions, setOnlineSessions] = useState<SessionList['sessions']>([]);
  const [savedSessions, setSavedSessions] = useState<Array<{
    sessionId: string; sessionTitle: string; expiresAt: string;
  }>>([]);
  const [sessionId, setSessionId] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [packageData, setPackageData] = useState<OfflinePackage | null>(null);
  const [credential, setCredential] = useState('');
  const [matched, setMatched] = useState<{
    pass: OfflineManifest['passes'][number]; credential: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  // The clock is updated outside React render, keeping the validity UI pure.
  const [clock, setClock] = useState(0);
  const [serviceWorkerReady, setServiceWorkerReady] = useState(false);
  const cameraStream = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scanInProgress = useRef(false);

  const refreshSaved = useCallback(async () => {
    const items = await listOfflinePackages(eventId);
    setSavedSessions(items);
    setSessionId(old => old || items[0]?.sessionId || '');
  }, [eventId]);

  useEffect(() => {
    let live = true;
    void listOfflinePackages(eventId).then(items => {
      if (!live) return;
      setSavedSessions(items);
      setSessionId(old => old || items[0]?.sessionId || '');
    }).catch(() => {
      if (live) setError('Encrypted device storage unavailable. Use a supported browser.');
    });
    api<SessionList>('/events/' + eventId + '/check-in/sessions')
      .then(next => {
        if (live) {
          setOnlineSessions(next.sessions);
          setSessionId(old => old || next.sessions[0]?.id || '');
        }
      })
      .catch(() => { /* Device may be offline, stored manifests still work. */ });
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/offline-gate-sw.js')
        .then(() => { if (live) setServiceWorkerReady(true); })
        .catch(() => { if (live) setNotice('Offline app shell could not be installed.'); });
    }
    return () => { live = false; };
  }, [eventId]);

  useEffect(() => {
    const initial = window.setTimeout(() => setClock(Date.now()), 0);
    const interval = window.setInterval(() => setClock(Date.now()), 1000);
    return () => { window.clearTimeout(initial); window.clearInterval(interval); };
  }, []);

  function stopCamera() {
    if (pollTimer.current) clearTimeout(pollTimer.current);
    pollTimer.current = null;
    cameraStream.current?.getTracks().forEach(track => track.stop());
    cameraStream.current = null;
    setCameraOn(false);
  }
  useEffect(() => () => {
    if (pollTimer.current) clearTimeout(pollTimer.current);
    cameraStream.current?.getTracks().forEach(track => track.stop());
  }, []);

  async function prepareShell() {
    if (!('serviceWorker' in navigator)) {
      setError('This browser does not support offline service workers'); return;
    }
    try {
      const registration = await navigator.serviceWorker.ready;
      // An active service worker may not yet control the first page load.
      // Message it directly to cache the offline route and bundled assets.
      registration.active?.postMessage({
        type: 'PREPARE_GATE', path: window.location.pathname,
      });
      const paths = new Set<string>();
      document.querySelectorAll('script[src^="/_next/static/"],link[href^="/_next/static/"]')
        .forEach(el => {
          const url = el.getAttribute('src') || el.getAttribute('href');
          if (url) paths.add(url);
        });
      registration.active?.postMessage({
        type: 'PREPARE_ASSETS', paths: [...paths],
      });
      setNotice('Offline page assets requested for caching. Test in airplane mode before event day.');
    } catch {
      setError('Could not prepare the offline application shell');
    }
  }

  async function downloadManifest() {
    if (!sessionId || passphrase.length < 12) {
      setError('Choose a session and a passphrase of at least 12 characters.'); return;
    }
    if (!navigator.onLine) {
      setError('Connect to the internet to prepare a fresh gate manifest.'); return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const manifest = await api<OfflineManifest>(
        '/events/' + eventId + '/check-in/offline-manifest/' + sessionId,
      );
      const current = savedSessions.some(s => s.sessionId === sessionId)
        ? await loadOfflinePackage(eventId, sessionId, passphrase)
        : null;
      if (current?.admissions.some(a => a.status === 'PENDING')) {
        throw new Error('Synchronise pending offline scans before replacing the manifest.');
      }
      const fresh: OfflinePackage = { manifest, admissions: current?.admissions ?? [] };
      await saveOfflinePackage(fresh, passphrase);
      setPackageData(fresh); setMatched(null);
      await refreshSaved();
      await prepareShell();
      setNotice('Encrypted roster prepared. Test offline access on this device before the event.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not download manifest');
    } finally { setBusy(false); }
  }

  async function unlock() {
    if (!sessionId || !passphrase) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const data = await loadOfflinePackage(eventId, sessionId, passphrase);
      setPackageData(data); setMatched(null);
      const expired = Date.now() >= Date.parse(data.manifest.expiresAt);
      setNotice(expired ? 'Manifest expired: you may sync old scans, but cannot add new ones.'
        : 'Encrypted roster unlocked. Offline scanning is available.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not unlock offline roster');
    } finally { setBusy(false); }
  }

  async function lookup(input: string) {
    if (scanInProgress.current || !packageData) return;
    scanInProgress.current = true;
    setError(''); setNotice('');
    try {
      const result = await findOfflinePass(packageData.manifest, input.trim());
      if (!result) {
        setMatched(null);
        setError('Pass not found in this session snapshot, invalid, or outside its offline entry window.');
      } else {
        setMatched(result);
        setCredential('');
        stopCamera();
      }
    } finally { scanInProgress.current = false; }
  }

  async function queueAdmission(attendeeId: string, name: string) {
    if (!packageData || !matched || !passphrase) return;
    const manifest = packageData.manifest;
    if (clock < Date.parse(manifest.entryOpensAt) ||
        clock >= Date.parse(manifest.expiresAt)) {
      setError('Offline manifest is not currently valid for new admissions.'); return;
    }
    const guest = matched.pass.attendees.find(a => a.id === attendeeId);
    if (!guest || guest.alreadyCheckedIn ||
        packageData.admissions.some(a => a.attendeeId === attendeeId)) {
      setError('Guest already checked in or recorded on this device.'); return;
    }
    const next: QueuedAdmission = {
      id: crypto.randomUUID(), sessionId: manifest.sessionId, attendeeId, name,
      credential: matched.credential, createdAt: new Date().toISOString(),
      status: 'PENDING', note: 'Awaiting online verification',
    };
    const updated: OfflinePackage = {
      ...packageData, admissions: [...packageData.admissions, next],
    };
    setBusy(true); setError('');
    try {
      await saveOfflinePackage(updated, passphrase);
      setPackageData(updated);
      setNotice('Provisional offline scan encrypted locally. Not yet centrally admitted.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not securely queue scan');
    } finally { setBusy(false); }
  }

  async function syncPending() {
    if (!packageData || !passphrase || !navigator.onLine) {
      setError('Reconnect to the internet before synchronising.'); return;
    }
    setBusy(true); setError(''); setNotice('');
    let current = packageData;
    let synced = 0, clashes = 0, denied = 0;
    try {
      for (const entry of current.admissions.filter(a => a.status === 'PENDING')) {
        let updated: QueuedAdmission;
        try {
          const result = await api<{
            admitted: boolean; alreadyCheckedIn: boolean;
          }>('/events/' + eventId + '/check-in/admit', {
            method: 'POST',
            body: JSON.stringify({
              sessionId: entry.sessionId,
              attendeeId: entry.attendeeId,
              credential: entry.credential,
            }),
          });
          updated = {
            ...entry, credential: '', status: result.alreadyCheckedIn
              ? 'ALREADY_ADMITTED' : 'SYNCED',
            note: result.alreadyCheckedIn
              ? 'Previously admitted on server. Investigate possible multi-device duplicate.'
              : 'Verified and admitted by server',
          };
          if (result.alreadyCheckedIn) clashes++;
          else synced++;
        } catch (cause: unknown) {
          // Only a definite 404 from server-side pass validation closes a
          // pending admission. Network failures, 5xx, authentication expiry,
          // rate limits and concurrent conflicts MUST retain the encrypted
          // credential for a later attempt; never silently discard a scan.
          if (!(cause instanceof ApiError) || cause.status !== 404) {
            throw new Error('Sync interrupted or requires attention. Pending scans remain encrypted. Reconnect or sign in and retry.');
          }
          updated = {
            ...entry, credential: '', status: 'REJECTED',
            note: 'Live server refused this pass or session. Review revoked credentials, RSVP or admission window.',
          };
          denied++;
        }
        current = {
          ...current,
          admissions: current.admissions.map(a => a.id === entry.id ? updated : a),
        };
        // Commit results after EACH server response. A crash cannot discard
        // already reconciled outcomes or resend unrelated credentials.
        await saveOfflinePackage(current, passphrase);
        setPackageData(current);
      }
      setNotice('Sync complete: ' + synced + ' admitted, ' + clashes +
        ' already present, ' + denied + ' rejected.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Sync interrupted');
    } finally { setBusy(false); }
  }

  async function clearDevice() {
    if (!sessionId || !window.confirm(
      'Delete encrypted roster and scan history from this device? Pending scans will be lost.',
    )) return;
    setBusy(true);
    try {
      await removeOfflinePackage(eventId, sessionId);
      setPackageData(null); setMatched(null);
      await refreshSaved(); setNotice('Device roster deleted.');
    } catch { setError('Could not delete the encrypted offline data'); }
    finally { setBusy(false); }
  }

  async function startCamera() {
    const detectorClass = (window as DetectorWindow).BarcodeDetector;
    if (!detectorClass) {
      setError('Camera QR detection unsupported in this browser. Paste QR or enter backup code manually.'); return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: 'environment' },
      });
      cameraStream.current = stream;
      setCameraOn(true);
      const video = videoRef.current;
      if (!video) { stream.getTracks().forEach(t => t.stop()); setCameraOn(false); return; }
      video.srcObject = stream;
      await video.play();
      const detector = new detectorClass({ formats: ['qr_code'] });
      const scan = async () => {
        if (!cameraStream.current) return;
        try {
          const codes = await detector.detect(video);
          if (codes[0]?.rawValue) {
            await lookup(codes[0].rawValue);
            return;
          }
        } catch { /* Some frames are undecodable; manual fallback remains available. */ }
        pollTimer.current = setTimeout(() => { void scan(); }, 250);
      };
      void scan();
    } catch {
      setError('Camera unavailable. Check HTTPS/permissions or use the manual special code.');
      stopCamera();
    }
  }

  const sessions = [...onlineSessions, ...savedSessions.map(s => ({
    id: s.sessionId, title: s.sessionTitle,
  }))].filter((s, i, all) => all.findIndex(o => o.id === s.id) === i);
  const pending = packageData?.admissions.filter(a => a.status === 'PENDING') ?? [];
  const valid = !!packageData &&
    clock >= Date.parse(packageData.manifest.entryOpensAt) &&
    clock < Date.parse(packageData.manifest.expiresAt);

  return <main className="shell py-10 pb-24 space-y-7">
    <Link href={'/dashboard/events/' + eventId + '/check-in'}
      className="inline-flex gap-2 text-sm text-[#315c4a]">
      <ArrowLeft size={16}/> Gate check-in
    </Link>
    <div>
      <p className="eyebrow">Encrypted offline gate</p>
      <h1 className="font-serif text-4xl mt-2">Offline digital scanning</h1>
      <p className="text-sm mt-3 text-[#718276]">
        Scan and provisionally record guests without a network connection,
        then synchronise securely when back online. A local scan is never
        a final admission until the server accepts it.
      </p>
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-[#edf6ef] p-4 text-[#315c4a]">{notice}</p>}
    <section className="panel p-5 space-y-4">
      <h2 className="font-serif text-2xl">1. Prepare or unlock this device</h2>
      <p className="text-xs text-[#718276]">
        Connect to HTTPS, sign in, choose a session and prepare a roster
        within 48 hours of the session. The package expires in up to 12 hours.
        Use a different, memorable 12+ character passphrase per device;
        losing it means the encrypted scan queue cannot be recovered.
      </p>
      <label className="label block">Session
        <select className="input mt-2" value={sessionId} onChange={e => {
          setSessionId(e.target.value); setPackageData(null); setMatched(null);
        }}>
          <option value="">Choose session</option>
          {sessions.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
        </select>
      </label>
      <label className="label block">Local encryption passphrase
        <input className="input mt-2" type="password" autoComplete="off"
          minLength={12} value={passphrase}
          onChange={e => setPassphrase(e.target.value)}
          placeholder="At least 12 characters — not your account password"/>
      </label>
      <div className="flex gap-2 flex-wrap">
        <button className="btn-primary" type="button" disabled={busy || !sessionId || passphrase.length < 12}
          onClick={() => void downloadManifest()}>
          <LockKeyhole size={16}/> Prepare encrypted roster online
        </button>
        <button className="btn-secondary" type="button" disabled={busy || !sessionId || !passphrase}
          onClick={() => void unlock()}>Unlock saved roster</button>
        <button className="btn-secondary" type="button" disabled={busy || !sessionId}
          onClick={() => void clearDevice()}>Clear device data</button>
      </div>
      <p className="text-xs text-[#718276]">
        Offline app shell: {serviceWorkerReady ? 'Service worker registered' : 'Not yet ready'}.
        First prepare while online, reload this page, and test in airplane mode.
      </p>
    </section>

    {packageData && <section className="panel p-5 space-y-4">
      <h2 className="font-serif text-2xl">2. Scan guest passes</h2>
      <p className="text-sm">
        {packageData.manifest.eventName} · {packageData.manifest.sessionTitle} ·{' '}
        {packageData.manifest.passes.reduce((n, p) => n + p.attendees.length, 0)} attendees
      </p>
      <p className="text-xs text-[#718276]">
        Expires {displayDateTime(packageData.manifest.expiresAt)}.
        {packageData.manifest.skippedOutdatedPasses > 0 &&
          ' ' + packageData.manifest.skippedOutdatedPasses +
          ' outdated passes excluded — refresh guest links.'}
      </p>
      {!valid && <p className="text-sm text-amber-800">
        New offline admissions are unavailable until the permitted entry
        window opens, or this snapshot has expired. Pending scans can still sync.
      </p>}
      <div className="flex gap-2">
        {!cameraOn ? <button className="btn-secondary" type="button"
          disabled={!valid || busy} onClick={() => void startCamera()}>
          <Camera size={16}/> Start QR camera
        </button> : <button className="btn-secondary" type="button"
          onClick={stopCamera}><CameraOff size={16}/> Stop camera</button>}
      </div>
      <video ref={videoRef} muted playsInline
        className={cameraOn ? 'w-full max-w-md rounded-xl bg-black' : 'hidden'}/>
      <div className="flex flex-wrap gap-2 items-end">
        <label className="label flex-1 min-w-52">QR contents or backup special code
          <input className="input mt-2" value={credential}
            maxLength={100} onChange={e => setCredential(e.target.value)}
            placeholder="Paste QR or type G… code"/>
        </label>
        <button className="btn-primary" type="button" disabled={!valid || busy || !credential.trim()}
          onClick={() => void lookup(credential)}><ScanLine size={16}/> Verify locally</button>
      </div>
      {matched && <div className="rounded-xl border p-4 space-y-3">
        <h3 className="font-semibold">{matched.pass.partyLabel}</h3>
        <p className="text-xs text-[#718276]">
          QR/special code hash matched this encrypted snapshot. Check each
          person before recording a provisional admission.
        </p>
        {matched.pass.attendees.map(a => {
          const recorded = packageData.admissions.find(x => x.attendeeId === a.id);
          return <div className="flex gap-3 justify-between items-center" key={a.id}>
            <span className="text-sm">{a.name}
              {a.alreadyCheckedIn ? ' · Already admitted before snapshot' : ''}
              {recorded ? ' · ' + recorded.status : ''}
            </span>
            <button className="btn-secondary" type="button"
              disabled={busy || !!recorded || a.alreadyCheckedIn || !valid}
              onClick={() => void queueAdmission(a.id, a.name)}>
              Record provisional
            </button>
          </div>;
        })}
      </div>}
    </section>}

    {packageData && <section className="panel p-5 space-y-4">
      <h2 className="font-serif text-2xl">3. Reconcile when online</h2>
      <p className="text-sm">
        {pending.length} pending encrypted scans ·{' '}
        {packageData.admissions.filter(a => a.status === 'SYNCED').length} accepted by server ·{' '}
        {packageData.admissions.filter(a => a.status === 'ALREADY_ADMITTED').length} previously admitted ·{' '}
        {packageData.admissions.filter(a => a.status === 'REJECTED').length} rejected
      </p>
      <button className="btn-primary" type="button" disabled={busy || !pending.length}
        onClick={() => void syncPending()}>
        <CloudUpload size={17}/> Synchronise pending scans
      </button>
      <p className="text-xs text-[#718276]">
        Sign in before sync. A pass revoked during the outage, invalid
        attendee, duplicate across devices or expired entry window may be
        rejected. Review each conflict; never override it automatically.
      </p>
      <div className="space-y-2">
        {packageData.admissions.map(a => <div key={a.id}
          className="rounded-lg border p-3 text-sm flex justify-between gap-3 flex-wrap">
          <div><strong>{a.name}</strong>
            <p className="text-xs text-[#718276]">{a.note}</p>
          </div>
          <span>{a.status}</span>
        </div>)}
      </div>
    </section>}
    <p className="text-xs text-amber-800">
      This app cannot guarantee global duplicate prevention between disconnected
      devices, instant revocation, or final admission while offline.
      Those decisions are enforced upon synchronisation.
    </p>
  </main>;
}

export default function OfflineGatePage() {
  const { eventId } = useParams<{ eventId: string }>();
  // Intentionally no online-only OrganiserShell: cached shell remains usable
  // after reconnection loss; API authentication still gates preparation/sync.
  return <OfflineGate eventId={eventId}/>;
}
