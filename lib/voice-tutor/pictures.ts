/**
 * Exact, labelled pictures of things students ask about all the time. The tutor asks for
 * one by name ("picture: plant cell") because a language model is poor at working out
 * coordinates. Each is a list of ordinary sketch commands on the 100 x 100 area.
 * The names are also listed in the tutor's instructions (supabase/functions/voice-tutor/rules.ts).
 */
const round = (n: number) => Number(n.toFixed(2));

/** A circle cut into slices, and the same slices laid side by side to make almost a rectangle. */
function circleArea(): string[] {
  const [cx, cy, r, n] = [50, 23, 19, 8];
  const edge = (i: number) => { const a = (i / n) * Math.PI * 2; return `${round(cx + r * Math.cos(a))} ${round(cy + r * Math.sin(a))}`; };
  const wide = (2 * Math.PI * r) / n;
  const [left, top] = [50 - (wide * (n + 1)) / 4, 60];
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const ink = i % 2 ? 'orange' : 'blue';
    out.push(`path: M${cx} ${cy} L${edge(i)} A${r} ${r} 0 0 1 ${edge(i + 1)} Z | ${ink} | fill`);
  }
  out.push('arrow: 50,45 50,56', 'text: 78,51 | cut and rearrange');
  for (let i = 0; i < n; i++) {
    const x = left + (i * wide) / 2;
    const [flat, tip] = i % 2 ? [top, top + r] : [top + r, top];
    out.push(`path: M${round(x)} ${flat} L${round(x + wide)} ${flat} L${round(x + wide / 2)} ${tip} Z | ${i % 2 ? 'orange' : 'blue'} | fill`);
  }
  const right = round(left + (wide * (n + 1)) / 2 + 3);
  return [...out, 'line: 50,23 69,23 | red | r', `line: ${right},${top} ${right},${top + r} | red | r`,
    'text: 50,85 | half the edge = πr', 'text: 50,95 | area = πr × r = πr²'];
}

function wave(): string[] {
  const points = Array.from({ length: 61 }, (_, i) => { const x = 5 + i * 1.5; return `${round(x)},${round(45 - 25 * Math.sin(((x - 10) / 40) * Math.PI * 2))}`; });
  return ['line: 3,45 97,45 | grey', `line: ${points.join(' ')} | blue`,
    'arrow: 40,14 60,14 | red', 'arrow: 40,14 20,14 | red', 'text: 40,8 | wavelength | red',
    'arrow: 40,45 40,69 | green', 'text: 40,77 | amplitude | green', 'text: 72,17 | crest', 'text: 80,77 | trough'];
}

const BATTERY = ['line: 46,12 46,28', 'line: 54,16 54,24', 'text: 50,6 | battery', 'arrow: 38,14 22,14 | red', 'text: 26,8 | current | red'];
const bulb = (x: number, y: number) => [`circle: ${x},${y} 8 | orange | fill`, `line: ${x - 5.6},${y - 5.6} ${x + 5.6},${y + 5.6} | orange`, `line: ${x - 5.6},${y + 5.6} ${x + 5.6},${y - 5.6} | orange`];

export const PICTURES: Record<string, string[]> = {
  'circle area': circleArea(),
  'right triangle': [
    'line: 16,78 76,78 76,24 16,78 | blue', 'line: 70,78 70,72 76,72', 'path: M28 78 A12 12 0 0 0 24.9 70 | red', 'text: 34,72 | θ | red',
    'text: 46,85 | adjacent', 'text: 92,51 | opposite', 'text: 30,44 | hypotenuse', 'text: 50,97 | sin θ = O/H, cos θ = A/H, tan θ = O/A',
  ],
  'plant cell': [
    'rect: 8,12 84,70 | green', 'rect: 11,15 78,64', 'ellipse: 61,45 22,18 | blue | fill', 'circle: 24,34 9 | purple | fill',
    'ellipse: 24,65 6,3.5 | green | fill', 'ellipse: 79,22 6,3.5 | green | fill', 'ellipse: 78,71 6,3 | red | fill',
    'line: 20,8 20,12', 'line: 60,8 60,15', 'line: 24,69 24,88', 'line: 78,74 78,88',
    'text: 20,5 | cell wall | green', 'text: 60,5 | cell membrane', 'text: 61,45 | vacuole | blue', 'text: 24,48 | nucleus | purple', 'text: 50,72 | cytoplasm',
    'text: 24,92 | chloroplast | green', 'text: 78,92 | mitochondrion | red',
  ],
  'animal cell': [
    'ellipse: 50,45 44,36', 'circle: 44,40 13 | purple | fill', 'ellipse: 70,62 8,4 | red | fill', 'ellipse: 19,42 7,3.5 | red | fill',
    'circle: 70,29 0.8 | blue | fill', 'circle: 74,31 0.8 | blue | fill', 'circle: 72,34 0.8 | blue | fill', 'circle: 67,33 0.8 | blue | fill',
    'line: 20,6 22,17', 'line: 80,6 73,28', 'line: 72,90 70,66', 'line: 24,90 28,65',
    'text: 20,3 | cell membrane', 'text: 82,3 | ribosomes | blue', 'text: 44,40 | nucleus | purple', 'text: 78,94 | mitochondrion | red', 'text: 24,94 | cytoplasm',
  ],
  atom: [
    'circle: 50,44 34 | grey', 'circle: 50,44 20 | grey', 'circle: 50,44 8 | red | fill',
    ...['30,44', '70,44', '74,20', '26,20', '74,68', '26,68'].map((at) => `circle: ${at} 2.2 | blue | fill`),
    'line: 88,10 76,18', 'line: 50,84 50,53', 'text: 90,7 | electron | blue', 'text: 50,88 | nucleus: 6 protons, 6 neutrons | red', 'text: 50,97 | carbon: 2 electrons, then 4',
  ],
  forces: [
    'line: 5,72 95,72', 'rect: 36,48 28,24 | blue | fill', 'arrow: 50,48 50,16 | green', 'arrow: 50,60 50,92 | red', 'arrow: 64,60 92,60 | orange', 'arrow: 36,66 12,66 | purple',
    'text: 70,20 | normal force | green', 'text: 68,86 | weight = mg | red', 'text: 86,53 | applied force | orange', 'text: 18,59 | friction | purple',
  ],
  'series circuit': [
    'line: 46,20 15,20 15,75 32,75', 'line: 48,75 56,75', 'line: 72,75 85,75 85,20 54,20', ...BATTERY, ...bulb(40, 75), ...bulb(64, 75),
    'text: 40,88 | bulb 1', 'text: 64,88 | bulb 2', 'text: 50,98 | one loop: same current everywhere',
  ],
  'parallel circuit': [
    'line: 46,20 15,20 15,80 42,80', 'line: 58,80 85,80 85,20 54,20', 'line: 15,50 42,50', 'line: 58,50 85,50', ...BATTERY, ...bulb(50, 50), ...bulb(50, 80),
    'circle: 15,50 1 | black | fill', 'circle: 85,50 1 | black | fill', 'text: 50,63 | bulb 1', 'text: 50,92 | bulb 2', 'text: 50,100 | each branch gets the full voltage',
  ],
  wave: wave(),
  // 45 degrees in air becomes 32 degrees in water (refractive index 1.33).
  refraction: [
    'rect: 0,50 100,42 | blue | fill', 'line: 50,9 50,90 | grey', 'arrow: 15,15 50,50 | red', 'arrow: 50,50 75,90 | red',
    'path: M50 38 A12 12 0 0 0 41.5 41.5', 'path: M50 62 A12 12 0 0 0 56.4 60.2',
    'text: 50,4 | normal | grey', 'text: 16,36 | incident ray | red', 'text: 80,61 | refracted ray | red', 'text: 88,44 | air', 'text: 88,84 | water | blue',
    'text: 44,32 | i', 'text: 55,69 | r', 'text: 50,98 | slows down, bends towards normal',
  ],
  photosynthesis: [
    'path: M20 47 C30 22 70 22 82 47 C70 72 30 72 20 47 Z | green | fill', 'line: 20,47 82,47 | green', 'arrow: 20,10 36,28 | orange', 'arrow: 2,47 17,47 | grey',
    'arrow: 50,84 50,68 | blue', 'arrow: 68,28 84,11 | red', 'arrow: 80,56 90,68 | purple',
    'text: 16,6 | light energy | orange', 'text: 5,40 | CO_2 in | grey', 'text: 50,88 | water from the roots | blue', 'text: 88,6 | O_2 out | red', 'text: 88,73 | glucose | purple',
    'text: 50,42 | chloroplasts | green', 'text: 50,99 | 6CO_2 + 6H_2O → C_6H_12O_6 + 6O_2',
  ],
  'supply and demand': [
    'arrow: 15,85 15,8', 'arrow: 15,85 95,85', 'line: 22,18 82,78 | blue', 'line: 22,78 82,18 | red', 'line: 15,48 52,48 | grey', 'line: 52,48 52,85 | grey', 'circle: 52,48 1.4 | black | fill',
    'text: 5,12 | price', 'text: 86,92 | quantity', 'text: 95,75 | demand | blue', 'text: 95,16 | supply | red', 'text: 74,48 | equilibrium', 'text: 10,48 | P', 'text: 52,91 | Q',
  ],
};

/** Other words the tutor may use for the same picture. */
const ALSO: [RegExp, string][] = [
  [/refract|snell/, 'refraction'], [/circle|pi ?r|πr/, 'circle area'], [/triangle|trig|soh/, 'right triangle'], [/plant cell/, 'plant cell'], [/animal cell/, 'animal cell'], [/atom|electron shell/, 'atom'],
  [/free.?body|force/, 'forces'], [/parallel circuit/, 'parallel circuit'], [/circuit/, 'series circuit'], [/wave/, 'wave'], [/photosynth/, 'photosynthesis'], [/supply|demand/, 'supply and demand'],
];

export function findPicture(asked: string): { name: string; commands: string[] } | null {
  const want = asked.toLowerCase().trim();
  const name = Object.prototype.hasOwnProperty.call(PICTURES, want) ? want : ALSO.find(([re]) => re.test(want))?.[1];
  return name ? { name, commands: PICTURES[name] } : null;
}
