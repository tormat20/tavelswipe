import { api } from './api.js?v=43a35277';
import { train, rank, trainingOrder } from './taste.js?v=43a35277';
import { tasteMap, sortWords, summary, motifs, examples } from './map.js?v=43a35277';
import * as rounds from './rounds.js?v=43a35277';
import { isControl, controlOrder } from './control.js?v=43a35277';
import { SIZES, fits, whyNot, unavailable, describe, parse } from './filter.js?v=43a35277';
import { CATEGORIES, matches as inChoice, counts as countCategories, clean, chosenNames, label, short } from './categories.js?v=43a35277';
import { ordered, choose, listGroup, matchesIn, withWhom } from './groups.js?v=43a35277';
import { position, settle, canPull } from './drawer.js?v=43a35277';
import { compareStyles, described, nextPictures, pictureKey } from './styles.js?v=43a35277';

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
  // En öppen dialog ligger överst på sidan, så meddelandet måste ligga i den för att synas.
  (document.querySelector('dialog[open]') ?? document.body).append($('toast'));
  $('toast').textContent = text;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3200);
}

// rows: matchningar per grupp, från databasen.
let arts = new Map(), swipes = new Map(), rows = [], queue = [], history = [], reasons = new Map(), view = 'swipe', lastRun = null, busy = false;
// mode: 'buy' (inom filtret, sidan Swipea) eller 'train' (utanför, sidan Träna). Det följer sidan. Varje läge har sin egen runda.
// group: den valda gruppen, vars filter gäller. groupSeq räknas upp vid ändringar, så att ett äldre svar inte skriver över det nya.
let group = null, groupSeq = 0, redrawTimer, opened = '', names = new Map();
// groups: mina grupper, crew: vilka som är med i dem, everyGroup: alla delade grupper vid namn.
let groups = [], crew = new Map(), everyGroup = [], savedGroup = null;
let mode = null, round = null, userId = null, answeredIn = new Map();
let myName = '', saving = 0;
const tab = { liked: 'in', matches: 'in', history: 'all' };
// Listan med filter under ikonen i Swipea, Gillade och Matcher.
let menuOpen = false;
// chosen: valda kategorier i Träna. handpicked: kort som visats med ett val, de räknas aldrig som mätning.
let chosen = {}, choiceAtOpen = '';
const handpicked = new Set();
const hasChoice = () => Object.keys(chosen).length > 0;
function readChosen() {
  try { return clean(JSON.parse(localStorage.getItem(`categories:${userId}`))); } catch { return {}; }
}
function setChosen(next) {
  chosen = clean(next);
  try { localStorage.setItem(`categories:${userId}`, JSON.stringify(chosen)); } catch { /* gäller tills appen stängs */ }
}
const modeOf = a => fits(group, a) ? 'buy' : 'train';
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
// Kön rymmer alla osedda i läget (i Träna de som stämmer med valet), så dess längd är hur många som är kvar.
const hasCard = () => queue.length > 0 && !rounds.done(round[mode], queue.length);
// Sidan får inte laddas om medan något sparas.
async function saved(work) {
  saving++;
  try { return await work; } finally { saving--; }
}

// words: med bildvektorerna som finns hämtade, för ordparen i smaken.
const samples = (words = true) => [...swipes].filter(([id]) => arts.has(id))
  .map(([id, liked]) => ({ art: arts.get(id), liked, reasons: reasons.get(id) ?? [], v: words ? vectorCache.get(id) : null }));
// keep: tavlan som redan syns bakom den översta ska inte bytas ut när ordningen räknas om.
// Kön innehåller bara det valda lägets verk. Swipea har en fast slumpad ordning, bara Träna ordnas av modellen.
function rerank(keep) {
  const left = waiting(mode).filter(a => a !== keep);
  const n = swipes.size + (keep ? 1 : 0);
  // Ett val gör urvalet ojämnt, så då blandas inga kontrolltavlor in efter ordning.
  queue = mode === 'buy' ? left.sort(controlOrder) : (hasChoice() ? rank : trainingOrder)(train(samples()), left, n);
  if (keep) queue.unshift(keep);
}
const unseen = inside => [...arts.values()].filter(a => fits(group, a) === inside && !swipes.has(a.id));
const anyFits = () => [...arts.values()].some(a => fits(group, a));
// Det som går att få upp i läget m.
const inMode = (m, a) => modeOf(a) === m && (m === 'buy' || inChoice(chosen, a));
const waiting = m => [...arts.values()].filter(a => inMode(m, a) && !swipes.has(a.id));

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
    whyNot(group, a) ? el('p', { textContent: `Utanför filter: ${whyNot(group, a).toLowerCase()}` })
      : unavailable(a) ? el('p', { textContent: unavailable(a) }) : null,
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
  const c = cardShell(top, el('figure', {}, picture(a, 1000), name), el('div', { className: 'clip' }, sheet));
  c.close = () => toggle(false);
  if (top) drag(c, () => toggle(!c.classList.contains('open')), decide); else c.inert = true;
  return c;
}

// Det gemensamma för korten i Swipea, Träna och Kända stilar.
const cardShell = (top, ...kids) => el('article', { className: 'card' + (top ? ' top' : '') },
  el('span', { className: 'stamp y', textContent: 'Ja' }), el('span', { className: 'stamp n', textContent: 'Nej' }), ...kids);
// Kortet flyger åt sidan medan svaret sparas. Ger löftet om att hinna se det.
function flyOff(c, liked) {
  c.querySelector(liked ? '.y' : '.n').style.opacity = 1;
  c.classList.add('moving');
  c.style.transform = `translateX(${liked ? 130 : -130}%) rotate(${liked ? 14 : -14}deg)`;
  return new Promise(r => setTimeout(r, small ? 0 : 230));
}
function drawMeter(root, n, goal) {
  root.querySelector('i').style.width = `${goal ? n / goal * 100 : 0}%`;
  root.querySelector('span').textContent = `${n} av ${goal}`;
}

// Under 8 px är ett tryck (öppnar eller stänger panelen), mer än så är ett drag (svarar).
function drag(c, tap, respond) {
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
    if (busy || e.button || pullFrom(e) || e.target.closest('.sheet')) return;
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
    if (e.type === 'pointerup' && (fast || Math.abs(dx) > Math.min(120, c.offsetWidth * 0.28))) return respond(dx > 0);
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
const changeButton = className => button('Ändra filtret', e => openFilter(viewed(), e.currentTarget), className);
function emptyBuy() {
  return anyFits()
    ? emptyState('Du har sett allt i filtret', 'Nya tavlor kollas en gång om dagen.', changeButton('main'),
      unseen(false).length ? button('Träna smaken', () => openSub('train')) : null)
    : emptyState('Inget ryms i filtret', 'Ändra priset eller storleken för att se fler tavlor.', changeButton('main'));
}
function emptyTrain() {
  return hasChoice()
    ? emptyState('Inga fler med det valet', null, button('Visa alla kategorier', clearChoice, 'main'))
    : emptyState(unseen(true).length ? 'Du har svarat på allt utanför filtret' : 'Du har svarat på alla');
}
function drawStack() {
  const stack = $('stack');
  $('filter-open').hidden = mode !== 'buy';
  // Efter hidden: försvinner ikonen stängs listan.
  drawGroupBits();
  $('category-open').hidden = mode !== 'train';
  $('category-open').classList.toggle('on', hasChoice());
  $('category-open').ariaLabel = `Välj kategorier: ${label(chosen)}`;
  $('category-text').textContent = short(chosen);
  // Även kortet bakom märks, eftersom det kan ligga kvar överst när valet ändras.
  if (mode === 'train' && hasChoice()) for (const a of queue.slice(0, 2)) handpicked.add(a.id);
  if ($('categories').open) drawCategories();
  if (!queue.length) {
    stack.replaceChildren(mode === 'buy' ? emptyBuy() : emptyTrain());
  } else if (!hasCard()) {
    const { n, yes } = round[mode];
    stack.replaceChildren(emptyState('Rundan är klar', `${n} svar, ${yes} ja.`,
      button('En runda till', () => { setRound(mode, rounds.empty()); drawStack(); }, 'main'),
      button('Se din smak', () => openSub('taste'))));
  } else {
    stack.replaceChildren(...[queue[1] && card(queue[1], false), card(queue[0], true)].filter(Boolean));
    for (const a of queue.slice(2, 4)) new Image().src = imageUrl(a, 1000);
  }
  $('yes').disabled = $('no').disabled = !hasCard();
  $('undo').disabled = !lastHere();
  drawRound();
  counts();
}
function drawRound() {
  const left = queue.length, goal = rounds.goal(round[mode], left), n = Math.min(round[mode].n, goal);
  $('round').hidden = !hasCard();
  drawMeter($('round'), n, goal);
}
const number = v => v.toLocaleString('sv-SE');
function counts() {
  $('n-swipe').textContent = unseen(true).length || '';
  $('n-matches').textContent = [...matchesIn(rows, null)].filter(id => arts.has(id)).length || '';
}
// Ett svar som håller på att sparas hör kvar till det gamla lägets runda.
function setMode(m) {
  if (m === mode) return;
  mode = m;
  rerank();
  drawStack();
}
// Det senaste svaret som gavs på den sida man är på.
const lastHere = () => history.findLast(id => answeredIn.get(id) === mode);

async function decide(liked) {
  if (busy || !hasCard()) return;
  busy = true;
  // Man kan hinna byta sida medan svaret sparas.
  const a = queue[0], m = mode, c = $('stack').querySelector('.top');
  const gone = flyOff(c, liked);
  try {
    const control = m === 'train' && !hasChoice() && !handpicked.has(a.id) && isControl(a.id);
    await Promise.all([api.swipe(a.id, liked, control), gone]);
    swipes.set(a.id, liked);
    reasons.delete(a.id);
    history.push(a.id);
    answeredIn.set(a.id, m);
    setRound(m, rounds.answer(round[m], liked));
    // Med många svar räcker det att räkna om ordningen vart femte.
    if (swipes.size <= 300 || swipes.size % 5 === 0) rerank(queue[0] === a ? queue[1] : queue[0]);
    else queue = queue.filter(x => x !== a);
    if (liked) checkMatch(a);
  } catch {
    toast('Kunde inte spara. Kolla nätet och försök igen.');
  }
  busy = false;
  drawStack();
}
async function checkMatch(a) {
  try {
    rows = await api.groupMatches();
    counts();
    countFilters();
    const others = withWhom(rows, a.id, names, userId);
    if (others.length) toast(`Matchning med ${listFormat.format(others)}! Ni gillar ${others.length > 1 ? 'alla' : 'båda'} ${a.title}.`);
  } catch { /* visas nästa gång matchningarna hämtas */ }
}
async function undo() {
  const id = lastHere(), m = mode;
  if (busy || !id) return;
  busy = true;
  try {
    const liked = swipes.get(id);
    await api.undo(id);
    history = history.filter(x => x !== id);
    setRound(m, rounds.undo(round[m], liked));
    swipes.delete(id);
    reasons.delete(id);
    dropMatch(id);
    const back = arts.get(id);
    // Hör tavlan inte längre till sidan (filtret har ändrats) ligger den kvar där den hör hemma, och sidan byts inte.
    rerank(back && modeOf(back) === mode ? back : queue[0]);
  } catch { toast('Kunde inte ångra. Försök igen.'); }
  busy = false;
  drawStack();
}

const dropMatch = id => { rows = rows.filter(r => r.artwork_id !== id); };
const shared = () => ordered(groups.filter(g => g.owner === null));
const viewed = (v = view) => listGroup(v, group, groups);
// Under Alla används inte den valda gruppen. Utan delade grupper finns bara ett filter, och då gäller det som förut.
const byGroup = () => view === 'history' || tab[view] === 'in' || !shared().length;

// Rutornas bilder sparas och flyttas in i den nya rutan, för annars blinkar de i Safari när listan byggs om.
// Profilsidan har ett eget lager, så att den inte tar bilderna ur listorna.
function kept(images, key, a, failed) {
  let img = images.get(key);
  // complete utan bredd: bilden misslyckades, så den får försöka igen.
  if (!img || (img.complete && !img.naturalWidth)) {
    img = picture(a, 400, 'lazy');
    img.decoding = 'sync';
    // Gick bilden inte att ladda byggs vyn om nästa gång, så att den får försöka igen.
    img.addEventListener('error', failed);
    images.set(key, img);
  }
  return img;
}
const tileImages = new Map();
const tileImage = a => kept(tileImages, `${a.id} ${imageUrl(a, 400)}`, a, () => { drawn = null; });
// Under Filter ryms allt, så där märks bara det som inte går att köpa.
const offText = a => (byGroup() ? whyNot(viewed(), a) : null) ?? unavailable(a);
const matchedWith = a => view === 'matches' && tab.matches === 'all' ? withWhom(rows, a.id, names, userId) : [];
// Allt som syns i en ruta. Visar tile något nytt ska det stå här också, annars ritas det inte om.
const shows = a => [a.id, a.title, a.artist, a.price, size(a), a.url, imageUrl(a, 400), offText(a), swipes.get(a.id), matchedWith(a)];
function tile(a) {
  // Ett verk utan svar har inget att ändra.
  const seen = swipes.has(a.id);
  const answer = view === 'history' && seen ? el('span', { className: 'answer' }) : null;
  const off = offText(a), others = matchedWith(a);
  const pic = link(a, tileImage(a), off ? el('span', { className: 'off', textContent: off }) : null, answer);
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
      swipes.set(a.id, liked); reasons.delete(a.id); dropMatch(a.id);
      history = history.filter(x => x !== a.id);
      rerank(queue[0]); drawStack(); label(); countFilters();
      if (liked) checkMatch(a);
    } catch { toast('Kunde inte spara. Kolla nätet och försök igen.'); }
    change.disabled = false;
  };
  label();
  return el('article', { className: 'tile' }, pic,
    el('div', {}, el('h3', { textContent: a.title }), el('p', { textContent: a.artist }), el('p', { textContent: `${kr(a.price)}, ${size(a)}` }),
      others.length ? el('p', { className: 'with', textContent: `Med ${listFormat.format(others)}` }) : null),
    seen ? change : null);
}

// Samma gräns överallt: det som ryms i filtret (fits).
// Gillade och Matcher har dessutom filtrets namn till vänster om Alla, och ikonen till höger.
const CHOICES = {
  liked: [['all', 'Alla']],
  matches: [['all', 'Alla']],
  history: [['all', 'Alla svar'], ['yes', 'Ja'], ['no', 'Nej'], ['unseen', 'Inte sedda']],
};
// Gillade och Matcher: vad som står när det inte finns något alls, respektive inget i filtret.
const EMPTY = {
  liked: ['Inga gillade tavlor än', 'Swipea höger på en tavla så sparas den här.'],
  matches: ['Inga matchningar än', 'Här hamnar tavlor som ni i en grupp har swipeat höger på.'],
  history: {
    all: ['Ingen historik än', 'Här hamnar alla dina ja och nej.'],
    yes: ['Inga ja än', 'Här hamnar tavlor du svarat ja på.'],
    no: ['Inga nej än', 'Här hamnar tavlor du svarat nej på.'],
    unseen: ['Du har sett alla', 'Det finns inga verk kvar att svara på.'],
  },
};
const OUTSIDE = {
  liked: ['Inget gillat ryms i filtret', 'Det du gillat finns under Alla.'],
  matches: ['Inga matchningar ryms i filtret', 'Era matchningar finns under Alla.'],
};
// Nyast först: swipes ligger i den ordning svaren gavs. Inte sedda ligger i id-ordning.
function listed(v, key) {
  if (key === 'unseen') return [...arts.values()].filter(a => !swipes.has(a.id)).sort((a, b) => a.id - b.id);
  const answers = [...swipes].reverse().filter(([id]) => arts.has(id));
  const matched = v === 'matches' && matchesIn(rows, key === 'all' ? null : viewed(v).id);
  const keep = v === 'history' ? ([, liked]) => key === 'all' || liked === (key === 'yes')
    : ([id, liked]) => liked && (!matched || matched.has(id)) && (key === 'all' || fits(viewed(v), arts.get(id)));
  return answers.filter(keep).map(([id]) => arts.get(id));
}
// Väljaren med filtret ligger på kortet i Swipea, i rubrikraden i Matcher och överst i listan annars.
const chooserRoots = () => [$('card-top'), $('top-choice'), $('list')];
const inChooser = selector => $('top-choice').querySelector(selector) ?? $('list').querySelector(selector);
// Antalen kan ändras medan rutorna ligger kvar.
function countFilters() {
  for (const b of chooserRoots().flatMap(r => [...r.querySelectorAll('[data-filter]')]))
    b.querySelector('.count').textContent = number(listed(view, b.dataset.filter).length);
}
function drawList() {
  keepFocus(chooserRoots(), () => {
    fillList();
    drawMenu();
  });
}
// Ritar om utan att fokus tappas, för listorna ritas även om i bakgrunden.
function keepFocus(root, redraw) {
  const roots = [root].flat();
  const held = roots.some(r => r.contains(document.activeElement)) && Object.entries(document.activeElement.dataset)[0];
  redraw();
  if (held) roots.map(r => r.querySelector(`[data-${held[0]}="${held[1]}"]`)).find(Boolean)?.focus({ preventScroll: true });
}
// Nyckeln för det som ligger i #list. Är den densamma rörs inte listan.
let drawn = null;
function fillList() {
  const v = view, key = tab[v];
  if (v === 'matches' && !shared().length) {
    if (drawn === 'ingen grupp') return;
    drawn = 'ingen grupp';
    $('top-choice').replaceChildren();
    $('list').replaceChildren(emptyState('Ingen grupp än', 'Skapa en grupp eller gå med i en, så hamnar tavlor ni gillar här.',
      button('Visa grupper', () => openView('more'), 'main')));
    return;
  }
  const g = viewed(), list = listed(v, key);
  if (v !== 'history' && byGroup()) list.sort((a, b) => fits(g, b) - fits(g, a));
  const seen = [...swipes.keys()].filter(id => arts.has(id)).length;
  const intro = v === 'history' ? `Du har sett ${number(seen)} av ${number(arts.size)} verk.` : null;
  const empty = list.length ? null
    : v === 'history' ? EMPTY[v][key]
    : v === 'matches' && key === 'in' && rows.length && !matchesIn(rows, g.id).size
      ? [`Inga matchningar i ${g.name} än`, 'Matchningar i andra grupper finns under Alla.']
    : key === 'in' && listed(v, 'all').length ? OUTSIDE[v]
    : EMPTY[v];
  const next = JSON.stringify([v, key, filterKey(g), g.name, shared().length > 0, intro, empty, list.map(shows)]);
  if (next === drawn) return countFilters();

  const pill = v !== 'history';
  const choiceButton = ([k, text]) => {
    // Gruppens namn öppnar listan när det redan är valt. Pilen visar det.
    const opens = pill && k === 'in';
    const b = el('button', { type: 'button', onclick: () => {
      if (opens && tab[v] === k) return toggleMenu();
      tab[v] = k;
      drawList();
      inChooser(`[data-filter="${k}"]`).focus();
    } }, el('span', { textContent: text }), el('span', { className: 'count' }), opens ? icon('icon-down') : null);
    b.dataset.filter = k;
    b.setAttribute('aria-pressed', k === key);
    return b;
  };
  const choice = el('div', { className: pill ? 'pill' : 'seg filters', role: 'group', ariaLabel: 'Visa' },
    ...(pill ? [['in', g.name], ...CHOICES[v]] : CHOICES[v]).map(choiceButton));
  let top = choice;
  if (pill) {
    const filter = el('button', { type: 'button', className: 'card-pick filter-button', ariaLabel: 'Filter', onclick: toggleMenu },
      $('filter-open').querySelector('svg').cloneNode(true));
    filter.dataset.menu = 'filter';
    // Listan under ikonen ligger utanför pillret, så att den inte ärver dess knappstil.
    top = el('div', { className: 'chooser' }, choice, filter);
  }
  const lead = intro && el('p', { className: 'lead', textContent: intro });
  const grid = el('div', { className: 'grid' });
  let shown = 0;
  const more = el('button', { type: 'button', className: 'fler', textContent: 'Visa fler', onclick: () => add() });
  const add = () => {
    grid.append(...list.slice(shown, shown += 40).map(tile));
    more.hidden = shown >= list.length;
  };
  add();
  const nothing = () => emptyState(...empty, ...(empty === OUTSIDE[v] ? [changeButton('main')] : []));
  // I Matcher ligger väljaren bredvid rubriken.
  const up = v === 'matches';
  $('top-choice').replaceChildren(...(up ? [top] : []));
  $('list').replaceChildren(...[lead, up ? null : top, ...(list.length ? [grid, more] : [nothing()])].filter(Boolean));
  drawn = next;
  countFilters();
}
// Rader med bock på den valda, i listan under ikonen.
const groupRows = (list, selected, pick) => list.map(g => {
  const b = el('button', { type: 'button', className: 'choice', onclick: () => pick(g.id) },
    icon('icon-check'), el('b', { textContent: g.name }), el('span', { textContent: describe(g) }));
  b.setAttribute('aria-pressed', g.id === selected);
  b.dataset.group = g.id;
  return b;
});
// Det som öppnar listan: ikonen, och gruppens namn när det är valt.
const OPENERS = '#filter-open, .filter-button, .pill [data-filter="in"][aria-pressed="true"]';
// Ikonen i den vy som visas. Listan hänger under den.
const filterButton = () => view === 'swipe' ? $('filter-open') : inChooser('.filter-button');
function drawMenu() {
  document.querySelector('.menu')?.remove();
  const opener = filterButton();
  if (!opener || opener.hidden) menuOpen = false;
  for (const b of document.querySelectorAll(OPENERS)) b.setAttribute('aria-expanded', menuOpen && opener.parentElement.contains(b));
  if (!menuOpen) return;
  const change = button('Ändra filtret', () => {
    closeMenu();
    openFilter(viewed(), opener);
  }, 'change');
  change.dataset.menu = 'change';
  opener.parentElement.append(el('div', { className: 'menu' },
    ...groupRows(view === 'matches' ? shared() : ordered(groups), viewed().id, id => {
      const listed = view in CHOICES;
      if (listed) tab[view] = 'in';
      closeMenu();
      selectGroup(id);
      if (!listed) return filterButton().focus();
      drawList();
      inChooser('[data-filter="in"]').focus();
    }), el('hr'), change));
}
function toggleMenu() {
  menuOpen = !menuOpen;
  drawMenu();
}
function closeMenu() {
  menuOpen = false;
  drawMenu();
}

const filterKey = g => JSON.stringify([g.id, g.price_min, g.price_max, [...g.sizes].sort(), g.only_unsold]);
function setGroup(next) {
  if (!next) return;
  const changed = filterKey(group) !== filterKey(next);
  group = next;
  if ($('filter').open) drawChanged();
  if (changed) redrawFilter();
}

// Valet av grupp: ett och samma i alla vyer, sparat per person.
function readGroup() {
  try { return Number(localStorage.getItem(`group:${userId}`)) || null; } catch { return null; }
}
function keepGroup(id) {
  savedGroup = id;
  try { localStorage.setItem(`group:${userId}`, id); } catch { /* gäller tills appen stängs */ }
}
function selectGroup(id) {
  keepGroup(id);
  groupSeq++;
  setGroup(groups.find(g => g.id === id));
}
function drawGroupBits() {
  if (menuOpen) keepFocus(chooserRoots(), drawMenu);
  const invited = everyGroup.filter(g => g.invited && !g.joined);
  $('invite').hidden = $('n-profile').hidden = $('n-more').hidden = $('n-own').hidden = !invited.length;
  $('invite-text').textContent = invited.length ? `Du är inbjuden till ${listFormat.format(invited.map(g => g.name))}` : '';
}

const readGroups = () => Promise.all([api.groups(), api.groupMembers(), api.allGroups()]);
function applyGroups([list, members, all]) {
  groups = list;
  everyGroup = all;
  crew = new Map();
  for (const m of members) crew.set(m.group_id, [...crew.get(m.group_id) ?? [], m.user_id]);
}
// De andra i en grupp, vid namn.
const othersIn = id => (crew.get(id) ?? []).filter(x => x !== userId).map(x => names.get(x) || 'någon utan namn')
  .sort((a, b) => a.localeCompare(b, 'sv'));
// Kortet byts aldrig ut mitt under ett drag eller medan något sparas. Svaren rörs inte.
function redrawFilter() {
  clearTimeout(redrawTimer);
  if (busy || saving || document.querySelector('.card.dragging')) { redrawTimer = setTimeout(redrawFilter, 500); return; }
  const keep = arts.get(queue[0]?.id);
  rerank(keep && !swipes.has(keep.id) && inMode(mode, keep) ? keep : undefined);
  drawStack();
  if (view in CHOICES) drawList();
  if (view === 'more') drawMore();
  if (view === 'profile') drawOwn();
  if (view === 'explore') drawExplore();
}
// Läser bara om grupperna, så att en ändring av den andra syns.
async function syncGroup() {
  if ($('app').hidden) return;
  const seq = groupSeq;
  try {
    const data = await readGroups();
    if (seq !== groupSeq) return;
    const was = filterKey(viewed());
    applyGroups(data);
    setGroup(choose(groups, savedGroup));
    drawGroupBits();
    if (view === 'more') drawMore();
    // Matcher kan visa en annan grupp än den valda.
    else if (view in CHOICES && filterKey(viewed()) !== was) drawList();
  } catch { /* behåll filtret som visas */ }
}

const sizeButtons = SIZES.map(([key, text]) => {
  const b = button(text, () => { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); edited(); });
  b.dataset.size = key;
  return b;
});
const readForm = () => parse({
  from: $('filter-from').value,
  to: $('filter-to').value,
  sizes: sizeButtons.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.size),
  onlyUnsold: $('filter-unsold').checked,
});
function showError({ error = '', field } = {}) {
  $('filter-price-error').textContent = field === 'from' || field === 'to' ? error : '';
  $('filter-size-error').textContent = field === 'sizes' ? error : '';
  for (const f of ['from', 'to']) $(`filter-${f}`).setAttribute('aria-invalid', field === f);
}
function drawCount() {
  const { value } = readForm();
  const found = value ? [...arts.values()].filter(a => fits(value, a)) : [];
  const left = found.filter(a => !swipes.has(a.id)).length;
  $('filter-count').textContent = value ? `${number(found.length)} ${found.length === 1 ? 'tavla' : 'tavlor'}, ${number(left)} du inte har svarat på` : '';
}
function edited() {
  showError();
  drawCount();
}
function drawChanged() {
  const g = groups.find(x => x.id === editing) ?? group;
  const at = g.changed_at && new Date(g.changed_at);
  const who = g.changed_by === userId ? 'dig' : names.get(g.changed_by);
  $('filter-changed').textContent = !at ? '' : `Ändrat${who ? ` av ${who}` : ''} `
    + `${at.toLocaleDateString('sv-SE', { day: 'numeric', month: 'long' })} ${at.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}`;
}
// editing: gruppen panelen öppnades för. needed: hur många som ska gilla, openedNeeded som det var.
let editing = null, needed = 2, openedNeeded = 2, filterOpener = null;
function drawNeeded() {
  const most = crew.get(editing)?.length ?? 0;
  $('needed').textContent = needed;
  $('needed-less').disabled = needed <= 2;
  $('needed-more').disabled = needed >= most;
}
function stepNeeded(by) {
  needed += by;
  drawNeeded();
  // En avstängd knapp tappar fokus.
  if (document.activeElement === document.body || document.activeElement?.disabled) $(by < 0 ? 'needed-more' : 'needed-less').focus();
}
function openFilter(g = group, opener) {
  editing = g.id;
  filterOpener = opener;
  const others = othersIn(g.id);
  $('filter-who').textContent = g.owner !== null ? 'Gäller bara dig.'
    : others.length ? `Gäller ${g.name}: ${listFormat.format(['du', ...others])}.` : `Gäller ${g.name}: bara du än så länge.`;
  needed = openedNeeded = g.needed;
  $('filter-needed').hidden = g.owner !== null || others.length < 2;
  drawNeeded();
  $('filter-from').value = g.price_min;
  $('filter-to').value = g.price_max ?? '';
  for (const b of sizeButtons) b.setAttribute('aria-pressed', g.sizes.includes(b.dataset.size));
  $('filter-unsold').checked = g.only_unsold;
  $('filter-save').disabled = false;
  opened = JSON.stringify(readForm().value);
  edited();
  drawChanged();
  $('filter').showModal();
}
async function saveFilter(e) {
  e.preventDefault();
  const result = readForm();
  showError(result);
  if (!result.value) {
    (result.field === 'sizes' ? sizeButtons[0] : $(`filter-${result.field}`)).focus();
    return;
  }
  // Bara det som ändrats i panelen skickas, så att den andras ändring inte skrivs över.
  const value = { ...(JSON.stringify(result.value) !== opened && result.value), ...(needed !== openedNeeded && { needed }) };
  if (!Object.keys(value).length) return $('filter').close();
  $('filter-save').disabled = true;
  try {
    const next = await saved(api.setFilter(editing, value));
    groupSeq++;
    groups = groups.map(g => g.id === next.id ? next : g);
    if (group.id === next.id) setGroup(next);
    // Även en grupp som inte är vald har en rad i inställningarna.
    if (view === 'more') drawMore();
    else if (view in CHOICES && viewed().id === next.id) drawList();
    $('filter').close();
    if ('needed' in value) api.groupMatches().then(m => { rows = m; counts(); if (view in CHOICES) drawList(); }).catch(() => {});
  } catch {
    toast('Kunde inte spara filtret. Kolla nätet och försök igen.');
  }
  $('filter-save').disabled = false;
}

// Arket med kategorier byggs en gång; drawCategories uppdaterar antal, val och ordning.
const categoryParts = CATEGORIES.map(c => {
  const picked = el('span', { className: 'picked' });
  const options = c.values.map(([value, name]) => {
    const count = el('span', { className: 'count' });
    const b = el('button', { type: 'button', onclick: () => toggleChoice(c.key, value) }, el('span', { textContent: name + ' ' }), count);
    return { value, b, count };
  });
  const chips = el('div', { className: 'chips' });
  chips.append(...options.map(o => o.b));
  const box = el('details', {}, el('summary', {}, el('b', { textContent: c.name }), picked), chips);
  return { c, box, picked, chips, options };
});
function toggleChoice(key, value) {
  const now = chosen[key] ?? [];
  setChosen({ ...chosen, [key]: now.includes(value) ? now.filter(v => v !== value) : [...now, value] });
  drawCategories();
}
function drawCategories() {
  const found = countCategories(chosen, unseen(false));
  for (const { c, picked, chips, options } of categoryParts) {
    const n = found[c.key];
    picked.textContent = chosenNames(chosen, c).join(', ');
    for (const { value, b, count } of options) {
      const on = !!chosen[c.key]?.includes(value);
      count.textContent = number(n[value]);
      b.setAttribute('aria-pressed', on);
      b.disabled = !on && !n[value];
    }
    // Flyttas bara när ordningen ändrats, annars tappar den tryckta knappen fokus.
    const sorted = [...options].sort((x, y) => n[y.value] - n[x.value]).map(o => o.b);
    if (sorted.some((b, i) => chips.children[i] !== b)) chips.append(...sorted);
  }
  const left = waiting('train').length;
  $('category-show').textContent = left ? `Visa ${number(left)} ${left === 1 ? 'tavla' : 'tavlor'}` : 'Inga tavlor kvar';
  $('category-show').disabled = !left;
  $('category-reset').disabled = !hasChoice();
}
function openCategories() {
  choiceAtOpen = JSON.stringify(chosen);
  for (const { c, box } of categoryParts) box.open = hasChoice() ? !!chosen[c.key] : c.key === 'technique';
  drawCategories();
  $('categories').showModal();
  $('category-list').scrollTop = 0;
}
function clearChoice() {
  setChosen({});
  redrawFilter();
  $('category-open').focus();
}

const listFormat = new Intl.ListFormat('sv');

// Grupper: lista i inställningarna, och dialogerna för att skapa, gå med och lämna.
function drawGroupList() {
  const list = shared();
  $('groups-none').hidden = !!list.length;
  $('group-list').replaceChildren(...list.map(g => {
    const others = othersIn(g.id);
    const leave = button('Lämna', () => askLeave(g, leave));
    leave.setAttribute('aria-label', `Lämna ${g.name}`);
    return groupRow(g, others.length ? listFormat.format(['Du', ...others]) : 'Bara du', leave);
  }));
}
const groupRow = (g, text, action) => el('li', { className: 'rad' },
  el('div', {}, el('b', { textContent: g.name }), el('p', { className: 'by', textContent: text })), action);
function drawFilterList() {
  $('filter-list').replaceChildren(...ordered(groups).map(g => {
    const change = button('Ändra', () => openFilter(g, change));
    change.setAttribute('aria-label', `Ändra filtret för ${g.name}`);
    change.dataset.group = g.id;
    return groupRow(g, describe(g), change);
  }));
}
// Efter skapa, gå med och lämna: hämta om, och rita det som syns.
async function regroup() {
  groupSeq++;
  try {
    const [data, m] = await Promise.all([readGroups(), api.groupMatches()]);
    applyGroups(data);
    rows = m;
    group = choose(groups, savedGroup);
    redrawFilter();
    drawGroupBits();
    counts();
    // Knappen som hade fokus kan ha ritats bort.
    if (document.activeElement === document.body) home().focus();
  } catch { toast('Kunde inte hämta grupperna. Kolla nätet och försök igen.'); }
}
// Stänger dialogen först när det gått bra. Vid fel ligger den kvar.
async function attempt(b, dialog, work, failed) {
  b.disabled = true;
  try {
    await saved(work());
    dialog.close();
    return true;
  } catch {
    toast(failed);
    return false;
  } finally { b.disabled = false; }
}
// Fokus tillbaka till det som öppnade dialogen, eller till Skapa grupp om det inte finns kvar.
const openers = new Map();
function openDialog(id, opener) {
  openers.set(id, opener);
  $(id).showModal();
}
const home = () => $('group-new');
function closedDialog(id) {
  // Gå med kan ligga kvar öppen under frågan, och då ska toasten dit.
  (document.querySelector('dialog[open]') ?? document.body).append($('toast'));
  const opener = openers.get(id);
  (opener?.isConnected && opener.checkVisibility() ? opener : home()).focus();
}
let sureYes;
function sure(title, text, yes, opener, work) {
  $('sure-title').textContent = title;
  $('sure-text').textContent = text;
  $('sure-yes').textContent = yes;
  sureYes = work;
  openDialog('sure', opener);
}
function askLeave(g, opener) {
  const last = (crew.get(g.id)?.length ?? 0) <= 1;
  sure(`Lämna ${g.name}?`, last ? 'Gruppen försvinner, eftersom du är sist kvar.' : 'Era matchningar i gruppen försvinner. Dina svar ligger kvar.', 'Lämna', opener,
    async () => {
      if (await attempt($('sure-yes'), $('sure'), () => api.leaveGroup(g.id), 'Det gick inte att lämna gruppen. Försök igen.')) await regroup();
    });
}
function askJoin(g, opener) {
  sure(`Gå med i ${g.name}?`, 'Det du redan har gillat kan bli matchningar i gruppen.', 'Gå med', opener, async () => {
    if (!await attempt($('sure-yes'), $('sure'), () => api.joinGroup(g.id), 'Det gick inte att gå med i gruppen. Försök igen.')) return;
    $('join').close();
    keepGroup(g.id);
    await regroup();
  });
}
async function openJoin(opener) {
  try { applyGroups(await readGroups()); } catch { /* visa det vi har */ }
  // Inbjudningar överst.
  const list = everyGroup.filter(g => !g.joined).sort((a, b) => b.invited - a.invited || a.name.localeCompare(b.name, 'sv'));
  $('join-none').hidden = !!list.length;
  $('join-list').replaceChildren(...list.map(g => {
    const b = el('button', { type: 'button', onclick: () => askJoin(g, b) }, el('b', { textContent: g.name }),
      g.invited ? el('span', { textContent: 'Du är inbjuden' }) : null);
    return b;
  }));
  if (!$('join').open) openDialog('join', opener);
}
function nameError(text) {
  $('create-error').textContent = text;
  $('create-name').setAttribute('aria-invalid', !!text);
}
function openCreate() {
  $('create-name').value = '';
  nameError('');
  const others = [...names].filter(([id]) => id !== userId).sort((a, b) => a[1].localeCompare(b[1], 'sv'));
  $('create-nobody').hidden = !!others.length;
  $('create-invite').replaceChildren(...others.map(([id, name]) => {
    const b = button(name, () => b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'));
    b.setAttribute('aria-pressed', 'false');
    b.dataset.user = id;
    return b;
  }));
  openDialog('create', $('group-new'));
}
async function createGroup(e) {
  e.preventDefault();
  if ($('create-save').disabled) return;
  const name = $('create-name').value.trim();
  if (!name || [...name].length > 40) {
    nameError('Skriv ett namn med 1 till 40 tecken.');
    $('create-name').focus();
    return;
  }
  const invite = [...$('create-invite').querySelectorAll('[aria-pressed="true"]')].map(b => b.dataset.user);
  let id;
  if (!await attempt($('create-save'), $('create'), async () => { id = await api.createGroup(name, invite); }, 'Det gick inte att skapa gruppen. Försök igen.')) return;
  keepGroup(id);
  await regroup();
}

// Det som ligger i en ordrad, för säkra ord och Kanske-ord. I en knapp får bara textelement ligga.
function traitRow(t) {
  const part = (props, ...kids) => el('span', props, ...kids);
  const maybe = sortWords([t]).maybe.length > 0;
  const level = maybe ? 'kan vara en slump' : t.confidence >= 0.75 ? 'tydligt' : 'ganska tydligt';
  const side = t.lean > 0 ? t.high : t.low;
  const where = Math.abs(t.lean) < 0.1 ? 'mitt emellan' : Math.abs(t.lean) < 0.5 ? `lutar lite mot ${side}` : `lutar mot ${side}`;
  const dot = part({ className: maybe ? 'dot maybe' : 'dot' });
  dot.style.left = `${(t.lean + 1) * 50}%`;
  const shown = [
    part({ className: 'ends' }, el('span', { textContent: t.low }), el('span', { textContent: t.high })),
    part({ className: 'track' }, dot),
    part({ className: maybe ? 'level unknown' : 'level', textContent: level }),
    // Pilen visar om exemplen är framme. Den ligger fritt, så att inget flyttas.
    part({ className: 'chevron' }, icon('icon-down')),
  ];
  for (const e of shown) e.setAttribute('aria-hidden', 'true');
  return [el('span', { className: 'sr', textContent: `${t.low} eller ${t.high}: ${where}, ${level}.` }), ...shown];
}
function motifRow(m) {
  const fill = el('span', { className: 'fill' }), mark = el('span', { className: 'mark' });
  fill.style.width = `${m.share * 100}%`;
  mark.style.left = `${m.usual * 100}%`;
  const count = `${m.likes} av ${m.seen}`, name = m.name[0].toUpperCase() + m.name.slice(1);
  const shown = [
    el('div', { className: 'ends' }, el('span', { textContent: name }), el('span', { textContent: count })),
    el('div', { className: 'share' }, fill, mark),
  ];
  for (const e of shown) e.setAttribute('aria-hidden', 'true');
  return el('li', {}, el('span', { className: 'sr',
    textContent: `${name}: ${count} ja, ${m.lean > 0 ? 'oftare' : 'mer sällan'} än vanligt.` }), ...shown);
}

function motifSection() {
  const seen = motifs(samples()).filter(m => m.seen >= 5);
  if (!seen.length) return null;
  const sure = seen.filter(m => m.confidence >= 0.5 && m.lean)
    .sort((a, b) => Math.abs(b.lean) - Math.abs(a.lean) || b.confidence - a.confidence);
  const rest = seen.filter(m => !sure.includes(m));
  const names = list => listFormat.format(list.map(m => m.name));
  const more = sure.filter(m => m.lean > 0), less = sure.filter(m => m.lean < 0);
  const sentence = !sure.length ? 'Inget motiv sticker ut än.'
    : !more.length ? `Du säger mer sällan ja till ${names(less)}.`
    : `Du säger oftare ja till ${names(more)}${less.length ? `, och mer sällan till ${names(less)}` : ''}.`;
  return el('section', { className: 'motifs' },
    el('h2', { textContent: 'Motiv' }),
    el('p', { textContent: sentence }),
    sure.length ? el('p', { className: 'usual', textContent: `Strecket är ditt vanliga: ${Math.round(sure[0].usual * 100)} % ja.` }) : null,
    sure.length ? el('ul', {}, ...sure.map(motifRow)) : null,
    rest.length ? el('p', { className: 'unknown', textContent: `Ingen tydlig skillnad: ${names(rest)}.` }) : null);
}

// Texten när inget ord är säkert, med hur många svar det är hittills.
function notYet(lead = 'Vi vet inte än. Ju fler svar du ger, desto fler ord kan appen visa.') {
  const yes = [...swipes.values()].filter(Boolean).length;
  return `${lead} Hittills: ${yes} ja och ${swipes.size - yes} nej.`;
}
const answeredIds = () => [...swipes.keys()].filter(id => arts.has(id));
const waitLine = () => el('p', { className: 'by wait', textContent: 'Räknar ut din smak …' });
const noWords = () => el('p', { className: 'by', textContent: 'Alla ord gick inte att hämta. Öppna sidan igen när du har nät.' });
// Väntar in bildvektorerna och ger om det misslyckades.
const vectorsFailed = () => fetchVectors(answeredIds()).then(() => false, e => { console.error(e); return true; });

// tasteDrawn: nyckeln för hela smaksidan, null när den inte är ritad. openWord: ordparet med exemplen framme.
let tasteDrawn = null, tasteSeq = 0, openWord = null, scores = null;
const exampleImages = new Map();
function exampleBox(t) {
  const found = examples(samples(), t.id);
  const picture = s => {
    const a = s.art;
    const img = kept(exampleImages, `${a.id} ${imageUrl(a, 400)}`, a, () => { tasteDrawn = null; });
    img.alt = a.title;
    return el('figure', {}, img, el('span', { className: 'answer', textContent: s.liked ? 'Ja' : 'Nej' }));
  };
  return el('div', { className: 'examples' }, ...['low', 'high'].flatMap(end => [
    el('h3', { textContent: t[end][0].toUpperCase() + t[end].slice(1) }), el('div', {}, ...found[end].map(picture))]));
}
// En rad på smaksidan: ett tryck visar exempel, och bara en rad är öppen.
function wordRow(t) {
  const b = el('button', { type: 'button', className: 'word', onclick: () => {
    const before = b.getBoundingClientRect().top;
    openWord = openWord === t.id ? null : t.id;
    for (const other of $('taste').querySelectorAll('.word')) {
      const open = other.dataset.word === openWord;
      other.setAttribute('aria-expanded', open);
      if (!open) other.parentNode.querySelector('.examples')?.remove();
    }
    if (openWord === t.id) b.after(exampleBox(t));
    // Stängs en rad ovanför ska den tryckta ligga kvar under fingret.
    $('taste').scrollTop += b.getBoundingClientRect().top - before;
    // Saknas bildvektorer ritades sidan utan dem.
    tasteDrawn = tasteKey(answeredIds().some(id => !vectorCache.has(id))).key;
  } }, ...traitRow(t));
  b.dataset.word = t.id;
  b.setAttribute('aria-expanded', openWord === t.id);
  return el('li', {}, b, openWord === t.id ? exampleBox(t) : null);
}
const tasteTitle = () => el('h2', { textContent: !myName ? 'Din smak' : `${myName}${/[sxz]$/i.test(myName) ? '' : 's'} smak` });
// Det sidan visar, och en nyckel för det.
function tasteKey(failed) {
  const mine = samples(!failed), map = tasteMap(mine), { sure, maybe, unknown } = sortWords(map);
  // Utan bildvektorer har en del ord inte räknats alls, och då vet vi inte vilka de är.
  const rest = failed ? unknown.filter(t => t.likes + t.passes > 0) : unknown;
  const strong = summary(map);
  const text = strong.length ? `Du dras mot ${listFormat.format(strong)}.` : sure.length ? null
    : maybe.length ? notYet('Inget är säkert än.') : notYet();
  const open = [...sure, ...maybe].some(t => t.id === openWord) ? examples(mine, openWord) : null;
  const key = JSON.stringify([tasteTitle().textContent, text, sure.map(t => [t.id, t.lean, t.confidence >= 0.75]),
    maybe.map(t => [t.id, t.lean]), rest.map(t => t.id),
    motifs(mine), failed, open && [openWord, [open.low, open.high].map(l => l.map(s => [s.art.id, s.art.title, imageUrl(s.art, 400), s.liked]))]]);
  return { key, text, sure, maybe, rest };
}
function drawWords(failed) {
  const { key, text, sure, maybe, rest } = tasteKey(failed);
  if (key !== tasteDrawn) {
    keepFocus($('taste'), () => $('taste').replaceChildren(...[
      tasteTitle(),
      text ? el('p', { textContent: text }) : null,
      sure.length ? el('p', { className: 'by', textContent: 'Tryck på ett ord för att se exempel.' }) : null,
      sure.length ? el('ul', {}, ...sure.map(wordRow)) : null,
      maybe.length ? el('h2', { textContent: 'Kanske' }) : null,
      maybe.length ? el('p', { className: 'by', textContent: `Det här lutar åt ett håll, men kan vara en slump.${sure.length ? '' : ' Tryck på ett ord för att se exempel.'}` }) : null,
      maybe.length ? el('ul', {}, ...maybe.map(wordRow)) : null,
      rest.length ? el('h2', { textContent: 'Vet inte än' }) : null,
      rest.length ? el('ul', { className: 'unknown' }, ...rest.map(t => el('li', {},
        el('div', { className: 'ends' }, el('span', { textContent: t.low }), el('span', { textContent: t.high }))))) : null,
      failed ? noWords() : null,
      motifSection(),
      scores && scoreSection(scores),
    ].filter(Boolean)));
    tasteDrawn = key;
  }
  fetchScores();
}
// Saknas bildvektorer väntar sidan på dem. stays: sidan ligger redan framme och får stå kvar så länge.
function drawTaste(stays) {
  const seq = ++tasteSeq;
  if (!answeredIds().some(id => !vectorCache.has(id))) return drawWords(false);
  if (!(stays && tasteDrawn !== null) && !$('taste').querySelector('.wait')) {
    tasteDrawn = null;
    $('taste').replaceChildren(tasteTitle(), waitLine());
  }
  vectorsFailed().then(failed => {
    if (seq === tasteSeq && view === 'taste') drawWords(failed);
  });
}
function scoreSection(s) {
  const percent = v => Math.round(v * 100);
  const verdict = s.diff_low > 0 ? 'Bildmodellen är bättre på din smak.'
    : s.diff_high < 0 ? 'Appens modell är bättre på din smak.' : 'Skillnaden är inte säker än.';
  return el('section', { className: 'scores' }, el('h2', { textContent: 'Två modeller jämförs' }),
    el('p', { textContent: `Appens modell rankar rätt i ${percent(s.profile)} % av fallen, bildmodellen i ${percent(s.encoder)} %. Slumpen ger 50 %.` }),
    el('p', { textContent: verdict }),
    el('p', { textContent: `Räknat på ${s.likes} ja och ${s.passes} nej.` }));
}
function fetchScores() {
  const who = userId;
  api.scores().then(s => {
    // Sidan kan ha ritats om medan vi väntade.
    if (!s || who !== userId) return;
    const same = JSON.stringify(s) === JSON.stringify(scores);
    scores = s;
    const old = $('taste').querySelector('.scores');
    if (tasteDrawn === null || (old && same)) return;
    old?.remove();
    $('taste').append(scoreSection(s));
  }).catch(() => {});
}
// Inget av den förra personens smak får ligga kvar.
function forgetTaste() {
  tasteSeq++;
  exploreSeq++;
  tasteDrawn = openWord = scores = ownDrawn = null;
  trainShown = [];
  exploreImages.clear();
  $('explore-words').textContent = '';
  $('explore-pics').replaceChildren();
  vectorCache.clear();
  vectorPending.clear();
  exampleImages.clear();
  $('taste').replaceChildren();
  $('own-panel').replaceChildren();
}

// Utforska: tre rutor. trainShown: tavlorna i rutan Träna, samma tre tills man har svarat på någon av dem.
let trainShown = [], exploreSeq = 0;
const exploreImages = new Map();
function drawTrainPictures() {
  // Kontrolltavlor visas aldrig i förväg.
  const pool = unseen(false).filter(a => !isControl(a.id)).sort(controlOrder);
  if (trainShown.length < Math.min(3, pool.length) || !trainShown.every(id => pool.some(a => a.id === id)))
    trainShown = pool.slice(0, 3).map(a => a.id);
  const images = trainShown.map(id => {
    const a = arts.get(id);
    const img = kept(exploreImages, `${id} ${imageUrl(a, 400)}`, a, () => {});
    img.alt = '';
    return img;
  });
  const root = $('explore-pics');
  root.hidden = !images.length;
  if (images.length !== root.children.length || images.some((img, i) => root.children[i] !== img)) root.replaceChildren(...images);
}
// Det säkra, annars högst tre Kanske-ord, annars ingenting att säga.
function tasteLine() {
  const map = tasteMap(samples()), sure = summary(map);
  if (sure.length) return `Du dras mot ${listFormat.format(sure)}.`;
  // summary räknar bara säkra ord, men ska välja bland Kanske-orden på samma sätt.
  const maybe = summary(sortWords(map).maybe.map(t => ({ ...t, confidence: 1 })));
  return maybe.length ? `Kanske ${listFormat.format(maybe)}.` : 'Vet inte än';
}
// Orden väntar in bildvektorerna, och det gamla står kvar så länge.
function drawWordsTile() {
  const seq = ++exploreSeq;
  const put = text => { if ($('explore-words').textContent !== text) $('explore-words').textContent = text; };
  if (!answeredIds().some(id => !vectorCache.has(id))) return put(tasteLine());
  vectorsFailed().then(failed => {
    if (seq === exploreSeq && view === 'explore') put(failed ? 'Vet inte än' : tasteLine());
  });
}
function drawExplore() {
  drawTrainPictures();
  drawWordsTile();
}

// Profilsidan: en bit av Gillade och Historik. ownDrawn är nyckeln för det som ligger i panelen.
let ownTab = 'liked', ownDrawn = null;
const ownImages = new Map();
const ownImage = (a, kind) => kept(ownImages, `${kind} ${a.id} ${imageUrl(a, 400)}`, a, () => { ownDrawn = null; });
const nothingYet = ([title, text]) => [el('p', {}, el('b', { textContent: title })), el('p', { className: 'by', textContent: text })];
const seeAll = (textContent, onclick) => button(textContent, onclick, 'lank');
const seeList = (v, n) => seeAll(`Visa alla ${number(n)} ›`, () => { tab[v] = 'all'; openFrom(v); });
// Varje flik ger nyckeln för det den visar, och det som bygger det.
const OWN = {
  liked: () => {
    const list = listed('liked', 'all'), six = list.slice(0, 6);
    return [[list.length, six.map(a => [a.id, a.title, a.artist, a.url, imageUrl(a, 400)])], 'Gillade', () => list.length
      ? [el('div', { className: 'pics' }, ...six.map(a => link(a, ownImage(a, 'liked')))), seeList('liked', list.length)]
      : nothingYet(EMPTY.liked)];
  },
  history: () => {
    const list = listed('history', 'all'), five = list.slice(0, 5);
    const row = a => {
      const img = ownImage(a, 'history');
      // Titeln står bredvid.
      img.alt = '';
      return el('div', { className: 'rad', role: 'listitem' }, img, el('span', { textContent: a.title }), el('b', { textContent: swipes.get(a.id) ? 'Ja' : 'Nej' }));
    };
    return [[list.length, five.map(a => [a.id, a.title, swipes.get(a.id), imageUrl(a, 400)])], 'Historik', () => list.length
      ? [el('div', { role: 'list' }, ...five.map(row)), seeList('history', list.length)]
      : nothingYet(EMPTY.history.all)];
  },
};
function drawOwn() {
  for (const b of $('own-tabs').children) b.setAttribute('aria-pressed', b.dataset.own === ownTab);
  const [shown, title, build] = OWN[ownTab]();
  const next = JSON.stringify([ownTab, shown]);
  if (next === ownDrawn) return;
  ownDrawn = next;
  const panel = $('own-panel'), held = panel.contains(document.activeElement) && document.activeElement.textContent;
  panel.replaceChildren(el('h2', { textContent: title }), ...build());
  if (held) [...panel.querySelectorAll('button')].find(b => b.textContent === held)?.focus({ preventScroll: true });
}

// Kända stilar: listan med stilar, 10 bilder ur en stil och resultatet. Svaren ligger för sig (style_swipes) och
// rör aldrig swipes, kön eller modellen. explore: stilarna och mina svar på stilbilder, hämtade när vyn öppnas.
// sitting: omgången i en stil: bilderna och hur många som är besvarade.
let explore = null, screen = 'list', sitting = null, fetching = false, listSeq = 0, pageDrawn = null;
// Bildvektorerna för besvarade tavlor, null för dem som saknar. vectorPending: det som hämtas just nu.
const vectorCache = new Map(), vectorPending = new Map();
// Hämtar bara det som saknas, och väntar in en hämtning som redan pågår.
function fetchVectors(ids) {
  const missing = [...new Set(ids)].filter(id => !vectorCache.has(id));
  const fresh = missing.filter(id => !vectorPending.has(id));
  if (fresh.length) {
    const work = api.vectors(fresh).then(rows => {
      for (const id of fresh) vectorCache.set(id, null);
      for (const r of rows) vectorCache.set(Number(r.artwork_id), r.v);
    }).finally(() => { for (const id of fresh) vectorPending.delete(id); });
    for (const id of fresh) vectorPending.set(id, work);
  }
  return Promise.all(missing.map(id => vectorPending.get(id)));
}
const styleStack = el('div', { className: 'stack' });
// Mätaren och knapparna är kopior av Swipeas, utan id.
function copyOf(id) {
  const copy = $(id).cloneNode(true);
  for (const e of [copy, ...copy.querySelectorAll('[id]')]) e.removeAttribute('id');
  copy.hidden = false;
  return copy;
}
const styleMeter = copyOf('round'), styleButtons = copyOf('buttons');
const styleButton = name => styleButtons.querySelector('.' + name);
for (const b of styleButtons.children) b.disabled = false;
styleButton('yes').onclick = () => answerStyle(true);
styleButton('no').onclick = () => answerStyle(false);
styleButton('undo').onclick = undoStyle;

function forgetStyles() {
  explore = sitting = pageDrawn = null;
  screen = 'list';
  listSeq++;
  styleStack.replaceChildren();
  $('styles').replaceChildren();
}
// Ritar bara om när innehållet ändrats, så att bilderna inte blinkar och listan inte hoppar.
function page(key, ...nodes) {
  const next = JSON.stringify([screen, key]);
  if (next === pageDrawn) return;
  const moved = !pageDrawn?.startsWith(`["${screen}"`);
  pageDrawn = next;
  $('styles').replaceChildren(...nodes);
  if (moved) $('styles').scrollTop = 0;
}

const styleById = id => explore.styles.find(s => s.id === id);
// Tavlor som inte längre finns hoppas över.
const exists = p => p.art == null || arts.has(p.art);
const picturesIn = style => style.pictures.filter(exists);
const about = p => p.art != null ? arts.get(p.art) : p;
function stylePicture(p, width) {
  if (p.art != null) return picture(arts.get(p.art), width, width < 1000 ? 'lazy' : 'eager');
  return el('img', { src: `stilar/${p.id}${width < 1000 ? '-liten' : ''}.jpg`, alt: `${p.title} av ${p.artist}`, draggable: false });
}

// En sida under Utforska, med fokus på pilen tillbaka: knappen som trycktes försvinner med sidan.
function openSub(v) {
  openView(v);
  $('back').focus({ preventScroll: true });
}
function openStyles() {
  forgetStyles();
  openSub('styles');
}
function drawStyles() {
  if (!explore) screen = 'list';
  const style = screen === 'list' ? null : styleById(sitting.id);
  $('title').textContent = style?.name ?? TITLES.styles;
  $('styles').classList.toggle('deck', screen === 'cards');
  if (!explore) fetchStyles();
  else if (screen === 'cards') drawDeck();
  else if (screen === 'result') drawResult();
  else drawStyleList();
}
async function fetchStyles() {
  page('hämtar', el('p', { className: 'by', textContent: 'Hämtar stilarna …' }));
  if (fetching) return;
  fetching = true;
  const who = userId;
  let failed = false;
  try {
    const [styles, given] = await Promise.all([api.styles(), api.styleSwipes()]);
    // En stil utan bilder kvar går inte att utforska.
    if (who === userId) explore = {
      styles: styles.filter(s => picturesIn(s).length),
      given: new Map(given.map(g => [g.picture, { style: g.style, liked: g.liked }])),
      museum: new Map(styles.flatMap(s => s.pictures.filter(p => p.art == null).map(p => [pictureKey(p), p]))),
    };
  } catch (e) {
    console.error(e);
    failed = true;
  }
  fetching = false;
  if (view !== 'styles') return;
  if (!failed) return drawStyles();
  page('fel', emptyState('Kunde inte hämta stilarna', 'Kolla nätet och försök igen.', button('Försök igen', drawStyles, 'main')));
}

// Vanliga svar och svar på stilbilder, som motorn vill ha dem.
function answeredArts() {
  const found = [...swipes].map(([id, liked]) => ({ id, liked }));
  for (const [key, g] of explore.given) if (key.startsWith('art:')) found.push({ id: Number(key.slice(4)), liked: g.liked });
  return found.filter(a => arts.has(a.id));
}
function comparisonSamples() {
  const out = answeredArts().filter(a => vectorCache.get(a.id))
    .map(a => ({ v: vectorCache.get(a.id), liked: a.liked, artist: arts.get(a.id).artist }));
  for (const [key, g] of explore.given) {
    const p = explore.museum.get(key);
    if (p) out.push({ v: p.v, liked: g.liked, artist: p.artist });
  }
  return out;
}
async function drawStyleList() {
  const seq = ++listSeq;
  const ids = answeredArts().map(a => a.id);
  let failed = false;
  if (ids.some(id => !vectorCache.has(id))) {
    if (!pageDrawn?.startsWith('["list"')) page('räknar', el('p', { className: 'by', textContent: 'Jämför din smak …' }));
    try {
      await fetchVectors(ids);
    } catch (e) {
      console.error(e);
      failed = true;
    }
  }
  if (seq !== listSeq || view !== 'styles' || screen !== 'list') return;
  const { near, far } = failed ? { near: [], far: null } : compareStyles(explore.styles, comparisonSamples());
  const shown = new Set([...near, far]);
  const rest = explore.styles.filter(s => !shown.has(s.id));
  const heading = text => el('h2', { className: 'k', textContent: text });
  const arrow = () => el('i', { textContent: '›', ariaHidden: 'true' });
  const tileOf = s => {
    const images = picturesIn(s).slice(0, 3).map(p => Object.assign(stylePicture(p, 400), { alt: '' }));
    return el('button', { type: 'button', className: 'stil', onclick: () => openStyle(s.id) }, ...images,
      el('span', { className: 'under' },
        el('span', {}, el('b', { textContent: s.name }), el('span', { className: 'by', textContent: s.time })), arrow()));
  };
  const row = s => el('button', { type: 'button', onclick: () => openStyle(s.id) },
    el('span', { textContent: s.name }), el('span', { className: 'by', textContent: `${s.time} ›` }));
  const list = el('div', { className: 'lista' }, ...rest.map(row));
  const top = failed
    ? [emptyState('Kunde inte jämföra din smak', 'Kolla nätet och försök igen.', button('Försök igen', drawStyles, 'main'))]
    : !near.length && !far ? [
      el('h2', { textContent: 'Vet inte än, prova några stilar' }),
      el('p', { textContent: 'När du har svarat mer visar vi vilka stilar som liknar din smak.' })]
    : [
      ...(near.length ? [heading('Det här liknar din smak mest'), ...near.map(id => tileOf(styleById(id)))] : []),
      ...(far ? [heading('Längst från din smak'), tileOf(styleById(far))] : []),
      heading('Alla stilar')];
  page([near, far, failed, [...near, far].filter(Boolean).map(id => picturesIn(styleById(id)).slice(0, 3).map(pictureKey))], ...top, list);
}

// Är allt i stilen redan besvarat visas resultatet för hela stilen.
function openStyle(id) {
  const style = styleById(id), all = picturesIn(style);
  const left = nextPictures({ ...style, pictures: all }, explore.given);
  const pictures = left.length ? left : all;
  sitting = { id, pictures, done: left.length ? 0 : pictures.length };
  screen = left.length ? 'cards' : 'result';
  drawStyles();
  $('back').focus({ preventScroll: true });
}
function styleCard(p, top) {
  const { title, artist } = about(p);
  const c = cardShell(top, el('figure', {}, stylePicture(p, 1000),
    el('div', { className: 'name caption' }, el('span', { textContent: title }), el('span', { className: 'by', textContent: artist }))));
  c.dataset.picture = pictureKey(p);
  if (top) drag(c, () => {}, answerStyle); else c.inert = true;
  return c;
}
function drawDeck() {
  sitting.pictures = sitting.pictures.filter((p, i) => i < sitting.done || exists(p));
  const { pictures, done } = sitting;
  if (done >= pictures.length) {
    screen = 'result';
    return drawStyles();
  }
  if ($('styles').firstChild !== styleStack) {
    $('styles').replaceChildren(styleStack, styleMeter, styleButtons);
    pageDrawn = null;
  }
  const now = [pictures[done + 1], pictures[done]].filter(Boolean);
  // Samma kort ritas inte om, så att ett drag inte avbryts när allt läses om i bakgrunden.
  if ([...styleStack.children].map(c => c.dataset.picture).join() !== now.map(pictureKey).join())
    styleStack.replaceChildren(...now.map(p => styleCard(p, p === pictures[done])));
  drawMeter(styleMeter, done, pictures.length);
  styleButton('undo').disabled = !done;
}
async function answerStyle(liked) {
  if (busy || view !== 'styles' || screen !== 'cards') return;
  const c = styleStack.querySelector('.top');
  if (!c) return;
  busy = true;
  const now = sitting, key = pictureKey(now.pictures[now.done]);
  const gone = flyOff(c, liked);
  try {
    await Promise.all([api.styleSwipe(key, now.id, liked), gone]);
    explore?.given.set(key, { style: now.id, liked });
    now.done++;
  } catch {
    toast('Kunde inte spara. Kolla nätet och försök igen.');
    // Kortet har flugit iväg, så det ritas på nytt.
    styleStack.replaceChildren();
  }
  busy = false;
  if (view === 'styles') drawStyles();
}
async function undoStyle() {
  if (busy || !sitting?.done) return;
  busy = true;
  const now = sitting, key = pictureKey(now.pictures[now.done - 1]);
  try {
    await api.undoStyleSwipe(key);
    explore?.given.delete(key);
    now.done--;
  } catch { toast('Kunde inte ångra. Försök igen.'); }
  busy = false;
  if (view === 'styles') drawStyles();
}
function drawResult() {
  const style = styleById(sitting.id);
  const rows = sitting.pictures.slice(0, sitting.done).filter(p => exists(p) && explore.given.has(pictureKey(p)))
    .map(p => ({ p, liked: explore.given.get(pictureKey(p)).liked }));
  const sentence = described(rows.map(r => ({ art: r.p.art != null ? arts.get(r.p.art) : r.p, liked: r.liked })));
  const left = picturesIn(style).filter(p => !explore.given.has(pictureKey(p))).length;
  const group = (name, liked, className) => {
    const list = rows.filter(r => r.liked === liked);
    return list.length ? [el('h2', { className: 'k', textContent: name }),
      el('div', { className }, ...list.map(r => Object.assign(stylePicture(r.p, 400), { alt: about(r.p).title })))] : [];
  };
  page([style.id, rows.map(r => [pictureKey(r.p), r.liked]), left],
    el('h2', { textContent: `Du gillade ${rows.filter(r => r.liked).length} av ${rows.length}` }),
    ...(sentence ? [el('p', { textContent: sentence })] : []),
    ...group('Ja', true, 'svar'), ...group('Nej', false, 'svar nej'),
    ...(left ? [button(`${Math.min(10, left)} till`, () => openStyle(style.id), 'main')] : []),
    button('Välj en annan stil', toStyleList));
}
function toStyleList() {
  screen = 'list';
  sitting = null;
  drawStyles();
  $('back').focus({ preventScroll: true });
}
// Pilen i rubrikraden går från en stil till listan, och annars till rutan i Utforska.
function back() {
  if (view === 'styles' && screen !== 'list') return toStyleList();
  const from = view;
  openView('explore');
  $(`tile-${from}`).focus({ preventScroll: true });
}

const ios = /iPhone|iPad/.test(navigator.userAgent);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const subscription = async () => canPush ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null;

async function drawMore() {
  const days = lastRun ? (Date.now() - new Date(lastRun.ran_at)) / 864e5 : 0;
  drawGroupList();
  drawFilterList();
  // Kollens antal räknas inte efter filtret, så de visas inte.
  $('run').textContent = !lastRun ? 'Ingen koll har körts än.'
    : `Senaste kollen ${new Date(lastRun.ran_at).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' })} ` +
      (lastRun.ok ? 'gick bra.' : 'misslyckades.') +
      (days > 2 ? ' Datorn har inte kollat på flera dagar.' : '');
  const on = canPush && Notification.permission === 'granted' && await subscription();
  $('push').hidden = !canPush || Notification.permission === 'denied';
  $('push').setAttribute('aria-checked', !!on);
  $('push').dataset.on = on ? '1' : '';
  $('push-test').hidden = !on;
  $('push-text').textContent = on ? 'Notiser är på för den här enheten.'
    : !canPush && ios && !standalone ? 'Öppna sidan i Safari, tryck på Dela och välj Lägg till på hemskärmen. Öppna sedan appen därifrån för att slå på notiser.'
    : !canPush ? 'Den här webbläsaren stöder inte notiser.'
    : Notification.permission === 'denied' ? 'Notiser är blockerade. Tillåt dem i telefonens inställningar för Tavelswipe.'
    : 'Få en notis de dagar det finns nya tavlor i filtret.';
}
const BLOCKED = 'Notiser är blockerade. Tillåt dem i telefonens inställningar för Tavelswipe.';
// Inget await före requestPermission: iOS kräver att frågan ställs direkt i klicket.
async function togglePush() {
  const on = !!$('push').dataset.on;
  $('push').disabled = true;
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
  $('push').disabled = false;
  drawMore();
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

const TITLES = { swipe: 'Swipea', liked: 'Gillade', matches: 'Matcher', history: 'Historik', taste: 'Smak', more: 'Inställningar', profile: 'Profil', explore: 'Utforska', train: 'Träna', styles: 'Kända stilar' };
function show(v) {
  // Byter man vy stängs listan, men inte när samma vy ritas om i bakgrunden.
  const stays = v === view;
  if (!stays) closeMenu();
  view = v;
  const own = PROFILE.includes(v), sub = EXPLORE.includes(v);
  // Sidorna under Utforska hör till den fliken.
  document.querySelectorAll('[data-view]').forEach(b => markCurrent(b, b.dataset.view === (sub ? 'explore' : v)));
  // Profil längst ner är markerad även på sidorna man når därifrån.
  if (own) markCurrent($('profile'), true);
  // Under Utforska ligger en pil tillbaka där menyknappen annars är.
  $('menu-open').hidden = !own;
  $('back').hidden = !sub;
  $('styles').hidden = v !== 'styles';
  $('explore').hidden = v !== 'explore';
  $('top').classList.toggle('styling', v === 'styles');
  if (v !== 'styles') styleStack.replaceChildren();
  $('title').textContent = TITLES[v];
  // På datorn har Swipea ingen rubrik, så att tavlan blir så stor som möjligt.
  $('top').classList.toggle('swiping', v === 'swipe');
  $('top-choice').hidden = v !== 'matches';
  $('own-top').hidden = $('own').hidden = v !== 'profile';
  // Swipea och Träna delar kortytan.
  $('swipe').hidden = v !== 'swipe' && v !== 'train';
  $('swipe').classList.toggle('training', v === 'train');
  $('list').hidden = !(v in CHOICES);
  $('taste').hidden = v !== 'taste';
  $('more').hidden = v !== 'more';
  if (v === 'more') drawMore();
  else if (v === 'taste') drawTaste(stays);
  else if (v === 'profile') drawOwn();
  else if (v === 'styles') drawStyles();
  else if (v === 'explore') drawExplore();
  else if (v === 'swipe' || v === 'train') setMode(v === 'swipe' ? 'buy' : 'train');
  else {
    drawList();
    // Bara matchningarna ritas om: under Gillade ska ändrade rutor ligga kvar.
    api.groupMatches().then(m => { rows = m; counts(); if (view === v && v === 'matches') drawList(); }).catch(() => {});
  }
}

// Vyn öppnas av användaren.
function openView(v) {
  show(v);
  syncGroup();
}

// Sidorna om en själv. De nås från profilsidan och från en låda från vänster, som på dator alltid ligger framme.
const PROFILE = ['liked', 'history', 'more'];
// Sidorna man når från rutorna i Utforska.
const EXPLORE = ['taste', 'train', 'styles'];
let drawerOpen = false, drawerOpener = null;
const wide = matchMedia('(min-width: 700px)');
const markCurrent = (b, on) => on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
function setDrawer(open) {
  drawerOpen = open;
  $('drawer').classList.toggle('on', open);
  $('shade').classList.toggle('on', open);
  $('drawer').inert = !open && !wide.matches;
  $('menu-open').setAttribute('aria-expanded', open);
}
// opener saknas när lådan dras fram, och menyknappen finns bara på profilsidorna.
function openDrawer(opener = $('menu-open').hidden ? $('profile') : $('menu-open')) {
  if (wide.matches) return;
  drawerOpener = opener;
  setDrawer(true);
  // I Swipea, Utforska och Matcher är ingen rad markerad, och då får ingen rad se vald ut.
  ($('drawer').querySelector('[aria-current]') ?? $('drawer')).focus({ preventScroll: true });
}
function closeDrawer(focus = drawerOpener) {
  if (!drawerOpen) return;
  setDrawer(false);
  focus.focus({ preventScroll: true });
}

// Vågrätt drag flyttar lådan med fingret. Ett lodrätt drag rullar sidan som vanligt.
const SURFACES = '#swipe, #explore, #list, #taste, #styles, #more, #own, #drawer, #shade';
// Kortets drag frågar samma sak, så att ett drag aldrig både flyttar lådan och svarar.
const pullFrom = e => !wide.matches && canPull(view === 'styles' && screen === 'cards' ? 'swipe' : view, e.clientX, drawerOpen);
let pull = null, pulled = false;
function movePull(p) {
  // Medan lådan följer med draget går ingen text att markera.
  $('app').classList.toggle('pulling', p !== null);
  $('drawer').style.transition = $('shade').style.transition = p === null ? '' : 'none';
  $('drawer').style.transform = p === null ? '' : `translateX(${p}px)`;
  $('shade').style.opacity = p === null ? '' : 1 + p / $('drawer').offsetWidth;
}
function startPull(e) {
  pulled = false;
  if (!pullFrom(e) || e.button || !e.isPrimary || document.querySelector('dialog[open]')
    || e.target.closest('input, select, .menu') || !e.target.closest(SURFACES)) return;
  pull = { x: e.clientX, y: e.clientY, t: e.timeStamp, dx: 0 };
}
function duringPull(e) {
  if (!pull) return;
  // Knappen släpptes utanför innan draget hann börja.
  if (!e.buttons) return endPull(e);
  const x = e.clientX - pull.x, y = e.clientY - pull.y;
  if (!pulled) {
    if (Math.abs(x) < 8 && Math.abs(y) < 8) return;
    if (Math.abs(y) > Math.abs(x)) { pull = null; return; }
    pulled = true;
    // Musen har hunnit markera text innan draget visade sig vara menyns.
    getSelection().removeAllRanges();
    $('app').setPointerCapture(e.pointerId);
  }
  pull.dx = x;
  movePull(position(drawerOpen, x, $('drawer').offsetWidth));
}
function endPull(e) {
  if (!pull) return;
  const { dx, t } = pull;
  pull = null;
  // Även när ett andra finger har nollat pulled får inget av draget bli kvar.
  movePull(null);
  if (!pulled) return;
  if (e.type !== 'pointerup') return;
  const open = settle(drawerOpen, dx, dx / (e.timeStamp - t));
  if (open && !drawerOpen) openDrawer();
  else if (!open) closeDrawer();
}

let loadedAt = 0;
async function load() {
  const seq = groupSeq;
  const [user, members, a, s, m, r, g] = await Promise.all([api.user(), api.members(), api.artworks(), api.swipes(), api.groupMatches(), api.lastRun(), readGroups()]);
  if (!members.length) throw Object.assign(new Error('ej medlem'), { notMember: true });
  myName = members.find(x => x.user_id === user?.id)?.name ?? '';
  names = new Map(members.map(x => [x.user_id, x.name || 'någon utan namn']));
  drawAccount(user);
  if (userId !== user?.id) {
    // Inget av den förra personens svar eller jämförelse får ligga kvar.
    forgetStyles();
    forgetTaste();
    userId = user?.id;
    round = readRounds();
    chosen = readChosen();
    savedGroup = readGroup();
  }
  if (!group || seq === groupSeq) {
    applyGroups(g);
    group = choose(groups, savedGroup);
  }
  const current = queue[0]?.id;
  arts = new Map(a.map(x => [x.id, x]));
  swipes = new Map(s.map(x => [x.artwork_id, x.liked]));
  reasons = new Map(s.map(x => [x.artwork_id, x.reasons ?? []]));
  rows = m;
  lastRun = r;
  loadedAt = Date.now();
  // Appen börjar alltid inom filtret, även när allt där är sett. Då syns vägen till filtret och till träningen.
  mode ??= 'buy';
  const keep = arts.get(current);
  rerank(keep && !swipes.has(current) && inMode(mode, keep) ? keep : undefined);
}
function drawAccount(user) {
  const name = myName || user?.email || '';
  $('me').textContent = $('own-name').textContent = name || 'Konto';
  $('me-name').textContent = name ? `Inloggad som ${name}.` : 'Inloggad.';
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

// Knappen som trycktes försvinner med sidan, så fokus går till menyknappen eller den valda raden i spalten.
function openFrom(v) {
  openView(v);
  (wide.matches ? $('drawer').querySelector('[aria-current]') : $('menu-open')).focus({ preventScroll: true });
}
document.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => {
  openView(b.dataset.view);
  // Valet stänger lådan, och knappen som hade fokus följer med ut.
  closeDrawer($('menu-open').hidden ? $('profile') : $('menu-open'));
}; });
$('own-more').onclick = () => openFrom('more');
$('tile-taste').onclick = () => openSub('taste');
$('tile-train').onclick = () => openSub('train');
$('tile-styles').onclick = openStyles;
$('back').onclick = back;
for (const b of $('own-tabs').children) {
  // Samma ikoner som i menyn.
  b.prepend($('drawer').querySelector(`[data-view=${b.dataset.own}] svg`).cloneNode(true));
  b.onclick = () => { ownTab = b.dataset.own; drawOwn(); };
}
$('menu-open').onclick = () => openDrawer($('menu-open'));
$('shade').onclick = () => closeDrawer();
wide.addEventListener('change', () => { pull = null; movePull(null); setDrawer(false); });
setDrawer(false);
$('app').addEventListener('pointerdown', startPull);
$('app').addEventListener('pointermove', duringPull);
$('app').addEventListener('pointerup', endPull);
$('app').addEventListener('pointercancel', endPull);
// Klicket direkt efter ett drag ska inte öppna en länk eller trycka på en knapp. e.detail är 0 från tangentbordet.
$('app').addEventListener('click', e => {
  if (!e.detail || !pulled) return;
  e.preventDefault();
  e.stopPropagation();
}, true);
// Ett tryck bredvid listan stänger den, utan att en tavla under trycket öppnas. I Swipea gör trycket inget annat.
const besideMenu = e => menuOpen && !e.target.closest(`.menu, ${OPENERS}`);
const onCard = e => view === 'swipe' && e.target.closest('#swipe');
// Kortet får inte heller se fingret, så att det inte flyttas eller svarar.
// Ett drag med musen som börjar på listan och slutar bredvid stänger den inte.
let fromMenu = false;
$('app').addEventListener('pointerdown', e => {
  fromMenu = !!e.target.closest('.menu');
  if (besideMenu(e) && onCard(e)) e.stopPropagation();
}, true);
$('app').addEventListener('click', e => {
  if (!besideMenu(e) || e.detail && fromMenu) return;
  const opener = filterButton(), swallow = onCard(e);
  closeMenu();
  if (swallow) e.stopPropagation();
  if (swallow || e.target.closest('a')) e.preventDefault();
  // En annan knapp behåller fokus och gör sitt.
  if (swallow || !e.target.closest('button, input')) opener?.focus({ preventScroll: true });
}, true);
// Webbläsarens eget dra-och-släpp (länk, bild, markerad text) tar draget ifrån appen. Textfält får ha kvar det.
$('app').addEventListener('dragstart', e => {
  // Dras markerad text är målet en textnod, som saknar closest.
  const target = e.target.closest ? e.target : e.target.parentElement;
  if (target.closest(SURFACES) && !target.closest('input, textarea')) e.preventDefault();
});
$('yes').onclick = () => decide(true);
$('no').onclick = () => decide(false);
$('undo').onclick = undo;
$('filter-open').onclick = toggleMenu;
$('needed-less').onclick = () => stepNeeded(-1);
$('needed-more').onclick = () => stepNeeded(1);
$('group-new').onclick = openCreate;
$('group-join').onclick = () => openJoin($('group-join'));
$('invite-show').onclick = () => openJoin($('invite-show'));
$('create-form').onsubmit = createGroup;
$('create-name').oninput = () => nameError('');
$('create-cancel').onclick = () => $('create').close();
$('join-close').onclick = () => $('join').close();
$('sure-cancel').onclick = () => $('sure').close();
$('sure-yes').onclick = () => sureYes();
for (const id of ['create', 'join', 'sure']) $(id).onclose = () => closedDialog(id);
$('filter-sizes').append(...sizeButtons);
$('filter-form').oninput = edited;
$('filter-form').onsubmit = saveFilter;
$('filter-cancel').onclick = () => $('filter').close();
$('filter').onclose = () => {
  document.body.append($('toast'));
  // Raden kan ha ritats om, så den letas upp på nytt.
  const again = view === 'more' ? $('filter-list').querySelector(`[data-group="${editing}"]`) : filterButton();
  (filterOpener?.isConnected && filterOpener.checkVisibility() ? filterOpener : again)?.focus();
};
$('category-open').onclick = openCategories;
$('category-list').append(...categoryParts.map(p => p.box));
$('category-close').onclick = $('category-show').onclick = () => $('categories').close();
$('category-reset').onclick = () => {
  setChosen({});
  drawCategories();
  // Knappen stängs av när inget är valt, så fokus flyttas vidare.
  $('categories-title').focus();
};
// Kön räknas om först nu, med samma skydd för det översta kortet som vid ändrat filter.
$('categories').onclose = () => {
  document.body.append($('toast'));
  if (JSON.stringify(chosen) !== choiceAtOpen) redrawFilter();
  $('category-open').focus();
};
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
  if (e.key === 'Escape' && drawerOpen) return closeDrawer();
  if (e.key === 'Escape' && menuOpen) {
    closeMenu();
    filterButton()?.focus();
    return;
  }
  const respond = view === 'swipe' || view === 'train' ? decide : view === 'styles' && screen === 'cards' ? answerStyle : null;
  if (!respond || drawerOpen || menuOpen || $('app').hidden || document.querySelector('dialog[open]') || e.target.closest('input, select') || e.repeat) return;
  if (e.key === 'Escape') $('stack').querySelector('.top.open')?.close();
  if (e.key === 'ArrowRight') respond(true);
  if (e.key === 'ArrowLeft') respond(false);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  checkVersion();
  if (Date.now() - loadedAt > 10 * 60e3) refresh();
  else syncGroup();
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(console.error);
  navigator.serviceWorker.addEventListener('message', refresh);
}
showVersion();
checkVersion();
start();
