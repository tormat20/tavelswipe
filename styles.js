// Kända stilar: rena funktioner för "Utforska smak". Inget nät och ingen DOM. Se docs/smakkarta.md.
import { TRAITS, traits } from './map.js?v=54467c5f';

const length1 = v => {
  const length = Math.hypot(...v) || 1;
  return v.map(x => x / length);
};

// Bildvektorn: int8 i base64, ut med längden 1.
export function decode(text) {
  const bytes = atob(text);
  return length1(Float64Array.from({ length: bytes.length }, (_, i) => bytes.charCodeAt(i) << 24 >> 24));
}

// Slumptal med fast frö (mulberry32), så att samma svar alltid ger samma jämförelse.
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 0x6D2B79F5 >>> 0;
    let t = Math.imul(a ^ a >>> 15, a | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const PERMUTATIONS = 500, RESAMPLES = 200;
const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.ceil(p * values.length) - 1];
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

/*
 * Vilka stilar ligger säkert närmast och längst bort? samples: [{ v, liked, artist }].
 * Poängen är kovariansen mellan andelen ja och stilens riktning, räknad över konstnärer och delad med
 * hur mycket den brukar bli av ren slump. near är stilarnas id, högst tre; far är ett id eller null.
 */
export function compareStyles(styles, samples, { seed = 1 } = {}) {
  const nothing = { near: [], far: null, scores: {} };
  const yes = samples.filter(s => s.liked).length;
  if (yes < 10 || samples.length - yes < 10 || !styles.length) return nothing;

  const middles = styles.map(s => decode(s.middle));
  const zero = middles[0].map((_, i) => middles.reduce((s, m) => s + m[i], 0) / middles.length);
  const directions = middles.map(m => length1(m.map((x, i) => x - zero[i])));

  // En konstnär väger lika mycket oavsett antalet tavlor. Utan konstnär är bilden sin egen.
  const artists = new Map();
  samples.forEach((s, i) => {
    const key = s.artist ? `k ${s.artist}` : `b ${i}`;
    const one = artists.get(key) ?? { n: 0, yes: 0, sum: new Array(styles.length).fill(0) };
    const v = typeof s.v === 'string' ? decode(s.v) : s.v;
    one.n++;
    if (s.liked) one.yes++;
    directions.forEach((d, j) => { one.sum[j] += dot(v, d); });
    artists.set(key, one);
  });
  const units = [...artists.values()];
  const n = units.length;
  if (n < 10) return nothing;
  const shares = units.map(u => u.yes / u.n);
  const at = units.map(u => u.sum.map(x => x / u.n));

  // share[i] hör till konstnären picked[i].
  const covariances = (share, picked) => {
    const mean = share.reduce((s, x) => s + x, 0) / n;
    const out = new Array(styles.length).fill(0);
    for (let i = 0; i < n; i++) {
      const weight = (share[i] - mean) / n, p = at[picked ? picked[i] : i];
      for (let j = 0; j < out.length; j++) out[j] += weight * p[j];
    }
    return out;
  };

  // En konstnär med få svar varierar mer än en med många, så slumpen byter bara plats på konstnärer med ungefär lika många.
  const alike = new Map();
  units.forEach((u, i) => {
    const size = Math.floor(Math.log2(u.n));
    alike.set(size, [...alike.get(size) ?? [], i]);
  });
  const next = random(seed), shuffled = [...shares], chance = [];
  for (let k = 0; k < PERMUTATIONS; k++) {
    for (const group of alike.values()) for (let i = group.length - 1; i > 0; i--) {
      const a = group[i], b = group[Math.floor(next() * (i + 1))];
      [shuffled[a], shuffled[b]] = [shuffled[b], shuffled[a]];
    }
    chance.push(covariances(shuffled));
  }
  const spread = styles.map((_, j) => {
    const mean = chance.reduce((s, row) => s + row[j], 0) / chance.length;
    return Math.sqrt(chance.reduce((s, row) => s + (row[j] - mean) ** 2, 0) / chance.length);
  });
  const scaled = row => row.map((x, j) => spread[j] > 1e-12 ? x / spread[j] : 0);
  const rows = chance.map(scaled);
  const high = percentile(rows.map(r => Math.max(...r)), 0.975);
  const low = percentile(rows.map(r => Math.min(...r)), 0.025);
  const score = scaled(covariances(shares));

  const order = values => values.map((_, j) => j).sort((a, b) => values[b] - values[a]);
  const top = new Array(styles.length).fill(0), bottom = new Array(styles.length).fill(0);
  for (let k = 0; k < RESAMPLES; k++) {
    const picked = Array.from({ length: n }, () => Math.floor(next() * n));
    const ranked = order(scaled(covariances(picked.map(i => shares[i]), picked)));
    for (const j of ranked.slice(0, 3)) top[j]++;
    for (const j of ranked.slice(-2)) bottom[j]++;
  }

  const ranked = order(score), last = ranked.at(-1);
  return {
    near: ranked.filter(j => score[j] > high && top[j] >= 0.8 * RESAMPLES).slice(0, 3).map(j => styles[j].id),
    far: score[last] < low && bottom[last] >= 0.8 * RESAMPLES ? styles[last].id : null,
    scores: Object.fromEntries(styles.map((s, j) => [s.id, score[j]])),
  };
}

// Namnet på en stilbild bland svaren: en tavla eller en museibild.
export const pictureKey = p => p.art != null ? `art:${p.art}` : `museum:${p.id}`;

// answered: något med has(), med pictureKey för det som redan är besvarat.
export const nextPictures = (style, answered, n = 10) => style.pictures.filter(p => !answered.has(pictureKey(p))).slice(0, n);

// Bara det som mäts i bildpunkterna (art.look), med orden för mindre och mer.
const COMPARED = {
  warmth: ['kallare', 'varmare'],
  lightness: ['mörkare', 'ljusare'],
  saturation: ['mer dämpade', 'färgstarkare'],
  contrast: ['mjukare', 'mer kontrastrika'],
  density: ['lugnare', 'mer detaljrika'],
};

// En mening om hur ja-bilderna skiljer sig från nej-bilderna, eller null. rows: [{ art, liked }]
export function described(rows) {
  const read = rows.map(r => ({ t: traits(r.art), liked: r.liked }));
  const mean = list => list.reduce((s, x) => s + x, 0) / list.length;
  const found = TRAITS.filter(({ id }) => id in COMPARED).map(({ id }) => {
    const side = liked => read.filter(r => r.liked === liked && r.t[id] !== undefined).map(r => r.t[id]);
    const yes = side(true), no = side(false);
    return { id, diff: yes.length >= 3 && no.length >= 3 ? mean(yes) - mean(no) : 0 };
  }).filter(x => Math.abs(x.diff) >= 0.3).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 2);
  if (!found.length) return null;
  return `Ja-bilderna var ${found.map(x => COMPARED[x.id][x.diff > 0 ? 1 : 0]).join(' och ')} än nej-bilderna.`;
}
