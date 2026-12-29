// Text -> Kokoro phonemes, for the Mac (Apple's web engine can't run the
// eSpeak phonemizer that kokoro-js normally uses).
//
// Words are looked up in Misaki's American English dictionary (Kokoro's own
// pronunciations, ~180k words; Apache-2.0, github.com/hexgrad/misaki), with
// Misaki-style handling of -s, -ed, -ing and 's, compound and camelCase
// words, numbers, letters/acronyms, and simple spelling rules for anything
// still unknown (names).

let LEX = {};
export function setLexicon(lexicon) { LEX = lexicon || {}; }

const VOWELS = new Set('AIOWYaiuæɑɒɔəɛɜɪʊʌᵻᵊ'.split(''));
const PUNCT = new Set(';:,.!?—…"“”()'.split(''));

// ---------- numbers ----------
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function under1000(n) {
  const out = [];
  if (n >= 100) { out.push(ONES[Math.floor(n / 100)], 'hundred'); n %= 100; }
  if (n >= 20) { out.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '')); }
  else if (n > 0 || !out.length) out.push(ONES[n]);
  return out.join(' ');
}
export function numberWords(n) {
  if (!Number.isFinite(n)) return String(n);
  if (n < 0) return `minus ${numberWords(-n)}`;
  if (n === 0) return 'zero';
  const parts = [];
  for (const [size, name] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']]) {
    if (n >= size) { parts.push(`${under1000(Math.floor(n / size))} ${name}`); n %= size; }
  }
  if (n > 0) parts.push(under1000(n));
  return parts.join(' ');
}
function yearWords(y) {
  if (y % 100 === 0) return `${under1000(Math.floor(y / 100))} hundred`;
  if (y >= 2000 && y < 2010) return numberWords(y);
  const lo = y % 100;
  return `${under1000(Math.floor(y / 100))} ${lo < 10 ? `oh ${ONES[lo]}` : under1000(lo)}`;
}
const ORD = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
function ordinalWords(n) {
  const w = numberWords(n).split(/([ -])/);
  const last = w.pop();
  const ord = ORD[last] || (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`);
  return [...w, ord].join('');
}

const MONTHS = { Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', Jun: 'June', Jul: 'July', Aug: 'August', Sep: 'September', Oct: 'October', Nov: 'November', Dec: 'December' };
const SUPER = '⁰¹²³⁴⁵⁶⁷⁸⁹', SUB = '₀₁₂₃₄₅₆₇₈₉';
/** Maths, science and units as they're said: 2⁴, log₂, CO₂, √x, m/s². */
export function sayMaths(text) {
  const digits = (s, set) => s.split('').map((c) => (c === '⁻' ? '-' : set.indexOf(c))).join('');
  const power = (p) => (p === '2' ? ' squared' : p === '3' ? ' cubed' : ` to the power of ${p.replace('-', 'minus ')}`);
  return text
    .replace(/(\d)\s?m\/s(?:²|\^2)/g, '$1 metres per second squared').replace(/(\d)\s?km\/h\b/g, '$1 kilometres per hour').replace(/(\d)\s?m\/s\b/g, '$1 metres per second')
    .replace(/(\d)\s?kg\b/g, '$1 kilograms').replace(/(\d)\s?km\b/g, '$1 kilometres').replace(/(\d)\s?cm\b/g, '$1 centimetres').replace(/(\d)\s?mm\b/g, '$1 millimetres')
    .replace(/\bF\s?=\s?ma\b/g, 'F = m a')
    .replace(/\blog([₀-₉]+)/g, (_, b) => `log base ${digits(b, SUB)} of `)
    .replace(/\b((?:[A-Z][a-z]?[₀-₉]*)+)(?=[^a-z]|$)/g, (m) => (/[₀-₉]/.test(m) ? m.replace(/[A-Z][a-z]?/g, (e) => `${e.split('').join(' ').toUpperCase()} `) : m))
    .replace(/[₀-₉]+/g, (s) => ` ${digits(s, SUB)} `)
    .replace(/⁻?[⁰¹²³⁴-⁹]+/g, (s) => `${power(digits(s, SUPER))} `).replace(/\^\(?(-?\w+)\)?/g, (_, p) => `${power(p)} `)
    .replace(/√\s?/g, ' the square root of ').replace(/π/g, ' pi ').replace(/θ/g, ' theta ').replace(/Δ/g, ' delta ')
    .replace(/\s?≤\s?/g, ' is at most ').replace(/\s?≥\s?/g, ' is at least ').replace(/\s?≠\s?/g, ' is not equal to ').replace(/\s?≈\s?/g, ' is about ')
    .replace(/\s?(?:→|⇒)\s?/g, ', then ').replace(/±/g, ' plus or minus ')
    .replace(/(\d|\b[a-z]|squared|cubed) +- (?=\d|[a-z]\b)/g, '$1 minus ').replace(/([\w)]) \/ (?=[\w(])/g, '$1 over ')
    .replace(/(\d) +(?=[,.;:!?)])/g, '$1').replace(/ +/g, ' ');
}
/** Spoken-form text: numbers, money, %, times, symbols. */
export function normalize(text) {
  return sayMaths(String(text))
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/https?:\/\/(?:www\.)?/gi, '')
    .replace(/\b((?:[a-z0-9-]+\.)+(?:com|in|org|net|app|io|co|dev|edu|gov|ai|uk|gg|tv|me))\b(?:\/[^\s,;!?)]*[^\s,;!?).])?\/?/gi, (_, host) => host.replace(/\./g, ' dot '))
    .replace(/\b(?:Rs\.?|INR)\s?(?=\d)/gi, '₹')
    .replace(/\bvs\b\.?/gi, 'versus').replace(/\be\.g\.,?/gi, 'for example').replace(/\bi\.e\.,?/gi, 'that is')
    .replace(/\betc\b\.?(?=\s+[A-Z]|$)/g, 'et cetera.').replace(/\betc\b\.?/gi, 'et cetera').replace(/\bapprox\b\.?/gi, 'approximately')
    .replace(/\b(\d{1,2}(?:st|nd|rd|th)?(?: of)?) (Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b\.?/g, (_, d, m) => `${d} ${MONTHS[m.slice(0, 3)]}`)
    .replace(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b\.? (?=\d)/g, (_, m) => `${MONTHS[m.slice(0, 3)]} `)
    .replace(/~\s?(?=[\d₹$£])/g, 'about ').replace(/#(?=\d)/g, 'number ').replace(/°\s?C\b/g, ' degrees celsius').replace(/°/g, ' degrees')
    .replace(/(\d),(?=(?:\d\d,)*\d{3}\b)/g, '$1')
    .replace(/\$(\d+)(?:\.(\d\d))?/g, (_, d, c) => `${numberWords(+d)} dollar${+d === 1 ? '' : 's'}${c && +c ? ` and ${numberWords(+c)} cent${+c === 1 ? '' : 's'}` : ''}`)
    .replace(/£(\d+)/g, (_, d) => `${numberWords(+d)} pound${+d === 1 ? '' : 's'}`)
    .replace(/₹\s?(\d+)(?:\.(\d\d))?/g, (_, d, c) => `${numberWords(+d)} rupee${+d === 1 ? '' : 's'}${c && +c ? ` and ${numberWords(+c)} paise` : ''}`)
    .replace(/(\d+(?:\.\d+)?)\s?%/g, '$1 percent')
    .replace(/\b(\d{1,2}):(\d\d)\b/g, (_, h, m) => `${numberWords(+h)} ${+m === 0 ? "o'clock" : +m < 10 ? `oh ${ONES[+m]}` : numberWords(+m)}`)
    .replace(/\b(\d+)(st|nd|rd|th)\b/gi, (_, n) => ordinalWords(+n))
    .replace(/(\d)([A-Za-z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(^|[\s(])-(\d)/g, '$1minus $2')
    .replace(/(\d)\s?[-–]\s?(\d)/g, '$1 to $2')
    .replace(/\s?=\s?/g, ' equals ').replace(/\s?\+\s?/g, ' plus ').replace(/\s?[×]\s?/g, ' times ').replace(/\s?÷\s?/g, ' divided by ')
    .replace(/\s?[−]\s?/g, ' minus ').replace(/&/g, ' and ').replace(/@/g, ' at ')
    .replace(/\d+\.\d+/g, (m) => { const [a, b] = m.split('.'); return `${numberWords(+a)} point ${b.split('').map((d) => ONES[+d]).join(' ')}`; })
    .replace(/\b\d{4}s?\b/g, (m) => { const y = parseInt(m, 10); const s = m.endsWith('s') ? 's' : ''; return y >= 1100 && y <= 2099 && (y < 2000 || y >= 2010 || y % 1000 >= 10) ? yearWords(y) + s : numberWords(y) + s; })
    .replace(/\d+/g, (m) => numberWords(parseInt(m, 10)))
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------- words ----------
const LETTERS = {
  a: 'ˈA', b: 'bˈi', c: 'sˈi', d: 'dˈi', e: 'ˈi', f: 'ˈɛf', g: 'ʤˈi', h: 'ˈAʧ', i: 'ˈI', j: 'ʤˈA', k: 'kˈA', l: 'ˈɛl', m: 'ˈɛm',
  n: 'ˈɛn', o: 'ˈO', p: 'pˈi', q: 'kjˈu', r: 'ˈɑɹ', s: 'ˈɛs', t: 'tˈi', u: 'jˈu', v: 'vˈi', w: 'dˈʌbᵊljˌu', x: 'ˈɛks', y: 'wˈI', z: 'zˈi',
};
function find(word) {
  const lower = word.toLowerCase();
  return LEX[word] ?? LEX[lower] ?? LEX[lower[0]?.toUpperCase() + lower.slice(1)] ?? null;
}
function lastPhoneme(ps) { return ps.replace(/[ˈˌː]/g, '').slice(-1); }
function sSuffix(stem) {
  const last = lastPhoneme(stem);
  if ('szʃʒʧʤ'.includes(last)) return `${stem}ᵻz`;
  if ('ptkfθ'.includes(last)) return `${stem}s`;
  return `${stem}z`;
}
function edSuffix(stem) {
  const last = lastPhoneme(stem);
  if ('td'.includes(last)) return `${stem}ᵻd`;
  if ('pkfθʃʧs'.includes(last)) return `${stem}t`;
  return `${stem}d`;
}
function stemmed(word) {
  const w = word.toLowerCase();
  if (/'s$/.test(w)) { const s = known(w.slice(0, -2)); if (s) return sSuffix(s); }
  if (/s'$/.test(w)) { const s = known(w.slice(0, -1)); if (s) return s; }
  if (w.length > 3 && w.endsWith('s')) {
    if (w.endsWith('ies')) { const s = find(`${w.slice(0, -3)}y`); if (s) return sSuffix(s); }
    if (w.endsWith('es')) { const s = find(w.slice(0, -2)); if (s) return sSuffix(s); }
    const s = find(w.slice(0, -1)); if (s) return sSuffix(s);
  }
  if (w.length > 4 && w.endsWith('ed')) {
    for (const stem of [w.slice(0, -1), w.slice(0, -2), w.slice(0, -3), `${w.slice(0, -3)}y`]) {
      if (stem === w.slice(0, -3) && stem.at(-1) !== stem.at(-2)) continue;
      const s = find(stem.endsWith('i') ? `${stem.slice(0, -1)}y` : stem); if (s) return edSuffix(s);
    }
  }
  if (w.length > 5 && w.endsWith('ing')) {
    const base = w.slice(0, -3);
    for (const stem of [base, `${base}e`, base.at(-1) === base.at(-2) ? base.slice(0, -1) : null]) {
      const s = stem && find(stem); if (s) return `${s}ɪŋ`;
    }
  }
  if (w.length > 4 && w.endsWith('ly')) { const s = find(w.slice(0, -2)); if (s) return `${s}li`; }
  return null;
}
/** A word from the dictionary (with endings), or null. */
function known(word) {
  if (!word) return null;
  return find(word) ?? stemmed(word);
}
/** Splits an unknown word into known words (fewest parts), e.g. "microsoft" -> micro + soft. */
function compound(word) {
  const w = word.toLowerCase();
  if (w.length < 5 || w.length > 30) return null;
  const best = new Array(w.length + 1).fill(null);
  best[0] = [];
  for (let i = 0; i < w.length; i++) {
    if (!best[i]) continue;
    for (let j = i + 3; j <= w.length; j++) {
      const ps = LEX[w.slice(i, j)];
      if (!ps || typeof ps !== 'string') continue;
      const next = [...best[i], ps];
      if (!best[j] || next.length < best[j].length) best[j] = next;
    }
  }
  const parts = best[w.length];
  return parts && parts.length <= 3 ? parts.map((p, k) => (k ? p.replace(/ˈ/g, 'ˌ') : p)).join('') : null;
}

// Simple English spelling rules, for names and anything else unknown.
const RULES = [
  ['tch', 'ʧ'], ['sch', 'sk'], ['igh', 'I'], ['eau', 'O'], ['ough', 'O'], ['tion', 'ʃən'], ['sion', 'ʒən'],
  ['ch', 'ʧ'], ['sh', 'ʃ'], ['th', 'θ'], ['ph', 'f'], ['wh', 'w'], ['ck', 'k'], ['ng', 'ŋ'], ['qu', 'kw'], ['gh', 'ɡ'],
  ['ee', 'i'], ['ea', 'i'], ['oo', 'u'], ['ou', 'W'], ['ow', 'O'], ['ai', 'A'], ['ay', 'A'], ['ey', 'A'], ['oa', 'O'],
  ['iaa', 'iɑ'], ['oi', 'Y'], ['oy', 'Y'], ['au', 'ɔ'], ['aw', 'ɔ'], ['aa', 'ɑ'], ['ie', 'i'], ['ia', 'iə'], ['io', 'iO'], ['ue', 'u'],
  ['ew', 'u'], ['ei', 'A'], ['kn', 'n'], ['wr', 'ɹ'], ['mb', 'm'], ['dg', 'ʤ'], ['ar', 'ɑɹ'], ['er', 'əɹ'], ['ir', 'ɜɹ'],
  ['or', 'ɔɹ'], ['ur', 'ɜɹ'],
  ['a', 'æ'], ['e', 'ɛ'], ['i', 'ɪ'], ['o', 'ɑ'], ['u', 'ʌ'], ['y', 'i'], ['b', 'b'], ['d', 'd'], ['f', 'f'], ['h', 'h'],
  ['j', 'ʤ'], ['k', 'k'], ['l', 'l'], ['m', 'm'], ['n', 'n'], ['p', 'p'], ['r', 'ɹ'], ['s', 's'], ['t', 't'], ['v', 'v'],
  ['w', 'w'], ['x', 'ks'], ['z', 'z'],
];
const LONG = { a: 'A', e: 'i', i: 'I', o: 'O', u: 'u' };
function spell(word) {
  let w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return '';
  let out = '';
  let i = 0;
  // Final silent e makes the vowel before it long ("bake", "mike").
  const magic = /[aeiou][^aeiouwy]e$/.test(w) && w.length > 3 ? w.length - 3 : -1;
  if (magic >= 0) w = w.slice(0, -1);
  while (i < w.length) {
    const ch = w[i];
    if (i === magic) { out += LONG[ch]; i++; continue; }
    if (ch === 'c') { out += /[eiy]/.test(w[i + 1] || '') ? 's' : 'k'; i++; continue; }
    if (ch === 'g') { out += /[eiy]/.test(w[i + 1] || '') && i + 1 < w.length - 1 ? 'ʤ' : 'ɡ'; i++; continue; }
    if (ch === 'y' && i === 0) { out += 'j'; i++; continue; }
    const rule = RULES.find(([g]) => w.startsWith(g, i));
    if (rule) { out += rule[1]; i += rule[0].length; } else i++;
  }
  // A final "a" is soft ("Mura", "Priya").
  if (w.endsWith('a') && out.endsWith('æ')) out = `${out.slice(0, -1)}ə`;
  // Stress the first vowel.
  const v = [...out].findIndex((c) => VOWELS.has(c));
  return v >= 0 ? `${out.slice(0, v)}ˈ${out.slice(v)}` : out;
}

function wordPhonemes(word) {
  if (/^a$/i.test(word)) return 'ɐ';
  const hit = known(word);
  if (hit) return hit;
  // Acronyms (2-5 capitals) are spelled out.
  if (/^[A-Z]{2,5}s?$/.test(word)) {
    const s = word.endsWith('s') && word.length > 2 ? word.slice(0, -1) : word;
    const letters = [...s.toLowerCase()].map((c, k) => (k < s.length - 1 ? LETTERS[c].replace('ˈ', 'ˌ') : LETTERS[c])).join('');
    return s === word ? letters : `${letters}z`;
  }
  if (word.length === 1) return LETTERS[word.toLowerCase()] || '';
  // camelCase ("ManageBac") and compounds ("microsoft").
  const camel = word.split(/(?<=[a-z])(?=[A-Z])/);
  if (camel.length > 1) return camel.map(wordPhonemes).map((p, k) => (k ? p.replace(/ˈ/g, 'ˌ') : p)).join('');
  return compound(word) ?? spell(word);
}

/** Kokoro phonemes for `text` (American English). */
export function phonemize(text) {
  const tokens = normalize(text).match(/[A-Za-z]+(?:'[A-Za-z]+)*'?|[;:,.!?—…"“”()]|-/g) || [];
  let out = '';
  let quoted = false;
  for (const t of tokens) {
    if (t === '-') { out += ' '; continue; }
    if (PUNCT.has(t)) {
      // An opening mark belongs to the next word, a closing one to the last.
      const opens = t === '(' || t === '“' || (t === '"' && !quoted);
      if (t === '"') quoted = !quoted;
      out = opens ? out + t : out.replace(/ $/, '') + t + ' ';
      continue;
    }
    const ps = wordPhonemes(t);
    if (ps) out += `${ps} `;
  }
  return out.replace(/\s+/g, ' ').trim();
}
