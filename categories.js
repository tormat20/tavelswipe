// Artist Arenas kategorier för Träna. Rena funktioner: chosen är { key: [värden] }, ett tomt val betyder alla.
import { SIZES } from './filter.js?v=43a35277';

const TECHNIQUES = [['Acrylic', 'Akryl'], ['Oil', 'Olja'], ['Spray paint', 'Spray'], ['Ink', 'Bläck'], ['Pencil', 'Penna'],
  ['Watercolor', 'Akvarell'], ['Collage', 'Collage'], ['Charcoal', 'Kol'], ['Textile', 'Textil'], ['Paper', 'Papper'], ['Putty', 'Spackel'],
  ['Photography', 'Fotografi'], ['Digital Manipulation', 'Digitalt'], ['Clay', 'Lera'], ['Gouache', 'Gouache'], ['Enamel', 'Emalj']];

// technique är en enda text med värdena åtskilda av mellanslag, och en del namn är två ord.
function techniques(a) {
  const text = ` ${a.technique ?? ''} `.toLowerCase();
  return TECHNIQUES.map(([value]) => value).filter(value => text.includes(` ${value.toLowerCase()} `));
}
// Samma gräns för kvadrat som features i taste.js.
function shape({ width_cm: w, height_cm: h }) {
  if (!w || !h) return [];
  const r = Math.log(w / h);
  return [Math.abs(r) < 0.08 ? 'square' : r > 0 ? 'landscape' : 'portrait'];
}

export const CATEGORIES = [
  { key: 'technique', name: 'Teknik', of: techniques, values: TECHNIQUES },
  { key: 'genre', name: 'Genre', of: a => a.genres ?? [], values: [['abstract', 'Abstrakt'], ['contemporary', 'Samtida'],
    ['expressionism', 'Expressionism'], ['pop-art', 'Popkonst'], ['street-art', 'Gatukonst'], ['sculpture', 'Skulptur'],
    ['conceptual', 'Konceptuellt'], ['illustration', 'Illustration'], ['watercolor', 'Akvarell'], ['mythological', 'Mytologiskt'],
    ['photography', 'Fotografi'], ['digital-manipulation', 'Digitalt'], ['linocut', 'Linosnitt']] },
  { key: 'subject', name: 'Motiv', of: a => a.subjects ?? [], values: [['Landscape', 'Landskap'], ['Nature', 'Natur'],
    ['People', 'Människor'], ['Organic', 'Organiskt'], ['Animals', 'Djur'], ['Floral', 'Blommor'], ['Portraits', 'Porträtt'],
    ['Food', 'Mat'], ['Cars', 'Bilar']] },
  { key: 'style', name: 'Stil', of: a => a.styles ?? [], values: [['Abstract', 'Abstrakt'], ['Modern', 'Modernt'],
    ['Figurative', 'Föreställande'], ['Abstract Expressionism', 'Abstrakt expressionism'], ['Expressionism', 'Expressionism'],
    ['Impressionism', 'Impressionism'], ['Minimalism', 'Minimalism'], ['Pop Art', 'Popkonst'], ['Realism', 'Realism'],
    ['Street Art', 'Gatukonst'], ['Surrealism', 'Surrealism'], ['Sculpture', 'Skulptur'], ['Illustration', 'Illustration'],
    ['Fluid Art', 'Flytande färg'], ['Fine Art Photography', 'Konstfotografi'], ['Cubism', 'Kubism'], ['Art Nouveau', 'Jugend'],
    ['Baroque', 'Barock']] },
  { key: 'material', name: 'Material', of: a => a.materials ?? [], values: [['Acrylic', 'Akryl'], ['Paper', 'Papper'],
    ['Textile', 'Textil'], ['Wood', 'Trä'], ['Texture Paste', 'Strukturpasta'], ['Gold Leaf', 'Bladguld'], ['Charcoal', 'Kol'],
    ['Resin', 'Harts'], ['Putty', 'Spackel'], ['Clay', 'Lera'], ['Stone', 'Sten'], ['Joint Compound', 'Fogmassa'],
    ['Plastic', 'Plast'], ['Steel', 'Stål'], ['Glass', 'Glas'], ['Bronze', 'Brons'], ['Plaster', 'Gips'], ['Wax', 'Vax'],
    ['Canvas', 'Duk']] },
  { key: 'shape', name: 'Form', of: shape, values: [['portrait', 'Stående'], ['landscape', 'Liggande'], ['square', 'Kvadrat']] },
  { key: 'size', name: 'Storlek', of: a => a.size ? [a.size] : [], values: SIZES },
];

// Inom en kategori räcker något av värdena, mellan kategorier måste alla stämma.
export const matches = (chosen, art) => CATEGORIES.every(c => !chosen[c.key]?.length || c.of(art).some(v => chosen[c.key].includes(v)));

// Antal per värde, räknat med de andra kategoriernas val men inte den egnas.
export function counts(chosen, arts) {
  return Object.fromEntries(CATEGORIES.map(c => {
    const n = Object.fromEntries(c.values.map(([value]) => [value, 0]));
    const others = { ...chosen, [c.key]: [] };
    for (const a of arts)
      if (matches(others, a))
        for (const v of new Set(c.of(a))) if (Object.hasOwn(n, v)) n[v]++;
    return [c.key, n];
  }));
}

// Ett sparat val kan vara trasigt eller gammalt: bara kända kategorier och värden blir kvar.
export function clean(saved) {
  const out = {};
  for (const c of CATEGORIES) {
    const list = saved?.[c.key];
    if (!Array.isArray(list)) continue;
    const known = c.values.map(([value]) => value).filter(value => list.includes(value));
    if (known.length) out[c.key] = known;
  }
  return out;
}

// De valda värdenas svenska namn i en kategori.
export const chosenNames = (chosen, c) => c.values.filter(([value]) => chosen[c.key]?.includes(value)).map(([, name]) => name);

export const label = chosen => CATEGORIES.map(c => chosenNames(chosen, c).join(' eller ')).filter(Boolean).join(', ') || 'Alla kategorier';

// Kort nog att stå bredvid rubriken: första valet och hur många till.
export function short(chosen) {
  const [first, ...rest] = CATEGORIES.flatMap(c => chosenNames(chosen, c));
  return !first ? 'Kategorier' : rest.length ? `${first} +${rest.length}` : first;
}
