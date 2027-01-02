// Lådans läge i px medan man drar: 0 är öppen, -width är stängd.
export const position = (open, dx, width) => Math.min(0, Math.max(-width, (open ? 0 : -width) + dx));

// I Swipea och Träna svarar ett drag på kortet, så där dras den stängda lådan bara fram från en kant till vänster.
export const EDGE = 40;
export const canPull = (view, x, open) => open || !['swipe', 'train'].includes(view) || x < EDGE;

// Ska den vara öppen när fingret släpper? speed är px per ms med tecken.
export const settle = (open, dx, speed = 0) => {
  const way = open ? -1 : 1; // hållet som byter läge
  return dx * way >= 50 || (dx * way > 20 && speed * way > 0.5) ? !open : open;
};
