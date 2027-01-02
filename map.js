// Smakkartans motor: rena funktioner som gör swipes till en karta. Se docs/smakkarta.md.
import { WORDS } from './ord.js?v=1ff07424';

// Bildvektorn: int8 i base64, ut med längden 1. Vanliga slingor, för de körs för varje svar.
export function decode(text) {
  const bytes = atob(text), v = new Float64Array(bytes.length);
  let squares = 0;
  for (let i = 0; i < v.length; i++) {
    v[i] = bytes.charCodeAt(i) << 24 >> 24;
    squares += v[i] * v[i];
  }
  const length = Math.sqrt(squares) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= length;
  return v;
}
function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}
// Ordparens riktningar i bildmodellens rymd.
const DIRECTIONS = WORDS.map(w => ({ id: w.id, v: decode(w.v) }));

// Sju par mäts i bilden eller kommer från säljaren, resten ur bildvektorn.
export const TRAITS = [
  { id: 'warmth', low: 'kalla färger', high: 'varma färger' },
  { id: 'lightness', low: 'mörkt', high: 'ljust' },
  { id: 'saturation', low: 'dämpat', high: 'färgstarkt' },
  { id: 'contrast', low: 'mjukt', high: 'kontrastrikt' },
  { id: 'density', low: 'lugnt, tomt', high: 'detaljrikt' },
  { id: 'abstraction', low: 'föreställande', high: 'abstrakt' },
  { id: 'texture', low: 'slätt', high: 'taktilt' },
  ...WORDS.map(({ id, low, high }) => ({ id, low, high })),
];
// Par där det ena ordet säger att något saknas. Man dras inte mot det.
const ABSENT = ['sea', 'writing'];

const POINTS_AT = {
  color: ['warmth', 'lightness', 'saturation', 'contrast'],
  shape: ['density', 'abstraction', 'geometry'],
  mood: ['mood', 'play'],
  material: ['texture'],
  subject: ['abstraction'],
};
const ABSTRACT_STYLES = ['Abstract', 'Abstract Expressionism', 'Fluid Art', 'Minimalism'];
const FIGURATIVE_STYLES = ['Figurative', 'Realism', 'Fine Art Photography', 'Impressionism'];
// Material som känns när man tar på tavlan. Akryl säger inget.
const ROUGH = ['Textile', 'Texture Paste', 'Plaster', 'Putty', 'Joint Compound', 'Clay', 'Stone', 'Wood', 'Resin'];
const FIGURATIVE_SUBJECTS = ['Animals', 'People', 'Portraits', 'Landscape'];
// Artist Arenas motiv och namnen i löpande text.
const MOTIFS = { Landscape: 'landskap', Nature: 'natur', People: 'människor', Organic: 'organiska former',
  Animals: 'djur', Floral: 'blommor', Portraits: 'porträtt', Food: 'mat', Cars: 'bilar' };
// Plats i art.look för de drag som är ett enda tal.
const LOOK_INDEX = { lightness: 12, contrast: 13, saturation: 14, density: 15 };

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// v: tavlans bildvektor. Utan den saknas ordparen ur WORDS.
export function traits(art, v) {
  const out = {};
  const look = art.look;
  if (look) {
    let sum = 0, warm = 0;
    for (let i = 0; i < 12; i++) {
      const amount = look[i] ?? 0;
      sum += amount;
      // Kulör i täcker i*30 till (i+1)*30 grader, så mitten är i*30 + 15. Varmast är 30 grader.
      warm += amount * Math.cos((i * 30 + 15 - 30) * Math.PI / 180);
    }
    if (sum >= 0.02) out.warmth = clamp(warm / sum, -1, 1);
    for (const [id, i] of Object.entries(LOOK_INDEX))
      if (look[i] != null) out[id] = clamp(2 * look[i] - 1, -1, 1);
  }
  const genres = art.genres ?? [], styles = art.styles ?? [];
  const subjects = art.subjects ?? [];
  const a = (genres.includes('abstract') ? 1 : 0) + styles.filter(s => ABSTRACT_STYLES.includes(s)).length;
  const f = (genres.includes('photography') ? 1 : 0) + styles.filter(s => FIGURATIVE_STYLES.includes(s)).length
    + (subjects.some(s => FIGURATIVE_SUBJECTS.includes(s)) ? 1 : 0);
  if (a + f > 0) out.abstraction = (a - f) / (a + f);
  const materials = art.materials ?? [];
  const rough = materials.some(m => ROUGH.includes(m));
  const smooth = materials.includes('Paper') || genres.includes('photography');
  if (rough !== smooth) out.texture = rough ? 1 : -1;
  if (v) {
    const picture = decode(v);
    for (const d of DIRECTIONS) out[d.id] = dot(picture, d.v);
  }
  return out;
}

const total = rows => rows.reduce((s, r) => s + r.w, 0);
const mean = rows => rows.reduce((s, r) => s + r.w * r.v, 0) / total(rows);
// Så många oviktade svar som de viktade är värda (dubbla vikter ger inte dubbelt så mycket bevis).
const effective = rows => total(rows) ** 2 / rows.reduce((s, r) => s + r.w * r.w, 0);
const EPS = 1e-9; // avrundningsfel ska inte räknas som skillnad eller spridning

/*
 * confidence = storlek * bevis
 *   storlek = n / (n + 5), där n är antalet i den minsta gruppen
 *   bevis   = (z - 2) / 1,5, begränsat till 0..1
 *   z       = |skillnad| / (s * sqrt(1/gillade + 1/bortvalda))
 * z är skillnaden mätt i hur stor den brukar bli av ren slump; s är dragets spridning över alla
 * svar. Under z = 2 räknas det som slump. 0.5 kräver z >= 2,75 även med många svar, mer med få.
 * Under 5 i någon grupp ger alltid 0.
 */
function confidenceOf(liked, passed, diff, sd) {
  const n = Math.min(liked.length, passed.length);
  if (n < 5 || sd === 0) return 0;
  const z = Math.abs(diff) / (sd * Math.sqrt(1 / effective(liked) + 1 / effective(passed)));
  return (n / (n + 5)) * clamp((z - 2) / 1.5, 0, 1);
}

// Hur ett värde skiljer mellan ja och nej. rows: [{ v, w, liked }]
function compare(rows) {
  const liked = rows.filter(r => r.liked), passed = rows.filter(r => !r.liked);
  if (!liked.length || !passed.length) return { liked, passed, lean: null, confidence: 0 };
  const centre = mean(rows);
  let sd = Math.sqrt(rows.reduce((s, r) => s + r.w * (r.v - centre) ** 2, 0) / total(rows));
  if (sd < EPS) sd = 0;
  let diff = mean(liked) - mean(passed);
  if (Math.abs(diff) < EPS) diff = 0;
  return { liked, passed, lean: sd === 0 ? 0 : clamp(diff / sd, -1, 1), confidence: confidenceOf(liked, passed, diff, sd) };
}

/*
 * Hur säker skillnaden i ett ordpar är. Varje svar bidrar med hur mycket det drar åt ja, summerat per konstnär,
 * så att en konstnär med många tavlor inte räknas som många belägg.
 *   s = w * (ja - medel ja) * (värde - medelvärde)
 *   z = |summan av konstnärernas summor| / roten ur summan av deras kvadrater
 * confidence = (z - 1) / 4, begränsat till 0..1: z = 3 ger 0.5 och z = 4 ger 0.75.
 * Under 5 ja, 5 nej eller 10 konstnärer ger 0. rows: [{ v, w, liked, artist }]
 */
function wordConfidence(rows, likes, passes) {
  if (likes < 5 || passes < 5) return 0;
  const yes = mean(rows.map(r => ({ v: r.liked ? 1 : 0, w: r.w }))), middle = mean(rows);
  const artists = new Map();
  for (const r of rows) artists.set(r.artist, (artists.get(r.artist) ?? 0) + r.w * ((r.liked ? 1 : 0) - yes) * (r.v - middle));
  if (artists.size < 10) return 0;
  const sums = [...artists.values()], spread = Math.hypot(...sums);
  const z = spread ? Math.abs(sums.reduce((s, x) => s + x, 0)) / spread : 0;
  return clamp((z - 1) / 4, 0, 1);
}

// Tavlans konstnär. Saknas den är tavlan sin egen.
const artistOf = (art, i) => art.artist ? `k ${art.artist}` : `b ${i}`;

// samples: [{ art, liked, reasons?, v? }], där v är tavlans bildvektor.
export function tasteMap(samples) {
  const rows = samples.map((s, i) => ({
    t: traits(s.art, s.v),
    artist: artistOf(s.art, i),
    liked: Boolean(s.liked),
    boosted: new Set(s.liked ? (s.reasons ?? []).flatMap(r => Object.hasOwn(POINTS_AT, r) ? POINTS_AT[r] : []) : []),
  }));
  return TRAITS.map(({ id, low, high }) => {
    const known = rows.filter(r => r.t[id] !== undefined)
      .map(r => ({ v: r.t[id], w: r.boosted.has(id) ? 2 : 1, liked: r.liked, artist: r.artist }));
    const { liked, passed, lean } = compare(known);
    // Ingen skillnad är aldrig säker, hur avrundningen än faller.
    const confidence = lean ? wordConfidence(known, liked.length, passed.length) : 0;
    return { id, low, high, value: liked.length ? mean(liked) : null, lean, confidence,
      likes: liked.length, passes: passed.length };
  });
}

/*
 * De svar som ligger längst åt varje håll i ett ordpar, det yttersta först: { low, high }.
 * Högst ett per konstnär på varje sida, och ingen tavla på båda. Sidorna väljer varannan gång,
 * så att båda får något även när svaren är få.
 */
export function examples(samples, id, n = 3) {
  const known = samples.map((s, i) => ({ s, value: traits(s.art, s.v)[id], artist: artistOf(s.art, i), art: s.art.id ?? s.art }))
    .filter(r => r.value !== undefined)
    .sort((a, b) => a.value - b.value);
  const taken = new Set();
  const side = list => ({ list, artists: new Set(), picked: [] });
  const low = side(known), high = side([...known].reverse());
  for (let i = 0; i < n; i++) for (const { list, artists, picked } of [low, high]) {
    const next = list.find(r => !taken.has(r.art) && !artists.has(r.artist));
    if (!next) continue;
    taken.add(next.art);
    artists.add(next.artist);
    picked.push(next.s);
  }
  return { low: low.picked, high: high.picked };
}

// Ja och nej per motiv. Tavlor utan känt motiv säger inget åt något håll, och skälen påverkar inte.
export function motifs(samples) {
  const known = samples.filter(s => s.art.subjects?.some(id => Object.hasOwn(MOTIFS, id)));
  const usual = known.length ? known.filter(s => s.liked).length / known.length : null;
  return Object.entries(MOTIFS).map(([id, name]) => {
    const rows = known.map(s => ({ v: s.art.subjects.includes(id) ? 1 : 0, w: 1, liked: Boolean(s.liked) }));
    const seen = rows.filter(r => r.v).length, likes = rows.filter(r => r.v && r.liked).length;
    const { lean, confidence } = compare(rows);
    return { id, name, likes, seen, share: seen ? likes / seen : null, usual, lean, confidence: seen < 5 ? 0 : confidence };
  });
}

// Gränserna för hur säkert ett ord är. Ordens confidence är (z - 1) / 4, så 0.5 är z = 3 och 0.25 är z = 2.
const SURE = 0.5, MAYBE = 0.25;
const strongest = (a, b) => Math.abs(b.lean) - Math.abs(a.lean) || b.confidence - a.confidence;

// Delar kartan i säkra ord, Kanske-ord och resten. De två första starkast först, resten i kartans ordning.
export function sortWords(map) {
  return { sure: map.filter(t => t.confidence >= SURE).sort(strongest),
    maybe: map.filter(t => t.confidence >= MAYBE && t.confidence < SURE).sort(strongest),
    unknown: map.filter(t => !(t.confidence >= MAYBE)) };
}

export function summary(map) {
  return map.filter(t => t.confidence >= SURE && t.lean && !(t.lean < 0 && ABSENT.includes(t.id)))
    .sort(strongest)
    .slice(0, 3)
    .map(t => t.lean > 0 ? t.high : t.low);
}
