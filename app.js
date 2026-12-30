import { api } from './api.js?v=554f18e9';
import { train, rank, trainingOrder } from './taste.js?v=554f18e9';
import { tasteMap, summary, REASONS } from './map.js?v=554f18e9';
import * as rounds from './rounds.js?v=554f18e9';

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

let arts = new Map(), swipes = new Map(), matches = new Set(), queue = [], history = [], reasons = new Map(), askId = null, view = 'swipe', lastRun = null, busy = false;
// mode: 'buy' (inom filtret) eller 'train' (utanför). Varje läge har sin egen runda.
let mode = null, round = null, userId = null, partner = '', answeredIn = new Map();
let myName = '', saving = 0;
const filter = { liked: 'in', matches: 'in', history: 'all' };
const modeOf = a => a.available ? 'buy' : 'train';
function readRounds() {
  let kept;
  try { kept = JSON.parse(localStorage.getItem(`rounds:${userId}`)); } catch { /* trasigt värde: börja om */ }
  const valid = r => Number.isInteger(r?.n) && Number.isInteger(r.yes) && r.yes >= 0 && r.n >= r.yes;
  const one = r => valid(r) ? { n: r.n, yes: r.yes } : rounds.empty();
  return { buy: one(kept?.buy), train: one(kept?.train) };
}
function setRound(m, r) {
  round[m] = r;
  try { localStorage.setItem(`rounds:${userId}`, JSON.stringify(round)); } catch { /* gäller tills appen stängs */ }
}
// Kön rymmer alla osedda i läget, så dess längd är hur många som är kvar.
const hasCard = () => queue.length > 0 && !rounds.done(round[mode], queue.length);
// Sidan får inte laddas om medan något sparas.
async function saved(work) {
  saving++;
  try { return await work; } finally { saving--; }
}

const samples = () => [...swipes].filter(([id]) => arts.has(id))
  .map(([id, liked]) => ({ art: arts.get(id), liked, reasons: reasons.get(id) ?? [] }));
// keep: tavlan som redan syns bakom den översta ska inte bytas ut när ordningen räknas om.
// Kön innehåller bara det valda lägets verk.
function rerank(keep) {
  const weights = train(samples());
  const left = unseen(mode === 'buy').filter(a => a !== keep);
  const n = swipes.size + (keep ? 1 : 0);
  queue = (mode === 'buy' ? rank : trainingOrder)(weights, left, n);
  if (keep) queue.unshift(keep);
}
const unseen = available => [...arts.values()].filter(a => !!a.available === available && !swipes.has(a.id));

// crop är [topp, höger, botten, vänster] i originalpixlar: rummet runt tavlan skärs bort.
const cropped = a => a.crop?.length === 4;
const imageUrl = (a, width) => `https://artistarena.co/cdn-cgi/image/${cropped(a) ? `trim=${a.crop.join(';')},` : ''}width=${width},format=auto/${a.image}`;
function picture(a, width, loading = 'eager') {
  const img = el('img', { alt: `${a.title} av ${a.artist}`, draggable: false, loading });
  img.onerror = () => { img.onerror = null; img.src = a.image; };
  img.src = imageUrl(a, width);
  return img;
}
const link = (a, ...kids) => el('a', { href: a.url.startsWith('https://artistarena.co/') ? a.url : '#', target: '_blank', rel: 'noopener' }, ...kids);
const size = a => a.width_cm && a.height_cm ? `${a.width_cm} × ${a.height_cm} cm` : '';

// Varför ett verk inte går att köpa.
const why = a => a.sold ? 'Såld' : !['large', 'oversized'].includes(a.size) ? 'Mindre format' : 'Utanför budget';

const icon = id => $(id).content.firstElementChild.cloneNode(true);

// Panelen med allt om tavlan. Beskrivningen och hela fotot hämtas först när den öppnas.
function details(a, close) {
  const about = el('p', { hidden: true });
  let fetched = false;
  const shut = el('button', { type: 'button', className: 'shut', ariaLabel: 'Stäng', onclick: close }, icon('icon-close'));
  const sheet = el('section', { className: 'sheet', id: `about-${a.id}`, inert: true },
    el('div', { className: 'head' }, el('h2', { textContent: a.title }), shut),
    el('p', { className: 'by', textContent: a.artist }),
    el('div', { className: 'facts' }, el('b', { textContent: kr(a.price) }), el('span', { textContent: size(a) })),
    a.available ? null : el('p', { textContent: `Utanför filter: ${why(a).toLowerCase()}` }),
    a.technique ? el('p', { textContent: 'Teknik: ' + a.technique }) : null,
    a.styles?.length ? el('p', { textContent: 'Stil: ' + a.styles.join(', ') }) : null,
    about);
  const foot = link(a, 'Visa hos Artist Arena');
  sheet.append(foot);
  const fill = () => {
    if (!fetched) {
      fetched = true;
      api.about(a.id).then(text => {
        about.textContent = text ?? '';
        about.hidden = !text;
      }).catch(() => { fetched = false; });
    }
    if (cropped(a) && !sheet.querySelector('img'))
      foot.before(picture({ ...a, crop: null }, 1000), el('p', { className: 'by', textContent: 'Fotot i sin helhet' }));
  };
  return { sheet, fill };
}

function card(a, top) {
  const name = el('button', { type: 'button', className: 'name', ariaLabel: `Om ${a.title}` },
    el('span', { textContent: a.title }), icon('icon-info'));
  const toggle = open => {
    // Fokus ska inte bli kvar i en stängd panel.
    if (!open && sheet.contains(document.activeElement)) name.focus({ preventScroll: true });
    if (open) fill();
    c.classList.toggle('open', open);
    sheet.inert = !open;
    name.setAttribute('aria-expanded', open);
  };
  const { sheet, fill } = details(a, () => toggle(false));
  name.setAttribute('aria-expanded', 'false');
  name.setAttribute('aria-controls', sheet.id);
  const c = el('article', { className: 'card' + (top ? ' top' : '') },
    el('span', { className: 'stamp y', textContent: 'Ja' }), el('span', { className: 'stamp n', textContent: 'Nej' }),
    el('figure', {}, picture(a, 1000), name),
    el('div', { className: 'clip' }, sheet));
  c.close = () => toggle(false);
  if (top) drag(c, () => toggle(!c.classList.contains('open'))); else c.inert = true;
  return c;
}

// Under 8 px är ett tryck (öppnar eller stänger panelen), mer än så är ett drag (svarar).
function drag(c, tap) {
  let start = null, dx = 0, moved = false;
  const [yes, no] = c.querySelectorAll('.stamp');
  const move = x => {
    dx = x;
    c.style.transform = `translateX(${x}px) rotate(${x / 28}deg)`;
    yes.style.opacity = Math.max(0, Math.min(1, (x - 20) / 70));
    no.style.opacity = Math.max(0, Math.min(1, (-x - 20) / 70));
  };
  c.addEventListener('pointerdown', e => {
    moved = false;
    if (busy || e.button || e.target.closest('.sheet')) return;
    start = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    dx = 0;
  });
  c.addEventListener('pointermove', e => {
    if (!start) return;
    // Knappen släpptes utanför kortet innan draget hann börja.
    if (!e.buttons) return end(e);
    const x = e.clientX - start.x;
    if (!moved) {
      if (Math.abs(x) < 8 && Math.abs(e.clientY - start.y) < 8) return;
      // Pekaren fångas först här, så att ett tryck får sitt klick på det som trycktes.
      moved = true;
      c.classList.remove('moving');
      c.classList.add('dragging');
      c.setPointerCapture(e.pointerId);
    }
    move(x);
  });
  const end = e => {
    if (!start) return;
    const fast = Math.abs(dx) > 40 && Math.abs(dx) / (e.timeStamp - start.t) > 0.6;
    start = null;
    if (!moved) return;
    c.classList.remove('dragging');
    if (e.type === 'pointerup' && (fast || Math.abs(dx) > Math.min(120, c.offsetWidth * 0.28))) return decide(dx > 0);
    c.classList.add('moving');
    move(0);
  };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
  // e.detail är 0 när klicket kommer från tangentbordet.
  c.addEventListener('click', e => {
    if (e.detail && moved) return;
    if (e.target.closest('figure')) tap();
  });
}

function emptyState(title, text, ...buttons) {
  return el('div', { className: 'empty' }, el('h2', { textContent: title }), text ? el('p', { textContent: text }) : null, ...buttons);
}
const button = (textContent, onclick, className = '') => el('button', { type: 'button', textContent, onclick, className });
function drawStack() {
  const stack = $('stack');
  if (!queue.length) {
    stack.replaceChildren(mode === 'buy'
      ? emptyState('Du har sett allt som går att köpa', 'Nya tavlor kollas en gång om dagen.',
        unseen(false).length ? button('Träna smaken', () => setMode('train'), 'main') : null)
      : emptyState('Du har svarat på alla'));
  } else if (!hasCard()) {
    const { n, yes } = round[mode];
    stack.replaceChildren(emptyState('Rundan är klar', `${n} svar, ${yes} ja.`,
      button('En runda till', () => { setRound(mode, rounds.empty()); drawStack(); }, 'main'),
      button('Se din smak', () => show('taste'))));
  } else {
    stack.replaceChildren(...[queue[1] && card(queue[1], false), card(queue[0], true)].filter(Boolean));
    for (const a of queue.slice(2, 4)) new Image().src = imageUrl(a, 1000);
  }
  $('yes').disabled = $('no').disabled = !hasCard();
  $('undo').disabled = !history.length;
  drawRound();
  counts();
}
function drawRound() {
  const left = queue.length, goal = rounds.goal(round[mode], left), n = Math.min(round[mode].n, goal);
  $('round').hidden = !left;
  $('round-fill').style.width = `${goal ? n / goal * 100 : 0}%`;
  $('round-text').textContent = `${n} av ${goal}`;
}
const number = v => v.toLocaleString('sv-SE');
function counts() {
  const buy = unseen(true).length, train = unseen(false).length;
  for (const [m, text, n] of [['buy', 'Inom filter', buy], ['train', 'Utanför filter', train]])
    $(`mode-${m}`).replaceChildren(el('span', { textContent: text + ' ' }), el('span', { className: 'count', textContent: `(${number(n)})` }));
  for (const m of ['buy', 'train']) $(`mode-${m}`).setAttribute('aria-pressed', m === mode);
  $('n-swipe').textContent = buy || '';
  $('n-matches').textContent = [...matches].filter(id => arts.has(id)).length || '';
}
function setMode(m) {
  // Ett svar som håller på att sparas hör till det gamla lägets kö.
  if (busy || m === mode) return;
  closeAsk();
  mode = m;
  rerank();
  drawStack();
}

async function decide(liked) {
  if (busy || !hasCard()) return;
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
    answeredIn.set(a.id, mode);
    setRound(mode, rounds.answer(round[mode], liked));
    // Med många svar räcker det att räkna om ordningen vart femte.
    if (swipes.size <= 300 || swipes.size % 5 === 0) rerank(queue[1]);
    else queue.shift();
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
      await saved(api.setReasons(a.id, picked));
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
    countFilters();
    if (matches.has(a.id)) toast(`Matchning! Ni gillar båda ${a.title}.`);
  } catch { /* visas nästa gång matchningarna hämtas */ }
}
async function undo() {
  if (busy || !history.length) return;
  busy = true;
  const id = history.at(-1);
  try {
    const liked = swipes.get(id);
    await api.undo(id);
    history.pop();
    const answered = answeredIn.get(id);
    if (answered) setRound(answered, rounds.undo(round[answered], liked));
    swipes.delete(id);
    reasons.delete(id);
    matches.delete(id);
    closeAsk();
    const back = arts.get(id);
    if (back) mode = modeOf(back);
    rerank(back);
  } catch { toast('Kunde inte ångra. Försök igen.'); }
  busy = false;
  drawStack();
}

function tile(a) {
  // Ett verk utan svar har inget att ändra.
  const seen = swipes.has(a.id);
  const answer = view === 'history' && seen ? el('span', { className: 'answer' }) : null;
  const pic = link(a, picture(a, 400, 'lazy'), a.available ? null : el('span', { className: 'off', textContent: why(a) }), answer);
  pic.className = 'pic';
  const change = el('button', { type: 'button' });
  const label = () => {
    const liked = swipes.get(a.id);
    change.textContent = liked ? 'Ändra till nej' : 'Ändra till ja';
    if (answer) answer.textContent = liked ? 'Ja' : 'Nej';
  };
  // Rutan ligger kvar efter ändringen, så att ett feltryck går att ångra.
  change.onclick = async () => {
    const liked = !swipes.get(a.id);
    change.disabled = true;
    try {
      await saved(api.change(a.id, liked));
      swipes.set(a.id, liked); reasons.delete(a.id); matches.delete(a.id);
      if (askId === a.id) closeAsk();
      history = history.filter(x => x !== a.id);
      rerank(queue[0]); drawStack(); label(); countFilters();
      if (liked) checkMatch(a);
    } catch { toast('Kunde inte spara. Kolla nätet och försök igen.'); }
    change.disabled = false;
  };
  label();
  return el('article', { className: 'tile' }, pic,
    el('div', {}, el('h3', { textContent: a.title }), el('p', { textContent: a.artist }), el('p', { textContent: `${kr(a.price)}, ${size(a)}` })),
    seen ? change : null);
}

// Samma gräns överallt: inom filtret är det som går att köpa (available), utanför är allt annat.
const BY_FILTER = [['in', 'Inom filter'], ['out', 'Utanför filter'], ['all', 'Alla']];
const CHOICES = {
  liked: BY_FILTER,
  matches: BY_FILTER,
  history: [['all', 'Alla svar'], ['yes', 'Ja'], ['no', 'Nej'], ['unseen', 'Inte sedda']],
};
const LEAD = {
  in: 'Osålda, stora och inom budgeten.',
  out: 'Sålda, mindre format eller utanför budgeten.',
  all: 'Allt du svarat ja på.',
};
const EMPTY = {
  liked: {
    in: ['Inget gillat inom filter', 'Här hamnar tavlor du gillat som går att köpa.'],
    out: ['Inget gillat utanför filter', 'Här hamnar tavlor du gillat som inte går att köpa.'],
    all: ['Inga gillade tavlor än', 'Swipea höger på en tavla så sparas den här.'],
  },
  matches: {
    in: ['Inga matchningar inom filter', 'Här hamnar tavlor som går att köpa och som ni båda gillat.'],
    out: ['Inga matchningar utanför filter', 'Här hamnar tavlor som inte går att köpa men som ni båda gillat.'],
    all: ['Inga matchningar än', 'Här hamnar tavlor som ni båda har swipeat höger på.'],
  },
  history: {
    all: ['Ingen historik än', 'Här hamnar alla dina ja och nej.'],
    yes: ['Inga ja än', 'Här hamnar tavlor du svarat ja på.'],
    no: ['Inga nej än', 'Här hamnar tavlor du svarat nej på.'],
    unseen: ['Du har sett alla', 'Det finns inga verk kvar att svara på.'],
  },
};
const inside = (a, key) => key === 'all' || !!a.available === (key === 'in');
// Nyast först: swipes ligger i den ordning svaren gavs. Inte sedda ligger i id-ordning.
function listed(v, key) {
  if (key === 'unseen') return [...arts.values()].filter(a => !swipes.has(a.id)).sort((a, b) => a.id - b.id);
  const answers = [...swipes].reverse().filter(([id]) => arts.has(id));
  const keep = v === 'history' ? ([, liked]) => key === 'all' || liked === (key === 'yes')
    : ([id, liked]) => liked && (v !== 'matches' || matches.has(id)) && inside(arts.get(id), key);
  return answers.filter(keep).map(([id]) => arts.get(id));
}
// Antalen kan ändras medan rutorna ligger kvar.
function countFilters() {
  for (const b of $('list').querySelectorAll('[data-filter]'))
    b.querySelector('.count').textContent = number(listed(view, b.dataset.filter).length);
}
function drawList() {
  const v = view, key = filter[v];
  if (v === 'matches' && !partner) {
    $('list').replaceChildren(emptyState('Inte ihopkopplad än', 'När du är ihopkopplad med någon hamnar tavlor ni båda gillar här.'));
    return;
  }
  const list = listed(v, key);
  if (v !== 'history') list.sort((a, b) => b.available - a.available);

  const choice = el('div', { className: 'seg filters', role: 'group', ariaLabel: 'Visa' },
    ...CHOICES[v].map(([k, text]) => {
      const b = el('button', { type: 'button', onclick: () => {
        filter[v] = k;
        drawList();
        $('list').querySelector(`[data-filter="${k}"]`).focus();
      } }, el('span', { textContent: text }), el('span', { className: 'count' }));
      b.dataset.filter = k;
      b.setAttribute('aria-pressed', k === key);
      return b;
    }));
  const seen = [...swipes.keys()].filter(id => arts.has(id)).length;
  const lead = el('p', { className: 'lead', textContent: v === 'matches' ? `Tavlor som både du och ${partner} gillat.`
    : v === 'history' ? `Du har sett ${number(seen)} av ${number(arts.size)} verk.` : LEAD[key] });
  const grid = el('div', { className: 'grid' });
  let shown = 0;
  const more = el('button', { type: 'button', className: 'fler', textContent: 'Visa fler', onclick: () => add() });
  const add = () => {
    grid.append(...list.slice(shown, shown += 40).map(tile));
    more.hidden = shown >= list.length;
  };
  add();
  // I historiken står meningen överst, annars under valet den förklarar.
  const head = v === 'history' ? [lead, choice] : [choice, lead];
  $('list').replaceChildren(...head, ...(list.length ? [grid, more] : [emptyState(...EMPTY[v][key])]));
  countFilters();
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
  const title = el('h2', { textContent: !myName ? 'Din smak' : `${myName}${/[sxz]$/i.test(myName) ? '' : 's'} smak` });
  $('taste').replaceChildren(...[
    title,
    el('p', { textContent: strong.length ? `Du dras mot ${listFormat.format(strong)}.`
      : `Vi vet inte än. Kartan växer mest av dina ja, så sikta på omkring 40. Hittills: ${yes} ja och ${swipes.size - yes} nej.` }),
    rows.length ? el('ul', {}, ...rows.map(traitRow)) : null,
    unknown.length ? el('p', { className: 'unknown', textContent: `För lite underlag än: ${unknown.map(t => `${t.low} eller ${t.high}`).join('; ')}.` }) : null,
  ].filter(Boolean));
  api.scores().then(s => {
    // Vyn kan ha ritats om medan vi väntade.
    if (!s || !title.isConnected) return;
    const percent = v => Math.round(v * 100);
    const verdict = s.diff_low > 0 ? 'Bildmodellen är bättre på din smak.'
      : s.diff_high < 0 ? 'Appens modell är bättre på din smak.' : 'Skillnaden är inte säker än.';
    $('taste').append(el('section', {}, el('h2', { textContent: 'Två modeller jämförs' }),
      el('p', { textContent: `Appens modell rankar rätt i ${percent(s.profile)} % av fallen, bildmodellen i ${percent(s.encoder)} %. Slumpen ger 50 %.` }),
      el('p', { textContent: verdict }),
      el('p', { textContent: `Räknat på ${s.likes} ja och ${s.passes} nej.` })));
  }).catch(() => {});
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
const BLOCKED = 'Notiser är blockerade. Tillåt dem i telefonens inställningar för Tavelswipe.';
async function drawNudge() {
  $('nudge').hidden = !canPush || Notification.permission === 'denied' || !!localStorage.getItem('nudgeOff') || !!await subscription();
}
// Inget await före requestPermission: iOS kräver att frågan ställs direkt i klicket.
async function togglePush(on = !!$('push').dataset.on) {
  $('push').disabled = $('nudge-on').disabled = true;
  saving++;
  try {
    if (on) {
      const s = await subscription();
      await api.removeSubscription(s.endpoint);
      await s.unsubscribe();
    } else {
      const answer = await Notification.requestPermission();
      if (answer !== 'granted') toast(answer === 'denied' ? BLOCKED : 'Notiser slogs inte på. Tryck Tillåt när telefonen frågar.');
      else {
        const reg = await navigator.serviceWorker.ready;
        const key = Uint8Array.from(atob((await api.vapid()).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
        await api.saveSubscription(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
        toast('Notiser är på. En testnotis är på väg.');
        api.testPush().then(
          sent => { if (!sent) toast('Notiser är på, men ingen enhet tog emot testnotisen.'); },
          () => toast('Notiser är på, men testnotisen kunde inte skickas.'));
      }
    }
  } catch (e) {
    console.error(e);
    toast(Notification.permission === 'denied' ? BLOCKED
      : on ? 'Det gick inte att stänga av notiserna. Försök igen.' : 'Det gick inte att slå på notiser. Kolla nätet och försök igen.');
  }
  saving--;
  $('push').disabled = $('nudge-on').disabled = false;
  drawMore();
  drawNudge();
}

// Publiceringen lägger ?v=HASH på filerna och samma hash i version.txt. Lokalt finns ingen av dem.
let version = new URL(import.meta.url).searchParams.get('v');
function showVersion() {
  $('version').textContent = 'Version ' + version;
  $('version').hidden = !version;
}
async function checkVersion() {
  try {
    const r = await fetch('version.txt', { cache: 'no-store' });
    if (!r.ok) return;
    const latest = (await r.text()).trim();
    version ??= latest;
    showVersion();
    if (latest === version || sessionStorage.getItem('reloaded') === latest) return;
    const reload = () => {
      if (busy || saving || document.querySelector('.card.dragging')) return setTimeout(reload, 1000);
      sessionStorage.setItem('reloaded', latest);
      location.reload();
    };
    reload();
  } catch { /* inget nät: prova nästa gång */ }
}

const TITLES = { liked: 'Gillade', matches: 'Matcher', history: 'Historik', taste: 'Smak', more: 'Inställningar' };
function show(v) {
  view = v;
  document.querySelectorAll('[data-view]').forEach(b => b.dataset.view === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $('modes').hidden = v !== 'swipe';
  $('title').hidden = v === 'swipe';
  $('title').textContent = TITLES[v] ?? '';
  $('swipe').hidden = v !== 'swipe';
  $('list').hidden = !(v in CHOICES);
  $('taste').hidden = v !== 'taste';
  $('more').hidden = v !== 'more';
  if (v === 'more') drawMore();
  else if (v === 'taste') drawTaste();
  else if (v !== 'swipe') {
    drawList();
    // Bara matchningarna ritas om: under Gillade ska ändrade rutor ligga kvar.
    api.matches().then(m => { matches = new Set(m); counts(); if (view === v && v === 'matches') drawList(); }).catch(() => {});
  }
}

let loadedAt = 0;
async function load() {
  const [user, members, a, s, m, r] = await Promise.all([api.user(), api.members(), api.artworks(), api.swipes(), api.matches(), api.lastRun()]);
  if (!members.length) throw Object.assign(new Error('ej medlem'), { notMember: true });
  myName = members.find(x => x.user_id === user?.id)?.name ?? '';
  // Servern visar bara det egna paret, så de andra raderna är partnern.
  partner = listFormat.format(members.filter(x => x.user_id !== user?.id).map(x => x.name || 'din partner'));
  drawAccount(user);
  if (userId !== user?.id) {
    userId = user?.id;
    round = readRounds();
  }
  const current = queue[0]?.id;
  arts = new Map(a.map(x => [x.id, x]));
  swipes = new Map(s.map(x => [x.artwork_id, x.liked]));
  reasons = new Map(s.map(x => [x.artwork_id, x.reasons ?? []]));
  if (askId !== null && !swipes.get(askId)) closeAsk();
  matches = new Set(m);
  lastRun = r;
  loadedAt = Date.now();
  // Läget väljs bara vid start. Nya köpbara under träning ändrar bara talet.
  mode ??= unseen(true).length ? 'buy' : 'train';
  const keep = arts.get(current);
  rerank(keep && !swipes.has(current) && modeOf(keep) === mode ? keep : undefined);
}
function drawAccount(user) {
  const name = myName || user?.email || '';
  $('me').textContent = name || 'Konto';
  $('account').setAttribute('aria-label', name ? `Inställningar, inloggad som ${name}` : 'Inställningar');
  $('me-name').textContent = name ? `Inloggad som ${name}.` : 'Inloggad.';
  $('me-partner').textContent = partner ? `Ihopkopplad med ${partner}.` : 'Inte ihopkopplad med någon än.';
}
async function start() {
  $('login').hidden = true;
  $('loading').hidden = false;
  $('loading').textContent = 'Hämtar tavlor …';
  try {
    if (!await api.user()) {
      $('loading').hidden = true;
      $('login').hidden = false;
      $('email').value = localStorage.getItem('email') ?? '';
      if ($('email').value) $('password').focus();
      return;
    }
    await load();
    $('loading').hidden = true;
    $('app').hidden = false;
    drawStack();
    show('swipe');
    drawNudge();
  } catch (e) {
    console.error(e);
    $('loading').replaceChildren(e.notMember ? 'Kontot är inte kopplat till er lista än.' : 'Kunde inte hämta tavlorna.', ' ',
      el('button', { type: 'button', textContent: 'Försök igen', onclick: start }),
      el('button', { type: 'button', textContent: 'Logga ut', onclick: async () => { await api.signOut(); location.reload(); } }));
  }
}
async function refresh() {
  if ($('app').hidden || busy || saving) return;
  try { await load(); drawStack(); show(view); } catch { /* behåll det som visas */ }
}

document.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => show(b.dataset.view); });
$('mode-buy').onclick = () => setMode('buy');
$('mode-train').onclick = () => setMode('train');
$('yes').onclick = () => decide(true);
$('no').onclick = () => decide(false);
$('undo').onclick = undo;
$('push').onclick = () => togglePush();
$('nudge-on').onclick = () => togglePush(false);
$('nudge-off').onclick = () => {
  localStorage.setItem('nudgeOff', '1');
  $('nudge').hidden = true;
};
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
  try {
    const email = $('email').value.trim();
    await api.signIn(email, $('password').value);
    localStorage.setItem('email', email);
    $('password').value = '';
    await start();
  }
  catch (err) { $('login-error').textContent = err.status === 400 ? 'Fel e-post eller lösenord.' : 'Kunde inte logga in. Försök igen.'; }
  b.disabled = false;
};
addEventListener('keydown', e => {
  if (view !== 'swipe' || $('app').hidden || e.target.closest('input') || e.repeat) return;
  if (e.key === 'Escape') $('stack').querySelector('.top.open')?.close();
  if (e.key === 'ArrowRight') decide(true);
  if (e.key === 'ArrowLeft') decide(false);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  checkVersion();
  if (Date.now() - loadedAt > 10 * 60e3) refresh();
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(console.error);
  navigator.serviceWorker.addEventListener('message', refresh);
}
showVersion();
checkVersion();
start();
