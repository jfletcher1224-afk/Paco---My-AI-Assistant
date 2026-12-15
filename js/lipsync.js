// Turns letters into mouth shapes ("visemes"), the way animators do lip sync.
// Each shape is { open, wide, round }, each 0 to 1:
//   open  - how far the jaw drops
//   wide  - lips stretched sideways (as in "ee")
//   round - lips pushed into an O (as in "oo")

export const REST = { open: 0, wide: 0.2, round: 0 };

const SHAPES = {
  ah: { open: 0.95, wide: 0.45, round: 0 },     // a, h: "father"
  eh: { open: 0.6, wide: 0.75, round: 0 },      // e: "bed"
  ee: { open: 0.35, wide: 1, round: 0 },        // i, y: "see"
  oh: { open: 0.7, wide: 0.05, round: 0.8 },    // o: "go"
  oo: { open: 0.3, wide: 0, round: 1 },         // u, w, q: "too"
  mbp: { open: 0, wide: 0.25, round: 0 },       // lips pressed together
  fv: { open: 0.12, wide: 0.5, round: 0 },      // lower lip under the teeth
  th: { open: 0.25, wide: 0.55, round: 0 },     // tongue between the teeth
  ch: { open: 0.3, wide: 0.2, round: 0.55 },    // "ch", "sh", "j"
  r: { open: 0.3, wide: 0.15, round: 0.45 },
  l: { open: 0.4, wide: 0.55, round: 0 },
  cons: { open: 0.28, wide: 0.6, round: 0 },    // t, d, n, s, z, k, g, c, x
};

const LETTER = {
  a: 'ah', h: 'ah', e: 'eh', i: 'ee', y: 'ee', o: 'oh', u: 'oo', w: 'oo', q: 'oo',
  m: 'mbp', b: 'mbp', p: 'mbp', f: 'fv', v: 'fv', r: 'r', l: 'l', j: 'ch',
  t: 'cons', d: 'cons', n: 'cons', s: 'cons', z: 'cons', k: 'cons', g: 'cons', c: 'cons', x: 'cons',
  á: 'ah', é: 'eh', í: 'ee', ó: 'oh', ú: 'oo', ñ: 'cons',
};

/** Mouth shape for the character at position i of text. */
export function shapeAt(text, i) {
  if (i < 0 || i >= text.length) return REST;
  const ch = text[i].toLowerCase();
  const next = (text[i + 1] || '').toLowerCase();
  if (ch === 't' && next === 'h') return SHAPES.th;
  if ((ch === 's' || ch === 'c') && next === 'h') return SHAPES.ch;
  const name = LETTER[ch];
  return name ? SHAPES[name] : REST;
}

/** Index of the last character of the word that starts at i. */
export function wordEnd(text, i) {
  let j = i;
  while (j < text.length && /[\p{L}\p{N}'’]/u.test(text[j])) j++;
  return j - 1;
}
