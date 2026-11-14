'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Eye, Mail, Save, RotateCcw, Plus, Trash2, Check } from 'lucide-react';
import { OrganiserShell } from '@/components/organiser-shell';
import { api } from '@/lib/api';
import type { EventDetail } from '@/lib/events';
import {
  CUSTOM_TEMPLATE_STARTER, EMAIL_VARIABLES, TEMPLATE_PURPOSES,
} from '@/lib/email-templates';
import type {
  EmailPreview, EmailTemplateData, EmailTemplatePurpose,
  EmailTemplateRecord, EmailTemplateWrite,
} from '@/lib/email-templates';

function activeForPurpose(
  items: EmailTemplateRecord[], purpose: EmailTemplatePurpose,
): EmailTemplateRecord | undefined {
  return items.find(item => item.purpose === purpose && item.isActive) ??
    items.find(item => item.purpose === purpose);
}

function TemplateWorkspace({ eventId }: { eventId: string }) {
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [templates, setTemplates] = useState<EmailTemplateRecord[]>([]);
  const [purpose, setPurpose] = useState<EmailTemplatePurpose>('INVITATION');
  const [draft, setDraft] = useState<EmailTemplateRecord | null>(null);
  const [preview, setPreview] = useState<EmailPreview | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');

  const previewRequest = useCallback(async (
    selected: EmailTemplateRecord,
  ): Promise<EmailPreview> => {
    const payload: EmailTemplateWrite = {
      subject: selected.subject, preheader: selected.preheader,
      headline: selected.headline, message: selected.message,
      buttonText: selected.buttonText, footerText: selected.footerText,
      layout: selected.layout, accentColor: selected.accentColor,
      backgroundColor: selected.backgroundColor,
      expectedVersion: selected.version,
    };
    return api<EmailPreview>(
      '/events/' + eventId + '/email-templates/' + selected.purpose + '/preview',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  }, [eventId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<EventDetail>('/events/' + eventId),
      api<EmailTemplateRecord[]>('/events/' + eventId + '/email-templates'),
    ]).then(async ([nextEvent, nextTemplates]) => {
      if (!active) return;
      setEvent(nextEvent); setTemplates(nextTemplates);
      const first = activeForPurpose(nextTemplates, 'INVITATION');
      if (first) {
        setDraft(first);
        const result = await previewRequest(first);
        if (active) setPreview(result);
      }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Unable to load email templates');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId, previewRequest]);

  function patch<Key extends keyof EmailTemplateData>(
    key: Key, value: EmailTemplateData[Key],
  ) {
    setDraft(current => current ? { ...current, [key]: value } : current);
    setDirty(true); setPreview(null); setNotice(''); setError('');
  }

  async function selectPurpose(next: EmailTemplatePurpose) {
    const selected = activeForPurpose(templates, next);
    if (!selected) return;
    // An alternative saved Invitation design has the same purpose as the
    // built-in Invitation card; selecting the card must switch back to the
    // active design, not return early merely because the purpose matches.
    if (selected.id === draft?.id && selected.purpose === draft?.purpose) return;
    if (dirty && !window.confirm('Discard your unsaved template changes?')) return;
    setPurpose(next); setDraft(selected); setDirty(false); setCreateOpen(false);
    setPreview(null); setError(''); setNotice('');
    setBusy(true);
    try { setPreview(await previewRequest(selected)); }
    catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not preview template');
    } finally { setBusy(false); }
  }

  async function selectTemplate(next: EmailTemplateRecord) {
    if (next.id === draft?.id && next.purpose === draft?.purpose) return;
    if (dirty && !window.confirm('Discard your unsaved changes?')) return;
    setDraft(next); setPurpose(next.purpose); setCreateOpen(false);
    setDirty(false); setPreview(null); setError(''); setNotice('');
    setBusy(true);
    try { setPreview(await previewRequest(next)); }
    catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not preview the selected template');
    } finally { setBusy(false); }
  }

  async function createTemplate() {
    const name = newName.trim();
    if (name.length < 2 || name.length > 120) {
      setError('Template name must be between 2 and 120 characters.');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      // Independent top-level card. No built-in category is selected or
      // copied; the server stores this template under purpose CUSTOM.
      const created = await api<EmailTemplateRecord>(
        '/events/' + eventId + '/email-templates/saved', {
          method: 'POST', body: JSON.stringify({
            ...CUSTOM_TEMPLATE_STARTER, expectedVersion: 0,
            purpose: 'CUSTOM', name,
          }),
        },
      );
      const updated = await api<EmailTemplateRecord[]>(
        '/events/' + eventId + '/email-templates',
      );
      setTemplates(updated); setDraft(created); setPurpose(created.purpose);
      setDirty(false); setCreateOpen(false); setNewName('');
      setNotice('Created "' + created.name +
        '" alongside the built-in templates. You can now edit and preview it.');
      try { setPreview(await previewRequest(created)); }
      catch { setPreview(null); }
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to create template');
    } finally { setBusy(false); }
  }

  async function activateTemplate() {
    if (!draft?.id || draft.isActive || draft.purpose === 'CUSTOM') return;
    if (dirty && !window.confirm('Discard unsaved edits before activating this design?')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/events/' + eventId + '/email-templates/saved/' + draft.id + '/activate',
        { method: 'POST' });
      const updated = await api<EmailTemplateRecord[]>(
        '/events/' + eventId + '/email-templates',
      );
      setTemplates(updated);
      setDraft(updated.find(item => item.id === draft.id) ?? activeForPurpose(updated, purpose) ?? null);
      setDirty(false); setPreview(null);
      setNotice('Active template changed. New queued emails use this design.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to activate template');
    } finally { setBusy(false); }
  }

  async function deleteTemplate() {
    if (!draft?.id) return;
    const deleted = draft;
    if (!window.confirm('Permanently delete "' + deleted.name + '"? ' +
      (deleted.isActive ? 'Another saved design or the built-in default will become active. ' : '') +
      'Already queued emails keep their saved design.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/events/' + eventId + '/email-templates/saved/' + deleted.id,
        { method: 'DELETE' });
      const updated = await api<EmailTemplateRecord[]>(
        '/events/' + eventId + '/email-templates',
      );
      // Standalone CUSTOM has no built-in category to fall back to.
      // Return to Invitation after deleting the currently selected custom.
      const nextPurpose = deleted.purpose === 'CUSTOM' ? 'INVITATION' : deleted.purpose;
      const next = activeForPurpose(updated, nextPurpose);
      setTemplates(updated); setDraft(next ?? null); setPurpose(nextPurpose);
      setDirty(false); setPreview(null);
      setCreateOpen(false);
      setNotice('Deleted "' + deleted.name + '". Existing queued emails are unchanged.');
      if (next) {
        try { setPreview(await previewRequest(next)); }
        catch { setPreview(null); }
      }
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to delete template');
    } finally { setBusy(false); }
  }

  async function refreshPreview() {
    if (!draft) return;
    setBusy(true); setError('');
    try {
      setPreview(await previewRequest(draft));
      setNotice('Preview updated. No email has been sent.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not preview template');
    } finally { setBusy(false); }
  }

  function templateWrite(selected: EmailTemplateRecord): EmailTemplateWrite {
    return {
      expectedVersion: selected.version,
      subject: selected.subject, preheader: selected.preheader,
      headline: selected.headline, message: selected.message,
      buttonText: selected.buttonText, footerText: selected.footerText,
      layout: selected.layout, accentColor: selected.accentColor,
      backgroundColor: selected.backgroundColor,
    };
  }

  async function save() {
    if (!draft) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const payload = templateWrite(draft);
      // A virtual built-in creates the first saved design; subsequent saves
      // update the selected named design without mutating other variants.
      const endpoint = draft.id
        ? '/events/' + eventId + '/email-templates/saved/' + draft.id
        : '/events/' + eventId + '/email-templates/' + draft.purpose;
      const saved = await api<EmailTemplateRecord>(endpoint, {
        method: 'PUT',
        body: JSON.stringify(draft.id ? { ...payload, name: draft.name } : payload),
      });
      setTemplates(list => [
        ...list.filter(item => item.id !== draft.id || item.purpose !== draft.purpose),
        saved,
      ]);
      setDraft(saved); setDirty(false);
      setNotice(saved.purpose === 'CUSTOM'
        ? 'Standalone template v' + saved.version + ' saved. Custom sending is not yet enabled.'
        : saved.isActive
          ? 'Template v' + saved.version + ' saved. New emails for this workflow use it.'
          : 'Template v' + saved.version + ' saved. Activate it for new emails.');
      // Preview failure after a successful save must NOT appear as a failed
      // save, which could encourage accidental duplicate versions.
      try { setPreview(await previewRequest(saved)); }
      catch { setPreview(null); setNotice('Template saved, but preview could not load.'); }
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not save template');
    } finally { setBusy(false); }
  }

  function discardChanges() {
    const saved = templates.find(t => t.id === draft?.id && t.purpose === purpose);
    if (!saved) return;
    setDraft(saved); setDirty(false); setError('');
    setPreview(null); setNotice('Changes discarded. Preview to see the saved version.');
  }

  if (loading) return <p className="shell py-20" role="status">Opening email studio…</p>;
  if (!event || !draft) return <p className="shell py-20 text-red-700" role="alert">
    {error || 'Event unavailable'}
  </p>;

  const archived = event.status === 'ARCHIVED';
  const selected = TEMPLATE_PURPOSES.find(item => item.key === purpose);
  const mayEdit = !archived && !busy;
  // Standalone custom designs remain top-level, outside fixed workflows.
  const additionalTemplates = templates.filter(item =>
    item.purpose === 'CUSTOM' || !item.isActive);

  return <div className="shell py-10 pb-24">
    <Link href={'/dashboard/events/' + eventId}
      className="inline-flex items-center gap-2 text-sm text-[#607966] hover:underline">
      <ArrowLeft size={16}/> Back to event
    </Link>
    <header className="flex justify-between gap-4 flex-wrap mt-8">
      <div>
        <p className="eyebrow">Email communications · Sprint 10</p>
        <h1 className="font-serif text-4xl sm:text-5xl mt-3">Email Template Studio</h1>
        <p className="text-[#718276] mt-3">
          Personalise your message, choose colours and preview what your guests will receive.
        </p>
      </div>
      <Link href={'/dashboard/events/' + eventId + '/email'}
        className="btn-secondary self-start"><Mail size={17}/> Email delivery</Link>
    </header>
    {archived && <div className="panel p-4 mt-6 text-sm">
      Archived events are read-only. Restore this event to edit its templates.
    </div>}
    {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-4 text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-5 rounded-lg bg-green-50 p-4 text-green-900">{notice}</p>}

    <nav aria-label="Email templates" className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-8">
      {TEMPLATE_PURPOSES.map(item => {
        const stored = activeForPurpose(templates, item.key);
        const isSelected = draft.id === stored?.id && draft.purpose === item.key;
        return <button key={item.key} type="button" aria-pressed={isSelected}
          disabled={busy} onClick={() => void selectPurpose(item.key)}
          className={'panel text-left p-5 border-2 transition-colors ' +
            (isSelected ? 'border-[#315c4a] bg-[#f1f5ed]' : 'border-transparent')}>
          <strong className="block text-lg">{item.name}</strong>
          <span className="block text-xs mt-2 text-[#728276]">{item.description}</span>
          <span className="block text-xs mt-2 font-semibold text-[#426b53]">
            {stored?.isCustom ? 'Saved v' + stored.version : 'Built-in template'}
          </span>
        </button>;
      })}
      {additionalTemplates.map(template => {
        const isSelected = draft.id === template.id && draft.purpose === template.purpose;
        return <button key={template.id} type="button" aria-pressed={isSelected}
          disabled={busy} onClick={() => void selectTemplate(template)}
          className={'panel text-left p-5 border-2 transition-colors ' +
            (isSelected ? 'border-[#315c4a] bg-[#f1f5ed]' : 'border-transparent')}>
          <strong className="block text-lg">{template.name}</strong>
          <span className="block text-xs mt-2 text-[#728276]">
            {template.purpose === 'CUSTOM' ? 'Your custom template' :
              'Alternative ' + template.purpose.toLowerCase().replace('_', ' ') + ' design'}
          </span>
          <span className="block text-xs mt-2 font-semibold text-[#426b53]">
            Version {template.version} · {template.purpose === 'CUSTOM'
              ? 'Standalone / preview only' : 'Not active'}
          </span>
        </button>;
      })}
      <button type="button" disabled={!mayEdit} aria-expanded={createOpen}
        onClick={() => {
          if (dirty && !window.confirm('Discard your unsaved changes to create a new template?')) return;
          setCreateOpen(open => !open); setNewName(''); setError('');
        }}
        className="panel p-5 border-2 border-dashed border-[#b5c9b9] text-left
          hover:border-[#315c4a] hover:bg-[#f3f7f0] disabled:opacity-50">
        <Plus size={22} className="text-[#315c4a] mb-3"/>
        <strong className="block text-lg">New template</strong>
        <span className="block text-xs mt-2 text-[#728276]">
          Create a separate email template alongside the built-in workflows.
        </span>
      </button>
    </nav>

    {createOpen && <section className="panel mt-4 p-5" aria-label="Create custom email template">
      <h2 className="font-serif text-2xl">Create a standalone template</h2>
      <p className="text-sm text-[#718276] mt-2">
        Give it a name, then personalise its subject, message and appearance.
        It will appear as its own card above, not nested under any built-in email type.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-48">
          <label htmlFor="new-template-name" className="label">Template name</label>
          <input id="new-template-name" className="input" minLength={2}
            maxLength={120} placeholder="e.g. Thank you for celebrating"
            value={newName} onChange={e => setNewName(e.target.value)}/>
        </div>
        <button className="btn-primary" type="button" disabled={!mayEdit}
          onClick={() => void createTemplate()}>
          <Plus size={16}/> Create template
        </button>
        <button type="button" className="btn-secondary" disabled={busy}
          onClick={() => setCreateOpen(false)}>Cancel</button>
      </div>
    </section>}

    <div className="grid lg:grid-cols-[.95fr_1.05fr] gap-7 mt-8 items-start">
      <section className="panel p-6 sm:p-8 space-y-5" aria-label="Email template editor">
        <div>
          <h2 className="font-serif text-2xl">
            {purpose === 'CUSTOM' ? draft.name : (selected?.name ?? draft.name) + ' email'}
          </h2>
          <p className="text-sm text-[#728276] mt-2">
            Preview uses a fictional guest. Saving never sends an email.
          </p>
          {purpose === 'CUSTOM'
            ? <p className="text-sm mt-3 text-amber-800">
                This is an independent custom email template. You can design, preview and
                save it now; sending standalone custom emails will be connected in
                a future sprint.
              </p>
            : !selected?.activeNow && <p className="text-sm mt-3 text-amber-800">
                This template is ready to customise. Automated delivery is planned for a later sprint.
              </p>}
        </div>

        {draft.isCustom && <div>
          <label htmlFor="template-display-name" className="label">Template name</label>
          <input id="template-display-name" className="input" maxLength={120}
            disabled={!mayEdit} value={draft.name}
            onChange={e => {
              setDraft(current => current ? { ...current, name: e.target.value } : current);
              setDirty(true); setPreview(null); setError('');
            }}/>
        </div>}
        <div className="flex flex-wrap gap-3 items-center">
          {purpose === 'CUSTOM'
            ? <span className="text-xs font-semibold text-[#6c776f]">Independent template · preview only</span>
            : draft.isActive
              ? <span className="text-sm font-semibold text-[#31674f] flex gap-2 items-center">
                  <Check size={16}/> Active for {purpose === 'INVITATION'
                    ? 'invitation emails' : 'the planned workflow'}
                </span>
              : <button type="button" className="btn-secondary" disabled={!mayEdit}
                  onClick={() => void activateTemplate()}>
                  <Check size={16}/> Use for sending
                </button>}
          {draft.id && <button type="button" disabled={!mayEdit}
            className="btn-secondary text-red-700" onClick={() => void deleteTemplate()}>
            <Trash2 size={16}/> Delete template
          </button>}
        </div>

        <div><label htmlFor="email-subject" className="label">Subject line</label>
          <input id="email-subject" className="input" maxLength={200}
            disabled={!mayEdit} value={draft.subject}
            onChange={e => patch('subject', e.target.value)}/></div>

        <div><label htmlFor="email-preheader" className="label">Inbox preview text</label>
          <input id="email-preheader" className="input" maxLength={200}
            disabled={!mayEdit} value={draft.preheader}
            onChange={e => patch('preheader', e.target.value)}/></div>

        <div><label htmlFor="email-headline" className="label">Main heading</label>
          <input id="email-headline" className="input" maxLength={160}
            disabled={!mayEdit} value={draft.headline}
            onChange={e => patch('headline', e.target.value)}/></div>

        <div><label htmlFor="email-message" className="label">Message</label>
          <textarea id="email-message" className="input min-h-52"
            maxLength={2500} disabled={!mayEdit} value={draft.message}
            onChange={e => patch('message', e.target.value)}/>
          <p className="text-xs text-[#718276] mt-2">
            Blank lines create separate paragraphs. Variables are substituted before sending.
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            {EMAIL_VARIABLES.filter(v =>
              v.variable !== '{{expires_in}}' || purpose === 'GUEST_CONFIRMATION'
            ).map(variable =>
              <button key={variable.variable} type="button" disabled={!mayEdit}
                title={variable.description}
                className="rounded-full px-3 py-1.5 text-xs border border-[#d0ded2] hover:bg-[#f3f8f1]"
                onClick={() => patch('message', draft.message +
                  (draft.message.endsWith(' ') || draft.message.endsWith('\n') ? '' : ' ') +
                  variable.variable)}>
                {variable.variable}
              </button>)}
          </div>
        </div>

        <div><label htmlFor="email-button" className="label">Action button text</label>
          <input id="email-button" className="input" maxLength={80}
            disabled={!mayEdit} value={draft.buttonText}
            onChange={e => patch('buttonText', e.target.value)}/></div>

        <div><label htmlFor="email-footer" className="label">Footer text</label>
          <textarea id="email-footer" className="input min-h-24"
            maxLength={500} disabled={!mayEdit} value={draft.footerText}
            onChange={e => patch('footerText', e.target.value)}/></div>

        <fieldset disabled={!mayEdit}>
          <legend className="label mb-2">Email layout</legend>
          <div className="grid grid-cols-3 gap-2">
            {(['CLASSIC', 'MINIMAL', 'ELEGANT'] as const).map(option =>
              <button type="button" key={option} aria-pressed={draft.layout === option}
                onClick={() => patch('layout', option)}
                className={'rounded-lg border-2 p-3 text-sm font-semibold ' +
                  (draft.layout === option
                    ? 'border-[#315c4a] bg-[#f1f5ed]' : 'border-[#dce5db]')}>
                {option.charAt(0) + option.slice(1).toLowerCase()}
              </button>)}
          </div>
        </fieldset>

        <div className="grid sm:grid-cols-2 gap-4">
          {([
            ['accentColor', 'Accent colour'],
            ['backgroundColor', 'Background colour'],
          ] as const).map(([field, label]) =>
            <div key={field}>
              <label className="label" htmlFor={'email-' + field}>{label}</label>
              <div className="flex gap-3 items-center">
                <input aria-label={'Pick ' + label.toLowerCase()} type="color"
                  disabled={!mayEdit} value={/^#[0-9a-fA-F]{6}$/.test(draft[field])
                    ? draft[field] : '#315c4a'}
                  className="w-12 h-11 cursor-pointer"
                  onChange={e => patch(field, e.target.value)}/>
                <input id={'email-' + field} className="input min-w-0"
                  maxLength={7} pattern="#[0-9a-fA-F]{6}"
                  disabled={!mayEdit} value={draft[field]}
                  onChange={e => patch(field, e.target.value)}/>
              </div>
            </div>)}
        </div>
        <p className="text-xs leading-6 text-[#738274]">
          For guest privacy, this editor supports safe text, approved variables and
          curated layouts — not arbitrary HTML, JavaScript or external assets.
        </p>

        <div className="flex flex-wrap gap-3">
          <button className="btn-primary" type="button"
            disabled={busy || archived || !dirty} onClick={() => void save()}>
            <Save size={16}/> {busy ? 'Saving…' : 'Save template'}
          </button>
          <button className="btn-secondary" type="button"
            disabled={busy} onClick={() => void refreshPreview()}>
            <Eye size={16}/> Preview changes
          </button>
          <button className="btn-secondary" type="button"
            disabled={busy || !dirty} onClick={discardChanges}>
            <RotateCcw size={16}/> Discard edits
          </button>
        </div>
        {dirty && <p className="text-xs text-amber-800">
          Unsaved changes — preview before saving.
        </p>}
      </section>

      <section className="lg:sticky lg:top-6 space-y-4" aria-label="Email preview">
        <div className="panel p-4">
          <div className="flex justify-between flex-wrap gap-3">
            <strong>Inbox preview</strong>
            <span className="text-xs text-[#718276]">Fictional guest · no email sent</span>
          </div>
          <div className="text-sm mt-3"><strong>Subject:</strong> {preview?.subject || 'Click Preview changes'}</div>
          <p className="text-xs text-[#718276] mt-2">
            {purpose === 'INVITATION'
              ? 'Active invitation templates are used when you queue a guest invitation.'
              : 'This preview does not send email. Other sending workflows are not enabled yet.'}
          </p>
        </div>
        <div className="panel overflow-hidden">
          {preview
            ? <iframe title="Safe email preview" sandbox="" referrerPolicy="no-referrer"
                srcDoc={preview.html} className="block w-full h-[650px] bg-white"/>
            : <div className="min-h-96 flex items-center justify-center text-sm text-[#738274] p-8">
                Click Preview changes to render your draft.
              </div>}
        </div>
        <p className="text-xs text-[#718276] text-center">
          The email shown here is a preview only. Invitation emails are sent
          separately from Email delivery.
        </p>
      </section>
    </div>
  </div>;
}
export default function EmailTemplatesPage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <OrganiserShell>{() => <TemplateWorkspace eventId={eventId}/>}</OrganiserShell>;
}
