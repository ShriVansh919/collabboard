/** The pages: the title, joining a board, the board itself, and the example. */
import './style.css';
import type { Kind } from '../shared/game.ts';
import { INKS, type Item, MAX, newId, type Op, type Person, words } from '../shared/protocol.ts';
import { Doc, Steps } from './doc.ts';
import { Friends } from './friends.ts';
import { DARES } from './dares.ts';
import { burst, ring } from './effects.ts';
import { Eyes, lookAt, moods } from './eyes.ts';
import { colorOf } from './films.ts';
import { Hand } from './hand.ts';
import { Hub } from './hub.ts';
import { picture } from './picture.ts';
import { Play } from './play.ts';
import { Replay } from './replay.ts';
import { sound } from './sound.ts';
import { memory, Sync } from './sync.ts';
import { calm, Table } from './table.ts';

const $ = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector<T>(q)!, $$ = <T extends HTMLElement>(q: string) => [...document.querySelectorAll<T>(q)];
const body = document.body, wait = (ms: number) => new Promise((r) => setTimeout(r, calm ? 0 : ms));
interface Old { id: string; title: string; at: number }

for (const q of ['.logo', '.host']) new Eyes($(q));
let table: Table;
try { table = new Table($('.stage'), $('.cursors'), $<HTMLCanvasElement>('.light')); } catch (e) { body.classList.add('nogl'); throw e; }

const profile = { key: memory.get('cb:key', ''), name: memory.get('cb:name', ''), ink: memory.get('cb:ink', 0) };
if (!profile.key) memory.set('cb:key', (profile.key = newId() + newId()));

let doc = new Doc(), paper: Doc | null = null, sync: Sync | null = null, friends: Friends | null = null, replay: Replay | null = null, board = '', people: Person[] = [], online = true;
const steps = { now: new Steps(() => null, () => {}) };
const hand = new Hand(table, {
  act: run,
  step: (back) => steps.now.add(back),
  undo: () => steps.now.undo(), redo: () => steps.now.redo(),
  text: (id) => (paper ?? doc).items.get(id)?.text ?? '',
  drew(l) { friends?.answer(l); if (play.dare) play.drew(); else if (l.fill) sound.pop(); },
  snapped(l) { const [x, y] = table.on(...middle(l.p)), r = Math.max(...l.p.map((q) => Math.hypot(...minus(q, middle(l.p))))) * table.cam.z; ring(x, y, r, colorOf(table.guests.get(table.me)?.ink ?? 0)); sound.pop(); },
});

/** Do one op on whatever sheet is on the table: the board, or a game's. */
function run(op: Op) { const back = (paper ?? doc).apply(op, table.me); if (back) paper ? play.op(op) : sync?.push(op); return back; }
const middle = (p: [number, number][]): [number, number] => [p.reduce((n, q) => n + q[0], 0) / p.length, p.reduce((n, q) => n + q[1], 0) / p.length];
const minus = (a: [number, number], b: [number, number]): [number, number] => [a[0] - b[0], a[1] - b[1]];
const play: Play = new Play(table, hand, {
  people: () => people,
  seat: (list, me) => { table.clear(); seated(list, me); },
  desk(d) {
    if (!d && paper) { paper = null; table.wipe(); table.quiet = true; for (const i of doc.shown()) table.show(i); table.quiet = false; if (sync) table.fit(true); }
    else if (d) { paper = d; d.changed = (i) => table.show(i); }
    steps.now = new Steps(run, buttons); buttons();
  },
  inks: () => seated(people, table.me),
  ready: () => ready(), say: (t) => say(t), save: (n) => void picture(table, n).then((ok) => ok || say('There is nothing to save yet.')),
  home: () => { history.pushState(null, '', '/play'); route(); },
});
document.addEventListener('gamestart', () => { endReplay(); $('.share').hidden = $('.lobby').hidden = true; });
const hub = new Hub(table, (kind) => { wanted = kind; profile.name ? make() : (hub.close(), table.clear(), home(), askName({ id: null, ink: profile.ink }, new Set(), 'What should others call you?', 'Start')); });
/** The game somebody came to play with friends. */ let wanted: Kind | null = null;

/* small helpers */
let hush = 0;
function say(text: string, stay = false) {
  const el = $('.say');
  clearTimeout(hush);
  el.textContent = text; el.classList.toggle('on', !!text);
  if (text && !stay) hush = window.setTimeout(() => say(online ? '' : OFFLINE, !online), 2600);
}
const OFFLINE = 'Offline. Keep drawing, it will catch up.';
const name = () => $<HTMLInputElement>('.name').value.trim();
function setTitle(t: string) {
  const el = $<HTMLInputElement>('.name');
  if (document.activeElement !== el) el.value = t;
  el.style.width = `${Math.max(9, (el.value || el.placeholder).length + 1)}ch`;
  document.title = t ? `${t}, CollabBoard` : 'CollabBoard';
  remember();
}
function remember() {
  if (!board || !sync) return;
  const old = memory.get<Old[]>('cb:boards', []).filter((b) => b.id !== board);
  memory.set('cb:boards', [{ id: board, title: name(), at: Date.now() }, ...old].slice(0, 12));
}
function buttons() {
  const some = doc.items.size > 0;
  $<HTMLButtonElement>('.undo').disabled = !steps.now.canUndo; $<HTMLButtonElement>('.redo').disabled = !steps.now.canRedo;
  $<HTMLButtonElement>('.play').disabled = $<HTMLButtonElement>('.save').disabled = !some;
  body.classList.toggle('empty', !some);
}
/** Which of your hands and buttons work right now. */
function ready() {
  hand.on = !!table.me && !replay && !table.peeled && !body.classList.contains('home') && !body.classList.contains('hub') && (!play.on || play.mine);
  body.classList.toggle('drawing', play.on && play.mine);
  body.classList.toggle('peeled', table.peeled); body.classList.toggle('replaying', !!replay); body.classList.toggle('watch', !table.me);
}

/* inks: six dots, the ones other people hold are taken */
function dots(home: HTMLElement, taken: Set<number>, now: number, pick: (i: number) => void) {
  home.replaceChildren(...INKS.map((ink, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.title = ink.name; b.disabled = taken.has(i);
    b.setAttribute('aria-label', taken.has(i) ? `${ink.name}, taken` : ink.name); b.setAttribute('aria-pressed', `${i === now}`);
    b.style.setProperty('--c', ink.color);
    b.onclick = () => pick(i);
    return b;
  }));
}
function seated(list: Person[], me: string) {
  people = list;
  table.seat(list, me);
  const mine = list.find((p) => p.id === me);
  if (mine) {
    const three = play.inks;
    document.documentElement.style.setProperty('--me', INKS[mine.ink].color);
    profile.ink = mine.ink;
    dots($('.tray .inks'), new Set(three ? [0, 4, 5] : list.filter((p) => p.id !== me).map((p) => p.ink)), mine.ink, (ink) => {
      if (three) { sound.ink(ink); return seated(people, `s${ink}`); }
      memory.set('cb:ink', ink);
      if (sync) sync.rename(profile.name, ink); else seated(people.map((p) => (p.id === me ? { ...p, ink } : p)), me);
    });
  }
  ready();
}

/* opening and closing a board */
function begin() {
  doc = new Doc();
  doc.changed = (i) => { if (!paper) table.show(i); if (body.classList.contains('empty')) buttons(); };
  steps.now = new Steps(run, buttons);
  buttons();
}
function leave() {
  if (!paper) keepCopy();
  hand.stop(); endReplay(); play.close(); hub.close(); friends?.end(); friends = null; sync?.close(); sync = null; board = '';
  online = true; say('');
  $('.share').hidden = $('.lobby').hidden = true;
  table.clear(); table.peel(false); people = [];
}
async function lift() {
  if (!body.classList.contains('home')) return;
  body.classList.remove('home', 'asking');
  table.title(false);
  await wait(620);
}
/** The last few boards as they were, so a board you know is there at once, before the connection is. */
interface Copy { me: string; title: string; people: Person[]; items: Item[] }
function keepCopy() {
  if (!board || !sync || !table.me || !doc.items.size) return;
  const copy: Copy = { me: table.me, title: name(), people, items: doc.all() }, text = JSON.stringify(copy);
  memory.set(`cb:copy:${board}`, text.length < 6e5 ? copy : null);
  for (const b of memory.get<Old[]>('cb:boards', []).slice(4)) memory.set(`cb:copy:${b.id}`, null);
}
addEventListener('pagehide', () => { remember(); keepCopy(); });
async function openBoard(id: string) {
  leave(); begin();
  board = id;
  body.classList.remove('example');
  setTitle('');
  const url = `${location.origin.replace('http', 'ws')}/api/boards/${id}/live`;
  const copy = memory.get<Copy | null>(`cb:copy:${id}`, null);
  const opening = window.setTimeout(() => { if (board === id && first) say('Opening…', true); }, 900);
  let first = true, laid = false, wait_: (() => void)[] = [];
  /** News waits until the title is out of the way. */
  const then = (f: () => void) => { if (laid) f(); else wait_.push(f); };
  void lift().then(() => {
    laid = true;
    if (board !== id) return;
    if (copy && first && !wait_.length) {
      table.quiet = true;
      seated(copy.people.map((p) => ({ ...p, here: p.id === copy.me })), copy.me); setTitle(copy.title);
      doc.load(copy.items, memory.get<Op[]>(`cb:out:${id}`, []), copy.me);
      table.quiet = false; table.fit(true); buttons();
    }
    for (const f of wait_) f();
    wait_ = [];
  });
  sync = new Sync(url, `cb:out:${id}`, doc, { ...profile }, {
    people: (list, me) => then(() => {
      for (const p of list) if (!first && p.here && p.id !== me && !people.find((o) => o.id === p.id)?.here) { say(`${p.name} is here`); sound.ink(p.ink); }
      seated(list, me);
      if (!$('.lobby').hidden) lobby(true);
    }),
    title: (t) => then(() => setTitle(t)),
    load: (f) => then(() => { table.quiet = first; f(); table.quiet = false; }),
    live: (by, m) => table.live(by, m),
    online(on) { if (on === online) return; online = on; say(on ? 'Back online' : OFFLINE, !on); },
    ready: () => then(() => {
      clearTimeout(opening);
      if (first) { if (!copy) table.fit(true); if ($('.say').textContent === 'Opening…') say(''); if (!table.me) say('This board is full, so you are watching.', true); }
      first = false;
      buttons(); ready();
      if (wanted) { lobby(true, wanted); wanted = null; }
    }),
    game: (v) => then(() => play.update(v, wire)), gitems: (r, i) => then(() => play.items(r, i)), gop: (r, by, op) => play.gop(r, by, op), said: (by, t, how) => play.said(by, t, how),
  });
}
async function openExample() {
  leave(); begin();
  body.classList.add('example');
  await lift();
  if (location.pathname !== '/example') return;
  setTitle('Winter fest'); document.title = 'Example, CollabBoard';
  seated([{ id: 'you', name: 'You', ink: 0, here: true }, { id: 'meera', name: 'Meera', ink: 1, here: true }, { id: 'zoya', name: 'Zoya', ink: 2, here: true }, { id: 'kabir', name: 'Kabir', ink: 3, here: true }], 'you');
  const c = table.cam, [l, r, t, b] = innerWidth <= 760 ? [0, 0, 100, 170] : [124, 116, 64, 64];
  c.tz = Math.max(innerWidth <= 760 ? 0.46 : 0.3, Math.min((innerWidth - l - r) / 1500, (innerHeight - t - b) / 860, 1.6)); c.tx = -(l - r) / 2 / c.tz; c.ty = -(t - b) / 2 / c.tz; table.jump();
  friends = new Friends(table, (op, by) => doc.apply(op, by));
  buttons();
}

/* the first page */
type Ask = { id: string | null; ink: number };
let ask: Ask | null = null;
function askName(a: Ask, taken: Set<number>, line: string, go: string) {
  ask = a;
  if (taken.has(a.ink)) a.ink = INKS.findIndex((_, i) => !taken.has(i));
  body.classList.add('asking');
  $('.hero p').textContent = line; $('.ask .go').textContent = go;
  const pick = (i: number) => { a.ink = i; dots($('.ask .inks'), taken, i, pick); };
  pick(a.ink);
  const f = $<HTMLInputElement>('.ask input');
  f.value = profile.name;
  if (matchMedia('(pointer: fine)').matches) f.focus({ preventScroll: true });
}
$<HTMLFormElement>('.ask').onsubmit = (e) => {
  e.preventDefault();
  const f = $<HTMLInputElement>('.ask input'), n = words(f.value, MAX.name);
  if (!n) { f.value = ''; f.focus(); return; }
  Object.assign(profile, { name: n, ink: ask!.ink });
  memory.set('cb:name', n); memory.set('cb:ink', profile.ink);
  ask!.id ? openBoard(ask!.id) : make();
};
async function make() {
  const all = $$<HTMLButtonElement>('.go');
  all.forEach((b) => (b.disabled = true));
  try {
    const r = await fetch('/api/boards', { method: 'POST' }), { id, error } = (await r.json()) as { id?: string; error?: string };
    if (!id) return say(error ?? 'That did not work. Try again.');
    history.pushState(null, '', `/b/${id}`);
    await openBoard(id);
  } catch { say('No connection. Try again when you are online.'); } finally { all.forEach((b) => (b.disabled = false)); }
}
function home(line = 'A whiteboard you draw on together', start = 'Start drawing') {
  leave();
  if (!body.classList.contains('home')) table.title(true);
  wanted = body.classList.contains('hub') ? wanted : null;
  body.classList.add('home'); body.classList.remove('asking', 'example', 'empty');
  document.title = 'CollabBoard';
  $('.hero p').textContent = line; $('.start').textContent = start;
  const old = memory.get<Old[]>('cb:boards', []).slice(0, 3);
  $('.recent').replaceChildren(...old.map((b) => Object.assign(document.createElement('a'), { href: `/b/${b.id}`, textContent: b.title || `Untitled, ${new Date(b.at).toLocaleDateString('en', { day: 'numeric', month: 'short' })}` })));
  ready();
}
/** Commands from a game with friends go over the wire. */
const wire = { alone: false, cmd: (m: Parameters<Sync['play']>[0]) => sync?.play(m), op: (round: number, op: Op) => sync?.play({ t: 'gop', round, op }) };
async function games(which?: string) {
  leave(); begin();
  body.classList.remove('example', 'empty');
  if (body.classList.contains('home')) await lift();
  if (!location.pathname.startsWith('/play')) return;
  document.title = 'Play, CollabBoard';
  const dare = DARES.find((d) => d.id === which);
  if (dare) play.tryDare(dare);
  else if (which === 'today' || which === 'match' || which === 'blind') play.solo(which === 'blind' ? 'blind' : 'match', which === 'today');
  else hub.open();
  ready();
}
/** The list of games on a board. They start for everyone who is here. */
function lobby(open: boolean, pick?: Kind) {
  const el = $('.lobby'), here = people.filter((p) => p.here).length;
  el.hidden = !open;
  if (!open) return;
  $('.share').hidden = true;
  $('.lobby p').textContent = here < 2 ? 'Invite somebody first. These need at least two.' : `Starts for all ${here} of you.`;
  for (const b of $$<HTMLButtonElement>('.lobby button')) { b.disabled = here < 2; b.classList.toggle('pick', b.dataset.kind === pick); b.onclick = () => { sound.wake(); sync?.play({ t: 'play', do: 'start', kind: b.dataset.kind as Kind }); lobby(false); }; }
}
$('.games-on').onclick = () => { sound.wake(); if (location.pathname === '/example') { history.pushState(null, '', '/play'); route(); } else lobby(!!$('.lobby').hidden); };
async function route() {
  const [, page, id] = location.pathname.split('/');
  if (page === 'example') return openExample();
  if (page === 'play') return games(id);
  if (page !== 'b' || !id) return home();
  if (profile.name) void openBoard(id); // no need to wait for the question whether it exists
  let about: { title: string; people: Person[] } | null = null;
  try {
    const r = await fetch(`/api/boards/${encodeURIComponent(id)}`);
    if (location.pathname !== `/b/${id}`) return;
    if (r.status === 404) {
      memory.set('cb:boards', memory.get<Old[]>('cb:boards', []).filter((b) => b.id !== id));
      return home('This link does not open a board', 'Start a new one');
    }
    if (r.ok) about = await r.json();
  } catch { /* offline: open it anyway, it connects when it can */ }
  if (profile.name) return;
  home();
  askName({ id, ink: profile.ink }, new Set(about?.people.map((p) => p.ink)), about?.title ? `Join ${about.title}` : 'Join this board', 'Join');
}
addEventListener('popstate', route);
document.addEventListener('click', (e) => {
  const a = (e.target as Element).closest('a');
  if (!a || !a.href || a.origin !== location.origin || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  e.preventDefault();
  if (a.pathname !== location.pathname) history.pushState(null, '', a.pathname);
  route();
});
$('.start').onclick = () => (profile.name ? make() : askName({ id: null, ink: profile.ink }, new Set(), 'What should others call you?', 'Start'));

/* tools */
const toolButtons = $$<HTMLButtonElement>('[data-tool]');
hand.pick = (t) => pickTool(toolButtons.find((b) => b.dataset.tool === t && b.getAttribute('aria-pressed') === 'true') ?? toolButtons.find((b) => b.dataset.tool === t)!);
function pickTool(b: HTMLButtonElement) {
  toolButtons.forEach((x) => x.setAttribute('aria-pressed', `${x === b}`));
  hand.tool = b.dataset.tool as typeof hand.tool;
  if (b.dataset.w) { hand.w = +b.dataset.w; hand.soft = 'soft' in b.dataset; }
  table.stage.dataset.tool = hand.tool;
}
toolButtons.forEach((b) => (b.onclick = () => pickTool(b)));
$('.undo').onclick = () => steps.now.undo();
$('.redo').onclick = () => steps.now.redo();
$('.less').onclick = () => table.zoom(0.8);
$('.more').onclick = () => table.zoom(1.25);
$('.fit').onclick = () => table.fit();

function peel(on = !table.peeled) {
  hand.stop();
  table.peel(on);
  $('.peel').setAttribute('aria-pressed', `${on}`); $('.peel span').textContent = on ? 'Put back' : 'Peel apart';
  ready();
}
$('.peel').onclick = () => peel();
table.stage.addEventListener('pointerdown', (e) => { if (table.peeled && !(e.target as Element).closest('.tab')) peel(false); });
hand.key = (k) => {
  if (body.classList.contains('home')) return;
  if (k === 'p') peel();
  else if (k === 'escape') { if (replay) endReplay(); else if (table.peeled) peel(false); $('.share').hidden = true; }
  else if (k === ' ' && replay && document.activeElement?.tagName !== 'BUTTON') replay.toggle();
};
$('.save').onclick = async () => { if (!(await picture(table, name()))) say('There is nothing to save yet.'); };

/* replay */
const bar = $<HTMLInputElement>('.reel input');
function endReplay() { if (!replay) return; replay.end(); replay = null; ready(); }
$('.play').onclick = () => {
  hand.stop();
  replay = new Replay(table, doc.all(), () => {
    if (!replay) return;
    bar.value = `${replay.length ? (replay.at / replay.length) * 1000 : 1000}`;
    bar.style.setProperty('--at', `${+bar.value / 10}%`);
    const b = $('.pause'); b.setAttribute('aria-label', replay.playing ? 'Pause' : 'Play'); b.classList.toggle('on', replay.playing);
  });
  table.fit();
  ready();
};
$('.pause').onclick = () => replay?.toggle();
$('.done').onclick = endReplay;
bar.oninput = () => { if (replay) { replay.playing = false; replay.seek((+bar.value / 1000) * replay.length); } };

/* title and invite */
const title = $<HTMLInputElement>('.name');
title.oninput = () => setTitle(title.value);
title.onchange = () => { const t = words(title.value, MAX.title); title.value = t; setTitle(t); sync?.title(t); };
title.onkeydown = (e) => { if (e.key === 'Enter' || e.key === 'Escape') title.blur(); };
async function copy() {
  const link = $<HTMLInputElement>('.link');
  let ok = false;
  try { await navigator.clipboard.writeText(link.value); ok = true; } catch { link.select(); }
  $('.copy').textContent = ok ? 'Copied' : 'Press Ctrl C';
  setTimeout(() => ($('.copy').textContent = 'Copy'), 2000);
}
$('.invite').onclick = () => {
  const s = $('.share');
  s.hidden = !s.hidden;
  if (s.hidden) return;
  $<HTMLInputElement>('.link').value = location.href; $<HTMLInputElement>('.alias').value = profile.name;
  copy();
};
$('.copy').onclick = copy;
$<HTMLInputElement>('.alias').onchange = (e) => {
  const el = e.target as HTMLInputElement, n = words(el.value, MAX.name) || profile.name;
  el.value = profile.name = n; memory.set('cb:name', n); sync?.rename(n, profile.ink);
};
document.addEventListener('pointerdown', (e) => { if (!(e.target as Element).closest('.share, .invite')) $('.share').hidden = true; if (!(e.target as Element).closest('.lobby, .games-on, .invite, .share')) lobby(false); });

/* tell the others where your pen is, twenty times a second at most */
let told = { at: 0, x: 0, y: 0, in: false, line: '', n: 0 };
table.ticks.add((dt, now) => {
  const other = [...table.guests.values()].find((g) => g.down && g.id !== table.me);
  lookAt(other && !hand.act ? other.sx : hand.pointer.x, other && !hand.act ? other.sy : hand.pointer.y, dt);
  $('.fit').textContent = `${Math.round(table.cam.tz * 100)}%`;
  if (!sync || !table.me || now - told.at < 50 || people.filter((p) => p.here).length < 2) return;
  const [x, y] = table.at(hand.pointer.x, hand.pointer.y), inside = hand.pointer.in && !replay && !table.peeled, a = hand.act?.t === 'draw' ? hand.act : null;
  if (a) {
    const l = a.line, same = told.line === l.id, whole = !!a.shape, p = whole || !same ? l.p : l.p.slice(told.n);
    if (whole && same && told.n === -1 && !l.redo && told.x === x && told.y === y) return;
    if (!p.length && !whole) return;
    sync.live({ x, y, in: inside, line: { id: l.id, w: l.w, soft: l.soft, fresh: whole, p: p.flatMap((q) => [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10]) } });
    told = { at: now, x, y, in: inside, line: l.id, n: whole ? -1 : l.p.length };
  } else if (told.in !== inside || (inside && Math.hypot(x - told.x, y - told.y) * table.cam.z > 1)) { sync.live({ x, y, in: inside }); told = { at: now, x, y, in: inside, line: '', n: 0 }; }
});

const quiet = () => { $('.mute').classList.toggle('off', !sound.on); $('.mute').setAttribute('aria-pressed', `${!sound.on}`); };
$('.mute').onclick = () => { sound.wake(); sound.toggle(); quiet(); };
quiet();
// Tapping a name votes while a blind picture is on the table; any other time it hides that sheet.
table.stage.addEventListener('click', (e) => { const el = (e.target as Element).closest('.sheet'), g = [...table.guests.values()].find((x) => x.el === el); if (g && play.on) { e.stopImmediatePropagation(); e.preventDefault(); play.vote(g.id); } }, true);
table.stage.addEventListener('pointerdown', () => sound.wake(), { capture: true, once: true });
// Poke the title and it splashes.
addEventListener('pointerdown', (e) => { if (!body.classList.contains('home') || (e.target as Element).closest('a, button, input, form')) return; sound.wake(); const i = Math.floor(Math.random() * 6); burst(e.clientX, e.clientY, [colorOf(i), colorOf((i + 1) % 4)], 16, 0.7); sound.ink(i); moods('happy'); setTimeout(() => moods('open'), 700); });

pickTool(toolButtons[0]);
begin();
setTimeout(() => { body.classList.remove('fresh'); }, calm ? 0 : 1300);
body.classList.add('home');
table.title(true);
if (import.meta.env.DEV) Object.assign(window, { table, hand, look: () => ({ doc, sync, people, replay }) });
route();
