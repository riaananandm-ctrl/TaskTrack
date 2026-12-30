import type { Board, Diagram } from './board';

/**
 * Where everything goes on the whiteboard. The tutor only says what to put up; the app
 * finds the room, so writing, pictures and sticky notes never land on top of each other.
 */
export interface Box { x: number; y: number; w: number; h: number }
export interface Rows { rows: string[]; size: number }
export type PlacedLine = Box & Rows & { id: number };
export type PlacedNote = Box & Rows & { id: number };
export type Picture = Box & { kind: 'graph' | 'sketch' | 'diagram' };
export interface Layout { title: (Box & Rows) | null; lines: PlacedLine[]; pictures: Picture[]; notes: PlacedNote[] }

export const WIDE = { w: 1000, h: 620 };
/** Phones: taller, so words stay big enough to read. */
export const TALL = { w: 560, h: 800 };
export const NOTE = { w: 156, h: 128 };
const EDGE = 32;
/** Average letter width, as a share of the font size. */
const LETTER = 0.54;

/** Splits words into rows, never inside a power such as x^(2 + n). */
export function wrap(text: string, letters: number): string[] {
  const words = text.match(/(?:[\^_]\([^)]*\)|\S)+/g) ?? [];
  const rows: string[] = [];
  for (const word of words) {
    const last = rows[rows.length - 1];
    if (last !== undefined && last.length + word.length + 1 <= letters) rows[rows.length - 1] = `${last} ${word}`;
    else rows.push(word);
  }
  return rows;
}

/** The biggest size at which the words fit the box. */
export function fitText(text: string, w: number, h: number, biggest: number, smallest = 11): Rows {
  for (let size = biggest; size > smallest; size -= 1) {
    const letters = Math.floor(w / (size * LETTER));
    const rows = wrap(text, letters);
    if (rows.length * size * 1.25 <= h && rows.every((r) => r.length <= letters)) return { rows, size };
  }
  return { rows: wrap(text, Math.floor(w / (smallest * LETTER))), size: smallest };
}

const touches = (a: Box, b: Box, gap = 8) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

export function layoutBoard(board: Board, size: { w: number; h: number }): Layout {
  const tall = size.w < 700;
  const kinds: Picture['kind'][] = [];
  if (board.graphs.length) kinds.push('graph');
  if (board.diagram) kinds.push('diagram');
  if (board.sketch.length) kinds.push('sketch');
  const writing = board.writing.length > 0;
  const notes = board.notes.length > 0;
  const inner = size.w - EDGE * 2;

  const title = board.title ? { x: EDGE, y: 22, w: inner, h: 44, ...fitText(board.title.text, inner, 44, 34) } : null;
  const top = title ? 86 : EDGE;
  const bottom = size.h - EDGE;

  // Writing on the left and pictures on the right, or one above the other on a phone.
  let words: Box = { x: EDGE, y: top, w: inner, h: bottom - top };
  let picture: Box = { ...words };
  if (writing && kinds.length) {
    if (tall) {
      words = { ...words, h: (bottom - top) * 0.4 };
    } else {
      words = { ...words, w: 400 };
      picture = { x: 464, y: top, w: size.w - EDGE - 464, h: bottom - top };
    }
  }
  if (notes) {
    const strip = (tall ? Math.ceil(board.notes.length / 3) : 1) * (NOTE.h + 17);
    if (tall && !kinds.length) words.h -= strip;
    else if (kinds.length && (writing || tall)) picture.h -= strip;
    else if (kinds.length) picture.w -= NOTE.w + 20;
    else if (!tall) words.w -= NOTE.w + 20;
  }

  const lines = layoutLines(board.writing, words);
  if (writing && kinds.length && tall) {
    const end = Math.max(...lines.map((l) => l.y + l.h)) + 14;
    picture = { ...picture, y: end, h: picture.y + picture.h - end };
  }

  const across = picture.w > picture.h * 1.15;
  const pictures = kinds.map((kind, i): Picture => {
    const n = kinds.length;
    return across
      ? { kind, x: picture.x + (picture.w / n) * i, y: picture.y, w: picture.w / n - (n > 1 ? 10 : 0), h: picture.h }
      : { kind, x: picture.x, y: picture.y + (picture.h / n) * i, w: picture.w, h: picture.h / n - (n > 1 ? 10 : 0) };
  });

  const taken: Box[] = [...lines, ...pictures, ...(title ? [title] : [])];
  const placed: PlacedNote[] = [];
  for (const n of board.notes) {
    const spot = freeSpot(taken, size, top) ?? { x: size.w - EDGE - NOTE.w - placed.length * 14, y: bottom - NOTE.h - placed.length * 14 };
    const box = { ...spot, ...NOTE };
    taken.push(box);
    placed.push({ id: n.id, ...box, ...fitText(n.text, NOTE.w - 24, NOTE.h - 24, 19) });
  }
  return { title, lines, pictures, notes: placed };
}

/** Room for a sticky note, looking from the right-hand side. */
function freeSpot(taken: Box[], size: { w: number; h: number }, top: number): { x: number; y: number } | null {
  for (let x = size.w - EDGE + 8 - NOTE.w; x >= EDGE - 8; x -= 12) {
    for (let y = top; y <= size.h - 20 - NOTE.h; y += 12) {
      if (!taken.some((t) => touches({ x, y, ...NOTE }, t, 5))) return { x, y };
    }
  }
  return null;
}

function layoutLines(writing: Board['writing'], area: Box): PlacedLine[] {
  let shown = writing;
  while (shown.length) {
    for (const base of [30, 27, 24, 21, 19]) {
      const out: PlacedLine[] = [];
      let y = area.y;
      for (const w of shown) {
        const size = w.kind === 'why' ? base * 0.74 : base;
        const indent = w.kind === 'why' ? 26 : w.kind === 'answer' ? 16 : 0;
        const rows = wrap(w.kind === 'why' ? `↳ ${w.text}` : w.text, Math.floor((area.w - indent * 2) / (size * LETTER)));
        const pad = w.kind === 'answer' ? 12 : 0;
        const h = rows.length * size * 1.3 + pad * 2;
        out.push({ id: w.id, x: area.x + indent, y: y + pad, w: area.w - indent * 2, h: h - pad * 2, rows, size });
        y += h + base * (w.kind === 'step' ? 0.2 : 0.5);
      }
      if (y - base * 0.5 <= area.y + area.h) return out;
    }
    shown = shown.slice(1); // full: the oldest line makes room
  }
  return [];
}

export type DiagramBox = Box & Rows & { strong?: boolean };
export interface DiagramParts { boxes: DiagramBox[]; links: { from: [number, number]; to: [number, number]; arrow: boolean }[] }

export function layoutDiagram(d: Diagram, area: Box): DiagramParts {
  const cx = area.x + area.w / 2;
  const cy = area.y + area.h / 2;
  if (d.kind === 'table') {
    const cols = d.rows[0].length;
    const w = area.w / cols;
    const h = Math.min(area.h / d.rows.length, 84);
    const y0 = cy - (h * d.rows.length) / 2;
    const fits = d.rows.flat().map((c) => fitText(c, w - 16, h - 10, 21).size);
    const size = Math.max(Math.min(...fits), 11);
    return {
      links: [],
      boxes: d.rows.flatMap((r, i) => r.map((c, j) => ({ x: area.x + j * w, y: y0 + i * h, w, h, ...fitText(c, w - 16, h - 10, size), strong: i === 0 }))),
    };
  }
  const n = d.items.length;
  const at: [number, number][] = [];
  let bw = 0;
  let bh = 0;
  if (d.kind === 'flow') {
    const perRow = Math.max(Math.floor(area.w / 175), 1);
    const cols = n <= perRow ? n : n * 82 <= area.h ? 1 : perRow;
    const rows = Math.ceil(n / cols);
    const [cw, ch] = [area.w / cols, Math.min(area.h / rows, 150)];
    [bw, bh] = [Math.min(cw - 44, 230), Math.min(ch - 34, 84)];
    if (cols === 1) bw = Math.min(area.w * 0.8, 300);
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols);
      const col = row % 2 ? cols - 1 - (i % cols) : i % cols; // back and forth, so every arrow is short
      at.push([area.x + cw * (col + 0.5), cy + (row - (rows - 1) / 2) * ch]);
    }
  } else {
    const around = d.kind === 'mindmap' ? n - 1 : n;
    [bw, bh] = [Math.min(area.w / (around > 5 ? 3.6 : 3.1), 190), Math.min(area.h / (around > 5 ? 6 : 5), 80)];
    const [rx, ry] = [(area.w - bw) / 2, (area.h - bh) / 2];
    if (d.kind === 'mindmap') at.push([cx, cy]);
    for (let i = 0; i < around; i++) {
      const a = -Math.PI / 2 + (i / around) * Math.PI * 2;
      at.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
  }
  const boxes = at.map(([x, y], i): DiagramBox => ({
    x: x - bw / 2, y: y - bh / 2, w: bw, h: bh, ...fitText(d.items[i], bw - 14, bh - 8, 21), strong: d.kind === 'mindmap' && i === 0,
  }));
  const pairs: [number, number][] = d.kind === 'mindmap'
    ? boxes.slice(1).map((_, i) => [0, i + 1])
    : boxes.slice(d.kind === 'flow' ? 1 : 0).map((_, i) => [i, (i + 1) % n]);
  return { boxes, links: pairs.map(([a, b]) => ({ ...join(boxes[a], boxes[b]), arrow: d.kind !== 'mindmap' })) };
}

/** A line between two boxes that stops just short of each. */
function join(a: Box, b: Box): { from: [number, number]; to: [number, number] } {
  const [ax, ay, bx, by] = [a.x + a.w / 2, a.y + a.h / 2, b.x + b.w / 2, b.y + b.h / 2];
  const [dx, dy] = [bx - ax, by - ay];
  const edge = (box: Box) => Math.min(dx ? (box.w / 2 + 6) / Math.abs(dx) : Infinity, dy ? (box.h / 2 + 6) / Math.abs(dy) : Infinity);
  const [s, e] = [Math.min(edge(a), 0.5), Math.min(edge(b), 0.5)];
  return { from: [ax + dx * s, ay + dy * s], to: [bx - dx * e, by - dy * e] };
}
