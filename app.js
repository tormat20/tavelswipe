import { api } from './api.js';
import { train, rank } from './taste.js';
import { tasteMap, summary, REASONS } from './map.js';

const $ = id => document.getElementById(id);
const kr = n => n.toLocaleString('sv-SE') + ' kr';
const small = matchMedia('(prefers-reduced-motion: reduce)').matches;

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(k => k != null));
  return e;
}
let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3200);
}

let arts = new Map(), swipes = new Map(), matches = new Set(), queue = [], history = [], reasons = new Map(), askId = null, view = 'swipe', lastRun = null, busy = false, training = false;

const samples = () => [...swipes].filter(([id]) => arts.has(id))
  .map(([id, liked]) => ({ art: arts.get(id), liked, reasons: reasons.get(id) ?? [] }));
// keep: tavlan som redan syns bakom den översta ska inte bytas ut när ordningen räknas om.
// Köpbara ligger alltid före träningstavlorna.
function rerank(keep) {
  const weights = train(samples());
  const left = [...arts.values()].filter(a => !swipes.has(a.id) && a !== keep);
  const n = swipes.size + (keep ? 1 : 0);
  queue = rank(weights, left.filter(a => a.available), n);
  if (training) queue.push(...rank(weights, left.filter(a => !a.available), n + queue.length));
  if (keep) queue.unshift(keep);
}
const unseen = available => [...arts.values()].filter(a => !!a.available === available && !swipes.has(a.id));

// crop är [topp, höger, botten, vänster] i originalpixlar: rummet runt tavlan skärs bort.
const cropped = a => a.crop?.length === 4;
const imageUrl = (a, width) => `https://artistarena.co/cdn-cgi/image/${cropped(a) ? `trim=${a.crop.join(';')},` : ''}width=${width},format=auto/${a.image}`;
function picture(a, width) {
  const img = el('img', { alt: `${a.title} av ${a.artist}`, draggable: false });
  img.onerror = () => { img.onerror = null; img.src = a.image; };
  img.src = imageUrl(a, width);
  return img;
}
const link = (a, ...kids) => el('a', { href: a.url.startsWith('https://artistarena.co/') ? a.url : '#', target: '_blank', rel: 'noopener' }, ...kids);
const size = a => a.width_cm && a.height_cm ? `${a.width_cm} × ${a.height_cm} cm` : '';

function card(a, top) {
  const extra = el('div', { className: 'extra', hidden: true },
    a.technique && el('p', {}, 'Teknik: ' + a.technique),
    a.styles?.length ? el('p', {}, 'Stil: ' + a.styles.join(', ')) : null,
    a.about && el('p', {}, a.about));
  const more = el('button', { type: 'button', textContent: 'Mer om tavlan', onclick: () => {
    extra.hidden = !extra.hidden;
    if (!extra.hidden && cropped(a) && !extra.querySelector('img'))
      extra.append(picture({ ...a, crop: null }, 1000), el('p', { className: 'by', textContent: 'Fotot i sin helhet' }));
    more.textContent = extra.hidden ? 'Mer om tavlan' : 'Visa mindre';
  } });
  const c = el('article', { className: 'card' + (top ? ' top' : '') + (a.available ? '' : ' train') },
    a.available ? null : el('span', { className: 'tag', textContent: a.sold ? 'Träning, såld' : 'Träning, utanför budget' }),
    el('span', { className: 'stamp y', textContent: 'Ja' }), el('span', { className: 'stamp n', textContent: 'Nej' }),
    el('figure', {}, picture(a, 1000)),
    el('div', { className: 'info' },
      el('h2', { textContent: a.title }), el('p', { className: 'by', textContent: a.artist }),
      el('div', { className: 'facts' }, el('b', { textContent: kr(a.price) }), el('span', { textContent: size(a) })),
      el('div', { className: 'links' }, more, link(a, 'Visa hos Artist Arena')), extra));
  if (top) drag(c); else c.inert = true;
  return c;
}

function drag(c) {
  let start = null, dx = 0;
  const [yes, no] = c.querySelectorAll('.stamp');
  const move = x => {
    dx = x;
    c.style.transform = `translateX(${x}px) rotate(${x / 28}deg)`;
    yes.style.opacity = Math.max(0, Math.min(1, (x - 20) / 70));
    no.style.opacity = Math.max(0, Math.min(1, (-x - 20) / 70));
  };
  c.addEventListener('pointerdown', e => {
    if (busy || e.button || e.target.closest('a,button')) return;
    start = { x: e.clientX, t: e.timeStamp };
    c.classList.remove('moving');
    c.setPointerCapture(e.pointerId);
  });
  c.addEventListener('pointermove', e => { if (start) move(e.clientX - start.x); });
  const end = e => {
    if (!start) return;
    const fast = Math.abs(dx) > 40 && Math.abs(dx) / (e.timeStamp - start.t) > 0.6;
    start = null;
    if (e.type === 'pointerup' && (fast || Math.abs(dx) > Math.min(120, c.offsetWidth * 0.28))) return decide(dx > 0);
    c.classList.add('moving');
    move(0);
  };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
}

function drawStack() {
  const stack = $('stack');
  if (!queue.length) {
    const n = training ? 0 : unseen(false).length;
    stack.replaceChildren(el('div', { className: 'empty' }, el('h2', { textContent: 'Du har sett alla tavlor' }),
      el('p', { textContent: 'Nya tavlor kollas en gång om dagen. Slå på notiser i inställningarna så får du veta.' }),
      n ? el('button', { type: 'button', className: 'main', textContent: 'Träna smaken', onclick: () => {
        training = true;
        rerank();
        drawStack();
      } }) : null,
      n ? el('p', { textContent: `${n} tavlor som är sålda eller utanför er budget. De går inte att köpa, men dina svar gör förslagen bättre.` }) : null));
  } else stack.replaceChildren(...[queue[1] && card(queue[1], false), card(queue[0], true)].filter(Boolean));
  for (const a of queue.slice(2, 4)) new Image().src = imageUrl(a, 1000);
  $('yes').disabled = $('no').disabled = !queue.length;
  $('undo').disabled = !history.length;
  counts();
}
function counts() {
  $('n-swipe').textContent = queue.filter(a => a.available).length || '';
  $('n-liked').textContent = [...swipes].filter(([id, liked]) => liked && !arts.get(id)?.training).length || '';
  $('n-matches').textContent = [...matches].filter(id => !arts.get(id)?.training).length || '';
}

async function decide(liked) {
  if (busy || !queue.length) return;
  busy = true;
  closeAsk();
  const a = queue[0], c = $('stack').querySelector('.top');
  c.querySelector(liked ? '.y' : '.n').style.opacity = 1;
  c.classList.add('moving');
  c.style.transform = `translateX(${liked ? 130 : -130}%) rotate(${liked ? 14 : -14}deg)`;
  try {
    await Promise.all([api.swipe(a.id, liked), new Promise(r => setTimeout(r, small ? 0 : 230))]);
    swipes.set(a.id, liked);
    reasons.delete(a.id);
    history.push(a.id);
    rerank(queue[1]);
    if (liked) {
      checkMatch(a);
      if ([...swipes.values()].filter(Boolean).length % 5 === 0) openAsk(a);
    }
  } catch {
    toast('Kunde inte spara. Kolla nätet och försök igen.');
  }
  busy = false;
  drawStack();
}
function closeAsk() {
  askId = null;
  $('ask').hidden = true;
  $('ask').replaceChildren();
}
function openAsk(a) {
  askId = a.id;
  const chosen = new Set();
  const chips = Object.entries(REASONS).map(([key, text]) => {
    const b = el('button', { type: 'button', textContent: text, onclick: () => {
      if (!chosen.delete(key)) chosen.add(key);
      b.setAttribute('aria-pressed', chosen.has(key));
    } });
    b.setAttribute('aria-pressed', 'false');
    return b;
  });
  const save = el('button', { type: 'button', className: 'main', textContent: 'Spara', onclick: async () => {
    save.disabled = true;
    const picked = [...chosen];
    try {
      await api.setReasons(a.id, picked);
      if (swipes.get(a.id)) reasons.set(a.id, picked);
      if (askId === a.id) closeAsk();
    } catch {
      save.disabled = false;
      toast('Kunde inte spara. Kolla nätet och försök igen.');
    }
  } });
  $('ask').replaceChildren(el('div', { className: 'head' }, picture(a, 200),
      el('h2', { id: 'ask-title', textContent: `Vad gillade du med ${a.title}?` })),
    el('div', { className: 'chips' }, ...chips),
    el('div', { className: 'actions' }, el('button', { type: 'button', textContent: 'Hoppa över', onclick: closeAsk }), save));
  $('ask').hidden = false;
}
async function checkMatch(a) {
  try {
    matches = new Set(await api.matches());
    counts();
    if (matches.has(a.id) && !a.training) toast(`Matchning! Ni gillar båda ${a.title}.`);
  } catch { /* visas nästa gång matchningarna hämtas */ }
}
async function undo() {
  if (busy || !history.length) return;
  busy = true;
  const id = history.at(-1);
  try {
    await api.undo(id);
    history.pop();
    swipes.delete(id);
    reasons.delete(id);
    matches.delete(id);
    closeAsk();
    rerank(arts.get(id));
  } catch { toast('Kunde inte ångra. Försök igen.'); }
  busy = false;
  drawStack();
}

function drawList() {
  const isMatch = view === 'matches';
  const list = [...swipes].filter(([id, l]) => l && arts.has(id) && !arts.get(id).training && (!isMatch || matches.has(id))).map(([id]) => arts.get(id)).reverse()
    .sort((a, b) => b.available - a.available);
  if (!list.length) {
    return $('list').replaceChildren(el('div', { className: 'empty' },
      el('h2', { textContent: isMatch ? 'Inga matchningar än' : 'Inga gillade tavlor än' }),
      el('p', { textContent: isMatch ? 'Här hamnar tavlor som ni båda har swipeat höger på.' : 'Swipea höger på en tavla så sparas den här.' })));
  }
  $('list').replaceChildren(el('div', { className: 'grid' }, ...list.map(a => {
    const pic = link(a, picture(a, 400), a.available ? null : el('span', { className: 'off', textContent: a.sold ? 'Såld' : 'Inte till salu' }));
    pic.className = 'pic';
    return el('article', { className: 'tile' + (a.available ? '' : ' gone') }, pic,
      el('div', {}, el('h3', { textContent: a.title }), el('p', { textContent: a.artist }), el('p', { textContent: `${kr(a.price)}, ${size(a)}` })),
      el('button', { type: 'button', textContent: 'Ta bort', onclick: async () => {
        try {
          await api.swipe(a.id, false);
          swipes.set(a.id, false); reasons.delete(a.id); matches.delete(a.id);
          if (askId === a.id) closeAsk();
          history = history.filter(x => x !== a.id);
          rerank(queue[0]); drawStack(); drawList();
        } catch { toast('Kunde inte ta bort. Försök igen.'); }
      } }));
  })));
}

const listFormat = new Intl.ListFormat('sv');
function traitRow(t) {
  const sure = t.confidence >= 0.5;
  const level = t.confidence >= 0.75 ? 'tydligt' : sure ? 'ganska tydligt' : 'vet inte än';
  const side = t.lean > 0 ? t.high : t.low;
  const where = Math.abs(t.lean) < 0.1 ? 'mitt emellan' : Math.abs(t.lean) < 0.5 ? `lutar lite mot ${side}` : `lutar mot ${side}`;
  const dot = el('span', { className: 'dot' });
  dot.style.left = `${(t.lean + 1) * 50}%`;
  const shown = [
    el('div', { className: 'ends' }, el('span', { textContent: t.low }), el('span', { textContent: t.high })),
    el('div', { className: 'track' }, dot),
    el('p', { textContent: level }),
  ];
  for (const e of shown) e.setAttribute('aria-hidden', 'true');
  return el('li', { className: sure ? '' : 'unsure' },
    el('span', { className: 'sr', textContent: `${t.low} eller ${t.high}: ${where}, ${level}.` }), ...shown);
}
function drawTaste() {
  const map = tasteMap(samples()), strong = summary(map);
  const yes = [...swipes.values()].filter(Boolean).length;
  const enough = t => t.likes >= 5 && t.passes >= 5;
  const rows = map.filter(enough), unknown = map.filter(t => !enough(t));
  $('taste').replaceChildren(...[
    el('h2', { textContent: 'Din smak' }),
    el('p', { textContent: strong.length ? `Du dras mot ${listFormat.format(strong)}.`
      : `Vi vet inte än. Kartan växer mest av dina ja, så sikta på omkring 40. Hittills: ${yes} ja och ${swipes.size - yes} nej.` }),
    rows.length ? el('ul', {}, ...rows.map(traitRow)) : null,
    unknown.length ? el('p', { className: 'unknown', textContent: `För lite underlag än: ${unknown.map(t => `${t.low} eller ${t.high}`).join('; ')}.` }) : null,
  ].filter(Boolean));
}

const ios = /iPhone|iPad/.test(navigator.userAgent);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const subscription = async () => canPush ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null;

async function drawMore() {
  const days = lastRun ? (Date.now() - new Date(lastRun.ran_at)) / 864e5 : 0;
  $('run').textContent = !lastRun ? 'Ingen koll har körts än.'
    : `${new Date(lastRun.ran_at).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' })}: ` +
      (lastRun.ok ? `${lastRun.available} tavlor passar er, ${lastRun.added} nya.` : 'kollen misslyckades.') +
      (days > 2 ? ' Datorn har inte kollat på flera dagar.' : '');
  const on = canPush && Notification.permission === 'granted' && await subscription();
  $('push').hidden = !canPush || Notification.permission === 'denied';
  $('push').textContent = on ? 'Stäng av notiser' : 'Slå på notiser';
  $('push').dataset.on = on ? '1' : '';
  $('push-test').hidden = !on;
  $('push-text').textContent = on ? 'Notiser är på för den här enheten.'
    : !canPush && ios && !standalone ? 'Öppna sidan i Safari, tryck på Dela och välj Lägg till på hemskärmen. Öppna sedan appen därifrån för att slå på notiser.'
    : !canPush ? 'Den här webbläsaren stöder inte notiser.'
    : Notification.permission === 'denied' ? 'Notiser är blockerade. Tillåt dem i telefonens inställningar för Tavelswipe.'
    : 'Få en notis de dagar det finns nya tavlor.';
}
async function togglePush() {
  $('push').disabled = true;
  try {
    if ($('push').dataset.on) {
      const s = await subscription();
      await api.removeSubscription(s.endpoint);
      await s.unsubscribe();
    } else if (await Notification.requestPermission() === 'granted') {
      const reg = await navigator.serviceWorker.ready;
      const key = Uint8Array.from(atob((await api.vapid()).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      await api.saveSubscription(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
    }
  } catch (e) { console.error(e); toast('Det gick inte att ändra notiserna. Försök igen.'); }
  $('push').disabled = false;
  drawMore();
}

function show(v) {
  view = v;
  document.querySelectorAll('nav button').forEach(b => b.dataset.view === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $('swipe').hidden = v !== 'swipe';
  $('list').hidden = v !== 'liked' && v !== 'matches';
  $('taste').hidden = v !== 'taste';
  $('more').hidden = v !== 'more';
  if (v === 'more') drawMore();
  else if (v === 'taste') drawTaste();
  else if (v !== 'swipe') {
    drawList();
    api.matches().then(m => { matches = new Set(m); counts(); if (view === v) drawList(); }).catch(() => {});
  }
}

let loadedAt = 0;
async function load() {
  const [members, a, s, m, r] = await Promise.all([api.members(), api.artworks(), api.swipes(), api.matches(), api.lastRun()]);
  if (!members.length) throw Object.assign(new Error('ej medlem'), { notMember: true });
  const current = queue[0]?.id;
  arts = new Map(a.map(x => [x.id, x]));
  swipes = new Map(s.map(x => [x.artwork_id, x.liked]));
  reasons = new Map(s.map(x => [x.artwork_id, x.reasons ?? []]));
  if (askId !== null && !swipes.get(askId)) closeAsk();
  matches = new Set(m);
  lastRun = r;
  loadedAt = Date.now();
  const keep = arts.get(current);
  // Ett träningskort får vika för en ny köpbar tavla.
  rerank(keep && !swipes.has(current) && (keep.available || (training && !unseen(true).length)) ? keep : undefined);
}
async function start() {
  $('login').hidden = true;
  $('loading').hidden = false;
  $('loading').textContent = 'Hämtar tavlor …';
  try {
    if (!await api.user()) { $('loading').hidden = true; $('login').hidden = false; return; }
    await load();
    $('loading').hidden = true;
    $('app').hidden = false;
    drawStack();
    show('swipe');
  } catch (e) {
    console.error(e);
    $('loading').replaceChildren(e.notMember ? 'Kontot är inte kopplat till er lista än.' : 'Kunde inte hämta tavlorna.', ' ',
      el('button', { type: 'button', textContent: 'Försök igen', onclick: start }),
      el('button', { type: 'button', textContent: 'Logga ut', onclick: async () => { await api.signOut(); location.reload(); } }));
  }
}
async function refresh() {
  if ($('app').hidden || busy) return;
  try { await load(); drawStack(); show(view); } catch { /* behåll det som visas */ }
}

document.querySelectorAll('nav button').forEach(b => { b.onclick = () => show(b.dataset.view); });
$('yes').onclick = () => decide(true);
$('no').onclick = () => decide(false);
$('undo').onclick = undo;
$('push').onclick = togglePush;
$('push-test').onclick = async () => {
  try { toast(await api.testPush() ? 'Testnotis skickad.' : 'Ingen enhet tog emot notisen.'); } catch { toast('Testnotisen kunde inte skickas.'); }
};
$('logout').onclick = async () => {
  const s = await subscription();
  if (s) { await api.removeSubscription(s.endpoint).catch(() => {}); await s.unsubscribe(); }
  await api.signOut();
  location.reload();
};
$('login').onsubmit = async e => {
  e.preventDefault();
  const b = e.submitter ?? $('login').querySelector('button');
  b.disabled = true;
  $('login-error').textContent = '';
  try { await api.signIn($('email').value.trim(), $('password').value); $('password').value = ''; await start(); }
  catch (err) { $('login-error').textContent = err.status === 400 ? 'Fel e-post eller lösenord.' : 'Kunde inte logga in. Försök igen.'; }
  b.disabled = false;
};
addEventListener('keydown', e => {
  if (view !== 'swipe' || $('app').hidden || e.target.closest('input') || e.repeat) return;
  if (e.key === 'ArrowRight') decide(true);
  if (e.key === 'ArrowLeft') decide(false);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - loadedAt > 10 * 60e3) refresh(); });
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(console.error);
  navigator.serviceWorker.addEventListener('message', refresh);
}
start();
