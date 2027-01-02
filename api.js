import { CATEGORIES } from './categories.js?v=1ff07424';

const URL_ = 'https://fyhcaqfrfsmwudffaxdx.supabase.co';
// Den här nyckeln är gjord för att ligga öppet; databasens regler styr vad en inloggad person når.
const KEY = 'sb_publishable_ndVM1YzYkOM9Ln49YatgvA_OSUcCK1w';
const FN = URL_ + '/functions/v1/ingest';
// Stilarna ligger bredvid appen och får samma ?v som filen själv, annars visar telefonen gamla data.
async function fetchStyles() {
  const version = new URL(import.meta.url).searchParams.get('v');
  const r = await fetch('stilar/stilar.json' + (version ? `?v=${version}` : ''));
  if (!r.ok) throw new Error('stilar ' + r.status);
  return r.json();
}
const demo = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('demo');

function real() {
  const sb = window.supabase.createClient(URL_, KEY);
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  async function all(query) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const page = ok(await query().range(from, from + 999));
      out.push(...page);
      if (page.length < 1000) return out;
    }
  }
  return {
    user: async () => (await sb.auth.getSession()).data.session?.user ?? null,
    signIn: async (email, password) => { ok(await sb.auth.signInWithPassword({ email, password })); },
    signOut: () => sb.auth.signOut({ scope: 'local' }),
    members: async () => ok(await sb.from('members').select('user_id,name')),
    artworks: () => all(() => sb.from('artworks').select('id,title,artist,url,image,price,width_cm,height_cm,size,genres,technique,styles,subjects,materials,look,available,sold,gone,crop,training').order('id')),
    groups: async () => ok(await sb.from('groups').select('id,name,owner,needed,price_min,price_max,sizes,only_unsold,changed_by,changed_at').order('id')),
    // value har bara de kolumner som ändrats: filtrets fyra, needed, eller båda.
    setFilter: async (id, value) => ok(await sb.from('groups').update(value).eq('id', id).select().single()),
    // Vilka som är med, bara i grupperna man själv är med i.
    groupMembers: () => all(() => sb.from('group_members').select('group_id,user_id').order('group_id').order('user_id')),
    allGroups: async () => ok(await sb.rpc('all_groups')),
    createGroup: async (group_name, invite) => ok(await sb.rpc('create_group', { group_name, invite })),
    joinGroup: async group_id => { ok(await sb.rpc('join_group', { group_id })); },
    leaveGroup: async group_id => { ok(await sb.rpc('leave_group', { group_id })); },
    about: async id => ok(await sb.from('artworks').select('about').eq('id', id).single()).about,
    scores: async () => ok(await sb.from('model_scores').select('day,likes,passes,profile,encoder,diff_low,diff_high').order('day', { ascending: false }).limit(1))[0] ?? null,
    swipes: () => all(() => sb.from('swipes').select('artwork_id,liked,reasons,created_at').order('created_at').order('artwork_id')),
    groupMatches: () => all(() => sb.rpc('group_matches').order('group_id').order('artwork_id')),
    styles: fetchStyles,
    // Bildvektorerna för de tavlor man har svarat på.
    vectors: async ids => {
      const out = [];
      for (let i = 0; i < ids.length; i += 200) out.push(...ok(await sb.from('vectors').select('artwork_id,v').in('artwork_id', ids.slice(i, i + 200))));
      return out;
    },
    // Svaren på stilbilder ligger för sig och rör aldrig swipes.
    styleSwipes: () => all(() => sb.from('style_swipes').select('picture,style,liked,created_at').order('created_at').order('picture')),
    styleSwipe: async (picture, style, liked) => { ok(await sb.from('style_swipes').upsert({ picture, style, liked, created_at: new Date().toISOString() })); },
    undoStyleSwipe: async picture => { ok(await sb.from('style_swipes').delete().eq('picture', picture)); },
    lastRun: async () => ok(await sb.from('runs').select('ran_at,ok,available,added').order('id', { ascending: false }).limit(1))[0],
    swipe: async (artwork_id, liked, control) => { ok(await sb.from('swipes').upsert({ artwork_id, liked, control, reasons: [], created_at: new Date().toISOString() })); },
    // Ett ändrat svar behåller sin tid, så att historiken och kontrollsvaren stämmer.
    change: async (id, liked) => { ok(await sb.from('swipes').update({ liked, reasons: [] }).eq('artwork_id', id)); },
    undo: async id => { ok(await sb.from('swipes').delete().eq('artwork_id', id)); },
    vapid: async () => (await (await fetch(FN + '/vapid')).json()).publicKey,
    saveSubscription: async s => { const j = s.toJSON(); ok(await sb.from('push_subscriptions').upsert({ endpoint: j.endpoint, ...j.keys })); },
    removeSubscription: async endpoint => { ok(await sb.from('push_subscriptions').delete().eq('endpoint', endpoint)); },
    testPush: async () => {
      const token = (await sb.auth.getSession()).data.session?.access_token;
      const r = await fetch(FN + '/test', { method: 'POST', headers: { authorization: 'Bearer ' + token } });
      if (!r.ok) throw new Error('test ' + r.status);
      return (await r.json()).sent;
    },
  };
}

// demo.json saknar motiv och material: påhittade men fasta ur id, så att kategorierna går att prova.
function invented(a) {
  const pick = (key, n) => { const { values } = CATEGORIES.find(c => c.key === key); return values[n % values.length][0]; };
  return { ...a, subjects: a.subjects ?? [pick('subject', a.id)], materials: a.materials ?? [pick('material', a.id % 7)] };
}

// En påhittad men fast bildvektor ur id, i samma form som de riktiga.
function inventedVector(id) {
  let x = (id * 2654435761) >>> 0 || 1;
  return btoa(String.fromCharCode(...Array.from({ length: 768 }, () => {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x & 255;
  })));
}

// Bara för att prova sidan lokalt, utan konto: http://localhost:4173/?demo
function fake() {
  const sw = new Map(), styleSw = new Map();
  // ?demo&ensam visar en person som inte är ihopkopplad med någon.
  const alone = new URLSearchParams(location.search).has('ensam');
  const fail = () => { if (window.failNext) { window.failNext = false; throw new Error('demo'); } };
  const people = [['jag', 'Demo'], ['du', 'Maria'], ['p', 'Patrik'], ['a', 'Alex']].slice(0, alone ? 1 : 4).map(([user_id, name]) => ({ user_id, name }));
  // De andras påhittade ja, fasta ur id.
  const likes = { du: id => id % 2 === 1, p: id => id % 3 === 0, a: id => id % 5 === 0 };
  const made = (id, name, members, invited = false, owner = null) => ({ id, name, owner, members, invited, needed: 2,
    price_min: 4000, price_max: 10000, sizes: ['large', 'oversized'], only_unsold: true, changed_by: null, changed_at: null });
  let groups = [made(1, 'Bara jag', ['jag'], false, 'jag'), ...(alone ? [] : [
    made(2, 'Demo och Maria', ['jag', 'du']), made(3, 'Sommarstugan', ['jag', 'du', 'p']),
    made(4, 'Patriks vardagsrum', ['p'], true), made(5, 'Kontoret', ['a'])])];
  const find = id => groups.find(g => g.id === id);
  const mine = () => groups.filter(g => g.members.includes('jag'));
  const row = ({ members, invited, ...g }) => ({ ...g });
  return {
    user: async () => ({ id: 'jag' }), signOut: async () => {}, members: async () => people,
    artworks: async () => (await (await fetch('demo.json')).json()).map(invented),
    // Demotavlornas id står in för tavlorna i databasen, så att alla stilar har bilder.
    styles: async () => {
      const [styles, arts] = await Promise.all([fetchStyles(), (await fetch('demo.json')).json()]);
      let used = 0;
      return styles.map(s => {
        if (!s.pictures.some(p => p.art != null)) return s;
        const pictures = s.pictures.slice(0, arts.length).map((p, i) => ({ art: arts[(used + i) % arts.length].id }));
        used += pictures.length;
        return { ...s, pictures };
      });
    },
    vectors: async ids => ids.map(id => ({ artwork_id: id, v: inventedVector(id) })),
    styleSwipes: async () => [...styleSw].map(([picture, s]) => ({ picture, ...s })),
    styleSwipe: async (picture, style, liked) => { fail(); styleSw.set(picture, { style, liked }); },
    undoStyleSwipe: async picture => { fail(); styleSw.delete(picture); },
    groups: async () => mine().map(row),
    setFilter: async (id, value) => { fail(); return row(Object.assign(find(id), value, { changed_by: 'jag', changed_at: new Date().toISOString() })); },
    groupMembers: async () => mine().flatMap(g => g.members.map(user_id => ({ group_id: g.id, user_id }))),
    allGroups: async () => groups.filter(g => g.owner === null).map(g => ({ id: g.id, name: g.name, invited: g.invited, joined: g.members.includes('jag') })),
    createGroup: async (name, invite) => {
      fail();
      const id = Math.max(...groups.map(g => g.id)) + 1;
      groups.push(made(id, name.trim(), ['jag']));
      return id;
    },
    joinGroup: async id => { fail(); const g = find(id); g.members.push('jag'); g.invited = false; },
    leaveGroup: async id => {
      fail();
      const g = find(id);
      g.members = g.members.filter(x => x !== 'jag');
      g.needed = Math.max(2, Math.min(g.needed, g.members.length));
      if (!g.members.length) groups = groups.filter(x => x !== g);
    },
    about: async id => (await (await fetch('demo.json')).json()).find(a => a.id === id)?.about,
    scores: async () => ({ day: '2026-12-29', likes: 42, passes: 61, profile: 0.66, encoder: 0.71, diff_low: -0.02, diff_high: 0.12 }),
    swipes: async () => [...sw].map(([artwork_id, s]) => ({ artwork_id, ...s })),
    groupMatches: async () => mine().filter(g => g.owner === null).flatMap(g => [...sw].filter(([, s]) => s.liked).map(([id]) => (
      { group_id: g.id, artwork_id: id, people: g.members.filter(x => likes[x]?.(id)) })).filter(r => r.people.length && r.people.length + 1 >= g.needed)),
    lastRun: async () => ({ ran_at: new Date().toISOString(), ok: true, available: 117, added: 5 }),
    swipe: async (id, liked, control) => { fail(); sw.set(id, { liked, control, reasons: [] }); },
    change: async (id, liked) => { fail(); sw.set(id, { liked, reasons: [] }); },
    undo: async id => { sw.delete(id); },
  };
}
export const api = demo ? fake() : real();
