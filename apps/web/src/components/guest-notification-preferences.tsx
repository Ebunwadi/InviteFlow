'use client';

import { useEffect, useState, type SubmitEventHandler } from 'react';
import { api } from '@/lib/api';

type PreferenceStatus = {
  status: 'NONE' | 'PENDING' | 'ACTIVE' | 'UNSUBSCRIBED';
  reminders: boolean;
  updates: boolean;
  canSubscribe: boolean;
};

/** Guest preferences are opt-in and separate from organiser-supplied email. */
export function GuestNotificationPreferences({ token, rsvpStatus }: {
  token: string;
  rsvpStatus: 'ATTENDING' | 'DECLINED' | null;
}) {
  const [status, setStatus] = useState<PreferenceStatus | null>(null);
  const [email, setEmail] = useState('');
  const [reminders, setReminders] = useState(true);
  const [updates, setUpdates] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let mounted = true;
    void api<PreferenceStatus>('/public/guest-notifications/status', {
      method: 'POST', body: JSON.stringify({ token }),
    }).then(result => { if (mounted) setStatus(result); })
      .catch(() => { if (mounted) setStatus(null); });
    return () => { mounted = false; };
  }, [token, rsvpStatus]);

  const submit: SubmitEventHandler<HTMLFormElement> = async event => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/public/guest-notifications/subscribe', {
        method: 'POST',
        body: JSON.stringify({ token, email: email.trim(), reminders, updates }),
      });
      // Keep email private; do not display it in a public view or URL.
      setEmail('');
      setNotice('Check your email for a confirmation link. Notifications only start after you confirm.');
      const latest = await api<PreferenceStatus>('/public/guest-notifications/status', {
        method: 'POST', body: JSON.stringify({ token }),
      });
      setStatus(latest);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to save preferences.');
    } finally { setBusy(false); }
  };

  async function stopEmails() {
    if (busy || !window.confirm('Stop event reminders and updates for this invitation?')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/public/guest-notifications/unsubscribe-invitation', {
        method: 'POST', body: JSON.stringify({ token }),
      });
      setStatus({ status: 'UNSUBSCRIBED', reminders: false,
        updates: false, canSubscribe: rsvpStatus === 'ATTENDING' });
      setNotice('Event email notifications have been switched off.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to unsubscribe.');
    } finally { setBusy(false); }
  }

  return <section className="panel p-6 sm:p-9 mt-8" aria-label="Email notification preferences">
    <h2 className="font-serif text-2xl">Wedding reminders &amp; updates</h2>
    <p className="mt-3 text-sm leading-6 text-[#718176]">
      Would you like email reminders or important event updates?
      This is optional and does not affect your RSVP.
    </p>

    {status?.status === 'ACTIVE' && <div className="mt-5 rounded-lg bg-[#edf6ef] p-4 text-sm text-[#285d42]">
      <strong>You have confirmed your email preferences.</strong>
      <p className="mt-2">{[
        status.reminders ? 'Reminders' : null,
        status.updates ? 'Event updates' : null,
      ].filter(Boolean).join(' and ') || 'Notifications'} enabled.</p>
    </div>}
    {status?.status === 'PENDING' && <p role="status" className="mt-5 text-sm text-amber-800">
      Email confirmation pending. Open your inbox on this device and follow
      the confirmation link to activate reminders and updates.
    </p>}
    {status?.status === 'UNSUBSCRIBED' && <p className="mt-5 text-sm text-[#718176]">
      Notifications are currently off. You can opt in again below.
    </p>}
    {rsvpStatus !== 'ATTENDING' && <p className="mt-5 text-sm text-[#718176]">
      Accept the invitation first if you would like to receive email notifications.
      You can change your RSVP using the form above.
    </p>}
    {error && <p className="mt-4 text-sm text-red-700" role="alert">{error}</p>}
    {notice && <p className="mt-4 text-sm text-[#285d42]" role="status">{notice}</p>}

    {rsvpStatus === 'ATTENDING' && status?.status !== 'ACTIVE' &&
      <form className="mt-6 space-y-4" onSubmit={submit}>
        <div>
          <label className="label" htmlFor="guest-notification-email">Your email address</label>
          <input className="input" type="email" id="guest-notification-email"
            autoComplete="email" required maxLength={320}
            value={email} onChange={event => setEmail(event.target.value)}
            placeholder="you@example.com"/>
        </div>
        <fieldset className="space-y-3">
          <legend className="label">Send me</legend>
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" checked={reminders}
              onChange={event => setReminders(event.target.checked)}/>
            Event reminders
          </label>
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" checked={updates}
              onChange={event => setUpdates(event.target.checked)}/>
            Schedule and event updates
          </label>
        </fieldset>
        <p className="text-xs leading-5 text-[#718176]">
          No notifications will be sent without confirming your email address.
          You can unsubscribe at any time using a link in our emails.
          Your organiser can send scheduled reminders and event updates using these preferences.
        </p>
        <button type="submit" className="btn-primary" disabled={busy || (!reminders && !updates)}>
          {busy ? 'Requesting confirmation…' : 'Request email confirmation'}
        </button>
      </form>}

    {(status?.status === 'ACTIVE' || status?.status === 'PENDING') &&
      <button type="button" className="btn-secondary mt-5" onClick={() => void stopEmails()}
        disabled={busy}>Stop receiving event emails</button>}
  </section>;
}
