import { isControl, controlOrder } from './control.js?v=43a35277';

// Smakprofil: en liten logistisk regression som tränas om på dina egna swipes.
// Den börjar i ert gemensamma önskemål (abstrakt, akryl/olja) och ändrar bara ordningen i Träna.
const PRIOR = { 'g:abstract': 1.2, 't:Acrylic': 0.25, 't:Oil': 0.25 };
export function features(a) {
  const f = { bias: 1 };
  for (const g of a.genres ?? []) f['g:' + g] = 1;
  for (const s of a.styles ?? []) f['s:' + s] = 1;
  for (const t of ['Acrylic', 'Oil', 'Spray Paint', 'Ink', 'Textile', 'Collage', 'Charcoal', 'Photography', 'Digital Manipulation'])
    // Utan hänsyn till stora bokstäver, men bara i början av ett ord: "foil" är inte olja.
    if (new RegExp('\\b' + t, 'i').test(a.technique ?? '')) f['t:' + t] = 1;
  if (a.artist) f['a:' + a.artist] = 1;
  (a.look ?? []).forEach((v, i) => { f['l:' + i] = i < 12 ? v * 2 : (v - 0.5) * 2; });
  if (a.width_cm && a.height_cm) {
    const r = Math.log(a.width_cm / a.height_cm);
    f[Math.abs(r) < 0.08 ? 'o:kvadrat' : r > 0 ? 'o:liggande' : 'o:stående'] = 1;
  }
  return f;
}

const sigmoid = z => 1 / (1 + Math.exp(-z));
const dot = (w, f) => Object.entries(f).reduce((s, [k, v]) => s + (w[k] ?? 0) * v, 0);
export const score = (w, a) => sigmoid(dot(w, features(a)));

// samples: [{ art, liked }]. Vikterna dras mot PRIOR, så få swipes ger små ändringar.
export function train(samples, { epochs = 150, rate = 0.5, pull = 0.6 } = {}) {
  const w = { ...PRIOR };
  if (!samples.length) return w;
  const rows = samples.map(s => [features(s.art), s.liked ? 1 : 0]);
  for (let e = 0; e < epochs; e++) {
    const grad = {};
    for (const [f, y] of rows) {
      const err = sigmoid(dot(w, f)) - y;
      for (const k in f) grad[k] = (grad[k] ?? 0) + err * f[k];
    }
    for (const k in grad) {
      const l2 = k === 'bias' ? 0 : pull * ((w[k] ?? 0) - (PRIOR[k] ?? 0));
      w[k] = (w[k] ?? 0) - rate * (grad[k] + l2) / rows.length;
    }
  }
  return w;
}

// Troligast gillad först, men var femte är den modellen är mest osäker på, så att profilen inte snöar in.
export function rank(w, arts, swiped = 0) {
  const left = arts.map(art => ({ art, p: score(w, art) })).sort((a, b) => b.p - a.p || a.art.id - b.art.id);
  const out = [];
  for (let n = swiped; left.length; n++) {
    let i = 0;
    if (n % 5 === 4) left.forEach((x, j) => { if (Math.abs(x.p - 0.5) < Math.abs(left[i].p - 0.5)) i = j; });
    out.push(left.splice(i, 1)[0].art);
  }
  return out;
}

// Träningens ordning: var tredje svar är en kontrolltavla i fast ordning, resten väljer modellen.
export function trainingOrder(w, arts, n = 0) {
  const control = arts.filter(a => isControl(a.id)).sort(controlOrder);
  const rest = rank(w, arts.filter(a => !isControl(a.id)), n);
  const out = [];
  for (let i = 0, c = 0, r = 0; i < arts.length; i++)
    out.push(c < control.length && ((n + i) % 3 === 0 || r === rest.length) ? control[c++] : rest[r++]);
  return out;
}
