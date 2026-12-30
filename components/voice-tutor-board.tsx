'use client';

import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowUpRight, ChevronLeft, ChevronRight, Circle, Download, Eraser, FilePlus2, Highlighter, Maximize2, Minimize2, Minus,
  MousePointer2, Pencil, Redo2, Square, StickyNote, Type, Undo2,
} from 'lucide-react';
import {
  curvePath, graphFrame, mathPieces, placeLabels, plain, sketchBox, ticks, type Board, type Colour, type NoteColour, type Sketch,
} from '@/lib/voice-tutor/board';
import { fitText, layoutBoard, layoutDiagram, NOTE, TALL, WIDE, type Box, type Layout, type Rows } from '@/lib/voice-tutor/layout';
import { cn } from '@/lib/utils';

/**
 * The shared whiteboard. The tutor's things appear one at a time behind a moving pen,
 * with what it is talking about highlighted. The student can draw, write and stick
 * notes on the same board.
 */

const INK: Record<Colour, string> = {
  black: '#1F3354', red: '#dc2626', blue: '#3060E0', green: '#15803d', orange: '#c2410c', purple: '#7c3aed', grey: '#64748b',
};
const PAPER: Record<NoteColour, string> = {
  yellow: '#FEF08A', pink: '#FBCFE8', blue: '#BFDBFE', green: '#BBF7D0', orange: '#FED7AA', purple: '#DDD6FE',
};
const MARKER = '#FDE047';
const PENS = ['#1F3354', '#dc2626', '#f59e0b', '#16a34a', '#3060E0', '#7c3aed', '#db2777'];
const PEN_NAMES = ['Navy', 'Red', 'Amber', 'Green', 'Blue', 'Purple', 'Pink'];
const PAPERS = Object.keys(PAPER) as NoteColour[];
const FONT = 'ui-rounded, "SF Pro Rounded", Nunito, system-ui, sans-serif';

// Lines draw themselves and words are written left to right. Off for people who ask for less motion.
const MOTION = `
.vt-draw{stroke-dasharray:1;stroke-dashoffset:1;animation:vt-draw .75s ease-out forwards}
.vt-write{animation:vt-write .7s linear both}
.vt-in{animation:vt-in .35s ease-out both}
.vt-note{animation:vt-note .35s cubic-bezier(.3,1.5,.6,1) both;transform-box:fill-box;transform-origin:center}
@keyframes vt-draw{to{stroke-dashoffset:0}}
@keyframes vt-write{from{clip-path:inset(-20% 100% -20% 0)}to{clip-path:inset(-20% -5% -20% 0)}}
@keyframes vt-in{from{opacity:0}}
@keyframes vt-note{from{opacity:0;transform:scale(.6)}}
@media (prefers-reduced-motion:reduce){.vt-draw{animation:none;stroke-dashoffset:0}.vt-write,.vt-in,.vt-note{animation:none}}`;

type Pt = [number, number];
type ToolId = 'move' | 'pen' | 'highlighter' | 'eraser' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'text' | 'note';

export type Mark = { id: number; at: Pt } & (
  | { kind: 'free' | 'line' | 'arrow' | 'rect' | 'ellipse'; points: Pt[]; colour: string; width: number; see: number }
  | { kind: 'text'; text: string; colour: string }
  | { kind: 'note'; text: string; colour: string }
);
interface Added { marks: Mark[]; moved: Record<string, Pt>; hidden: string[] }
const NOTHING: Added = { marks: [], moved: {}, hidden: [] };

const TOOLS: { id: ToolId; name: string; key: string; icon: typeof Pencil }[] = [
  { id: 'move', name: 'Move', key: 'v', icon: MousePointer2 },
  { id: 'pen', name: 'Pen', key: 'p', icon: Pencil },
  { id: 'highlighter', name: 'Highlighter', key: 'h', icon: Highlighter },
  { id: 'eraser', name: 'Eraser', key: 'e', icon: Eraser },
  { id: 'note', name: 'Sticky note', key: 'n', icon: StickyNote },
  { id: 'text', name: 'Text', key: 't', icon: Type },
  { id: 'line', name: 'Line', key: 'l', icon: Minus },
  { id: 'arrow', name: 'Arrow', key: 'a', icon: ArrowUpRight },
  { id: 'rect', name: 'Box', key: 'r', icon: Square },
  { id: 'ellipse', name: 'Circle', key: 'o', icon: Circle },
];

interface Props {
  board: Board;
  pages: Board[];
  /** The tutor is talking, so what it points at stays lit. */
  talking: boolean;
  full: boolean;
  onFull: (on: boolean) => void;
  onNewPage: () => void;
  /** Tells the tutor what the student wrote, and whether they drew. */
  onStudent: (text: string, drew: boolean) => void;
}

export function TutorBoard({ board, pages, talking, full, onFull, onNewPage, onStudent }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const penTip = useRef<SVGGElement>(null);
  const [size, setSize] = useState(WIDE);
  const [tool, setTool] = useState<ToolId>('move');
  const [colour, setColour] = useState(PENS[4]);
  const [paper, setPaper] = useState<NoteColour>('yellow');
  const [view, setView] = useState<number | null>(null); // null: the newest page
  const [added, setAdded] = useState<Record<number, Added>>({});
  const [past, setPast] = useState<Record<number, Added>[]>([]);
  const [future, setFuture] = useState<Record<number, Added>[]>([]);
  const [draft, setDraft] = useState<Mark | null>(null);
  const [drag, setDrag] = useState<{ key: string; from: Pt; by: Pt } | null>(null);
  const [editing, setEditing] = useState<Mark | null>(null);
  const nextId = useRef(1);
  const erasing = useRef(false);

  const page = view ?? pages.length;
  const newest = page === pages.length;
  const shownBoard = newest ? board : pages[page];
  const mine = added[page] ?? NOTHING;
  const { shown, active } = useReveal(board, svg, penTip, newest);

  useEffect(() => { setView(null); }, [board.count]);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const watch = new ResizeObserver(([e]) => setSize(e.contentRect.width < 560 ? TALL : WIDE));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onFull(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full, onFull]);

  // The tutor can read what is typed on the newest board, but not see drawings.
  const newestAdded = added[pages.length];
  useEffect(() => {
    const marks = newestAdded?.marks ?? [];
    onStudent(
      marks.flatMap((m) => (m.kind === 'note' || m.kind === 'text' ? [m.text] : [])).join('\n'),
      marks.some((m) => m.kind !== 'note' && m.kind !== 'text'),
    );
  }, [newestAdded, onStudent]);

  const commit = (next: Added, remember = true) => {
    if (remember) { setPast((p) => [...p.slice(-60), added]); setFuture([]); }
    setAdded((a) => ({ ...a, [page]: next }));
  };
  const undo = () => {
    if (!past.length) return;
    setFuture([...future, added]);
    setAdded(past[past.length - 1]);
    setPast(past.slice(0, -1));
  };
  const redo = () => {
    if (!future.length) return;
    setPast([...past, added]);
    setAdded(future[future.length - 1]);
    setFuture(future.slice(0, -1));
  };

  const toBoard = (x: number, y: number): Pt => {
    const m = svg.current?.getScreenCTM();
    if (!m) return [0, 0];
    const p = new DOMPoint(x, y).matrixTransform(m.inverse());
    return [Math.min(Math.max(p.x, 0), size.w), Math.min(Math.max(p.y, 0), size.h)];
  };

  const erase = (x: number, y: number) => {
    for (const [dx, dy] of [[0, 0], [7, 0], [-7, 0], [0, 7], [0, -7]]) {
      const hit = document.elementFromPoint(x + dx, y + dy)?.closest('[data-key]');
      const key = hit && svg.current?.contains(hit) ? hit.getAttribute('data-key') : null;
      if (!key) continue;
      const next = key[0] === 's'
        ? { ...mine, marks: mine.marks.filter((m) => `s${m.id}` !== key) }
        : { ...mine, hidden: [...mine.hidden, key] };
      commit(next, !erasing.current); // one undo for the whole rub
      erasing.current = true;
      return;
    }
  };

  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || editing) return;
    const p = toBoard(e.clientX, e.clientY);
    if (tool === 'text' || tool === 'note') return; // placed on click
    if (tool === 'move') {
      const key = (e.target as Element).closest('[data-move]')?.getAttribute('data-key');
      if (!key) return;
      setDrag({ key, from: p, by: [0, 0] });
    } else if (tool === 'eraser') {
      erase(e.clientX, e.clientY);
      erasing.current = true;
    } else {
      const lit = tool === 'highlighter';
      setDraft({ id: 0, at: [0, 0], kind: tool === 'pen' || lit ? 'free' : tool, points: [p, p], colour, width: lit ? 20 : 4, see: lit ? 0.35 : 1 });
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    if (drag) {
      const p = toBoard(e.clientX, e.clientY);
      setDrag({ ...drag, by: [p[0] - drag.from[0], p[1] - drag.from[1]] });
    } else if (tool === 'eraser' && e.buttons === 1) {
      erase(e.clientX, e.clientY);
    } else if (draft && 'points' in draft) {
      const free = draft.kind === 'free';
      // Browsers join quick movements into one event; the pieces keep curves smooth.
      const events = free ? e.nativeEvent.getCoalescedEvents?.() ?? [] : [];
      const fresh = (events.length ? events : [e.nativeEvent]).map((v) => toBoard(v.clientX, v.clientY));
      setDraft({ ...draft, points: free ? [...draft.points, ...fresh] : [draft.points[0], fresh[fresh.length - 1]] });
    }
  };
  const up = () => {
    erasing.current = false;
    if (drag) {
      const [x, y] = drag.by;
      if (Math.hypot(x, y) > 2) {
        if (drag.key[0] === 's') commit({ ...mine, marks: mine.marks.map((m) => (`s${m.id}` === drag.key ? { ...m, at: [m.at[0] + x, m.at[1] + y] } : m)) });
        else { const [ox, oy] = mine.moved[drag.key] ?? [0, 0]; commit({ ...mine, moved: { ...mine.moved, [drag.key]: [ox + x, oy + y] } }); }
      }
      setDrag(null);
    }
    if (draft && 'points' in draft) {
      const [a, b] = [draft.points[0], draft.points[draft.points.length - 1]];
      if (draft.kind === 'free' || Math.hypot(a[0] - b[0], a[1] - b[1]) > 5) commit({ ...mine, marks: [...mine.marks, { ...draft, id: nextId.current++ }] });
      setDraft(null);
    }
  };
  const click = (e: React.MouseEvent<SVGSVGElement>) => {
    if (editing || (tool !== 'text' && tool !== 'note')) return;
    const [x, y] = toBoard(e.clientX, e.clientY);
    setEditing(tool === 'note'
      ? { id: 0, kind: 'note', text: '', colour: PAPER[paper], at: [Math.min(Math.max(x - NOTE.w / 2, 4), size.w - NOTE.w - 4), Math.min(Math.max(y - 20, 4), size.h - NOTE.h - 4)] }
      : { id: 0, kind: 'text', text: '', colour, at: [Math.min(x, size.w - 200), Math.min(y, size.h - 40)] });
  };
  const edit = (e: React.MouseEvent) => {
    const key = (e.target as Element).closest('[data-move]')?.getAttribute('data-key');
    const m = mine.marks.find((v) => `s${v.id}` === key);
    if (tool === 'move' && m && (m.kind === 'note' || m.kind === 'text')) setEditing(m);
  };
  const finishEdit = (text: string) => {
    if (!editing || !('text' in editing)) return;
    const words = text.trim();
    const others = mine.marks.filter((m) => m.id !== editing.id);
    if (words && words !== editing.text) commit({ ...mine, marks: [...others, { ...editing, id: editing.id || nextId.current++, text: words }] });
    else if (!words && editing.id) commit({ ...mine, marks: others });
    setEditing(null);
    setTool('move');
    frame.current?.focus({ preventScroll: true });
  };

  const keys = (e: React.KeyboardEvent) => {
    if ((e.target as Element).tagName === 'TEXTAREA') return;
    const k = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const next = TOOLS.find((t) => t.key === k);
    if (next) { e.preventDefault(); setTool(next.id); }
  };

  const layout = layoutBoard(shownBoard, size);
  const offset = (key: string): Pt => {
    const [x, y] = mine.moved[key] ?? [0, 0];
    return drag?.key === key ? [x + drag.by[0], y + drag.by[1]] : [x, y];
  };
  const empty = shownBoard.source.length === 0 && mine.marks.length === 0 && !draft && !editing;
  const writing = newest && active !== null;
  const focus = !newest ? null : board.focus ?? (talking ? active ?? shown : null);

  return (
    <section
      aria-label="Whiteboard"
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-2xl border-2 bg-white text-[#1F3354] shadow-lg transition-[border-color,box-shadow] duration-300',
        writing ? 'border-[#3060E0] shadow-[0_0_0_5px_rgba(48,96,224,0.18)]' : 'border-slate-300',
        full && 'min-h-0 flex-1',
      )}
    >
      <style>{MOTION}</style>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-slate-200 bg-slate-50 px-2 py-1.5">
        <div role="toolbar" aria-label="Whiteboard tools" className="flex flex-wrap gap-0.5 rounded-lg bg-slate-200/70 p-0.5">
          {TOOLS.map((t) => (
            <button
              key={t.id} type="button" title={`${t.name} (${t.key.toUpperCase()})`} aria-label={t.name} aria-pressed={tool === t.id} onClick={() => setTool(t.id)}
              className={cn('flex h-8 w-8 items-center justify-center rounded-md', tool === t.id ? 'bg-[#3060E0] text-white shadow' : 'text-slate-600 hover:bg-white')}
            >
              <t.icon className="h-4 w-4" />
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-0.5">
          <Tool name="Undo" icon={Undo2} onClick={undo} disabled={!past.length} />
          <Tool name="Redo" icon={Redo2} onClick={redo} disabled={!future.length} />
          {pages.length > 0 && (
            <span className="flex items-center text-xs font-medium text-slate-600">
              <Tool name="Earlier board" icon={ChevronLeft} onClick={() => setView(page - 1)} disabled={page === 0} />
              {page + 1} / {pages.length + 1}
              <Tool name="Later board" icon={ChevronRight} onClick={() => setView(page + 1 >= pages.length ? null : page + 1)} disabled={newest} />
            </span>
          )}
          <Tool name="New board" icon={FilePlus2} onClick={() => { setView(null); onNewPage(); }} />
          <Tool name="Save as a picture" icon={Download} onClick={() => svg.current && void savePicture(svg.current, size)} disabled={empty} />
          <Tool name={full ? 'Leave full screen' : 'Full screen'} icon={full ? Minimize2 : Maximize2} onClick={() => onFull(!full)} />
        </div>
      </div>

      <div
        ref={frame} tabIndex={0} onKeyDown={keys} aria-label="Board area" role="group"
        className={cn('relative w-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#3060E0]', full && 'min-h-0 flex-1')}
        style={full ? undefined : { aspectRatio: `${size.w} / ${size.h}` }}
      >
        <svg
          ref={svg} viewBox={`0 0 ${size.w} ${size.h}`} className="absolute inset-0 h-full w-full select-none" fontFamily={FONT}
          style={{ touchAction: tool === 'move' ? 'pan-y' : 'none', cursor: tool === 'move' ? 'default' : tool === 'text' ? 'text' : 'crosshair' }}
          onPointerDown={(e) => { frame.current?.focus({ preventScroll: true }); down(e); }}
          onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={click} onDoubleClick={edit}
        >
          <defs>
            <pattern id="vt-dots" width="25" height="25" patternUnits="userSpaceOnUse"><circle cx="12.5" cy="12.5" r="1.1" fill="#CBD5E1" /></pattern>
            {Object.entries(INK).map(([name, ink]) => <Head key={name} id={`vt-head-${name}`} ink={ink} />)}
            {PENS.map((ink, i) => <Head key={ink} id={`vt-pen-${i}`} ink={ink} />)}
          </defs>
          <rect width={size.w} height={size.h} fill="#fff" />
          <rect width={size.w} height={size.h} fill="url(#vt-dots)" />
          <TutorLayer board={shownBoard} layout={layout} shown={newest ? shown : Infinity} focus={focus} hidden={mine.hidden} />
          {layout.notes.map((n) => {
            const key = `t${n.id}`;
            const note = shownBoard.notes.find((v) => v.id === n.id)!;
            if ((newest && n.id > shown) || mine.hidden.includes(key)) return null;
            return <Sticky key={key} mark={key} at={[n.x + offset(key)[0], n.y + offset(key)[1]]} words={n} paper={PAPER[note.colour]} lit={focus === n.id} />;
          })}
          {mine.marks.map((m) => m.id !== editing?.id && <Drawn key={m.id} m={m} by={drag?.key === `s${m.id}` ? drag.by : [0, 0]} />)}
          {draft && <Drawn m={draft} by={[0, 0]} />}
          <g ref={penTip} data-skip="" style={{ display: 'none', pointerEvents: 'none' }}>
            <path d="M0 0l5-16 22-26 11 9-22 27z" fill="#3060E0" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
            <path d="M0 0l5-16 11 10z" fill="#1F3354" />
          </g>
        </svg>
        {empty && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
            <p className="text-lg font-semibold">Your tutor writes and draws here</p>
            <p className="mt-1 max-w-sm text-sm text-slate-600">Say “show me on the board”. You can draw and add sticky notes too.</p>
          </div>
        )}
        {/* Floats over the board, so picking a pen never moves what is on it. */}
        {tool !== 'move' && tool !== 'eraser' && (
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full border border-slate-200 bg-white/95 px-2.5 py-1.5 shadow-md">
            {tool === 'note'
              ? <Swatches names={PAPERS} colours={PAPERS.map((p) => PAPER[p])} picked={PAPERS.indexOf(paper)} onPick={(i) => setPaper(PAPERS[i])} />
              : <Swatches names={PEN_NAMES} colours={PENS} picked={PENS.indexOf(colour)} onPick={(i) => setColour(PENS[i])} />}
          </div>
        )}
        {editing && 'text' in editing && <Editor key={editing.id} mark={editing} svg={svg.current} frame={frame.current} onDone={finishEdit} />}
      </div>
    </section>
  );
}

/** Shows new things one after another, each once the pen has finished the one before. */
function useReveal(board: Board, svg: React.RefObject<SVGSVGElement>, penTip: React.RefObject<SVGGElement>, visible: boolean) {
  const [shown, setShown] = useState(board.count);
  const [active, setActive] = useState<number | null>(null);
  const busyUntil = useRef(0);
  const calm = useRef(false);
  useEffect(() => { calm.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches; }, []);

  useEffect(() => {
    const waiting = [board.title, ...board.writing, ...board.notes, ...board.graphs, ...board.sketch, board.diagram]
      .flatMap((x) => (x && x.id > shown ? [x.id] : [])).sort((a, b) => a - b);
    const wait = Math.max(busyUntil.current - performance.now(), 0);
    if (!waiting.length) {
      const t = window.setTimeout(() => setActive(null), wait);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => {
      const id = waiting[0];
      const words = board.writing.find((w) => w.id === id)?.text;
      const slow = words ? Math.min(350 + words.length * 18, 900) : board.graphs.some((g) => g.id === id) || board.diagram?.id === id ? 900 : 480;
      busyUntil.current = calm.current ? 0 : performance.now() + (waiting.length > 8 ? slow * 0.6 : slow);
      setShown(id);
      setActive(id);
    }, wait);
    return () => window.clearTimeout(t);
  }, [board, shown]);

  // The pen follows whatever is being drawn.
  useEffect(() => {
    const tip = penTip.current;
    const root = svg.current;
    const el = visible && active !== null && !calm.current ? root?.querySelector<SVGGraphicsElement>(`[data-key="t${active}"]`) : null;
    if (!tip || !root || !el) { if (tip) tip.style.display = 'none'; return; }
    const line = el.querySelector<SVGGeometryElement>('.vt-draw');
    const from = line ?? el;
    const [a, b] = [root.getScreenCTM(), from.getScreenCTM()];
    if (!a || !b) return;
    const matrix = a.inverse().multiply(b);
    const box = from.getBBox();
    const length = line?.getTotalLength() ?? 0;
    const began = performance.now();
    const lasts = Math.max(busyUntil.current - began, 200);
    let frame = 0;
    const step = () => {
      const t = Math.min((performance.now() - began) / lasts, 1);
      const p = line ? line.getPointAtLength(length * t) : new DOMPoint(box.x + box.width * t, box.y + box.height * 0.8);
      const at = new DOMPoint(p.x, p.y).matrixTransform(matrix);
      tip.setAttribute('transform', `translate(${at.x} ${at.y})`);
      tip.style.display = '';
      if (t < 1) frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, [active, visible, svg, penTip]);

  return { shown, active };
}

/** Everything the tutor put up except sticky notes, which can be moved. */
const TutorLayer = memo(function TutorLayer({ board, layout, shown, focus, hidden }: {
  board: Board; layout: Layout; shown: number; focus: number | null; hidden: string[];
}) {
  const on = (id: number) => id <= shown && !hidden.includes(`t${id}`);
  const lineKind = new Map(board.writing.map((w) => [w.id, w.kind]));
  return (
    <>
      {layout.title && board.title && on(board.title.id) && (
        <g data-key={`t${board.title.id}`} className="vt-write">
          <Lines words={layout.title} x={layout.title.x} y={layout.title.y} ink={INK.black} weight={800} />
          <line x1={layout.title.x} x2={layout.title.x + Math.min(layout.title.rows[0].length * layout.title.size * 0.56, layout.title.w)} y1={70} y2={70} stroke={INK.blue} strokeWidth={4} strokeLinecap="round" />
        </g>
      )}
      <g role="list" aria-label="Written on the board">
        {layout.lines.map((l) => {
          if (!on(l.id)) return null;
          const kind = lineKind.get(l.id);
          const wide = Math.min(Math.max(...l.rows.map((r) => r.length)) * l.size * 0.56 + 16, l.w + 14);
          return (
            <g key={l.id} data-key={`t${l.id}`} role="listitem" className="vt-write">
              {kind === 'answer' ? (
                <rect x={l.x - 14} y={l.y - 10} width={wide + 14} height={l.h + 18} rx={12} fill={focus === l.id ? '#BBF7D0' : '#F0FDF4'} stroke={INK.green} strokeWidth={3} />
              ) : focus === l.id && (
                <rect x={l.x - 8} y={l.y - 3} width={wide} height={l.h + 6} rx={8} fill={MARKER} opacity={0.65} />
              )}
              <Lines words={l} x={l.x} y={l.y} ink={kind === 'step' ? INK.blue : kind === 'why' ? INK.orange : kind === 'answer' ? INK.green : INK.black} weight={kind === 'step' || kind === 'answer' ? 700 : 500} />
            </g>
          );
        })}
      </g>
      {layout.pictures.map((p) => (
        p.kind === 'graph' ? <Graphs key="g" board={board} box={p} on={on} focus={focus} />
          : p.kind === 'sketch' ? <SketchPicture key="s" board={board} box={p} on={on} focus={focus} />
          : board.diagram && on(board.diagram.id) && <DiagramPicture key={board.diagram.id} board={board} box={p} lit={focus === board.diagram.id} />
      ))}
    </>
  );
});

/** Rows of writing, with raised and lowered numbers. */
function Lines({ words, x, y, ink, weight, middle }: { words: Rows; x: number; y: number; ink: string; weight: number; middle?: boolean }) {
  const { rows, size } = words;
  return (
    <text fontSize={size} fontWeight={weight} fill={ink} textAnchor={middle ? 'middle' : 'start'}>
      {rows.map((row, i) => <tspan key={i} x={x} y={y + size * (1.3 * i + 0.98)}><Pieces text={row} size={size} /></tspan>)}
    </text>
  );
}

function Pieces({ text, size }: { text: string; size: number }) {
  let up = 0; // how far the last piece was moved, so the next one comes back
  return (
    <>
      {mathPieces(text).map((p, i) => {
        const want = p.as === 'sup' ? -size * 0.38 : p.as === 'sub' ? size * 0.2 : 0;
        const dy = want - up;
        up = want;
        return <tspan key={i} dy={dy || undefined} fontSize={p.as === 'normal' ? size : size * 0.68}>{p.text}</tspan>;
      })}
    </>
  );
}

function Head({ id, ink }: { id: string; ink: string }) {
  return (
    <marker id={id} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
      <path d="M0 0L10 5L0 10z" fill={ink} />
    </marker>
  );
}

/** White outline behind words, so a label stays readable on top of a line. */
const HALO = { paintOrder: 'stroke', stroke: '#fff', strokeWidth: 1.4, strokeLinejoin: 'round' } as const;

type On = (id: number) => boolean;

function SketchPicture({ board, box, on, focus }: { board: Board; box: Box; on: On; focus: number | null }) {
  const labels = placeLabels(board.sketch);
  const v = sketchBox(board.sketch, labels.values());
  return (
    <svg {...at(box)} viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`} overflow="visible" role="img" aria-label={`Drawing: ${Array.from(labels.values()).map((l) => l.text).join(', ')}`}>
      {board.sketch.map((s) => on(s.id) && s.kind !== 'text' && (
        <g key={s.id} data-key={`t${s.id}`}>{focus === s.id && <Shape s={s} glow />}<Shape s={s} /></g>
      ))}
      {/* Labels go last, so a shape drawn later never covers one. */}
      {board.sketch.map((s) => {
        const l = labels.get(s.id);
        if (!l || !on(s.id)) return null;
        const lit = focus === s.id;
        return (
          <g key={`l${s.id}`} data-key={`t${s.id}`} className="vt-in">
            {lit && <rect x={l.x - l.text.length * l.size * 0.3 - 1} y={l.y - l.size * 0.7} width={l.text.length * l.size * 0.6 + 2} height={l.size * 1.4} rx={1.2} fill={MARKER} />}
            <text x={l.x} y={l.y + l.size * 0.35} fontSize={l.size} fontWeight={700} fill={INK[s.colour]} textAnchor="middle" {...(lit ? {} : HALO)}><Pieces text={l.text} size={l.size} /></text>
          </g>
        );
      })}
    </svg>
  );
}

function Shape({ s, glow }: { s: Sketch; glow?: boolean }) {
  if (s.kind === 'text') return null;
  const pen = glow
    ? { stroke: MARKER, strokeWidth: 3.4, strokeLinecap: 'round', strokeLinejoin: 'round', className: 'vt-in' } as const
    : { stroke: INK[s.colour], strokeWidth: 0.9, strokeLinecap: 'round', strokeLinejoin: 'round', pathLength: 1, className: 'vt-draw' } as const;
  const fill = !glow && 'fill' in s && s.fill ? `${INK[s.colour]}26` : 'none';
  if (s.kind === 'path') return <path d={s.d} fill={fill} {...pen} />;
  if (s.kind === 'rect') return <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={1.5} fill={fill} {...pen} />;
  if (s.kind === 'ellipse') return <ellipse cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} fill={fill} {...pen} />;
  return <polyline points={s.points.map((p) => p.join(',')).join(' ')} fill="none" {...pen} markerEnd={!glow && s.kind === 'arrow' ? `url(#vt-head-${s.colour})` : undefined} />;
}

const at = (b: Box) => ({ x: b.x, y: b.y, width: Math.max(b.w, 1), height: Math.max(b.h, 1) });

function DiagramPicture({ board, box, lit }: { board: Board; box: Box; lit: boolean }) {
  const d = board.diagram!;
  const { boxes, links } = layoutDiagram(d, box);
  const table = d.kind === 'table';
  // Pointing at one box lights that box; talking about the whole diagram lights none of them alone.
  const words = board.focus === d.id && board.focusWords ? plain(board.focusWords) : '';
  const isLit = (b: { rows: string[] }) => lit && words !== '' && plain(b.rows.join(' ')).includes(words);
  return (
    <g data-key={`t${d.id}`} role="img" aria-label={`${d.kind}: ${boxes.map((b) => b.rows.join(' ')).join(', ')}`}>
      {boxes.map((b, i) => (
        <g key={i} className="vt-in" style={{ animationDelay: `${i * 90}ms` }}>
          <rect
            {...at(b)} rx={table ? 0 : 14} strokeWidth={table ? 1.5 : 3}
            fill={isLit(b) ? '#FEF08A' : b.strong ? INK.blue : table ? '#fff' : '#EFF6FF'} stroke={table ? '#94a3b8' : isLit(b) ? '#EAB308' : INK.blue}
          />
          <Lines words={b} middle x={b.x + b.w / 2} y={b.y + (b.h - b.rows.length * b.size * 1.3) / 2} ink={b.strong && !isLit(b) ? '#fff' : INK.black} weight={b.strong ? 700 : 600} />
        </g>
      ))}
      {links.map((l, i) => (
        <path
          key={i} d={`M${l.from.join(' ')}L${l.to.join(' ')}`} fill="none" stroke={INK.blue} strokeWidth={3} strokeLinecap="round" pathLength={1}
          className="vt-draw" markerEnd={l.arrow ? 'url(#vt-head-blue)' : undefined}
        />
      ))}
    </g>
  );
}

function Graphs({ board, box, on, focus }: { board: Board; box: Box; on: On; focus: number | null }) {
  const f = graphFrame(board.graphs);
  const X = (x: number) => ((x - f.from) / (f.to - f.from)) * 100;
  const Y = (y: number) => 100 - ((y - f.low) / (f.high - f.low)) * 100;
  // The axes sit at zero, or along the edge when zero is out of view.
  const ax = Math.min(Math.max(Y(0), 0), 100);
  const ay = Math.min(Math.max(X(0), 0), 100);
  const curves = board.graphs.filter((g) => on(g.id));
  if (!curves.length) return null;
  return (
    <svg {...at(box)} viewBox={`-8 -4 116 ${108 + board.graphs.length * 7}`} role="img" aria-label={`Graph of ${curves.map((g) => g.label).join(' and ')}`}>
      <clipPath id="vt-plot"><rect x="0" y="0" width="100" height="100" /></clipPath>
      <g fontSize={3.6} fill="#64748b" className="vt-in">
        {ticks(f.from, f.to).map((t) => (
          <g key={`x${t}`}>
            <line x1={X(t)} x2={X(t)} y1={0} y2={100} stroke="#CBD5E1" strokeWidth={0.3} />
            {t !== 0 && <text x={X(t)} y={ax + 4.6} textAnchor="middle" {...HALO}>{t}</text>}
          </g>
        ))}
        {ticks(f.low, f.high).map((t) => (
          <g key={`y${t}`}>
            <line y1={Y(t)} y2={Y(t)} x1={0} x2={100} stroke="#CBD5E1" strokeWidth={0.3} />
            {t !== 0 && <text x={ay - 1.5} y={Y(t) + 1.2} textAnchor="end" {...HALO}>{t}</text>}
          </g>
        ))}
        <line x1={0} x2={100} y1={ax} y2={ax} stroke={INK.black} strokeWidth={0.6} />
        <line y1={0} y2={100} x1={ay} x2={ay} stroke={INK.black} strokeWidth={0.6} />
      </g>
      {curves.map((g, i) => (
        <g key={g.id} data-key={`t${g.id}`}>
          <g clipPath="url(#vt-plot)">
            {focus === g.id && <path d={curvePath(g, f)} fill="none" stroke={MARKER} strokeWidth={3.4} strokeLinecap="round" className="vt-in" />}
            <path d={curvePath(g, f)} fill="none" stroke={INK[g.colour]} strokeWidth={1.1} strokeLinecap="round" pathLength={1} className="vt-draw" />
          </g>
          <text x={50} y={107 + i * 7} fontSize={5} fontWeight={700} fill={INK[g.colour]} textAnchor="middle" className="vt-in"><Pieces text={g.label} size={5} /></text>
        </g>
      ))}
    </svg>
  );
}

function Sticky({ mark, at: [x, y], words, paper, lit }: { mark: string; at: Pt; words: Rows; paper: string; lit?: boolean }) {
  const tilt = (Number(mark.slice(1)) % 3) - 1;
  return (
    <g data-key={mark} data-move="" transform={`translate(${x} ${y}) rotate(${tilt} ${NOTE.w / 2} ${NOTE.h / 2})`} style={{ cursor: 'grab', touchAction: 'none' }}>
      <g className="vt-note">
        <rect x={3} y={5} width={NOTE.w} height={NOTE.h} rx={4} fill="#0F172A" opacity={0.16} />
        <rect width={NOTE.w} height={NOTE.h} rx={4} fill={paper} stroke={lit ? '#EAB308' : 'none'} strokeWidth={5} />
        <Lines words={words} x={12} y={11} ink={INK.black} weight={600} />
      </g>
    </g>
  );
}

const noteWords = (text: string) => fitText(text, NOTE.w - 24, NOTE.h - 24, 19);

/** Something the student added. */
function Drawn({ m, by }: { m: Mark; by: Pt }) {
  const key = `s${m.id}`;
  const x = m.at[0] + by[0];
  const y = m.at[1] + by[1];
  if (m.kind === 'note') return <Sticky mark={key} at={[x, y]} words={noteWords(m.text)} paper={m.colour} />;
  if (m.kind === 'text') {
    return (
      <g data-key={key} data-move="" transform={`translate(${x} ${y})`} style={{ cursor: 'grab', touchAction: 'none' }}>
        <Lines words={{ rows: m.text.split('\n'), size: 26 }} x={0} y={0} ink={m.colour} weight={600} />
      </g>
    );
  }
  const [a, b] = [m.points[0], m.points[m.points.length - 1]];
  const pen = { fill: 'none', stroke: m.colour, strokeWidth: m.width, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <g data-key={key} data-move="" transform={`translate(${x} ${y})`} opacity={m.see} style={{ cursor: 'grab', touchAction: 'none' }}>
      {m.kind === 'free' ? <path d={smooth(m.points)} {...pen} />
        : m.kind === 'rect' ? <rect x={Math.min(a[0], b[0])} y={Math.min(a[1], b[1])} width={Math.abs(a[0] - b[0])} height={Math.abs(a[1] - b[1])} rx={6} {...pen} />
        : m.kind === 'ellipse' ? <ellipse cx={(a[0] + b[0]) / 2} cy={(a[1] + b[1]) / 2} rx={Math.abs(a[0] - b[0]) / 2} ry={Math.abs(a[1] - b[1]) / 2} {...pen} />
        : <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} {...pen} markerEnd={m.kind === 'arrow' ? `url(#vt-pen-${Math.max(PENS.indexOf(m.colour), 0)})` : undefined} />}
    </g>
  );
}

/** A freehand line, rounded through the middle of each step. */
function smooth(p: Pt[]): string {
  let d = `M${p[0].join(' ')}`;
  for (let i = 1; i < p.length - 1; i++) d += `Q${p[i].join(' ')} ${(p[i][0] + p[i + 1][0]) / 2} ${(p[i][1] + p[i + 1][1]) / 2}`;
  return `${d}L${p[p.length - 1].join(' ')}`;
}

function Editor({ mark, svg, frame, onDone }: { mark: Extract<Mark, { text: string }>; svg: SVGSVGElement | null; frame: HTMLElement | null; onDone: (text: string) => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useLayoutEffect(() => { field.current?.focus({ preventScroll: true }); field.current?.select(); }, []);
  const m = svg?.getScreenCTM();
  const box = frame?.getBoundingClientRect();
  if (!m || !box) return null;
  const note = mark.kind === 'note';
  const finish = () => { if (!done.current) { done.current = true; onDone(field.current?.value ?? ''); } };
  return (
    <textarea
      ref={field} defaultValue={mark.text} maxLength={note ? 90 : 80} aria-label={note ? 'Sticky note text' : 'Text on the board'}
      placeholder={note ? 'Write a note' : 'Type here'} onBlur={finish}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); finish(); } }}
      className={cn('absolute resize-none overflow-hidden outline-none placeholder:text-slate-500', note ? 'rounded shadow-xl ring-2 ring-[#3060E0]' : 'rounded bg-white/90 ring-2 ring-[#3060E0]')}
      style={{
        left: m.a * mark.at[0] + m.e - box.left, top: m.d * mark.at[1] + m.f - box.top,
        width: m.a * (note ? NOTE.w : 300), height: m.d * (note ? NOTE.h : 40),
        padding: m.a * (note ? 11 : 3), fontSize: Math.max(m.a * (note ? 18 : 26), 12), lineHeight: 1.25, fontWeight: 600, fontFamily: FONT,
        background: note ? mark.colour : undefined, color: note ? INK.black : mark.colour,
      }}
    />
  );
}

function Tool({ name, icon: Icon, onClick, disabled }: { name: string; icon: typeof Pencil; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" title={name} aria-label={name} onClick={onClick} disabled={disabled} className="flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-200 disabled:opacity-35">
      <Icon className="h-4 w-4" />
    </button>
  );
}

function Swatches({ names, colours, picked, onPick }: { names: string[]; colours: string[]; picked: number; onPick: (i: number) => void }) {
  return (
    <div className="flex gap-1" role="group" aria-label="Colour">
      {colours.map((c, i) => (
        <button
          key={c} type="button" title={names[i]} aria-label={names[i]} aria-pressed={picked === i} onClick={() => onPick(i)} style={{ background: c }}
          className={cn('h-6 w-6 rounded-full border-2 border-white shadow', picked === i && 'ring-2 ring-[#3060E0]')}
        />
      ))}
    </div>
  );
}

async function savePicture(svg: SVGSVGElement, size: { w: number; h: number }) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.querySelector('[data-skip]')?.remove();
  copy.setAttribute('width', String(size.w * 2));
  copy.setAttribute('height', String(size.h * 2));
  copy.removeAttribute('class');
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = size.w * 2;
    canvas.height = size.h * 2;
    canvas.getContext('2d')?.drawImage(image, 0, 0);
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = 'tutor-whiteboard.png';
    link.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}
