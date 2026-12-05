'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, History, Send, Save } from 'lucide-react';
import { api } from '@/lib/api';
import { displayDateTime } from '@/lib/date-format';
import { OrganiserShell } from '@/components/organiser-shell';
import { InvitationPreview } from '@/components/invitation-preview';
import { FreeformDesignEditor } from '@/components/freeform-design-editor';
import { ACCENT_COLOURS, INVITATION_TEMPLATES } from '@/lib/design';
import type { DesignEditorResponse, DesignPublication, EventRevision, InvitationDraft, FreeformBlock } from '@/lib/design';
import type { EventDetail } from '@/lib/events';

function Designer({ eventId }: { eventId: string }) {
  const previewRef = useRef<HTMLDivElement>(null);
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [design, setDesign] = useState<InvitationDraft | null>(null);
  const [latest, setLatest] = useState<DesignPublication | null>(null);
  const [versions, setVersions] = useState<DesignPublication[]>([]);
  const [revisions, setRevisions] = useState<EventRevision[]>([]);
  const [previewVersion, setPreviewVersion] = useState<DesignPublication | null>(null);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  // Incrementing also handles clicking Preview repeatedly on the same version.
  const [previewScrollRequest, setPreviewScrollRequest] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [hasSavedDesign, setHasSavedDesign] = useState(false);
  const [needsRepublish, setNeedsRepublish] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      api<EventDetail>(`/events/${eventId}`),
      api<DesignEditorResponse>(`/events/${eventId}/design`),
      api<DesignPublication[]>(`/events/${eventId}/design/publications`),
      api<EventRevision[]>(`/events/${eventId}/revisions`),
    ]).then(([loadedEvent, editor, history, eventHistory]) => {
      if (!active) return;
      setEvent(loadedEvent); setDesign(editor.design);
      setHasSavedDesign(editor.isSaved);
      setLatest(editor.latestPublication); setVersions(history);
      setRevisions(eventHistory); setNeedsRepublish(editor.needsRepublish);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Unable to open designer');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId]);

  function patch(field: keyof InvitationDraft, value: string) {
    setDesign(current => current ? { ...current, [field]: value } : current);
    setDirty(true); setPreviewVersion(null); setNotice('');
  }

  function patchLayout(layout: FreeformBlock[]) {
    setDesign(current => current ? { ...current, layout } : current);
    setDirty(true); setPreviewVersion(null); setNotice('');
  }
  function startFreeform() {
    if (!design) return;
    const blocks: FreeformBlock[] = [
      { id: crypto.randomUUID(), type: 'HEADING', content: design.headline,
        x: 12, y: 18, w: 76, h: 18, fontSize: 54,
        font: 'serif', align: 'center', color: design.accentColor, rotation: 0 },
      { id: crypto.randomUUID(), type: 'TEXT', content: design.message,
        x: 13, y: 41, w: 74, h: 18, fontSize: 25,
        font: 'sans', align: 'center', color: design.accentColor, rotation: 0 },
      { id: crypto.randomUUID(), type: 'DATE', content: '',
        x: 15, y: 67, w: 70, h: 10, fontSize: 22,
        font: 'serif', align: 'center', color: design.accentColor, rotation: 0 },
      { id: crypto.randomUUID(), type: 'VENUE', content: '',
        x: 15, y: 79, w: 70, h: 10, fontSize: 18,
        font: 'sans', align: 'center', color: design.accentColor, rotation: 0 },
    ];
    patchLayout(blocks);
  }

  /** Queue scrolling until React has committed the selected historical version. */
  function viewPublishedVersion(version: DesignPublication) {
    setPreviewVersion(version);
    setPreviewScrollRequest(request => request + 1);
  }

  useEffect(() => {
    if (!previewScrollRequest) return;
    // Scroll the non-sticky panel wrapper, not its sticky child. Sticky positioning
    // changes an element's onscreen position and can defeat scrollIntoView().
    const target = previewRef.current;
    if (!target) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
    target.focus({ preventScroll: true });
  }, [previewScrollRequest]);

  async function save() {
    if (!design) return;
    setBusy(true); setError(''); setNotice('');
    try {
      // Send only SaveDesignDto fields; never spread fetched database metadata into PUT.
      const payload: InvitationDraft = {
        templateKey: design.templateKey,
        headline: design.headline,
        message: design.message,
        accentColor: design.accentColor,
        layout: design.layout ?? [],
      };
      await api(`/events/${eventId}/design`, { method: 'PUT', body: JSON.stringify(payload) });
      setDirty(false); setHasSavedDesign(true); setNeedsRepublish(!!latest); setNotice('Your invitation draft was saved.');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not save design');
    } finally { setBusy(false); }
  }

  async function publish() {
    if (!design || !event || event.status !== 'PUBLISHED') return;
    setBusy(true); setError(''); setNotice('');
    try {
      const saved = await api<DesignPublication>(`/events/${eventId}/design/publish`, { method: 'POST' });
      setLatest(saved); setVersions(existing => [saved, ...existing]);
      setNeedsRepublish(false); setPreviewVersion(null);
      setNotice(`Invitation version ${saved.version} published. Issue or refresh each guest's private link from the guest workspace.`);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not publish invitation');
    } finally { setBusy(false); }
  }

  if (loading) return <p className="shell py-16" role="status">Opening invitation designer…</p>;
  if (!event || !design) return <p className="shell py-16 text-red-700" role="alert">{error || 'Event unavailable'}</p>;

  const historical = previewVersion?.snapshot;
  const previewEvent = historical?.event ?? event;
  const previewSessions = historical?.sessions ?? event.sessions;
  const previewDesign = historical?.design ?? design;
  const maySave = event.status !== 'ARCHIVED';

  return <div className="shell py-10 pb-24">
    <Link href={`/dashboard/events/${eventId}`} className="inline-flex gap-2 items-center text-sm text-[#637a6b] hover:underline">
      <ArrowLeft size={16}/> Back to event
    </Link>
    <div className="flex flex-wrap justify-between items-start gap-6 mt-8">
      <div>
        <p className="eyebrow mb-3">Invitation studio</p>
        <h1 className="font-serif text-4xl sm:text-5xl">Design your invitation</h1>
        <p className="text-[#708176] mt-3">Choose a look, personalise the words and preview the experience.</p>
      </div>
      <div className="flex flex-wrap gap-3 items-center">
        <button className="btn-secondary" type="button" disabled={busy || !dirty || !maySave} onClick={() => void save()}>
          <Save size={16}/> {busy ? 'Working…' : 'Save draft'}
        </button>
        <button className="btn-primary" type="button"
          disabled={busy || dirty || !hasSavedDesign || !maySave || event.status !== 'PUBLISHED'}
          title={dirty ? 'Save your draft first' : 'Create a new immutable invitation version'}
          onClick={() => void publish()}>
          <Send size={16}/> {latest ? 'Publish new version' : 'Publish invitation'}
        </button>
      </div>
    </div>
    {event.status === 'DRAFT' && <div className="panel mt-6 p-4 text-sm text-[#6a756b]">
      Publish the event first (on its details page) before publishing its invitation. You can design and save a draft now.
    </div>}
    {event.status === 'ARCHIVED' && <div className="panel mt-6 p-4 text-sm">Archived events are read-only.</div>}
    {latest && <div className="panel mt-6 p-4 flex flex-wrap items-center gap-3 text-sm">
      <CheckCircle2 size={17} className="text-[#477a61]"/>
      Invitation v{latest.version} published
      {needsRepublish && <strong className="text-amber-800"> · Changes pending republishing</strong>}
      {!needsRepublish && !dirty && <span className="text-[#698070]"> · Current</span>}
    </div>}
    {dirty && <p className="text-amber-800 text-sm mt-4">Unsaved changes. Save before publishing a new version.</p>}
    {error && <p role="alert" className="mt-5 p-4 rounded-lg bg-red-50 text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-5 p-4 rounded-lg bg-green-50 text-green-900">{notice}</p>}

    <div className="grid lg:grid-cols-[.9fr_1.1fr] gap-7 mt-8 items-start">
      <section className="panel p-6 sm:p-8 space-y-6" aria-label="Invitation editor">
        <div><h2 className="font-serif text-2xl">Your design</h2>
          <p className="text-sm text-[#738274] mt-2">Select a style, or build a custom invitation with drag-and-drop and image uploads.</p></div>
        <div className="rounded-xl border-2 border-[#87a18a] bg-[#f1f7f0] p-5 space-y-3">
          <h3 className="font-serif text-xl">Upload images &amp; move text freely</h3>
          <p className="text-sm text-[#526a58]">
            Open the visual designer, use <strong>+ Upload image</strong> or add a text block,
            then drag it on the canvas. Select an element to resize, rotate, change fonts and colours.
          </p>
          <button type="button" className="btn-primary" disabled={!maySave || busy}
            onClick={() => {
              if (!(design.layout?.length)) startFreeform();
              window.setTimeout(() => {
                document.getElementById('freeform-workspace')?.scrollIntoView({
                  behavior: 'smooth', block: 'start',
                });
              }, 0);
            }}>
            {design.layout?.length ? 'Continue editing your custom design' : 'Open drag-and-drop & image editor'}
          </button>
        </div>
        <fieldset disabled={!maySave || busy}>
          <legend className="label mb-3">Invitation template</legend>
          <div className="grid sm:grid-cols-3 gap-3">
            {INVITATION_TEMPLATES.map(template => (
              <button key={template.key} type="button" aria-pressed={design.templateKey === template.key}
                onClick={() => patch('templateKey', template.key)}
                className={`rounded-xl border-2 p-3 text-left transition-colors ${design.templateKey === template.key ?
                  'border-[#355d4a] bg-[#eff5ed]' : 'border-[#e0e8df] bg-white hover:border-[#aebeb1]'}`}>
                <span className="block h-14 rounded-lg mb-3 border" style={{
                  backgroundColor: template.paper, borderColor: design.accentColor,
                }}/>
                <span className="font-semibold block text-sm">{template.name}</span>
                <span className="block text-xs text-[#7a897c] mt-1">{template.description}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div><label className="label" htmlFor="invitation-headline">Invitation headline</label>
          <input id="invitation-headline" className="input" required maxLength={160} minLength={3}
            disabled={!maySave || busy} value={design.headline}
            onChange={e => patch('headline', e.target.value)}
            placeholder="Together with our families…"/></div>
        <div><label className="label" htmlFor="invitation-message">Personal message</label>
          <textarea id="invitation-message" className="input min-h-40" required maxLength={1200}
            disabled={!maySave || busy} value={design.message}
            onChange={e => patch('message', e.target.value)}
            placeholder="Please join us for our celebration…"/></div>
        <fieldset disabled={!maySave || busy}>
          <legend className="label">Accent colour</legend>
          <div className="flex flex-wrap gap-2 mb-3">
            {ACCENT_COLOURS.map(colour => (
              <button type="button" key={colour} onClick={() => patch('accentColor', colour)}
                className="h-9 w-9 rounded-full border-2 shadow-sm focus-visible:outline focus-visible:outline-2"
                style={{ backgroundColor: colour,
                  borderColor: design.accentColor.toLowerCase() === colour ? '#182d25' : '#ffffff' }}
                aria-label={`Use colour ${colour}`} aria-pressed={design.accentColor.toLowerCase() === colour}/>
            ))}
          </div>
          <label className="label" htmlFor="custom-accent">Custom HEX colour</label>
          <input className="input" id="custom-accent" maxLength={7} pattern="#[0-9a-fA-F]{6}"
            value={design.accentColor} onChange={e => patch('accentColor', e.target.value)}
            placeholder="#315c4a"/>
        </fieldset>
        <div id="freeform-workspace" className="rounded-xl border p-4 space-y-3 scroll-mt-8">
          <h3 className="font-serif text-xl">Drag-and-drop workspace</h3>
          <p className="text-xs text-[#748579]">
            Arrange text, dates, venues and images freely on an invitation canvas.
            Published versions preserve their exact layout. Scripts, unsafe HTML
            and external image URLs are never accepted.
          </p>
          {!(design.layout?.length) ? <button type="button"
            className="btn-primary" disabled={!maySave || busy}
            onClick={startFreeform}>Start drag-and-drop design</button>
            : <>
              <button type="button" className="btn-secondary" disabled={!maySave || busy}
                onClick={() => {
                  if (window.confirm('Return to classic layout? Freeform blocks in this draft will be discarded.')) {
                    patchLayout([]);
                  }
                }}>Switch to classic layout</button>
              <FreeformDesignEditor event={previewEvent}
                sessions={previewSessions} design={design}
                editable={maySave && !busy} onLayout={patchLayout}/>
            </>}
        </div>
        <p className="text-xs leading-6 text-[#748579]">
          Only structured, validated text and images are supported.
          Public HTML and executable code are not.
        </p>
      </section>
      <div ref={previewRef} id="invitation-preview" tabIndex={-1} className="scroll-mt-8 lg:self-stretch">
        <div className="lg:sticky lg:top-6 space-y-4">
        {historical && <div className="rounded-xl bg-[#edf1ec] px-4 py-3 text-sm flex items-center justify-between gap-2">
          <span>Viewing saved version {previewVersion?.version} (read-only)</span>
          <button type="button" className="font-semibold underline" onClick={() => setPreviewVersion(null)}>Back to live draft</button>
        </div>}
        <div className="flex gap-2 items-center justify-center" role="group"
          aria-label="Preview viewport size">
          <button type="button" className="btn-secondary" aria-pressed={previewViewport === 'desktop'}
            onClick={() => setPreviewViewport('desktop')}>Desktop view</button>
          <button type="button" className="btn-secondary" aria-pressed={previewViewport === 'mobile'}
            onClick={() => setPreviewViewport('mobile')}>Mobile view</button>
        </div>
        <div className={previewViewport === 'mobile'
          ? 'mx-auto max-w-[390px] rounded-3xl border-[6px] border-[#d8dfd6] overflow-hidden shadow-md'
          : 'w-full'}>
          <InvitationPreview key={previewVersion?.id ?? 'working-design'}
            event={previewEvent} sessions={previewSessions} design={previewDesign}/>
        </div>
        <p className="text-center text-sm text-[#829086]">
          {previewViewport === 'mobile' ? '390px narrow-screen preview' : 'Desktop-width preview'}
          {' · '}You are viewing a design preview, not the private guest link.
        </p>
        </div>
      </div>
    </div>
    <div className="grid md:grid-cols-2 gap-6 mt-12">
      <section className="panel p-6">
        <h2 className="font-serif text-2xl flex gap-2 items-center"><History size={22}/> Invitation versions</h2>
        <p className="text-sm text-[#738274] mt-2">Published versions are immutable. Saving a draft never alters them.</p>
        <div className="mt-4 space-y-3">
          {versions.length === 0 && <p className="text-sm text-[#738274]">No published invitation versions yet.</p>}
          {versions.map(version => <div key={version.id} className="border-b pb-3 flex items-center justify-between gap-3 text-sm">
            <div><strong>Version {version.version}</strong><p className="text-[#879486]">{displayDateTime(version.publishedAt)}</p></div>
            <button type="button" className="underline text-[#315c4a] font-semibold"
              onClick={() => viewPublishedVersion(version)}>Preview</button>
          </div>)}
        </div>
      </section>
      <section className="panel p-6">
        <h2 className="font-serif text-2xl">Published event changes</h2>
        <p className="text-sm text-[#738274] mt-2">Updates after event publication are recorded for accountability.</p>
        <div className="mt-4 space-y-3">
          {revisions.length === 0 && <p className="text-sm text-[#738274]">No published-event changes recorded yet.</p>}
          {revisions.map(revision => <div key={revision.id} className="border-b pb-3 text-sm">
            <strong>Revision {revision.revision}</strong> · {revision.action.replace('.', ' ')}
            <p className="text-[#879486] mt-1">{displayDateTime(revision.createdAt)}</p>
          </div>)}
        </div>
      </section>
    </div>
  </div>;
}

export default function DesignPage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <OrganiserShell>{() => <Designer eventId={eventId}/>}</OrganiserShell>;
}
