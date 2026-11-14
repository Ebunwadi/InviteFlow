'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Eye, RotateCcw, Save } from 'lucide-react';
import { OrganiserShell } from '@/components/organiser-shell';
import { api } from '@/lib/api';
import type { EmailTemplateData, EmailTemplateLayout } from '@/lib/email-templates';

type AccountPurpose = 'VERIFY_EMAIL' | 'RESET_PASSWORD';
type Saved = EmailTemplateData & {
  purpose: AccountPurpose; version: number; isCustom: boolean;
};
type Preview = { subject: string; text: string; html: string; previewOnly: true };

const CATEGORIES: Array<{ id: AccountPurpose; name: string; description: string }> = [
  { id: 'VERIFY_EMAIL', name: 'Email verification',
    description: 'Sent when a new organiser signs up or resends verification.' },
  { id: 'RESET_PASSWORD', name: 'Password recovery',
    description: 'Sent after an organiser requests a password reset.' },
];

function Content({ accountName }: { accountName: string }) {
  const [templates, setTemplates] = useState<Saved[]>([]);
  const [purpose, setPurpose] = useState<AccountPurpose>('VERIFY_EMAIL');
  const [draft, setDraft] = useState<Saved | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadPreview = useCallback(async (template: Saved) => {
    return api<Preview>('/account/email-templates/' + template.purpose + '/preview', {
      method: 'POST', body: JSON.stringify({
        ...contentOf(template), expectedVersion: template.version,
      }),
    });
  }, []);

  useEffect(() => {
    let active = true;
    void api<Saved[]>('/account/email-templates')
      .then(async rows => {
        if (!active) return;
        setTemplates(rows);
        const selected = rows.find(t => t.purpose === 'VERIFY_EMAIL');
        if (selected) {
          setDraft(selected);
          const result = await loadPreview(selected);
          if (active) setPreview(result);
        }
      }).catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not open templates');
      }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadPreview]);

  function patch<K extends keyof EmailTemplateData>(key: K, value: EmailTemplateData[K]) {
    setDraft(old => old ? { ...old, [key]: value } : old);
    setDirty(true); setPreview(null); setError(''); setNotice('');
  }
  async function select(next: AccountPurpose) {
    if (next === purpose) return;
    if (dirty && !window.confirm('Discard unsaved changes?')) return;
    const row = templates.find(t => t.purpose === next);
    if (!row) return;
    setDraft(row); setPurpose(next); setDirty(false);
    setNotice(''); setError(''); setPreview(null); setBusy(true);
    try { setPreview(await loadPreview(row)); }
    catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Preview unavailable');
    } finally { setBusy(false); }
  }
  async function previewDraft() {
    if (!draft) return;
    setBusy(true); setError('');
    try { setPreview(await loadPreview(draft)); }
    catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Preview failed');
    } finally { setBusy(false); }
  }
  async function save() {
    if (!draft) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const saved = await api<Saved>('/account/email-templates/' + purpose, {
        method: 'PUT', body: JSON.stringify({
          ...contentOf(draft), expectedVersion: draft.version,
        }),
      });
      setDraft(saved); setDirty(false);
      setTemplates(old => old.map(t => t.purpose === saved.purpose ? saved : t));
      setNotice('Template v' + saved.version + ' saved. Future queued account emails will use it.');
      try { setPreview(await loadPreview(saved)); }
      catch { setPreview(null); setNotice('Template saved, but preview did not load.'); }
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Save failed');
    } finally { setBusy(false); }
  }
  async function restoreDefault() {
    if (!draft || !window.confirm('Restore the default copy for this email type? Already queued emails are unaffected.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/account/email-templates/' + purpose, { method: 'DELETE' });
      const rows = await api<Saved[]>('/account/email-templates');
      const value = rows.find(t => t.purpose === purpose);
      setTemplates(rows); setDraft(value ?? null); setDirty(false);
      setPreview(value ? await loadPreview(value) : null);
      setNotice('Restored the built-in email template.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not restore default');
    } finally { setBusy(false); }
  }
  if (loading) return <p className="shell py-20" role="status">Loading account email templates…</p>;
  if (!draft) return <p className="shell py-20 text-red-700" role="alert">
    {error || 'Templates unavailable'}
  </p>;

  return <main className="shell py-10 pb-24">
    <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm text-[#607966] hover:underline">
      <ArrowLeft size={16}/> Back to dashboard
    </Link>
    <p className="eyebrow mt-9">Organiser settings · Account communications</p>
    <h1 className="font-serif text-4xl mt-3">Account Email Templates</h1>
    <p className="text-[#718276] mt-3">
      Personalise verification and password recovery emails for {accountName}.
      New organisers receive safe defaults until they configure their own.
    </p>
    <div className="grid sm:grid-cols-2 gap-3 mt-8">
      {CATEGORIES.map(item => {
        const row = templates.find(t => t.purpose === item.id);
        return <button type="button" key={item.id}
          aria-pressed={item.id === purpose} disabled={busy}
          onClick={() => void select(item.id)}
          className={'panel p-5 text-left border-2 ' +
            (purpose === item.id ? 'border-[#315c4a] bg-[#f1f5ed]' : 'border-transparent')}>
          <strong className="block text-lg">{item.name}</strong>
          <span className="block text-xs text-[#728276] mt-2">{item.description}</span>
          <span className="block text-xs text-[#426b53] mt-2">
            {row?.isCustom ? 'Custom version ' + row.version : 'Built-in default'}
          </span>
        </button>;
      })}
    </div>
    <p className="mt-5 text-sm text-[#728276]">
      Supported variables: <code>{'{{guest_name}}'}</code>, <code>{'{{event_name}}'}</code>
      {' '}(InviteFlow), <code>{'{{expires_in}}'}</code>, and <code>{'{{action_link}}'}</code>
      {' '}(body/footer only). The private action button, expiry and safety guidance are always included.
    </p>
    {error && <p className="mt-5 text-red-700" role="alert">{error}</p>}
    {notice && <p className="mt-5 text-[#285d42]" role="status">{notice}</p>}

    <div className="grid lg:grid-cols-2 gap-7 mt-8 items-start">
      <section className="panel p-6 sm:p-8 space-y-5" aria-label="Account email editor">
        {([
          ['subject', 'Subject line', 200],
          ['preheader', 'Inbox preview text', 200],
          ['headline', 'Main heading', 160],
          ['buttonText', 'Action button label', 80],
        ] as const).map(([field, label, max]) =>
          <div key={field}>
            <label className="label" htmlFor={'account-' + field}>{label}</label>
            <input className="input" id={'account-' + field}
              maxLength={max} disabled={busy} value={draft[field]}
              onChange={e => patch(field, e.target.value)}/>
          </div>)}
        <div>
          <label className="label" htmlFor="account-message">Message</label>
          <textarea className="input min-h-52" id="account-message" maxLength={2500}
            disabled={busy} value={draft.message}
            onChange={e => patch('message', e.target.value)}/>
        </div>
        <div>
          <label className="label" htmlFor="account-footer">Footer</label>
          <textarea className="input min-h-24" id="account-footer" maxLength={500}
            disabled={busy} value={draft.footerText}
            onChange={e => patch('footerText', e.target.value)}/>
        </div>
        <fieldset>
          <legend className="label mb-2">Layout</legend>
          <div className="flex gap-3 flex-wrap">
            {(['CLASSIC', 'MINIMAL', 'ELEGANT'] as EmailTemplateLayout[]).map(layout =>
              <button type="button" key={layout} disabled={busy}
                aria-pressed={draft.layout === layout}
                className={'rounded-lg border-2 p-3 text-sm ' +
                  (draft.layout === layout ? 'border-[#315c4a] bg-[#f1f5ed]' : '')}
                onClick={() => patch('layout', layout)}>{layout}</button>)}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-4">
          {(['accentColor', 'backgroundColor'] as const).map(field => <div key={field}>
            <label className="label" htmlFor={'account-' + field}>
              {field === 'accentColor' ? 'Accent colour' : 'Background colour'}
            </label>
            <div className="flex gap-2 items-center">
              <input type="color" aria-label={field} disabled={busy}
                value={/^#[0-9a-fA-F]{6}$/.test(draft[field]) ? draft[field] : '#315c4a'}
                onChange={e => patch(field, e.target.value)} className="w-12 h-11"/>
              <input id={'account-' + field} className="input min-w-0"
                maxLength={7} disabled={busy} value={draft[field]}
                onChange={e => patch(field, e.target.value)}/>
            </div>
          </div>)}
        </div>
        <p className="text-xs leading-6 text-[#718276]">
          Custom copy is plain text, not HTML or scripts. Preview uses sample links and does not send email.
        </p>
        <div className="flex gap-3 flex-wrap">
          <button className="btn-primary" disabled={!dirty || busy}
            onClick={() => void save()}><Save size={16}/> Save template</button>
          <button className="btn-secondary" disabled={busy}
            onClick={() => void previewDraft()}><Eye size={16}/> Preview</button>
          <button className="btn-secondary" disabled={busy || !draft.isCustom}
            onClick={() => void restoreDefault()}><RotateCcw size={16}/> Restore default</button>
        </div>
      </section>
      <section className="lg:sticky lg:top-6 space-y-4" aria-label="Email preview">
        <div className="panel p-4 text-sm">
          <strong>Preview</strong>
          <p className="mt-3"><strong>Subject:</strong> {preview?.subject ?? 'Click Preview'}</p>
          <p className="mt-2 text-xs text-[#718276]">
            No email is sent until a real account action is requested.
          </p>
        </div>
        <div className="panel overflow-hidden">
          {preview ? <iframe className="block w-full h-[640px] bg-white"
            title="Account email preview" sandbox="" referrerPolicy="no-referrer"
            srcDoc={preview.html}/> : <p className="p-10 text-center text-sm">
              Preview your design to see the result.
            </p>}
        </div>
      </section>
    </div>
  </main>;
}

function contentOf(draft: Saved): EmailTemplateData {
  return {
    subject: draft.subject, preheader: draft.preheader, headline: draft.headline,
    message: draft.message, buttonText: draft.buttonText,
    footerText: draft.footerText, layout: draft.layout,
    accentColor: draft.accentColor, backgroundColor: draft.backgroundColor,
  };
}

export default function AccountEmailTemplatesPage() {
  return <OrganiserShell>{user => <Content accountName={user.displayName}/>}</OrganiserShell>;
}
