'use client';

import { useState } from 'react';
import { FreeformCanvas } from './freeform-canvas';
import type {
  FreeformBlock, InvitationDraft, InvitationSnapshot,
} from '@/lib/design';

type PreviewEvent = Pick<InvitationSnapshot['event'], 'title' | 'timezone'>;
type Session = Pick<InvitationSnapshot['sessions'][number],
  'title' | 'startsAt' | 'venueName' | 'venueAddress'>;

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
  const layout = design.layout ?? [];
  const selected = layout.find(b => b.id === selectedId) ?? null;

  function add(type: FreeformBlock['type'], content = '') {
    if (!editable || layout.length >= 32) return;
    const block = makeBlock(type, content, layout.length);
    onLayout([...layout, block]);
    setSelectedId(block.id);
  }
  function change(patch: Partial<FreeformBlock>) {
    if (!selected || !editable) return;
    onLayout(layout.map(b => b.id === selected.id ? { ...b, ...patch } : b));
  }
  function moveZ(direction: -1 | 1) {
    if (!selected || !editable) return;
    const index = layout.findIndex(b => b.id === selected.id);
    const target = index + direction;
    if (target < 0 || target >= layout.length) return;
    const next = [...layout];
    [next[index], next[target]] = [next[target], next[index]];
    onLayout(next);
  }
  async function upload(file: File | undefined) {
    if (!editable || !file) return;
    setUploadError('');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
        file.size > 110_000) {
      setUploadError('Choose a PNG, JPG or WebP no larger than 110 KB.'); return;
    }
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error('Could not read image'));
      reader.readAsDataURL(file);
    }).catch(() => '');
    if (!url.startsWith('data:image/')) {
      setUploadError('Invalid image.'); return;
    }
    if (layout.filter(b => b.type === 'IMAGE').length >= 6) {
      setUploadError('Maximum six images per invitation.'); return;
    }
    add('IMAGE', url);
  }

  return <div className="space-y-5">
    <div>
      <h3 className="font-serif text-2xl">Freeform design canvas</h3>
      <p className="text-xs leading-5 text-[#718276] mt-2">
        Drag elements anywhere within the invitation. Resize using the corner
        handle, or use arrow keys to nudge a selected block (Shift for larger steps).
        The current layout is saved with the invitation and frozen when published.
      </p>
    </div>
    <div className="flex flex-wrap gap-2">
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
    {uploadError && <p role="alert" className="text-red-700 text-sm">{uploadError}</p>}
    <FreeformCanvas event={event} sessions={sessions} design={design}
      editable={editable} selectedId={selectedId} onSelect={setSelectedId}
      onChange={onLayout}/>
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
              onLayout(layout.filter(b => b.id !== selected.id));
              setSelectedId(null);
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
                const n = Math.max(key === 'w' || key === 'h' ? 1 : 0,
                  Math.min(100, val));
                const patch = { [key]: n } as Partial<FreeformBlock>;
                if (key === 'x') patch.w = Math.min(selected.w, 100 - n);
                if (key === 'y') patch.h = Math.min(selected.h, 100 - n);
                if (key === 'w') patch.w = Math.min(n, 100 - selected.x);
                if (key === 'h') patch.h = Math.min(n, 100 - selected.y);
                change(patch);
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
