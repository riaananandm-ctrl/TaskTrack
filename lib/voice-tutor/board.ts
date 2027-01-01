import { evaluate, freeVariables, parse, type Node } from '@/lib/math-expr';
import { findPicture } from './pictures';

/**
 * The tutor's whiteboard. The tutor writes short commands in its reply and each one
 * becomes something on the board:
 *
 *   title: Quadratics              a heading for the board
 *   write: x^2 + 3x = 0            the next line of working
 *   step / why / answer: ...       a step heading, a small reason, a boxed answer
 *   note: Signs flip! | yellow     a sticky note
 *   highlight: x^2                 marks something already on the board
 *   flow / cycle / mindmap / table a diagram the app lays out neatly
 *   graph: y = x^2 - 4 | -5..5     a real plotted curve (the app does the maths)
 *   picture: plant cell            a ready-made labelled picture (pictures.ts)
 *   line / arrow / rect / circle / ellipse / text / path     a sketch, on a 100 x 100 area
 *   clear                          a clean board
 *
 * Anything that cannot be understood is skipped, so a slip never breaks the call.
 */
export type Colour = 'black' | 'red' | 'blue' | 'green' | 'orange' | 'purple' | 'grey';
export type Sketch =
  | { kind: 'line' | 'arrow'; points: [number, number][]; colour: Colour; label?: string }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; colour: Colour; label?: string; fill?: boolean }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; colour: Colour; label?: string; fill?: boolean }
  | { kind: 'text'; x: number; y: number; text: string; colour: Colour }
  | { kind: 'path'; d: string; colour: Colour; fill?: boolean };
export interface Graph { label: string; node: Node; across: string; from: number; to: number; low: number; high: number; colour: Colour }

export type LineKind = 'write' | 'step' | 'why' | 'answer';
export type NoteColour = 'yellow' | 'pink' | 'blue' | 'green' | 'orange' | 'purple';
export type Diagram =
  | { kind: 'flow' | 'cycle'; items: string[] }
  | { kind: 'mindmap'; items: string[] } // the middle first
  | { kind: 'table'; rows: string[][] };

export interface Board {
  /** Goes up with every change, so each new mark gets its own key and animation. */
  count: number;
  title: { id: number; text: string } | null;
  writing: { id: number; text: string; kind: LineKind }[];
  notes: { id: number; text: string; colour: NoteColour }[];
  diagram: (Diagram & { id: number }) | null;
  /** What the tutor is pointing at. */
  focus: number | null;
  /** The words it pointed at, to light one box of a diagram. */
  focusWords?: string;
  sketch: (Sketch & { id: number })[];
  /** The sketch is a ready-made picture, so the tutor's next sketch replaces it. */
  ready?: boolean;
  graphs: (Graph & { id: number })[];
  /** The commands on the board now, sent back so the tutor remembers what it drew. */
  source: string[];
}
export const EMPTY_BOARD: Board = { count: 0, title: null, writing: [], notes: [], diagram: null, focus: null, sketch: [], graphs: [], source: [] };

const COLOURS = new Set<string>(['black', 'red', 'blue', 'green', 'orange', 'purple', 'grey']);
/** Colours the tutor reaches for that we don't have, matched to the nearest pen. */
const NEAREST: [RegExp, Colour][] = [
  [/white|gr[ae]y|silver/, 'grey'], [/yellow|gold|brown|amber|orange|beige|tan$/, 'orange'], [/pink|crimson|maroon|red$/, 'red'],
  [/violet|magenta|lavender|indigo|purple/, 'purple'], [/cyan|teal|navy|turquoise|aqua|blue/, 'blue'], [/lime|olive|green/, 'green'], [/black/, 'black'],
];
function readColour(word: string): Colour | null {
  const w = word.toLowerCase();
  if (COLOURS.has(w)) return w as Colour;
  if (/^#[0-9a-f]{3,8}$/.test(w)) return 'black';
  // One plain colour word only ("lightgreen", "light green"), so "red blood cell" stays a label.
  if (!/^(?:(?:light|dark|pale|deep|bright|sky)[ -]?)?[a-z]+$/.test(w)) return null;
  const name = w.replace(/^(?:light|dark|pale|deep|bright|sky)[ -]?/, '');
  return /^(?:white|gray|silver|yellow|gold|brown|amber|beige|tan|pink|crimson|maroon|violet|magenta|lavender|indigo|cyan|teal|navy|turquoise|aqua|lime|olive|black|red|blue|green|orange|purple|grey)$/.test(name)
    ? NEAREST.find(([re]) => re.test(name))?.[1] ?? null : null;
}
const GRAPH_COLOURS: Colour[] = ['blue', 'red', 'green', 'purple'];
/** What the tutor is told about the sketch area. */
const SKETCHED = /^(picture|line|arrow|rect|circle|ellipse|text|path): /;

const MAX = { writing: 14, sketch: 80, graphs: 4, notes: 4 };
const NOTE_COLOURS = new Set<string>(['yellow', 'pink', 'blue', 'green', 'orange', 'purple']);
export const BOARD_COMMANDS = 'title|write|show|step|why|answer|note|highlight|flow|cycle|mindmap|table|graph|picture|line|arrow|rect|circle|ellipse|text|path|clear';

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);
const numbers = (s: string) => (s.match(/-?\d*\.?\d+/g) ?? []).map((n) => clamp(Number(n), -20, 120));

/** The board after one command, or the same board if the command made no sense. */
/** The student is adding to the drawing they can see, not asking for another one. */
const ADDING = /\b(add|also|it|that|this|again|arrows?|lines?|angles?|where)\b/;

/**
 * Whether the first thing the tutor draws in a turn belongs on a clean page. The tutor is told to
 * clear the board itself but often forgets, and two drawings on top of each other teach nothing.
 */
export function needsNewPage(board: Board, command: string, args: string, asked: string): boolean {
  if (!board.source.length) return false;
  // "Draw a castle and label it" is a new drawing.
  const said = asked.toLowerCase().replace(/\blabel (it|this|that)\b/g, '');
  if (/\b(new|different|next|another) (topic|subject|question)\b/.test(said)) return true;
  // Keep working on the board beside a drawing that helps with it.
  if (board.writing.length) return false;
  return (command === 'picture' && !!findPicture(args)) || (/\b(draw|sketch|diagram)\b/.test(said) && !ADDING.test(said));
}

/** They want something put on the picture in front of them. */
const ONTO = /\badd\b|\b(?:on|onto|to|in) (?:it|this|that|the (?:picture|drawing|diagram))\b|\bdraw (?:an?|another|the|some) (?:\w+ )?(?:arrow|line|angle)s?\b/;

/**
 * A sketch normally replaces a ready-made picture. Not when the student asked to add to it, and not in
 * the reply that showed the picture: the tutor likes to trace over it, which would wipe it.
 * Returns the board to draw on, or null to leave the picture as it is.
 */
export function besidePicture(board: Board, command: string, asked: string, justShown: boolean): Board | null {
  if (!board.ready || command === 'picture' || !SKETCHED.test(`${command}: `)) return board;
  if (ONTO.test(asked.toLowerCase())) return { ...board, ready: false };
  return justShown ? null : board;
}

export function draw(board: Board, command: string, args: string): Board {
  const kind = command.toLowerCase();
  if (kind === 'clear') return { ...EMPTY_BOARD, count: board.count + 1 };
  const parts = args.split('|').map((p) => p.trim());
  const id = board.count + 1;
  const source = [...board.source, `${kind}: ${args}`].slice(-40);

  if (kind === 'write' || kind === 'show' || kind === 'step' || kind === 'why' || kind === 'answer') {
    const text = args.trim().slice(0, 160);
    const line: Board['writing'][number] = { id, text, kind: kind === 'show' ? 'write' : kind };
    return text ? { ...board, count: id, source, focus: null, writing: [...board.writing, line].slice(-MAX.writing) } : board;
  }
  if (kind === 'title') return parts[0] ? { ...board, count: id, source, title: { id, text: parts[0].slice(0, 60) } } : board;
  if (kind === 'note') {
    const colour = parts.slice(1).map((p) => p.toLowerCase()).find((p) => NOTE_COLOURS.has(p)) as NoteColour | undefined;
    const text = parts[0].slice(0, 90);
    return text ? { ...board, count: id, source, focus: null, notes: [...board.notes, { id, text, colour: colour ?? 'yellow' }].slice(-MAX.notes) } : board;
  }
  if (kind === 'highlight') {
    const found = findOnBoard(board, parts[0]);
    return found === null ? board : { ...board, focus: found, focusWords: parts[0] };
  }
  if (kind === 'flow' || kind === 'cycle' || kind === 'mindmap' || kind === 'table') {
    const diagram = readDiagram(kind, args);
    return diagram ? { ...board, count: id, source, focus: null, diagram: { ...diagram, id } } : board;
  }
  if (kind === 'graph') {
    const graph = readGraph(parts, GRAPH_COLOURS[board.graphs.length % GRAPH_COLOURS.length]);
    return graph ? { ...board, count: id, source, focus: null, graphs: [...board.graphs, { ...graph, id }].slice(-MAX.graphs) } : board;
  }
  if (kind === 'picture') {
    const found = findPicture(parts[0]);
    if (!found) return board;
    // It takes the whole sketch area. The tutor is told the labels and where the
    // main shapes are, so it can talk about the parts and add to them.
    const drawn = found.commands.reduce<Board>((b, c) => draw(b, c.slice(0, c.indexOf(':')), c.slice(c.indexOf(':') + 1)), { ...board, ready: false, sketch: [] });
    const labels = drawn.sketch.map(labelOf).filter(Boolean).join(', ');
    return { ...drawn, ready: true, source: [...board.source.filter((l) => !SKETCHED.test(l)), `picture: ${found.name} | labels: ${labels}`, ...found.commands.filter((c) => c.length < 80 && !c.startsWith('text'))].slice(-40) };
  }
  const sketch = readSketch(kind, parts);
  // The tutor often forgets to clear a ready-made picture before sketching something else.
  if (sketch && board.ready) return draw({ ...board, ready: false, sketch: [], source: board.source.filter((l) => !SKETCHED.test(l)) }, command, args);
  // "text: … | Nucleus" after a circle already labelled nucleus would write it twice.
  if (sketch?.kind === 'text' && board.sketch.some((s) => labelOf(s)?.toLowerCase() === sketch.text.toLowerCase())) return board;
  return sketch ? { ...board, count: id, source, focus: null, sketch: [...board.sketch, { ...sketch, id }].slice(-MAX.sketch) } : board;
}

export const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}+=^-]+/gu, '');

/** The newest thing on the board with these words in it. */
function findOnBoard(board: Board, words: string): number | null {
  const want = plain(words);
  if (!want) return null;
  const all: { id: number; text: string }[] = [
    ...board.writing, ...board.notes, ...board.graphs.map((g) => ({ id: g.id, text: g.label })),
    ...board.sketch.map((s) => ({ id: s.id, text: labelOf(s) ?? '' })),
    ...(board.diagram ? [{ id: board.diagram.id, text: board.diagram.kind === 'table' ? board.diagram.rows.flat().join(' ') : board.diagram.items.join(' ') }] : []),
  ].sort((a, b) => b.id - a.id);
  return (all.find((x) => plain(x.text) === want) ?? all.find((x) => plain(x.text).includes(want)))?.id ?? null;
}

function readDiagram(kind: 'flow' | 'cycle' | 'mindmap' | 'table', args: string): Diagram | null {
  const list = (s: string, by: RegExp) => s.split(by).map((p) => p.trim().slice(0, 48)).filter(Boolean);
  if (kind === 'table') {
    const rows = args.split(';').map((r) => r.split('|').map((c) => c.trim().slice(0, 48))).filter((r) => r.some(Boolean)).slice(0, 7);
    const wide = Math.min(Math.max(...rows.map((r) => r.length), 0), 5);
    return rows.length >= 2 && wide >= 2 ? { kind, rows: rows.map((r) => Array.from({ length: wide }, (_, i) => r[i] ?? '')) } : null;
  }
  const items = list(args, /->|→|\|/).slice(0, 8);
  return items.length >= (kind === 'flow' ? 2 : 3) ? { kind, items } : null;
}

function readSketch(kind: string, parts: string[]): Sketch | null {
  const extra = parts.slice(1);
  const only = kind === 'text' && extra.length === 1;
  const colour = (only ? null : extra.map(readColour).find(Boolean)) ?? 'black';
  const fill = extra.some((p) => p.toLowerCase() === 'fill');
  const label = extra.find((p) => p && (only || !readColour(p)) && p.toLowerCase() !== 'fill')?.slice(0, 60);
  if (kind === 'path') {
    const d = parts[0].slice(0, 2000);
    return /^\s*[Mm][\sMmLlHhVvCcSsQqTtAaZz\d.,+-]*$/.test(d) && /\d/.test(d) ? { kind, d, colour, fill } : null;
  }
  const n = numbers(parts[0]);
  if ((kind === 'line' || kind === 'arrow') && n.length >= 4) {
    const points: [number, number][] = [];
    for (let i = 0; i + 1 < n.length && points.length < 100; i += 2) points.push([n[i], n[i + 1]]);
    return { kind, points, colour, label };
  }
  if (kind === 'rect' && n.length >= 4) return { kind, x: n[0], y: n[1], w: Math.abs(n[2]), h: Math.abs(n[3]), colour, label, fill };
  if (kind === 'circle' && n.length >= 3) return { kind: 'ellipse', cx: n[0], cy: n[1], rx: Math.abs(n[2]), ry: Math.abs(n[2]), colour, label, fill };
  if (kind === 'ellipse' && n.length >= 4) return { kind, cx: n[0], cy: n[1], rx: Math.abs(n[2]), ry: Math.abs(n[3]), colour, label, fill };
  if (kind === 'text' && n.length >= 2 && label) return { kind, x: n[0], y: n[1], text: label, colour };
  return null;
}

function readRange(s: string | undefined): [number, number] | null {
  const m = /(-?\d*\.?\d+)\s*(?:\.\.|to)\s*(-?\d*\.?\d+)/.exec(s ?? '');
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a < b ? [a, b] : null;
}

function readGraph(parts: string[], colour: Colour): Graph | null {
  const label = parts[0].slice(0, 80);
  const expr = label.replace(/^\s*[a-z]\w*\s*(?:\(\s*[a-z]\s*\))?\s*=/i, '')
    .replace(/²/g, '^2').replace(/³/g, '^3').replace(/[−–]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/π/g, 'pi').replace(/√\s*\(/g, 'sqrt(').replace(/√\s*(\w+)/g, 'sqrt($1)');
  try {
    const node = parse(expr);
    // Any one letter can run along the bottom: x, or t in "v = 3t".
    const letters = Array.from(freeVariables(node)).filter((v) => !['e', 'pi'].includes(v.toLowerCase()));
    if (letters.length > 1) return null;
    const across = letters[0] ?? 'x';
    const [from, to] = readRange(parts[1]) ?? [-6, 6];
    const ys = samplePoints(node, across, from, to).map((p) => p[1]).filter(Number.isFinite).sort((a, b) => a - b);
    if (ys.length < 2) return null;
    let [low, high] = readRange(parts[2]) ?? [ys[Math.floor(ys.length * 0.03)], ys[Math.ceil(ys.length * 0.97) - 1]];
    if (high - low < 1e-6) { low -= 1; high += 1; }
    if (!parts[2]) { const pad = (high - low) * 0.12; low = Math.min(low - pad, 0); high = Math.max(high + pad, 0); }
    return { label, node, across, from, to, low, high, colour };
  } catch {
    return null;
  }
}

function samplePoints(node: Node, across: string, from: number, to: number, count = 240): [number, number][] {
  return Array.from({ length: count + 1 }, (_, i) => {
    const x = from + ((to - from) * i) / count;
    let y = NaN;
    try { y = evaluate(node, { get: (name) => (name === across ? x : undefined) }); } catch { /* no value here, such as 1/0 */ }
    return [x, y] as [number, number];
  });
}

const labelOf = (s: Sketch) => (s.kind === 'text' ? s.text : s.kind === 'path' ? undefined : s.label);

export interface Label { text: string; x: number; y: number; size: number }

/** Where each label goes: in or beside its shape, then nudged until it touches no other label. */
export function placeLabels(sketch: (Sketch & { id: number })[]): Map<number, Label> {
  const placed: { x: number; y: number; half: number; size: number }[] = [];
  const out = new Map<number, Label>();
  for (const s of sketch) {
    const text = labelOf(s);
    if (!text) continue;
    let [x, y, room] = [50, 50, 100];
    if (s.kind === 'text') [x, y] = [s.x, s.y];
    else if (s.kind === 'rect') {
      // Big shapes hold other things, so their label goes near the top.
      [x, y, room] = [s.x + s.w / 2, s.w > 34 && s.h > 34 ? s.y + 5 : s.y + s.h / 2, s.w - 2];
    } else if (s.kind === 'ellipse') {
      const inside = s.rx * 2 > text.length * 2.6 && s.ry > 3;
      [x, y, room] = [s.cx, !inside ? s.cy + s.ry + 4 : s.ry > 17 ? s.cy - s.ry * 0.72 : s.cy, inside ? s.rx * 2 - 2 : 100];
    } else if (s.kind !== 'path') {
      const [a, b] = [s.points[0], s.points[s.points.length - 1]];
      const steep = Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]);
      [x, y] = [(a[0] + b[0]) / 2 + (steep ? 3 + text.length * 1.4 : 0), (a[1] + b[1]) / 2 - (steep ? 0 : 4)];
    }
    const size = Math.max(Math.min(5, (room * 1.6) / text.length, 180 / text.length), 2.6);
    const half = text.length * size * 0.28;
    x = clamp(x, Math.min(half - 3, 50), Math.max(103 - half, 50));
    y = clamp(y, 1, 102);
    const free = (yy: number) => yy >= 0 && yy <= 103 && placed.every((p) => Math.abs(p.x - x) > p.half + half || Math.abs(p.y - yy) > (p.size + size) * 0.58);
    const move = [0, 6, -6, 12, -12, 18, -18, 24, -24].find((d) => free(y + d)) ?? 0;
    placed.push({ x, y: y + move, half, size });
    out.set(s.id, { text, x, y: y + move, size });
  }
  return out;
}

/** The part of the 100 x 100 area the sketch really uses, so a small sketch still fills its space. */
export function sketchBox(sketch: Sketch[], labels: Iterable<Label>): { x: number; y: number; w: number; h: number } {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x: number, y: number) => { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); };
  for (const s of sketch) {
    if (s.kind === 'rect') { add(s.x, s.y); add(s.x + s.w, s.y + s.h); }
    else if (s.kind === 'ellipse') { add(s.cx - s.rx, s.cy - s.ry); add(s.cx + s.rx, s.cy + s.ry); }
    else if (s.kind === 'path') { add(0, 0); add(100, 100); }
    else if (s.kind !== 'text') s.points.forEach(([x, y]) => add(x, y));
  }
  for (const l of Array.from(labels)) { const half = l.text.length * l.size * 0.3; add(l.x - half, l.y - l.size * 0.7); add(l.x + half, l.y + l.size * 0.7); }
  if (!Number.isFinite(left)) return { x: 0, y: 0, w: 100, h: 100 };
  // Never blow one small shape up to fill the board.
  const w = Math.max(right - left, 55);
  const h = Math.max(bottom - top, 45);
  return { x: (left + right - w) / 2 - 3, y: (top + bottom - h) / 2 - 3, w: w + 6, h: h + 6 };
}

/** One set of axes that fits every graph on the board. */
export function graphFrame(graphs: Graph[]) {
  return {
    from: Math.min(...graphs.map((g) => g.from)), to: Math.max(...graphs.map((g) => g.to)),
    low: Math.min(...graphs.map((g) => g.low)), high: Math.max(...graphs.map((g) => g.high)),
  };
}

/** The curve as an SVG path on a 100 x 100 area, broken where it shoots off or has no value. */
export function curvePath(g: Graph, f: ReturnType<typeof graphFrame>): string {
  let d = '';
  let pen = false;
  let last = 0;
  const tall = f.high - f.low;
  for (const [x, y] of samplePoints(g.node, g.across, g.from, g.to)) {
    const off = !Number.isFinite(y) || y > f.high + tall || y < f.low - tall;
    if (off || (pen && Math.abs(y - last) > tall * 1.5)) { pen = false; if (off) continue; }
    d += `${pen ? 'L' : 'M'}${(((x - f.from) / (f.to - f.from)) * 100).toFixed(2)} ${(100 - ((y - f.low) / tall) * 100).toFixed(2)}`;
    pen = true;
    last = y;
  }
  return d;
}

/** Round numbers for the axis, about five of them. */
export function ticks(from: number, to: number): number[] {
  const raw = (to - from) / 5;
  const size = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * size).find((s) => s >= raw * 0.8) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(from / step) * step; v <= to + step * 1e-6; v += step) out.push(Number(v.toFixed(6)) || 0);
  return out;
}

/** Splits "x^2 + H_2O" into normal, raised and lowered pieces, with neat symbols. */
export function mathPieces(text: string): { text: string; as: 'normal' | 'sup' | 'sub' }[] {
  const neat = text.replace(/\bsqrt\s*\(/g, '√(').replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/!=/g, '≠').replace(/->/g, '→')
    .replace(/(\S)\s\*\s(\S)/g, '$1 × $2').replace(/(\d)\*(?=[\w(])/g, '$1').replace(/(?<=^|\s)-(?=[\d\w(])/g, '−').replace(/ - /g, ' − ');
  const out: { text: string; as: 'normal' | 'sup' | 'sub' }[] = [];
  const re = /([\^_])(?:\(([^()]*)\)|\{([^{}]*)\}|([−-]?[A-Za-z0-9.]+))/g;
  let at = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(neat))) {
    if (m.index > at) out.push({ text: neat.slice(at, m.index), as: 'normal' });
    // "x_1y" lowers only the 1; "x^10" raises both digits.
    let piece = m[2] ?? m[3] ?? m[4];
    let end = m.index + m[0].length;
    if (m[4]) {
      const keep = /^[−-]?(?:\d+(?:\.\d+)?|[A-Za-z])/.exec(piece)?.[0] ?? piece;
      end -= piece.length - keep.length;
      piece = keep;
    }
    out.push({ text: piece, as: m[1] === '^' ? 'sup' : 'sub' });
    at = end;
    re.lastIndex = end;
  }
  if (at < neat.length) out.push({ text: neat.slice(at), as: 'normal' });
  return out;
}
