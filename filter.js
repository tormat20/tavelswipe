// Filtret bestämmer bara vad man ser. Rena funktioner: g är en grupps fyra filterfält, a är en tavla.
export const SIZES = [['small', 'Liten'], ['medium', 'Mellan'], ['large', 'Stor'], ['oversized', 'Extra stor']];
export const buyable = a => !a.sold && !a.gone;
// Varför tavlan inte går att köpa, eller null.
export const unavailable = a => a.sold ? 'Såld' : a.gone ? 'Finns inte kvar' : null;
// Samma regel som private.fits i databasen. Ett okänt pris ryms aldrig (null >= 0 är sant i JavaScript).
export const fits = (g, a) => a.price != null && a.price >= g.price_min && (g.price_max == null || a.price <= g.price_max)
  && g.sizes.includes(a.size) && !(g.only_unsold && !buyable(a));
export function whyNot(g, a) {
  if (fits(g, a)) return null;
  return (g.only_unsold && unavailable(a)) || (!g.sizes.includes(a.size) ? 'Annan storlek' : 'Annat pris');
}

const number = n => n.toLocaleString('sv-SE');
export function describe({ price_min: min, price_max: max, sizes, only_unsold }) {
  const price = max == null ? (min ? `från ${number(min)} kr` : 'alla priser')
    : min ? `${number(min)}–${number(max)} kr` : `högst ${number(max)} kr`;
  const names = SIZES.filter(([key]) => sizes.includes(key)).map(([, text]) => text);
  const size = names.length === SIZES.length ? 'alla storlekar' : new Intl.ListFormat('sv').format(names);
  return `${price}, ${size}, ${only_unsold ? 'bara osålda' : 'även sålda'}`;
}

// Formulärets text till filterfält. field säger vid vilket fält felet ska visas.
export function parse({ from, to, sizes, onlyUnsold }) {
  // Tom sträng ger null. Allt annat än ett heltal som får plats i databasen ger NaN.
  const price = text => {
    const t = text.replace(/\s/g, '').replace(/kr$/i, '');
    if (!t) return text.trim() ? NaN : null;
    return /^\d+$/.test(t) && Number(t) <= 2147483647 ? Number(t) : NaN;
  };
  const min = price(from) ?? 0, max = price(to);
  const wrong = 'Skriv priset som ett heltal, till exempel 4000.';
  if (Number.isNaN(min)) return { error: wrong, field: 'from' };
  if (Number.isNaN(max)) return { error: wrong, field: 'to' };
  if (max != null && max < min) return { error: 'Till kan inte vara lägre än Från.', field: 'to' };
  const chosen = SIZES.map(([key]) => key).filter(key => sizes.includes(key));
  if (!chosen.length) return { error: 'Välj minst en storlek.', field: 'sizes' };
  return { value: { price_min: min, price_max: max, sizes: chosen, only_unsold: !!onlyUnsold } };
}
