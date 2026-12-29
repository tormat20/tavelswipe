// Smakkartans motor: rena funktioner som gör swipes till en karta. Se docs/smakkarta.md.

export const TRAITS = [
  { id: 'warmth', low: 'kalla färger', high: 'varma färger' },
  { id: 'lightness', low: 'mörkt', high: 'ljust' },
  { id: 'saturation', low: 'dämpat', high: 'färgstarkt' },
  { id: 'contrast', low: 'mjukt', high: 'kontrastrikt' },
  { id: 'density', low: 'lugnt, tomt', high: 'detaljrikt' },
  { id: 'abstraction', low: 'föreställande', high: 'abstrakt' },
  { id: 'geometry', low: 'organiskt', high: 'geometriskt' },
  { id: 'texture', low: 'slätt', high: 'taktilt' },
  { id: 'mood', low: 'stillsamt', high: 'dramatiskt' },
  { id: 'play', low: 'allvarligt', high: 'lekfullt' },
];

export const REASONS = { color: 'Färgerna', shape: 'Formerna', mood: 'Känslan', material: 'Materialet', subject: 'Motivet' };

const POINTS_AT = {
  color: ['warmth', 'lightness', 'saturation', 'contrast'],
  shape: ['density', 'abstraction', 'geometry'],
  mood: ['mood', 'play'],
  material: ['texture'],
  subject: ['abstraction'],
};
const ABSTRACT_STYLES = ['Abstract', 'Abstract Expressionism', 'Fluid Art', 'Minimalism'];
const FIGURATIVE_STYLES = ['Figurative', 'Realism', 'Fine Art Photography', 'Impressionism'];
// Plats i art.look för de drag som är ett enda tal.
const LOOK_INDEX = { lightness: 12, contrast: 13, saturation: 14, density: 15 };

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export function traits(art) {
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
  const a = (genres.includes('abstract') ? 1 : 0) + styles.filter(s => ABSTRACT_STYLES.includes(s)).length;
  const f = (genres.includes('photography') ? 1 : 0) + styles.filter(s => FIGURATIVE_STYLES.includes(s)).length;
  if (a + f > 0) out.abstraction = (a - f) / (a + f);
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

export function tasteMap(samples) {
  const rows = samples.map(s => ({
    t: traits(s.art),
    liked: Boolean(s.liked),
    boosted: new Set(s.liked ? (s.reasons ?? []).flatMap(r => Object.hasOwn(POINTS_AT, r) ? POINTS_AT[r] : []) : []),
  }));
  return TRAITS.map(({ id, low, high }) => {
    const known = rows.filter(r => r.t[id] !== undefined)
      .map(r => ({ v: r.t[id], w: r.boosted.has(id) ? 2 : 1, liked: r.liked }));
    const liked = known.filter(r => r.liked), passed = known.filter(r => !r.liked);
    const entry = { id, low, high, value: liked.length ? mean(liked) : null, lean: null, confidence: 0,
      likes: liked.length, passes: passed.length };
    if (!liked.length || !passed.length) return entry;

    const centre = mean(known);
    let sd = Math.sqrt(known.reduce((s, r) => s + r.w * (r.v - centre) ** 2, 0) / total(known));
    if (sd < EPS) sd = 0;
    let diff = mean(liked) - mean(passed);
    if (Math.abs(diff) < EPS) diff = 0;
    entry.lean = sd === 0 ? 0 : clamp(diff / sd, -1, 1);
    entry.confidence = confidenceOf(liked, passed, diff, sd);
    return entry;
  });
}

export function summary(map) {
  return map.filter(t => t.confidence >= 0.5 && t.lean)
    .sort((a, b) => Math.abs(b.lean) - Math.abs(a.lean) || b.confidence - a.confidence)
    .slice(0, 3)
    .map(t => t.lean > 0 ? t.high : t.low);
}
