// Kontrolltavlor: en fast slumpad tredjedel av träningstavlorna. De visas i samma ordning för alla, oberoende av vad någon modell tror.
// Därför går det att jämföra modeller rättvist på dem, och att jämföra två personer.
// controlOrder är också ordningen i Swipea: slumpad men fast, och samma för alla.
const hash = id => { let h = Math.imul(id ^ (id >>> 15), 2654435761); h = Math.imul(h ^ (h >>> 13), 3266489917); return (h ^ (h >>> 16)) >>> 0; };
export const controlOrder = (a, b) => hash(a.id) - hash(b.id);
export const isControl = id => hash(id + 1e6) % 3 === 0;
// Svar före detta valdes ut av modellen och räknas inte som kontroll.
export const CONTROL_SINCE = '2026-12-30T00:00:00Z';
