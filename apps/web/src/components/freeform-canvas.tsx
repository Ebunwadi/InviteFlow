'use client';

import { useRef, type PointerEvent as ReactPointerEvent, type KeyboardEvent } from 'react';
import { eventDate } from '@/lib/events';
import { INVITATION_TEMPLATES } from '@/lib/design';
import type { FreeformBlock, InvitationDraft, InvitationSnapshot } from '@/lib/design';

type PreviewEvent = Pick<InvitationSnapshot['event'], 'title' | 'timezone'>;
type PreviewSession = Pick<InvitationSnapshot['sessions'][number],
  'title' | 'startsAt' | 'venueName' | 'venueAddress'>;

type Gesture = {
  id: string; operation: 'move' | 'resize';
  initialX: number; initialY: number;
  original: FreeformBlock;
  width: number; height: number;
  recorded: boolean;
};
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
const quantize = (value: number) => Math.round(value * 10) / 10;

export function FreeformCanvas({
  event, sessions, design, editable = false, selectedId, onSelect, onChange,
  onGestureStart, onDelete,
}: {
  event: PreviewEvent;
  sessions: PreviewSession[];
  design: InvitationDraft;
  editable?: boolean;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onChange?: (blocks: FreeformBlock[]) => void;
  onGestureStart?: () => void;
  onDelete?: (id: string) => void;
}) {
  const canvas = useRef<HTMLDivElement | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const layout = design.layout ?? [];
  const template = INVITATION_TEMPLATES.find(t => t.key === design.templateKey)
    ?? INVITATION_TEMPLATES[0];

  const content = (block: FreeformBlock): string => {
    if (block.type === 'HEADING') return block.content || design.headline || event.title;
    if (block.type === 'DATE') {
      const first = sessions[0];
      return block.content || (first ? eventDate(first.startsAt, event.timezone) : '');
    }
    if (block.type === 'VENUE') {
      const first = sessions[0];
      return block.content || (first
        ? [first.venueName, first.venueAddress].filter(Boolean).join(' · ') : '');
    }
    if (block.type === 'ORNAMENT') return block.content || '✦ ✦ ✦';
    return block.content;
  };

  const update = (id: string, change: Partial<FreeformBlock>) => {
    if (!onChange) return;
    onChange(layout.map(b => b.id === id ? { ...b, ...change } : b));
  };

  function down(e: ReactPointerEvent<HTMLElement>, block: FreeformBlock,
    operation: 'move' | 'resize') {
    if (!editable || !onChange || !canvas.current) return;
    const rect = canvas.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect?.(block.id);
    e.currentTarget.focus(); // Delete and Undo shortcuts work after selecting a block.
    gesture.current = {
      id: block.id, operation,
      initialX: e.clientX, initialY: e.clientY,
      original: { ...block },
      width: rect.width, height: rect.height, recorded: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function move(e: ReactPointerEvent<HTMLElement>) {
    const g = gesture.current;
    if (!g || !editable) return;
    const dx = (e.clientX - g.initialX) / g.width * 100;
    const dy = (e.clientY - g.initialY) / g.height * 100;
    if (Math.abs(dx) + Math.abs(dy) < 0.01) return;
    if (!g.recorded) {
      onGestureStart?.(); // One undo step for the whole pointer gesture.
      g.recorded = true;
    }
    if (g.operation === 'move') {
      update(g.id, {
        x: quantize(clamp(g.original.x + dx, 0, 100 - g.original.w)),
        y: quantize(clamp(g.original.y + dy, 0, 100 - g.original.h)),
      });
    } else {
      update(g.id, {
        w: quantize(clamp(g.original.w + dx, 1, 100 - g.original.x)),
        h: quantize(clamp(g.original.h + dy, 1, 100 - g.original.y)),
      });
    }
  }

  function keyboard(e: KeyboardEvent<HTMLElement>, b: FreeformBlock) {
    if (!editable || !onChange) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault(); e.stopPropagation(); onDelete?.(b.id); return;
    }
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const step = e.shiftKey ? 2 : 0.5;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    onSelect?.(b.id);
    onGestureStart?.(); // Keyboard nudges are individually undoable.
    update(b.id, {
      x: quantize(clamp(b.x + dx, 0, 100 - b.w)),
      y: quantize(clamp(b.y + dy, 0, 100 - b.h)),
    });
  }

  return <div ref={canvas} data-inviteflow-canvas
    aria-label={editable ? 'Editable free-position invitation canvas' : 'Invitation design'}
    className="relative w-full overflow-hidden rounded-2xl border shadow-sm"
    style={{
      aspectRatio: '4 / 5', containerType: 'inline-size',
      backgroundColor: template.paper, color: template.ink,
      borderColor: design.accentColor,
      backgroundImage: editable
        ? 'linear-gradient(to right, #88888815 1px, transparent 1px), linear-gradient(to bottom, #88888815 1px, transparent 1px)'
        : undefined,
      backgroundSize: editable ? '5% 5%' : undefined,
    }}>
    {layout.map((b, index) => {
      const isSelected = editable && selectedId === b.id;
      const image = b.type === 'IMAGE' &&
        /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(b.content);
      return <div key={b.id}
        role={editable ? 'button' : undefined}
        tabIndex={editable ? 0 : undefined}
        aria-label={editable ? 'Move ' + b.type.toLowerCase() + ' block, use arrow keys' : undefined}
        onPointerDown={e => down(e, b, 'move')}
        onPointerMove={move}
        onPointerUp={() => { gesture.current = null; }}
        onPointerCancel={() => { gesture.current = null; }}
        onKeyDown={e => keyboard(e, b)}
        className={editable
          ? 'absolute border-2 outline-none focus-visible:ring-2 focus-visible:ring-[#315c4a] select-none'
          : 'absolute'}
        style={{
          left: b.x + '%', top: b.y + '%',
          width: b.w + '%', height: b.h + '%',
          zIndex: index + 1,
          color: b.color, textAlign: b.align,
          fontFamily: b.font === 'sans' ? 'Arial, sans-serif' : 'Georgia, serif',
          fontSize: 'clamp(9px, ' + (b.fontSize / 7.68).toFixed(2) + 'cqw, ' + b.fontSize + 'px)',
          lineHeight: 1.13,
          transform: 'rotate(' + b.rotation + 'deg)',
          borderColor: isSelected ? '#315c4a' : editable ? '#315c4a42' : 'transparent',
          borderStyle: editable ? 'dashed' : 'none',
          cursor: editable ? 'move' : 'default',
          touchAction: editable ? 'none' : 'auto',
          overflow: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
          display: 'flex', alignItems: 'center',
          justifyContent: b.align === 'left' ? 'flex-start'
            : b.align === 'right' ? 'flex-end' : 'center',
          backgroundImage: image ? 'url("' + b.content + '")' : undefined,
          backgroundPosition: image ? 'center' : undefined,
          backgroundRepeat: image ? 'no-repeat' : undefined,
          backgroundSize: image ? 'contain' : undefined,
        }}>
        {b.type !== 'IMAGE' && <span className="block w-full">{content(b)}</span>}
        {isSelected && <button type="button"
          title="Drag corner to resize"
          aria-label="Drag to resize this design block"
          onPointerDown={e => down(e, b, 'resize')}
          onPointerMove={move}
          onPointerUp={() => { gesture.current = null; }}
          onPointerCancel={() => { gesture.current = null; }}
          className="absolute right-0 bottom-0 w-5 h-5 bg-[#315c4a] border border-white"
          style={{ cursor: 'nwse-resize', touchAction: 'none' }}/>}
      </div>;
    })}
  </div>;
}
