'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';

type PhoneStatus = {
  available: boolean;
  channels: { sms: boolean; whatsapp: boolean };
  status: 'NONE' | 'PENDING' | 'ACTIVE' | 'UNSUBSCRIBED';
  sms: boolean; whatsapp: boolean; canSubscribe: boolean;
};

/** Public bearer-link screen: guest opts in and proves phone ownership. */
export function GuestPhonePreferences({ token, rsvpStatus }: {
  token: string;
  rsvpStatus: 'ATTENDING' | 'DECLINED' | null;
}) {
  const [status, setStatus] = useState<PhoneStatus | null>(null);
  const [phone, setPhone] = useState('');
  const [sms, setSms] = useState(true);
  const [whatsapp, setWhatsapp] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function refresh() {
    const next = await api<PhoneStatus>('/public/guest-phone/status', {
      method: 'POST', body: JSON.stringify({ token }),
    });
    setStatus(next);
  }

  useEffect(() => {
    let live = true;
    void api<PhoneStatus>('/public/guest-phone/status', {
      method: 'POST', body: JSON.stringify({ token }),
    }).then(result => {
      if (live) {
        setStatus(result);
        setSms(result.channels.sms);
      }
    }).catch(() => { if (live) setStatus(null); });
    return () => { live = false; };
  }, [token, rsvpStatus]);

  async function subscribe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/public/guest-phone/subscribe', {
        method: 'POST', body: JSON.stringify({
          token, phone: phone.trim(), sms, whatsapp,
        }),
      });
      setPhone('');
      await refresh();
      setNotice('An SMS verification code was requested. Enter it below to activate your selections.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to request SMS verification');
    } finally { setBusy(false); }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/public/guest-phone/verify', {
        method: 'POST', body: JSON.stringify({ token, code: code.trim() }),
      });
      setCode('');
      await refresh();
      setNotice('Phone verified! Your selected channels are now enabled.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to confirm code');
    } finally { setBusy(false); }
  }

  async function unsubscribe() {
    if (!window.confirm('Stop SMS and WhatsApp entry pass notifications?')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/public/guest-phone/unsubscribe', {
        method: 'POST', body: JSON.stringify({ token }),
      });
      await refresh();
      setNotice('Phone notifications have been switched off.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to stop phone messages');
    } finally { setBusy(false); }
  }

  return <section className="panel p-6 sm:p-9 mt-8" aria-label="Phone notification preferences">
    <h2 className="font-serif text-2xl">Entry passes by phone</h2>
    <p className="mt-3 text-sm leading-6 text-[#718176]">
      Choose whether you want your private entry-pass link and backup code by SMS,
      WhatsApp, or both. Your QR image remains safely available in this invitation
      when the 48-hour release window begins. Phone messages are optional.
    </p>

    {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-4 text-sm text-[#285d42]">{notice}</p>}

    {status && !status.available && <p className="mt-5 text-sm text-[#718176]">
      Optional SMS and WhatsApp notifications are not switched on for InviteFlow yet.
      The platform administrator must configure and approve the phone messaging
      provider before guests can verify numbers and opt in.
      You can still view your invitation and retrieve your entry QR code or backup
      code here when they become available, without a phone subscription.
    </p>}
    {rsvpStatus !== 'ATTENDING' && status?.available && <p className="mt-5 text-sm text-[#718176]">
      Accept the invitation above to request phone notifications.
    </p>}

    {status?.status === 'ACTIVE' && <div className="mt-5 rounded-lg bg-[#edf6ef] p-4 text-sm text-[#285d42]">
      <strong>Your phone number is verified.</strong>
      <p className="mt-2">{[
        status.sms ? 'SMS' : null, status.whatsapp ? 'WhatsApp' : null,
      ].filter(Boolean).join(' and ')} enabled for entry passes.</p>
    </div>}
    {status?.status === 'UNSUBSCRIBED' && <p className="mt-5 text-sm text-[#718176]">
      Phone notifications are off. You can re-subscribe with a fresh verification below.
    </p>}

    {status?.available && status?.canSubscribe &&
      status.status !== 'ACTIVE' && status.status !== 'PENDING' &&
      <form className="mt-6 space-y-4" onSubmit={event => void subscribe(event)}>
        <label className="block">
          <span className="label">Your phone number (international format)</span>
          <input className="input" required type="tel" autoComplete="tel"
            pattern="\+[1-9][0-9]{7,14}" maxLength={16}
            placeholder="+447700900123" value={phone}
            onChange={event => setPhone(event.target.value)}/>
        </label>
        <fieldset className="space-y-3">
          <legend className="label">Send my entry pass through</legend>
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" checked={sms} disabled={!status.channels.sms}
              onChange={event => setSms(event.target.checked)}/>
            SMS {!status.channels.sms && '(not configured)'}
          </label>
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" checked={whatsapp}
              disabled={!status.channels.whatsapp}
              onChange={event => setWhatsapp(event.target.checked)}/>
            WhatsApp {!status.channels.whatsapp && '(not configured)'}
          </label>
        </fieldset>
        <p className="text-xs leading-5 text-[#718176]">
          We will send an SMS verification code even if you select WhatsApp only.
          Your number will not receive private passes until verified. You can opt
          out at any time on this page or reply STOP to your sender.
          A later START does not restore notifications automatically; you must opt in again.
          Message and data rates may apply.
        </p>
        <button type="submit" className="btn-primary"
          disabled={busy || (!sms && !whatsapp)}>
          {busy ? 'Requesting…' : 'Send verification SMS'}
        </button>
      </form>}

    {status?.available && status?.status === 'PENDING' &&
      status.canSubscribe && <form className="mt-6 space-y-4"
        onSubmit={event => void verify(event)}>
        <p className="text-sm text-[#718176]">
          Enter the code sent to your phone within ten minutes.
          A maximum of five attempts is allowed. You can request a new code
          after the cooldown by restarting your subscription.
        </p>
        <label className="block">
          <span className="label">SMS verification code</span>
          <input className="input" type="text" inputMode="numeric" required
            pattern="[0-9]{4,10}" maxLength={10} autoComplete="one-time-code"
            value={code} onChange={event => setCode(event.target.value)}/>
        </label>
        <button className="btn-primary" type="submit" disabled={busy}>
          {busy ? 'Verifying…' : 'Verify my number'}
        </button>
      </form>}

    {(status?.status === 'ACTIVE' || status?.status === 'PENDING') &&
      <button className="btn-secondary mt-5" type="button" disabled={busy}
        onClick={() => void unsubscribe()}>Stop phone notifications</button>}
  </section>;
}
