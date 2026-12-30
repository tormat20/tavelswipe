// Lådans läge i px medan man drar: 0 är öppen, -width är stängd.
export const position = (open, dx, width) => Math.min(0, Math.max(-width, (open ? 0 : -width) + dx));

// Ska den vara öppen när fingret släpper? speed är px per ms med tecken.
export const settle = (open, dx, speed = 0) => {
  const way = open ? -1 : 1; // hållet som byter läge
  return dx * way >= 50 || (dx * way > 20 && speed * way > 0.5) ? !open : open;
};
