// Rundor om SIZE svar. Rena funktioner: de ändrar aldrig sitt argument.
// left = antalet osedda verk i läget efter svaret.
export const SIZE = 50;
export const empty = () => ({ n: 0, yes: 0 });
export const answer = (r, liked) => ({ n: r.n + 1, yes: r.yes + (liked ? 1 : 0) });
export const undo = (r, liked) => ({ n: Math.max(0, r.n - 1), yes: Math.max(0, r.yes - (liked ? 1 : 0)) });
// Sista rundan blir kortare när det finns färre än SIZE verk kvar.
export const goal = (r, left) => Math.min(SIZE, r.n + left);
export const done = (r, left) => r.n > 0 && r.n >= goal(r, left);
