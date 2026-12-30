import { CATEGORIES } from './categories.js?v=91d209c1';

const URL_ = 'https://fyhcaqfrfsmwudffaxdx.supabase.co';
// Den här nyckeln är gjord för att ligga öppet; databasens regler styr vad en inloggad person når.
const KEY = 'sb_publishable_ndVM1YzYkOM9Ln49YatgvA_OSUcCK1w';
const FN = URL_ + '/functions/v1/ingest';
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
    groups: async () => ok(await sb.from('groups').select('id,name,owner,price_min,price_max,sizes,only_unsold,changed_by,changed_at').order('id')),
    setFilter: async (id, { price_min, price_max, sizes, only_unsold }) =>
      ok(await sb.from('groups').update({ price_min, price_max, sizes, only_unsold }).eq('id', id).select().single()),
    about: async id => ok(await sb.from('artworks').select('about').eq('id', id).single()).about,
    scores: async () => ok(await sb.from('model_scores').select('day,likes,passes,profile,encoder,diff_low,diff_high').order('day', { ascending: false }).limit(1))[0] ?? null,
    swipes: () => all(() => sb.from('swipes').select('artwork_id,liked,reasons,created_at').order('created_at').order('artwork_id')),
    matches: async () => ok(await sb.rpc('my_matches')),
    lastRun: async () => ok(await sb.from('runs').select('ran_at,ok,available,added').order('id', { ascending: false }).limit(1))[0],
    swipe: async (artwork_id, liked, control) => { ok(await sb.from('swipes').upsert({ artwork_id, liked, control, reasons: [], created_at: new Date().toISOString() })); },
    // Ett ändrat svar behåller sin tid, så att historiken och kontrollsvaren stämmer.
    change: async (id, liked) => { ok(await sb.from('swipes').update({ liked, reasons: [] }).eq('artwork_id', id)); },
    setReasons: async (id, reasons) => { ok(await sb.from('swipes').update({ reasons }).eq('artwork_id', id)); },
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

// Bara för att prova sidan lokalt, utan konto: http://localhost:4173/?demo
function fake() {
  const sw = new Map();
  // ?demo&ensam visar en person som inte är ihopkopplad med någon.
  const alone = new URLSearchParams(location.search).has('ensam');
  const fail = () => { if (window.failNext) { window.failNext = false; throw new Error('demo'); } };
  const group = { id: 1, name: alone ? 'Bara jag' : 'Demo och Partner', owner: alone ? 'jag' : null,
    price_min: 4000, price_max: 10000, sizes: ['large', 'oversized'], only_unsold: true, changed_by: null, changed_at: null };
  return {
    user: async () => ({ id: 'jag' }), signOut: async () => {}, members: async () => [{ user_id: 'jag', name: 'Demo' }, { user_id: 'du', name: 'Partner' }].slice(0, alone ? 1 : 2),
    artworks: async () => (await (await fetch('demo.json')).json()).map(invented),
    groups: async () => [{ ...group }],
    setFilter: async (id, value) => { fail(); return { ...Object.assign(group, value, { changed_by: 'jag', changed_at: new Date().toISOString() }) }; },
    about: async id => (await (await fetch('demo.json')).json()).find(a => a.id === id)?.about,
    scores: async () => ({ day: '2026-12-29', likes: 42, passes: 61, profile: 0.66, encoder: 0.71, diff_low: -0.02, diff_high: 0.12 }),
    swipes: async () => [...sw].map(([artwork_id, s]) => ({ artwork_id, ...s })),
    matches: async () => [...sw].filter(([id, s]) => !alone && s.liked && id % 2).map(([id]) => id),
    lastRun: async () => ({ ran_at: new Date().toISOString(), ok: true, available: 117, added: 5 }),
    swipe: async (id, liked, control) => { fail(); sw.set(id, { liked, control, reasons: [] }); },
    change: async (id, liked) => { fail(); sw.set(id, { liked, reasons: [] }); },
    setReasons: async (id, reasons) => { fail(); if (sw.has(id)) sw.get(id).reasons = reasons; },
    undo: async id => { sw.delete(id); },
  };
}
export const api = demo ? fake() : real();
