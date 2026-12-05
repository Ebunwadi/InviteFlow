'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Redo2, Trash2, Undo2 } from 'lucide-react';
import { compressInvitationImage, MAX_SOURCE_IMAGE_BYTES, MAX_STORED_IMAGE_BYTES } from '@/lib/invitation-image';
import { FreeformCanvas } from './freeform-canvas';
import type {
  FreeformBlock, InvitationDraft, InvitationSnapshot,
} from '@/lib/design';

type PreviewEvent = Pick<InvitationSnapshot['event'], 'title' | 'timezone'>;
type Session = Pick<InvitationSnapshot['sessions'][number],
  'title' | 'startsAt' | 'venueName' | 'venueAddress'>;

const cloneLayout = (blocks: FreeformBlock[]) => blocks.map(block => ({ ...block }));
const MAX_HISTORY = 30;

const makeBlock = (type: FreeformBlock['type'], content = '', index = 0): FreeformBlock => ({
  id: crypto.randomUUID(), type, content,
  x: 15, y: Math.min(77, 10 + index * 12),
  w: 70, h: type === 'IMAGE' ? 28 : 10,
  fontSize: type === 'HEADING' ? 44 : 23,
  font: type === 'HEADING' ? 'serif' : 'sans',
  align: 'center', color: '#315c4a', rotation: 0,
});

export function FreeformDesignEditor({
  event, sessions, design, editable, onLayout,
}: {
  event: PreviewEvent;
  sessions: Session[];
  design: InvitationDraft;
  editable: boolean;
  onLayout: (layout: FreeformBlock[]) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [history, setHistory] = useState<{
    past: FreeformBlock[][]; future: FreeformBlock[][];
  }>({ past: [], future: [] });
  const editorRef = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => design.layout ?? [], [design.layout]);
  const selected = layout.find(b => b.id === selectedId) ?? null;

  // Keep a bounded, page-local edit history. Image strings are immutable and
  // shared between snapshots; no credentials or drafts enter localStorage.
  function record() {
    setHistory(previous => ({
      past: [...previous.past.slice(-(MAX_HISTORY - 1)), cloneLayout(layout)],
      future: [],
    }));
  }
  function apply(next: FreeformBlock[], recordStep = true) {
    if (!editable) return;
    if (recordStep) record();
    onLayout(next);
  }
  function remove(id: string) {
    if (!editable || !layout.some(b => b.id === id)) return;
    apply(layout.filter(b => b.id !== id));
    if (selectedId === id) setSelectedId(null);
  }
  const undo = useCallback(() => {
    if (!editable || !history.past.length) return;
    const previous = history.past[history.past.length - 1];
    setHistory(state => ({
      past: state.past.slice(0, -1),
      future: [...state.future.slice(-(MAX_HISTORY - 1)), cloneLayout(layout)],
    }));
    onLayout(cloneLayout(previous));
  }, [editable, history.past, layout, onLayout]);
  const redo = useCallback(() => {
    if (!editable || !history.future.length) return;
    const next = history.future[history.future.length - 1];
    setHistory(state => ({
      past: [...state.past.slice(-(MAX_HISTORY - 1)), cloneLayout(layout)],
      future: state.future.slice(0, -1),
    }));
    onLayout(cloneLayout(next));
  }, [editable, history.future, layout, onLayout]);

  useEffect(() => {
    function shortcuts(event: KeyboardEvent) {
      const root = editorRef.current;
      const target = event.target;
      if (!editable || !root || !(target instanceof Node) || !root.contains(target) ||
          !(event.ctrlKey || event.metaKey) || event.altKey) return;
      // Native undo remains available when editing input text.
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]')) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && event.shiftKey && history.future.length) {
        event.preventDefault(); redo();
      } else if (key === 'z' && history.past.length) {
        event.preventDefault(); undo();
      } else if (key === 'y' && history.future.length) {
        event.preventDefault(); redo();
      }
    }
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  // History is intentionally tied to this mounted editor; reopening starts a new session.
  }, [editable, history.past.length, history.future.length, undo, redo]);

  function add(type: FreeformBlock['type'], content = '') {
    if (!editable || layout.length >= 32) return;
    const block = makeBlock(type, content, layout.length);
    apply([...layout, block]);
    setSelectedId(block.id);
  }
  function change(patch: Partial<FreeformBlock>) {
    if (!selected || !editable) return;
    apply(layout.map(b => b.id === selected.id ? { ...b, ...patch } : b));
  }
  function moveZ(direction: -1 | 1) {
    if (!selected || !editable) return;
    const index = layout.findIndex(b => b.id === selected.id);
    const target = index + direction;
    if (target < 0 || target >= layout.length) return;
    const next = [...layout];
    [next[index], next[target]] = [next[target], next[index]];
    apply(next);
  }
  async function upload(file: File | undefined) {
    if (!editable || !file) return;
    setUploadError('');
    if (layout.filter(b => b.type === 'IMAGE').length >= 6) {
      setUploadError('Maximum six images per invitation.'); return;
    }
    if (layout.length >= 32) {
      setUploadError('Maximum 32 design elements.'); return;
    }
    try {
      const url = await compressInvitationImage(file);
      // The server also validates dimensions, signatures and total payload.
      add('IMAGE', url);
    } catch (error: unknown) {
      setUploadError(error instanceof Error ? error.message : 'Could not process image.');
    }
  }

  return <div ref={editorRef} className="space-y-5">
    <div>
      <h3 className="font-serif text-2xl">Freeform design canvas</h3>
      <p className="text-xs leading-5 text-[#718276] mt-2">
        Drag elements anywhere within the invitation. Resize using the corner
        handle, or use arrow keys to nudge a selected block (Shift for larger steps).
        Select a block to delete it, or use Delete/Backspace on a focused block.
        Undo (Ctrl/Cmd+Z) and Redo (Ctrl/Cmd+Shift+Z) work while editing the canvas.
        The current layout is saved with the invitation and frozen when published.
      </p>
    </div>
    <div className="flex flex-wrap gap-2" role="toolbar" aria-label="Design editing actions">
      <button className="btn-secondary" type="button" disabled={!editable || !history.past.length}
        onClick={undo} aria-label="Undo last design change"><Undo2 size={16}/> Undo</button>
      <button className="btn-secondary" type="button" disabled={!editable || !history.future.length}
        onClick={redo} aria-label="Redo last design change"><Redo2 size={16}/> Redo</button>
      <button className="btn-secondary" type="button" disabled={!editable || !selected}
        onClick={() => { if (selected) remove(selected.id); }} aria-label="Delete selected block">
        <Trash2 size={16}/> Delete selected
      </button>
      {([
        ['HEADING', 'Heading'], ['TEXT', 'Text'],
        ['DATE', 'Event date'], ['VENUE', 'Venue'], ['ORNAMENT', 'Decoration'],
      ] as const).map(([type, label]) =>
        <button className="btn-secondary" key={type} type="button"
          disabled={!editable || layout.length >= 32}
          onClick={() => add(type, type === 'HEADING' ? design.headline
            : type === 'TEXT' ? design.message : '')}>+ {label}</button>)}
      <label className="btn-secondary cursor-pointer">
        + Upload image
        <input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp"
          disabled={!editable || layout.length >= 32}
          onChange={e => {
            void upload(e.currentTarget.files?.[0]);
            e.currentTarget.value = '';
          }}/>
      </label>
    </div>
    <p className="text-xs text-[#718276]">
      Upload PNG/JPG/WebP up to {(MAX_SOURCE_IMAGE_BYTES / 1024 / 1024).toFixed(0)} MB each.
      Photos are resized and compressed automatically to at most
      {(MAX_STORED_IMAGE_BYTES / 1000).toFixed(0)} KB per saved image; maximum six images.
    </p>
    {uploadError && <p role="alert" className="text-red-700 text-sm">{uploadError}</p>}
    <FreeformCanvas event={event} sessions={sessions} design={design}
      editable={editable} selectedId={selectedId} onSelect={setSelectedId}
      onChange={next => apply(next, false)} onGestureStart={record}
      onDelete={remove}/>
    {selected && <div className="rounded-xl border p-4 space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <h4 className="font-semibold">Selected: {selected.type.toLowerCase()}</h4>
        <div className="flex gap-2">
          <button type="button" className="btn-secondary" disabled={!editable}
            onClick={() => moveZ(-1)}>Send back</button>
          <button type="button" className="btn-secondary" disabled={!editable}
            onClick={() => moveZ(1)}>Bring forward</button>
          <button type="button" className="btn-secondary" disabled={!editable}
            onClick={() => {
              remove(selected.id);
            }}>Delete</button>
        </div>
      </div>
      {selected.type !== 'IMAGE' && <label className="label block">
        Text (leave blank on date/venue to use event details)
        <textarea className="input mt-2 min-h-20" maxLength={1200}
          disabled={!editable} value={selected.content}
          onChange={e => change({ content: e.target.value })}/>
      </label>}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {(['x', 'y', 'w', 'h'] as const).map(key =>
          <label className="label" key={key}>
            {({ x: 'X %', y: 'Y %', w: 'Width %', h: 'Height %' })[key]}
            <input className="input mt-1" type="number" step=".5"
              min={key === 'w' || key === 'h' ? 1 : 0} max={100}
              disabled={!editable} value={selected[key]}
              onChange={e => {
                const val = Number(e.target.value);
                if (!Number.isFinite(val)) return;
                const max = key === 'x' ? 100 - selected.w :
                  key === 'y' ? 100 - selected.h :
                  key === 'w' ? 100 - selected.x : 100 - selected.y;
                const min = key === 'w' || key === 'h' ? 1 : 0;
                const n = Math.max(min, Math.min(max, val));
                change({ [key]: n } as Partial<FreeformBlock>);
              }}/>
          </label>)}
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="label">Font
          <select className="input mt-1" disabled={!editable}
            value={selected.font} onChange={e => change({ font: e.target.value as 'serif' | 'sans' })}>
            <option value="serif">Serif</option><option value="sans">Sans serif</option>
          </select>
        </label>
        <label className="label">Alignment
          <select className="input mt-1" disabled={!editable}
            value={selected.align} onChange={e => change({
              align: e.target.value as 'left' | 'center' | 'right',
            })}>
            <option value="left">Left</option><option value="center">Centre</option>
            <option value="right">Right</option>
          </select>
        </label>
        <label className="label">Font size (8–100)
          <input className="input mt-1" type="number" min={8} max={100}
            disabled={!editable} value={selected.fontSize}
            onChange={e => change({ fontSize: Math.max(8,
              Math.min(100, Number(e.target.value) || 8)) })}/>
        </label>
        <label className="label">Rotation (degrees)
          <input className="input mt-1" type="number" min={-180} max={180}
            disabled={!editable} value={selected.rotation}
            onChange={e => change({ rotation: Math.max(-180,
              Math.min(180, Number(e.target.value) || 0)) })}/>
        </label>
        <label className="label">Text colour
          <input className="input mt-1 h-12" type="color" disabled={!editable}
            value={selected.color} onChange={e => change({ color: e.target.value })}/>
        </label>
      </div>
    </div>}
    {!layout.length && <p className="text-sm text-[#718276]">
      Add your first text, date, venue or image block.
    </p>}
  </div>;
}
