// Grupper och matchningar. Rena funktioner: en grupp har id, name och owner (null = delad grupp),
// en rad har group_id, artwork_id och people (de andra i gruppen som gillat).

// Delade grupper i namnordning, sist det egna filtret.
export const ordered = groups => [...groups].sort((a, b) =>
  (a.owner !== null) - (b.owner !== null) || a.name.localeCompare(b.name, 'sv') || a.id - b.id);

export const choose = (groups, savedId) => groups.find(g => g.id === savedId) ?? ordered(groups)[0];

// Gruppen som listorna visar. Matcher har bara delade grupper, så där byts det egna filtret mot den första delade.
export const listGroup = (view, group, groups) =>
  view === 'matches' && group.owner !== null ? ordered(groups).find(g => g.owner === null) ?? group : group;

// Tavlorna med en matchning i gruppen. null = alla grupper.
export const matchesIn = (rows, groupId) =>
  new Set(rows.filter(r => groupId === null || r.group_id === groupId).map(r => r.artwork_id));

export function withWhom(rows, artworkId, names, myId) {
  const ids = new Set(rows.filter(r => r.artwork_id === artworkId).flatMap(r => r.people));
  ids.delete(myId);
  return [...ids].map(id => names.get(id) || 'någon utan namn').sort((a, b) => a.localeCompare(b, 'sv'));
}
