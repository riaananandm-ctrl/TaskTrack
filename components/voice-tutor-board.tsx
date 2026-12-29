'use client';

import { curvePath, graphFrame, mathPieces, placeLabels, ticks, type Board, type Colour, type Label, type Sketch } from '@/lib/voice-tutor/board';

/** The tutor's whiteboard: lines of working, real graphs, and sketches. */

const INK: Record<Colour, string> = {
  black: '#1F3354', red: '#dc2626', blue: '#3060E0', green: '#15803d', orange: '#c2410c', purple: '#7c3aed', grey: '#64748b',
};

// Lines draw themselves; words fade in. Both are off for people who ask for less motion.
const MOTION = `
.vt-draw{stroke-dasharray:1;stroke-dashoffset:1;animation:vt-draw .8s ease-out forwards}
.vt-in{animation:vt-in .4s ease-out both}
@keyframes vt-draw{to{stroke-dashoffset:0}}
@keyframes vt-in{from{opacity:0;transform:translateY(4px)}}
@media (prefers-reduced-motion:reduce){.vt-draw{animation:none;stroke-dashoffset:0}.vt-in{animation:none}}`;

export function TutorBoard({ board }: { board: Board }) {
  const pictures = board.sketch.length > 0 || board.graphs.length > 0;
  const labels = placeLabels(board.sketch);
  const empty = !pictures && board.writing.length === 0;
  return (
    <div className="flex min-h-[16rem] lg:min-h-[28rem] w-full flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 text-[#1F3354] md:flex-row" aria-label="Whiteboard" role="region">
      <style>{MOTION}</style>
      {empty && <p className="m-auto text-center text-sm text-slate-500">Your tutor writes and draws here. Try “show me on the board”.</p>}
      {board.writing.length > 0 && (
        <ol className="min-w-0 flex-1 space-y-2.5" aria-live="polite">
          {board.writing.map((w) => (
            <li key={w.id} className="vt-in break-words text-xl font-medium leading-relaxed"><MathText text={w.text} /></li>
          ))}
        </ol>
      )}
      {pictures && (
        <div className="min-w-0 flex-1 space-y-4">
          {board.graphs.length > 0 && <Graphs board={board} />}
          {board.sketch.length > 0 && (
            <svg viewBox="-4 -4 108 108" className="mx-auto max-h-[28rem] w-full" role="img" aria-label="Drawing by your tutor">
              <defs>
                {Object.entries(INK).map(([name, ink]) => (
                  <marker key={name} id={`vt-head-${name}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                    <path d="M0 0L10 5L0 10z" fill={ink} />
                  </marker>
                ))}
              </defs>
              {board.sketch.map((s) => <Mark key={s.id} s={s} />)}
              {/* Labels go last, so a shape drawn later never covers one. */}
              {board.sketch.map((s) => labels.has(s.id) && <Words key={`t${s.id}`} label={labels.get(s.id)!} colour={s.colour} />)}
            </svg>
          )}
        </div>
      )}
    </div>
  );
}

export function MathText({ text }: { text: string }) {
  return (
    <>
      {mathPieces(text).map((p, i) => (p.as === 'sup' ? <sup key={i}>{p.text}</sup> : p.as === 'sub' ? <sub key={i}>{p.text}</sub> : <span key={i}>{p.text}</span>))}
    </>
  );
}

/** White outline behind words, so a label stays readable on top of a line. */
const HALO = { paintOrder: 'stroke', stroke: '#fff', strokeWidth: 1.4, strokeLinejoin: 'round' } as const;

function Words({ label: { text, x, y, size }, colour }: { label: Label; colour: Colour }) {
  return (
    <text x={x} y={y} fontSize={size} fontWeight={600} fill={INK[colour]} textAnchor="middle" dominantBaseline="middle" className="vt-in" {...HALO}>
      {mathPieces(text).map((p, i) => (p.as === 'normal' ? p.text : (
        <tspan key={i} fontSize={size * 0.7} baselineShift={p.as === 'sup' ? 'super' : 'sub'}>{p.text}</tspan>
      )))}
    </text>
  );
}

function Mark({ s }: { s: Sketch }) {
  if (s.kind === 'text') return null;
  const ink = INK[s.colour];
  const pen = { stroke: ink, strokeWidth: 0.9, strokeLinecap: 'round', strokeLinejoin: 'round', pathLength: 1, className: 'vt-draw' } as const;
  const fill = 'fill' in s && s.fill ? `${ink}26` : 'none';
  if (s.kind === 'path') return <path d={s.d} fill={fill} {...pen} />;
  if (s.kind === 'rect') return <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={1} fill={fill} {...pen} />;
  if (s.kind === 'ellipse') return <ellipse cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} fill={fill} {...pen} />;
  return <polyline points={s.points.map((p) => p.join(',')).join(' ')} fill="none" {...pen} markerEnd={s.kind === 'arrow' ? `url(#vt-head-${s.colour})` : undefined} />;
}

function Graphs({ board }: { board: Board }) {
  const f = graphFrame(board.graphs);
  const X = (x: number) => ((x - f.from) / (f.to - f.from)) * 100;
  const Y = (y: number) => 100 - ((y - f.low) / (f.high - f.low)) * 100;
  // The axes sit at zero, or along the edge when zero is out of view.
  const ax = Math.min(Math.max(Y(0), 0), 100);
  const ay = Math.min(Math.max(X(0), 0), 100);
  return (
    <figure>
      <svg viewBox="-8 -5 116 113" className="mx-auto max-h-[26rem] w-full" role="img" aria-label={`Graph of ${board.graphs.map((g) => g.label).join(' and ')}`}>
        <clipPath id="vt-plot"><rect x="0" y="0" width="100" height="100" /></clipPath>
        <g fontSize={3.4} fill="#64748b">
          {ticks(f.from, f.to).map((t) => (
            <g key={`x${t}`}>
              <line x1={X(t)} x2={X(t)} y1={0} y2={100} stroke="#e2e8f0" strokeWidth={0.3} />
              {t !== 0 && <text x={X(t)} y={ax + 4.6} textAnchor="middle" {...HALO}>{t}</text>}
            </g>
          ))}
          {ticks(f.low, f.high).map((t) => (
            <g key={`y${t}`}>
              <line y1={Y(t)} y2={Y(t)} x1={0} x2={100} stroke="#e2e8f0" strokeWidth={0.3} />
              {t !== 0 && <text x={ay - 1.5} y={Y(t) + 1.2} textAnchor="end" {...HALO}>{t}</text>}
            </g>
          ))}
        </g>
        <line x1={0} x2={100} y1={ax} y2={ax} stroke={INK.black} strokeWidth={0.6} />
        <line y1={0} y2={100} x1={ay} x2={ay} stroke={INK.black} strokeWidth={0.6} />
        <g clipPath="url(#vt-plot)">
          {board.graphs.map((g) => <path key={g.id} d={curvePath(g, f)} fill="none" stroke={INK[g.colour]} strokeWidth={1} strokeLinecap="round" pathLength={1} className="vt-draw" />)}
        </g>
      </svg>
      <figcaption className="mt-1 flex flex-wrap justify-center gap-x-4 text-sm font-semibold">
        {board.graphs.map((g) => <span key={g.id} style={{ color: INK[g.colour] }}><MathText text={g.label} /></span>)}
      </figcaption>
    </figure>
  );
}
