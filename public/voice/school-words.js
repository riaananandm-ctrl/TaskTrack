// School words the main dictionary (kokoro-lexicon.json) lacks or that spelling rules
// get wrong, in Kokoro's own sound alphabet, and school notation as it is said aloud.
// Capitals are vowels: A = "ay", I = "eye", O = "oh", W = "ow", Y = "oy".

export const SCHOOL_WORDS = {
  // People
  Boltzmann: 'bˈOltsmən', Schrodinger: 'ʃɹˈOdɪŋəɹ', Heisenberg: 'hˈIzənbˌɜɹɡ', Euler: 'ˈYləɹ',
  Laffer: 'lˈæfəɹ', Foucault: 'fukˈO', Bourdieu: 'bʊɹdjˈu', Weinberg: 'wˈInbˌɜɹɡ', Milgram: 'mˈɪlɡɹəm',
  Zimbardo: 'zɪmbˈɑɹdO', Piaget: 'pjˌɑʒˈA', Vygotsky: 'vɪɡˈɑtski', Bandura: 'bændˈʊɹə', Bohr: 'bˈɔɹ',
  Broglie: 'bɹˈYli', Haber: 'hˈɑbəɹ', Chatelier: 'ʃˌætəljˈA', Markovnikov: 'mɑɹkˈɔvnɪkˌɔf', Riaan: 'ɹiˈɑn',
  // Science and maths
  enthalpy: 'ˈɛnθəlpi', kilojoule: 'kˈɪləʤˌul', kilojoules: 'kˈɪləʤˌulz', heteroscedasticity: 'hˌɛtəɹOskədæstˈɪsəTi',
  mRNA: 'ˈɛm ˌɑɹˌɛnˈA', tRNA: 'tˈi ˌɑɹˌɛnˈA', rRNA: 'ˈɑɹ ˌɑɹˌɛnˈA', NADPH: 'ˌɛnˌAdˌi pˌiˈAʧ', NADH: 'ˌɛnˌAdˌiˈAʧ',
  // Names said as words
  TOK: 'tˈɑk', CAS: 'kˈæs',
  // The letter A by name ("section A", "N A C L"), not the word "a"
  ay: 'ˈA',
};

const ELEMENTS = new Set(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Ag Cd Sn I Xe Cs Ba Pt Au Hg Pb U').split(' '));
// Common formulas written without numbers; a formula with numbers is caught by shape.
const PLAIN_FORMULAS = new Set(['NaCl', 'NaOH', 'HCl', 'KCl', 'KOH', 'HBr', 'NaBr', 'KBr', 'KI', 'NaI', 'MgO', 'CaO', 'CuO', 'ZnO', 'FeO', 'AgCl', 'AgBr', 'LiCl', 'LiOH', 'CO', 'NO', 'HF', 'HI', 'FeS', 'ZnS', 'CuS', 'NaF']);
const UNITS = {
  kJ: 'kilojoules', J: 'joules', mol: 'moles', kPa: 'kilopascals', Pa: 'pascals', kW: 'kilowatts', MW: 'megawatts', Hz: 'hertz', kHz: 'kilohertz',
  MHz: 'megahertz', mL: 'millilitres', ml: 'millilitres', nm: 'nanometres', 'µm': 'micrometres', 'μm': 'micrometres', mg: 'milligrams', g: 'grams',
  N: 'newtons', V: 'volts', mV: 'millivolts', W: 'watts', K: 'kelvin', A: 'amps', mA: 'milliamps', 'Ω': 'ohms', 'kΩ': 'kilo-ohms', eV: 'electron volts', T: 'teslas', C: 'coulombs', s: 'seconds', ms: 'milliseconds',
  kg: 'kilograms', m: 'metres', cm: 'centimetres', mm: 'millimetres', km: 'kilometres', dm: 'decimetres',
};
const PER = { mol: 'mole', s: 'second', kg: 'kilogram', m: 'metre', g: 'gram', K: 'kelvin', C: 'coulomb', V: 'volt', h: 'hour', L: 'litre', min: 'minute', 'dm³': 'decimetre cubed', 'cm³': 'centimetre cubed', 'm³': 'metre cubed', 'm²': 'metre squared', 'cm²': 'centimetre squared' };
const CUBED = { '²': ' squared', '³': ' cubed' };
const FRACTIONS = { '1/2': 'one half', '1/3': 'one third', '2/3': 'two thirds', '1/4': 'one quarter', '3/4': 'three quarters', '½': 'one half', '¼': 'one quarter', '¾': 'three quarters', '⅓': 'one third', '⅔': 'two thirds' };
const GREEK = { 'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'ε': 'epsilon', 'λ': 'lambda', 'μ': 'mu', 'ρ': 'rho', 'σ': 'sigma', 'Σ': 'sigma', 'φ': 'phi', 'ω': 'omega', 'Ω': 'omega', 'τ': 'tau', '∞': 'infinity', '∫': 'the integral of ', '∝': ' is proportional to ', '∴': 'therefore ', '⇌': ' reversibly goes to ', '⋅': ' times ', '·': ' times ', '∈': ' is in ', '<': ' is less than ', '>': ' is greater than ' };
const DIGITS = { 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', 1: '₁', 0: '₀' };
const COUNT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

function spellFormula(formula) {
  const parts = formula.match(/[A-Z][a-z]?|\d+|[()]/g) || [];
  return parts.filter((p) => !/[()]/.test(p))
    .map((p) => (/^\d+$/.test(p) ? (p.length === 1 ? COUNT[+p] : p) : p.toUpperCase().split('').map((c) => (c === 'A' ? 'ay' : c)).join(' '))).join(' ');
}
const isFormula = (w) => {
  const parts = w.match(/[A-Z][a-z]?|\d+/g) || [];
  return parts.join('') === w && parts.every((p) => /^\d+$/.test(p) || ELEMENTS.has(p));
};

/** School notation -> words, before the general rules in kokoro-g2p.js run. */
export function sayForSchool(text) {
  const per = Object.keys(PER).sort((a, b) => b.length - a.length).join('|');
  const units = Object.keys(UNITS).sort((a, b) => b.length - a.length).join('|');
  return String(text)
    // é -> e, ö -> o, so names keep all their letters.
    .replace(/[\u00C0-\u017F]/g, (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    // Written maths, in case the tutor uses symbols: x^2, 10^-3, (x - 2)(x - 3), 2(x + 1), -5.
    .replace(/\u2011/g, '-').replace(/\^\(?2\)?(?!\d)/g, '²').replace(/\^\(?3\)?(?!\d)/g, '³')
    .replace(/\^\(?([-−–]?)([\da-z]+)\)?/gi, (_, minus, p) => ` to the power of ${minus ? 'minus ' : ''}${p}`)
    .replace(/(?<=[\d²³)])\s?\((?=[^()]*[a-z][^()]*[-−–+]|[^()]*[-−–+][^()]*[a-z])/g, ' times (')
    .replace(/√\s?/g, 'the square root of ').replace(/\s?×\s?/g, ' times ').replace(/\s?÷\s?/g, ' divided by ')
    .replace(/\s?≤\s?/g, ' is less than or equal to ').replace(/\s?≥\s?/g, ' is greater than or equal to ').replace(/\s?≠\s?/g, ' is not equal to ')
    .replace(/\bWorld War I(I?)\b/g, (_, two) => `World War ${two ? 'two' : 'one'}`)
    .replace(/\bF\s?=\s?ma\b/g, 'F = m ay')
    .replace(/(\d)a\b/g, '$1 ay').replace(/\ba(?=[²³]|\s?=)/g, 'ay').replace(/(?<=[a-z\d,] )A(?=[\s,.;:!?)]|$)/g, 'ay')
    .replace(/[*_`#]+(?=\S)|(?<=\S)[*_`]+/g, '')
    .replace(/[₀-₉]/g, (c) => Object.keys(DIGITS).find((d) => DIGITS[d] === c) ?? c)
    .replace(/\b(d\^?[²2]?)([a-z])\/d([a-z])[²]?(?![a-z])/g, (_, d, y, x) => (/[²2]/.test(d) ? `d two ${y} by d ${x} squared` : `d ${y} by d ${x}`))
    .replace(/\bd\/d([a-z])\b/g, 'd by d $1')
    .replace(/(?<![\d/.])(?:1\/[234]|[23]\/[34])(?![\d/])|[½¼¾⅓⅔]/g, (f) => FRACTIONS[f] ?? f)
    .replace(/(?<![\d/])(\d+)\/(\d+)(?![\d/])/g, '$1 over $2')
    .replace(new RegExp(`(\\d)\\s?(${units})([²³]?)\\s?(?:/|\\bper\\b)\\s?(${per})(?![\\w³²])`, 'g'), (_, n, u, p, q) => `${n} ${UNITS[u]}${CUBED[p] ?? ''} per ${PER[q]}`)
    .replace(new RegExp(`(\\d)(\\s?)(${units})([²³]?)(?![\\w²³/(])`, 'g'), (m, n, gap, u, p) => (!gap && /^[A-Z]$/.test(u) && !'NVWJ'.includes(u) ? m : `${n} ${UNITS[u]}${CUBED[p] ?? ''}`))
    .replace(/\b1 (kilojoule|joule|mole|newton|volt|watt|amp|gram|second|metre|centimetre|kilogram)s\b/g, '1 $1')
    .replace(/\b[A-Z][A-Za-z0-9]*(?:\([A-Z][A-Za-z0-9]*\)\d+)?/g, (w) => {
      const plain = w.replace(/[()]/g, '');
      if (PLAIN_FORMULAS.has(w) && w !== 'NO' && w !== 'KI') return spellFormula(w);
      return /\d/.test(plain) && /[A-Z].*\d/.test(plain) && isFormula(plain) ? spellFormula(w) : w;
    })
    .replace(/\bsin(?=\s?[(θx\d])/g, 'sine ').replace(/\bcos(?=\s?[(θx\d])/g, 'cosine ').replace(/\btan(?=\s?[(θx\d])/g, 'tangent ').replace(/\bln(?=\s?[(x\d])/g, 'natural log of ')
    .replace(/\b([fgh])\(([a-z])\)/g, '$1 of $2')
    .replace(/(\d|[a-z²³)]) [-−–] (?=[\d(]|[a-z]\b)/g, '$1 minus ')
    .replace(/(^|[\s(=,])[-−–](?=\d|[a-z]\b)/g, '$1minus ')
    .replace(/\bpH\b/g, 'P H').replace(/\bLe Chatelier/g, 'luh Chatelier').replace(/\bde Broglie/gi, 'duh Broglie')
    .replace(/[αβγδελμρσΣφωΩτ∞∫∝∴⇌⋅·∈<>]/g, (c) => ` ${GREEK[c]} `)
    .replace(/ {2,}/g, ' ').trim();
}
