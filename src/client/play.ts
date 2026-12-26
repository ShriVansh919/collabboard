/** Runs a game on screen: the task, the clock, the reveal and the score. The rules live in shared/game.ts, on the server or, when you play alone, right here. */
import { begin, done, type Game, next, tick, type View, view } from '../shared/game.ts';
import { INKS, type Item, newId, type Op, type Person, type ToServer } from '../shared/protocol.ts';
import { SUBJECTS, wordsFor } from '../shared/subjects.ts';
import type { Dare } from './dares.ts';
import { DARES } from './dares.ts';
import { Doc } from './doc.ts';
import { burst, party } from './effects.ts';
import { moods } from './eyes.ts';
import { colorOf } from './films.ts';
import type { Hand } from './hand.ts';
import { dense, type Pt } from './letters.ts';
import { compare, FRAME, sample, stars, target, today } from './pictures.ts';
import { Replay } from './replay.ts';
import { HALVES } from './sketches.ts';
import { sound } from './sound.ts';
import { memory } from './sync.ts';
import { calm, clamp, small, type Table } from './table.ts';

type Cmd = Extract<ToServer, { t: 'play' }>;
/** Where commands and lines go: to the server, or to the game you play alone. */
export interface Link { alone: boolean; cmd(m: Cmd): void; op(round: number, op: Op): void }
export interface House {
  people(): Person[];
  /** Put these people round the table. */ seat(people: Person[], me: string): void;
  /** Swap the board for the game's own sheet, or back. */ desk(doc: Doc | null): void;
  /** Show which inks you may pick. */ inks(): void;
  ready(): void; say(text: string): void; save(name: string): void; home(): void;
}
const $ = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector<T>(q)!;
const body = document.body, big = (s: string) => s[0].toUpperCase() + s.slice(1);
const AREA = { w: 900, h: 600 }, TRIO = [1, 2, 3];

export class Play {
  v: View | null = null;
  link: Link | null = null;
  dare: Dare | null = null;
  doc = new Doc();
  #at = ''; // round and phase on screen
  #ends = 0;
  #lasts = 1;
  #second = -1;
  #shown = false;
  #rerun: Replay | null = null;
  #timers = new Set<number>();
  #daily = false;
  #solo: Solo | null = null;
  #place = { x0: 0, y0: 0, x1: 0, y1: 0 };

  constructor(private table: Table, private hand: Hand, private house: House) {
    table.ticks.add(() => this.#tick());
    $('.quit').onclick = () => this.quit();
    $<HTMLFormElement>('.guess').onsubmit = (e) => { e.preventDefault(); const f = $<HTMLInputElement>('.guess input'), text = f.value.trim(); f.value = ''; if (text) this.link?.cmd({ t: 'play', do: 'guess', text }); };
    addEventListener('resize', () => this.on && this.#camera());
  }
  get on() { return !!this.v || !!this.dare; }
  get me() { return this.table.me; }
  /** May you draw right now? */
  get mine() {
    if (this.dare) return !this.#shown;
    const v = this.v;
    return !!v && v.phase === 'draw' && !this.#rerun && (this.link!.alone || v.players.some((p) => p.id === this.me && !(p.done && v.kind === 'blind'))) && (v.kind !== 'guess' || v.drawer === this.me);
  }
  /** Which inks you may pick. Alone in Match it you hold three. */
  get inks() { return this.link?.alone && this.v?.kind === 'match' ? TRIO : null; }
  op(op: Op) { if (this.v) this.link!.op(this.v.round, op); }
  quit() { if (this.link && !this.link.alone) this.link.cmd({ t: 'play', do: 'stop' }); else { this.close(); this.house.home(); } }

  /* playing alone */
  solo(kind: 'blind' | 'match', daily = false) {
    this.close(); sound.wake();
    this.#daily = daily;
    if (kind === 'match') this.house.seat(TRIO.map((ink) => ({ id: `s${ink}`, name: INKS[ink].name, ink, here: true })), 's1');
    else this.house.seat([{ id: 'you', name: 'You', ink: 0, here: true }, { id: 'meera', name: 'Meera', ink: 1, here: true }, { id: 'kabir', name: 'Kabir', ink: 3, here: true }], 'you');
    const known = Object.keys(HALVES).map(Number);
    this.#solo = new Solo(kind, daily ? today() - 1 : kind === 'match' ? Math.floor(Math.random() * 1e5) : known[Math.floor(Math.random() * known.length)] - 1 + SUBJECTS.length * 100, (v) => this.update(v, this.#solo!), (r, items) => this.items(r, items));
    this.#solo.start();
    this.house.inks();
  }
  tryDare(d: Dare) {
    this.close(); sound.wake();
    this.house.seat([{ id: 'you', name: 'You', ink: 0, here: true }], 'you');
    this.dare = d; this.#at = `dare ${d.id}`; this.#open();
    this.#text(d.ask); this.#clock(0, 1); this.#acts([]);
    if (d.guide) this.#guide(d.guide);
    if (d.recall) {
      this.#guide(d.recall); this.#shown = true; this.house.ready(); moods('wide'); this.#clock(3400, 3400);
      this.#later(() => { if (this.dare !== d) return; this.#guide([]); this.#shown = false; moods('shut'); this.#clock(d.seconds! * 1000, d.seconds! * 1000); this.#text('Now draw it from memory'); this.#acts([['Done', () => this.drew(true), true]]); sound.tick(true); this.house.ready(); }, 3400);
    } else this.house.ready();
  }
  /** A line was finished during a one-line task. */
  drew(over = false) {
    const d = this.dare;
    if (!d || this.#shown || (d.recall && !over)) return;
    const lines = [...this.table.lines.values()].filter((l) => !l.dying && l.by === 'you').map((l) => l.p.map(([x, y]): Pt => [x + l.x, y + l.y]));
    if (!lines.length && !over) return;
    this.#shown = true; this.#clock(0, 1); this.house.ready();
    if (d.recall) { this.#guide(d.recall); }
    const n = lines.length ? d.score(lines) : 0, key = `cb:best:${d.id}`, best = memory.get(key, 0), i = DARES.indexOf(d), then = DARES[(i + 1) % DARES.length];
    if (n > best) memory.set(key, n);
    this.#result(n, n > best && best > 0 ? 'New best' : best ? `Best ${Math.max(best, n)}` : '');
    this.#text(n >= 90 ? 'Wow' : n >= 75 ? 'Very steady hand' : n >= 50 ? 'Getting there' : 'Shaky, but yours');
    this.#acts([['Again', () => this.tryDare(d), true], [`Next: ${then.name}`, () => this.tryDare(then)], ['All games', () => this.quit()]]);
  }

  /* what the server or the solo game says */
  update(v: View | null, link: Link) {
    if (!v) { if (this.on) this.close(); return; }
    const first = !this.v, was = this.v;
    this.v = v; this.link = link;
    body.classList.toggle('three', !!this.inks); body.classList.toggle('hush', v.kind === 'blind' && (v.phase === 'draw' || v.phase === 'ready'));
    if (first) this.#open();
    this.#clock(v.left, v.lasts);
    const at = `${v.round} ${v.phase}`;
    if (at !== this.#at) { this.#at = at; this[v.phase](v); }
    else if (v.phase === 'draw' && v.kind === 'guess') this.#hint(v);
    else if (v.phase === 'draw' && v.kind === 'blind') this.#waiting(v);
    this.#tabs(v, was);
    this.house.ready();
  }
  items(round: number, items: Item[]) {
    const v = this.v;
    if (!v || v.round !== round) return;
    const known = new Set(items.map((i) => i.id)), lost = this.doc.all().filter((i) => i.by === this.me && !known.has(i.id) && !this.link!.alone).map((i): Op => ({ do: 'put', item: i, ago: Date.now() - i.at }));
    for (const op of lost) this.op(op);
    this.table.quiet = true;
    this.doc.load(items, lost, this.me);
    this.table.quiet = false;
    if (v.phase === 'show' && v.kind === 'blind' && !this.#shown) this.#reveal(v);
  }
  gop(round: number, by: string, op: Op) { if (this.v?.round === round) this.doc.apply(op, by); }
  said(by: string, text: string, how: 'right' | 'close' | 'wrong') {
    const me = by === this.me;
    if (how === 'close') { sound.close(); return this.house.say(`${big(text)} is very close`); }
    if (how === 'right') { sound.right(); const r = this.table.guests.get(by)?.tab.getBoundingClientRect(); if (r) burst(r.x + 20, r.y + 20, [colorOf(this.#ink(by)), '#ffc800'], 18, 0.8); if (me) { moods('happy'); $<HTMLElement>('.guess').hidden = true; } }
    else sound.pop();
    this.#bubble(by, how === 'right' ? 'Got it!' : text);
  }

  /* phases */
  ready(v: View) {
    this.#clear();
    this.#shown = false;
    const t = this.table;
    this.#fresh();
    t.lay = { k: 0, x: 0, y: 0, s: 1 };
    t.only = new Set(v.kind === 'blind' ? [this.me] : v.players.map((p) => p.id)); if (this.inks) t.only = new Set(TRIO.map((i) => `s${i}`));
    moods('open');
    this.#camera();
    const playing = this.link!.alone || v.players.some((p) => p.id === this.me);
    if (!playing) this.#text('You can join in the next game');
    else if (v.kind === 'blind') { this.#text(`Together you draw ${SUBJECTS[v.seed % SUBJECTS.length].name}. You draw ${this.#mine(v)}.`); this.#zones(v); }
    else if (v.kind === 'guess') this.#text(v.drawer === this.me ? `You draw: ${v.word}` : `${this.#name(v.drawer)} draws. Get ready to guess.`);
    else { this.#text(this.inks ? 'Copy the picture. Inks mix where they cross.' : 'Copy the picture together. Everyone has one ink.'); this.#target(v); }
    if (v.kind === 'match') this.hand.pick('fill'); else this.hand.pick('draw');
  }
  draw(v: View) {
    if (!body.classList.contains('game')) this.#open();
    sound.tick(true); this.#shout('Go');
    const mine = this.mine;
    if (v.kind === 'blind') { moods('shut'); this.#text(`Draw ${this.#mine(v)}`); this.#zones(v); this.#waiting(v); }
    else if (v.kind === 'guess') this.#hint(v);
    else { this.#target(v); this.#text(this.inks ? 'Copy the picture' : 'Copy the picture together'); this.#acts([['Done', () => this.link!.cmd({ t: 'play', do: 'done' }), true]]); }
    const g = $<HTMLElement>('.guess');
    g.hidden = v.kind !== 'guess' || mine || !v.players.some((p) => p.id === this.me && !p.done);
    if (!g.hidden && matchMedia('(pointer: fine)').matches) $<HTMLInputElement>('.guess input').focus();
  }
  show(v: View) {
    this.hand.finish();
    $<HTMLElement>('.guess').hidden = true; this.#zones(null); this.#acts([]);
    if (v.kind === 'blind') { this.#text('Sheets down!'); if (this.link!.alone) this.#clock(0, 1); return; } // the drop starts once the drawings arrive
    if (v.kind === 'guess') {
      this.#text(''); this.#shout(big(v.word), 2600); sound.win(); moods('happy');
      if (v.players.some((p) => p.id !== v.drawer && p.done)) party([colorOf(this.#ink(v.drawer)), '#ffc800', '#ff3d8b']);
      return;
    }
    this.#text('Let us see'); moods('wide');
    if (this.link!.alone) this.#clock(0, 1);
    this.#later(() => this.#judge(v), 650);
  }
  end(v: View) {
    this.#clear(); this.#fresh();
    const t = this.table;
    t.only = new Set(); this.#text(''); this.#clock(0, 1);
    body.classList.add('over'); moods('happy'); sound.win();
    const list = [...v.players].sort((a, b) => b.score - a.score), top = list.filter((p) => p.score === list[0].score && p.score > 0), el = $('.final'), names = $('.final ol');
    const avg = v.marks.length ? Math.round(v.marks.reduce((a, b) => a + b, 0) / v.marks.length) : 0;
    const title = v.kind === 'match' ? `${avg} out of 100` : v.kind === 'blind' && list.length < 3 ? 'What a team' : top.length === 1 ? `${top[0].id === this.me ? 'You' : this.#name(top[0].id)} won` : top.length ? 'A tie' : 'Well drawn';
    $('.final h2').textContent = title;
    $('.final h2').style.color = top.length === 1 && v.kind !== 'match' ? colorOf(this.#ink(top[0].id)) : '';
    names.replaceChildren(...(v.kind === 'match' ? v.marks.map((m, i) => this.#row(`Picture ${i + 1}`, `${m}`, '')) : v.kind === 'blind' && list.length < 3 ? [] : list.map((p) => this.#row(p.id === this.me ? 'You' : this.#name(p.id), `${p.score}`, colorOf(this.#ink(p.id))))));
    el.hidden = false;
    party(list.map((p) => colorOf(this.#ink(p.id))));
    this.#acts([['Play again', () => this.link!.cmd({ t: 'play', do: 'start', kind: v.kind }), true], ['Back to the board', () => this.quit()]]);
  }

  /* reveals */
  #reveal(v: View) {
    this.#shown = true;
    const t = this.table, others = v.players.map((p) => p.id).filter((id) => id !== this.me && t.guests.has(id)), name = SUBJECTS[v.seed % SUBJECTS.length].name;
    t.only = new Set(v.players.map((p) => p.id));
    moods('open');
    t.drop(others, 850, (id, i) => {
      sound.thud(); sound.ink(this.#ink(id));
      burst(t.W / 2, t.H * 0.55, [colorOf(this.#ink(id))], 14, 0.8);
      if (i < others.length - 1) return;
      moods('wide');
      this.#later(() => {
        moods('happy'); sound.win(); party(v.players.map((p) => colorOf(this.#ink(p.id))));
        const vote = v.players.length > 2 && !this.link!.alone;
        this.#text(vote ? `${big(name)}! Tap the name whose part you like best.` : `${big(name)}!`);
        body.classList.toggle('voting', vote);
        const more: Act[] = [['Replay', () => this.#again()], ['Save picture', () => this.house.save(big(name))]];
        this.#acts(this.link!.alone ? [['Another one', () => this.solo('blind'), true], ...more, ['All games', () => this.quit()]] : [['Next', () => { this.#acts([]); this.link!.cmd({ t: 'play', do: 'done' }); this.#text('Waiting for the others'); }, true], ...more]);
      }, 420);
    });
    if (!others.length) this.#text(`${big(name)}!`);
  }
  vote(id: string) {
    if (!body.classList.contains('voting') || id === this.me) return false;
    this.link!.cmd({ t: 'play', do: 'vote', id }); sound.ink(this.#ink(id));
    const r = this.table.guests.get(id)!.tab.getBoundingClientRect();
    burst(r.x + 30, r.y + 22, [colorOf(this.#ink(id))], 16, 0.7);
    for (const g of this.table.guests.values()) g.tab.classList.toggle('chosen', g.id === id);
    return true;
  }
  #judge(v: View) {
    if (this.v?.round !== v.round || this.#shown) return;
    this.#shown = true;
    const pic = target(v.seed, this.#held(v)), drawn = new Map<number, any[]>();
    for (const l of this.table.lines.values()) if (!l.dying) { const ink = this.#ink(l.by); drawn.set(ink, [...(drawn.get(ink) ?? []), { ...l, k: 1 }]); }
    const n = compare(pic.shapes, drawn), alone = this.link!.alone, key = `cb:day:${today()}`, best = this.#daily ? memory.get(key, 0) : 0;
    if (!alone) this.link!.cmd({ t: 'play', do: 'mark', score: n });
    if (this.#daily && n > best) memory.set(key, n);
    // Lay the target over the drawing, so everyone sees where it fits.
    const c = $('.target'), a = c.getBoundingClientRect(), p = this.#frame();
    c.style.transform = `translate(${p.x + p.w / 2 - a.x - a.width / 2}px,${p.y + p.h / 2 - a.y - a.height / 2}px) scale(${p.w / a.width})`;
    c.classList.add('over');
    this.#later(() => {
      c.classList.remove('over'); c.style.transform = '';
      this.#result(n, this.#daily && best ? `Best today ${Math.max(best, n)}` : '');
      this.#text(`${big(pic.name)}. ${!drawn.size ? 'You left the page empty.' : n >= 90 ? 'Hard to tell them apart.' : n >= 75 ? 'Very close.' : n >= 50 ? 'Not bad at all.' : 'Modern art.'}`);
      this.#acts(!alone ? [['Next', () => { this.#acts([]); this.link!.cmd({ t: 'play', do: 'done' }); }, true]] : this.#daily
        ? [['Share', () => this.#share(n), true], ['Try again', () => this.solo('match', true)], ['All games', () => this.quit()]]
        : [['Another one', () => this.solo('match'), true], ['Save picture', () => this.house.save(big(pic.name))], ['All games', () => this.quit()]]);
    }, calm ? 400 : 1700);
  }
  /** Count up, then draw the stars. */
  #result(n: number, note: string) {
    const el = $('.score'), num = $('.score b'), t0 = performance.now(), k = stars(n);
    el.hidden = false; el.dataset.stars = '0'; $('.score small').textContent = note;
    const step = () => {
      if (el.hidden) return;
      const p = calm ? 1 : clamp((performance.now() - t0) / 900), e = 1 - (1 - p) ** 3, now = Math.round(n * e);
      if (num.textContent !== `${now}` && now % 6 === 0 && p < 1) sound.pluck(330 + now * 5, 0, 0.25, 0.07);
      num.textContent = `${now}`;
      if (p < 1) return void requestAnimationFrame(step);
      const r = num.getBoundingClientRect();
      for (let i = 0; i < k; i++) this.#later(() => { el.dataset.stars = `${i + 1}`; sound.star(i); }, 160 + i * 260);
      this.#later(() => { moods(k ? 'happy' : 'open'); if (k === 3) party([colorOf(0), colorOf(1), colorOf(2), colorOf(3)]); else if (k) burst(r.x + r.width / 2, r.y + r.height / 2, [colorOf(1), colorOf(2)], 20, 0.8); }, 160 + k * 260);
    };
    step();
  }
  async #share(n: number) {
    const day = new Date().toLocaleDateString('en', { day: 'numeric', month: 'long' }), text = `CollabBoard, ${day}: ${n} out of 100 ${'★'.repeat(stars(n))}${'☆'.repeat(3 - stars(n))}\n${location.origin}/play/today`;
    try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); this.house.say('Copied. Paste it to a friend.'); } } catch { /* changed their mind */ }
  }
  #again() {
    if (this.#rerun) return;
    this.#rerun = new Replay(this.table, this.doc.all(), () => { if (this.#rerun && !this.#rerun.playing) this.#later(() => { this.#rerun?.end(); this.#rerun = null; }, 700); });
  }

  /* pieces of the screen */
  #open() {
    const t = this.table;
    body.classList.add('game'); body.classList.remove('split');
    this.hand.stop(); this.hand.fixed = true; t.peel(false); t.lay = { k: 0, x: 0, y: 0, s: 1 };
    this.#fresh(); this.#camera(); sound.wake();
    if (this.dare) { t.only = new Set(['you']); this.#shown = false; }
    this.hand.pick('draw');
    document.dispatchEvent(new Event('gamestart'));
  }
  close() {
    if (!this.on && !this.#solo) return;
    this.#solo?.end(); this.#solo = null; this.#clear();
    this.v = null; this.dare = null; this.link = null; this.#at = '';
    const t = this.table;
    body.classList.remove('game', 'split', 'three', 'hush'); this.hand.stop(); this.hand.fixed = false; t.only = null; t.points = null; t.lay = { k: 0, x: 0, y: 0, s: 1 };
    moods('open');
    this.house.desk(null); t.tabs(); this.house.ready();
  }
  #clear() {
    for (const n of this.#timers) clearTimeout(n);
    this.#timers.clear(); this.#rerun?.end(); this.#rerun = null;
    this.#zones(null); this.#guide([]); this.#acts([]);
    for (const q of ['.score', '.final', '.guess', '.target', '.frame']) $<HTMLElement>(q).hidden = true;
    $('.target').classList.remove('over'); $('.target').style.transform = '';
    $('.shout').replaceChildren(); document.querySelectorAll('.bubble').forEach((b) => b.remove());
    body.classList.remove('over', 'voting'); for (const g of this.table.guests.values()) g.tab.classList.remove('chosen');
  }
  #fresh() { this.table.wipe(); this.doc = new Doc(); this.house.desk(this.doc); }
  #later(f: () => void, ms: number) { const n = window.setTimeout(() => { this.#timers.delete(n); f(); }, ms); this.#timers.add(n); }
  #ink(id: string) { return this.table.guests.get(id)?.ink ?? 0; }
  #name(id: string) { return this.table.guests.get(id)?.name ?? 'Someone'; }
  #held(v: View) { return this.inks ?? v.players.map((p) => this.#ink(p.id)); }
  #mine(v: View) { const all = SUBJECTS[v.seed % SUBJECTS.length].parts; return wordsFor((v.parts[this.me] ?? []).map((i) => `the ${all[i][0]}`)); }
  #waiting(v: View) {
    const me = v.players.find((p) => p.id === this.me), left = v.players.filter((p) => p.here && !p.done && p.id !== this.me).length;
    if (!me) return;
    if (me.done) { this.#text(`Done. Waiting for ${left === 1 ? 'one more' : `${left} more`}.`); this.#acts([]); this.hand.stop(); }
    else this.#acts([['Done', () => this.link!.cmd({ t: 'play', do: 'done' }), true]]);
  }
  #hint(v: View) {
    if (v.phase !== 'draw') return;
    if (v.drawer === this.me) return this.#text(`Draw: ${v.word}`);
    const open = !v.word.includes('_'), key = open ? `It is ${v.word}` : v.word;
    if ($('.task').dataset.key === key) return;
    this.#text(open ? key : '');
    if (!open) $('.task').replaceChildren(...[...v.word].map((ch) => Object.assign(document.createElement('i'), { className: 'slot', textContent: ch === '_' ? '' : ch })));
    $('.task').dataset.key = key; $('.task').setAttribute('aria-label', open ? key : `${v.word.length} letters`);
  }
  #text(s: string) { const el = $('.task'); if (el.textContent === s && !el.querySelector('.slot')) return; el.dataset.key = ''; el.textContent = s; el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); }
  #clock(left: number, lasts: number) { this.#ends = left ? performance.now() + left : 0; this.#lasts = lasts; this.#second = -1; }
  #tabs(v: View, was: View | null) {
    const t = this.table;
    t.points = new Map(this.link!.alone ? (this.inks ? [] : v.players.map((p) => [p.id, ''])) : v.players.map((p) => [p.id, v.kind === 'match' ? '' : v.kind === 'blind' && v.players.length < 3 ? '' : `${p.score}`]));
    t.tabs();
    if (was && v.phase === 'draw' && v.kind === 'blind') for (const p of v.players) if (p.done && !was.players.find((q) => q.id === p.id)?.done && p.id !== this.me) { sound.ink(this.#ink(p.id), 0, 0.6); this.#bubble(p.id, 'Done'); }
    $('.rounds').replaceChildren(...(v.rounds > 1 && !this.link!.alone ? Array.from({ length: v.rounds }, (_, i) => Object.assign(document.createElement('i'), { className: i < v.round ? 'on' : '' })) : []));
  }
  #row(name: string, n: string, color: string) { const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('b'); a.textContent = name; b.textContent = n; if (color) li.style.setProperty('--c', color); li.append(a, b); return li; }
  #acts(list: Act[]) {
    $('.acts').replaceChildren(...list.map(([label, go, main]) => { const b = Object.assign(document.createElement('button'), { textContent: label, className: main ? 'main' : '' }); b.onclick = go; return b; }));
  }
  #bubble(id: string, text: string) {
    const tab = this.table.guests.get(id)?.tab;
    if (!tab || tab.hidden) return;
    document.querySelectorAll<HTMLElement>('.bubble').forEach((b) => b.dataset.id === id && b.remove());
    const r = tab.getBoundingClientRect(), b = Object.assign(document.createElement('div'), { className: 'bubble', textContent: text });
    b.dataset.id = id; b.style.right = `${innerWidth - r.x + 12}px`; b.style.top = `${r.y + r.height / 2}px`; b.style.setProperty('--c', colorOf(this.#ink(id))); b.style.setProperty('--on', INKS[this.#ink(id)].on);
    body.append(b); setTimeout(() => b.remove(), 3200);
  }
  #shout(text: string, ms = 800) {
    const el = $('.shout'), size = Math.min(26, 118 / Math.max(3, text.length)), list = [1, 2, 3, 0, 4];
    el.style.fontSize = `min(${size}vw, 42vh)`;
    el.replaceChildren(...[...text].map((ch, i) => { const s = Object.assign(document.createElement('span'), { textContent: ch === ' ' ? '\u00a0' : ch }); s.style.color = colorOf(list[i % 5]); s.style.animationDelay = `${i * 28}ms, ${ms - 200 + i * 16}ms`; return s; }));
    this.#later(() => el.replaceChildren(), ms + 260 + text.length * 16);
  }
  /** Fit the game sheet between the task and the tools. */
  #camera() {
    const t = this.table, c = t.cam, s = small(), match = this.v?.kind === 'match', v = this.v;
    let [w, h] = match ? [FRAME.w, FRAME.h] : this.dare ? [560, 480] : [AREA.w, AREA.h], x = 0, y = 0;
    if (v?.kind === 'blind') {
      // Only as wide as the parts in play, so small screens get big parts.
      const all = Object.values(v.parts).flat().map((i) => SUBJECTS[v.seed % SUBJECTS.length].parts[i]), x0 = Math.min(...all.map((p) => p[1])), y0 = Math.min(...all.map((p) => p[2]));
      w = Math.max(...all.map((p) => p[3])) - x0 + 20; h = Math.max(...all.map((p) => p[4])) - y0 + 20; x = x0 - 10 + w / 2; y = y0 - 10 + h / 2;
    }
    const [mt, mr, mb, ml] = s ? [match ? 262 : v0(this.v) ? 126 : 130, v0(this.v) ? 92 : 12, match ? 214 : 160, 12] : match ? [96, 150, 96, 430] : [96, 140, 92, 140];
    c.tz = clamp(Math.min((t.W - ml - mr) / w, (t.H - mt - mb) / h), 0.2, 2); c.tx = x - (ml - mr) / 2 / c.tz; c.ty = y - (mt - mb) / 2 / c.tz; t.jump();
  }
  #frame() { const [x, y] = this.table.on(-FRAME.w / 2, -FRAME.h / 2), z = this.table.cam.z; return { x, y, w: FRAME.w * z, h: FRAME.h * z }; }
  #target(v: View) {
    const c = $<HTMLCanvasElement>('.target'), k = small() ? 180 : 262;
    c.width = 560; c.height = 420; c.style.width = `${k}px`; sample(c, target(v.seed, this.#held(v)).shapes, colorOf);
    c.hidden = false; $<HTMLElement>('.frame').hidden = false;
  }
  #zones(v: View | null) {
    const el = $('.zones');
    this.#place.x1 = 0; // new frames need placing
    if (!v) return el.replaceChildren();
    const mine = new Set(v.parts[this.me]), used = new Set(Object.values(v.parts).flat());
    el.replaceChildren(...SUBJECTS[v.seed % SUBJECTS.length].parts.flatMap(([name, x0, y0, x1, y1], i) => {
      if (!used.has(i)) return [];
      const d = Object.assign(document.createElement('div'), { textContent: name, className: mine.has(i) ? 'mine' : '' });
      d.dataset.at = [x0, y0, x1, y1].join();
      return [d];
    }));
  }
  #guide(lines: Pt[][]) { $('.guide').innerHTML = lines.map((p) => `<polyline points="${dense(p, 12).map((q) => q.map((n) => n.toFixed(1)).join()).join(' ')}"/>`).join(''); }
  #tick() {
    if (!this.on) return;
    const t = this.table, z = t.cam.z, now = performance.now(), left = Math.max(0, this.#ends - now), s = Math.ceil(left / 1000), [ox, oy] = t.on(0, 0);
    if (this.#place.x0 !== ox || this.#place.y0 !== oy || this.#place.x1 !== z || $('.zones').childElementCount !== this.#place.y1) {
      this.#place = { x0: ox, y0: oy, x1: z, y1: $('.zones').childElementCount };
      for (const d of $('.zones').children as Iterable<HTMLElement>) { const [a, b, c, e] = d.dataset.at!.split(',').map(Number); Object.assign(d.style, { left: `${ox + a * z}px`, top: `${oy + b * z}px`, width: `${(c - a) * z}px`, height: `${(e - b) * z}px` }); }
      $('.guide').setAttribute('transform', `translate(${ox} ${oy}) scale(${z})`);
    }
    const f = $<HTMLElement>('.frame');
    if (!f.hidden) { const r = this.#frame(); Object.assign(f.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }); }
    const count = this.v?.phase === 'ready', timed = this.#ends > 0 && !count && this.v?.phase !== 'end';
    $('.strip').style.transform = `scaleX(${timed ? (left / this.#lasts).toFixed(4) : 0})`;
    if (s === this.#second) return;
    this.#second = s;
    const c = $('.clock'), show = timed && (this.v?.phase === 'draw' || !!this.dare);
    c.textContent = show ? `${s}` : '';
    c.classList.toggle('hurry', show && s <= 5);
    if (show && s <= 5 && s > 0) { sound.tick(); c.classList.remove('beat'); void c.offsetWidth; c.classList.add('beat'); }
    if (count && s <= 3 && s > 0) { this.#shout(`${s}`); sound.tick(); }
    if (this.dare?.recall && !this.#shown && this.#ends && s === 0) this.drew(true);
  }
}
const v0 = (v: View | null) => v?.kind === 'blind' && Object.keys(v.parts).length > 1;
type Act = [label: string, go: () => void, main?: boolean];

/** A game against the clock with nobody on the other side: the server's rules, run in the browser. */
class Solo implements Link {
  alone = true;
  #g: Game;
  #lines: Item[] = [];
  #beat = 0;
  constructor(kind: 'blind' | 'match', seed: number, private tell: (v: View) => void, private items: (round: number, items: Item[]) => void) {
    this.#g = begin(kind, kind === 'blind' ? ['kabir', 'you', 'meera'] : ['you'], performance.now(), seed, () => '')!;
  }
  start() {
    this.#say();
    this.#beat = window.setInterval(() => { if (this.#g.phase === 'ready' || this.#g.phase === 'draw') if (tick(this.#g, performance.now(), () => '')) this.#say(); }, 60);
  }
  end() { clearInterval(this.#beat); }
  #say() {
    const g = this.#g;
    this.tell(view(g, 'you', performance.now()));
    if (g.phase !== 'show' || g.kind !== 'blind') return;
    // The scripted friends hand in what they "drew" while you were busy.
    const parts = HALVES[g.seed % SUBJECTS.length] ?? [[], []], t0 = Date.now() - 9000;
    const theirs = [['meera', parts[0]], ['kabir', parts[1]]] as const;
    setTimeout(() => this.items(g.round, [...this.#lines, ...theirs.flatMap(([by, lines]) => { let at = t0; return lines.map((p): Item => { const q = dense(p, 7), [x, y] = q[0], ms = q.length * 14, it = { id: newId(), by, kind: 'line' as const, at, ms, x, y, w: 7, soft: false, fill: false, p: q.flatMap((n) => [n[0] - x, n[1] - y]), text: '', gone: 0 }; at += ms + 120; return it; }); })]), calm ? 0 : 500);
  }
  cmd(m: Cmd) { if (m.do === 'done' && this.#g.phase === 'draw') { done(this.#g, 'you', performance.now(), () => ''); if (this.#g.phase === 'draw') next(this.#g, performance.now(), () => ''); this.#say(); } }
  op(_: number, op: Op) {
    if (op.do === 'put') this.#lines.push({ ...op.item, by: 'you', at: Date.now() - op.ago, gone: 0 });
    else if (op.do === 'gone') for (const i of this.#lines) if (op.ids.includes(i.id)) i.gone = op.gone ? Date.now() : 0;
  }
}
