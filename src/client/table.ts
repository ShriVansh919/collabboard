/** The table the films lie on: where things are on screen, who is here, and everything that moves by itself. */
import { INKS, type Item, type Live, type Person } from '../shared/protocol.ts';
import { colorOf, FILMS, type FilmNote, Films, type FilmState, type Line } from './films.ts';
import type { Pt } from './letters.ts';

export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Glide a towards b. The same speed on every screen, whatever its frame rate. */
export const damp = (a: number, b: number, k: number, dt: number) => (calm ? b : lerp(a, b, 1 - Math.exp(-k * dt)));
export const small = () => innerWidth <= 760;

export interface Note extends FilmNote { id: string; text: string; el: HTMLElement; tx: number; ty: number; vk: number; lift: number; held: boolean; gone: boolean }
export interface Guest extends Person {
  slot: number; rank: number; on: boolean; el: HTMLElement; tab: HTMLButtonElement; home: HTMLElement; ver: number; cursor: HTMLElement | null;
  k: number; vk: number; there: number; see: number; when: number; painted: number; /** Out of sight until then. */ late: number;
  /** Pen position on the board and on screen. */ x: number; y: number; sx: number; sy: number; in: boolean; down: boolean; show: number;
  /** Points that arrived but are not drawn yet, let out little by little. */ queue: { line: Line; p: Pt[] } | null;
}
const TITLE = [1, 2, 3, 0]; // inks of the four title films
export const NOTE = { w: 178, h: 104 };

export class Table {
  films: Films;
  W = 1; H = 1;
  cam = { x: 0, y: 0, z: 1, tx: 0, ty: 0, tz: 1 };
  camVer = 0;
  lines = new Map<string, Line>();
  notes = new Map<string, Note>();
  guests = new Map<string, Guest>();
  me = '';
  peeled = false;
  mouse = { x: 0.5, y: 0.5 };
  ticks = new Set<(dt: number, now: number) => void>();
  /** True while a saved board is being laid out: nothing pops in. */ quiet = false;
  /** In a game: the only sheets on the table, and everyone's points. */ only: Set<string> | null = null;
  points: Map<string, string> | null = null;
  /** How the pile lies: 0 flat, 1 peeled, and a nudge to one side in shares of the screen. */ lay = { k: 0, x: 0, y: 0, s: 1 };
  /** Shake the table a little, as if something landed on it. */ thump = 0;
  /** Set while a replay runs: the board's own items stay out of sight. */ stand: { lines: Line[]; note: (id: string) => boolean } | null = null;
  #title = TITLE.map((ink, i) => ({ ink, k: calm ? 0 : 1, vk: 0, off: 0, voff: 0, offTo: 0, there: 1, to: 1, when: 0, up: !calm, rank: i }));
  #seen = 0;
  #since = 0;
  #m = { x: 0, y: 0, n: 1 };
  #lay = { x: 0, y: 0, s: 1, bump: 0 };
  #pupils: HTMLElement[] = [];

  constructor(public stage: HTMLElement, private cursors: HTMLElement, canvas: HTMLCanvasElement) {
    this.films = new Films(canvas);
    this.#pupils = [0, 1].map(() => { const e = Object.assign(document.createElement('i'), { className: 'pupil' }); canvas.after(e); return e; });
    this.size();
    addEventListener('resize', () => this.size());
    addEventListener('pointermove', (e) => { this.mouse.x = e.clientX / this.W; this.mouse.y = e.clientY / this.H; });
    document.fonts.load('900 100px Mona', 'CollabBoard').then(() => this.films.word());
    let last = performance.now();
    const frame = (now: number) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; this.#frame(dt, now); requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
  }
  size() {
    this.W = innerWidth; this.H = innerHeight; this.camVer++;
    this.films.size(this.W, this.H);
    if (document.fonts.check('900 100px Mona')) this.films.word();
  }

  /* camera */
  at(sx: number, sy: number): Pt { const c = this.cam; return [(sx - this.W / 2) / c.z + c.x, (sy - this.H / 2) / c.z + c.y]; }
  on(x: number, y: number): Pt { const c = this.cam; return [(x - c.x) * c.z + this.W / 2, (y - c.y) * c.z + this.H / 2]; }
  zoom(k: number, sx = this.W / 2, sy = this.H / 2) {
    const c = this.cam, z = clamp(c.tz * k, 0.1, 6);
    c.tx += (sx - this.W / 2) * (1 / c.tz - 1 / z); c.ty += (sy - this.H / 2) * (1 / c.tz - 1 / z); c.tz = z;
  }
  jump() { const c = this.cam; c.x = c.tx; c.y = c.ty; c.z = c.tz; this.camVer++; }
  pan(dx: number, dy: number) { const c = this.cam; c.tx = c.x -= dx / c.z; c.ty = c.y -= dy / c.z; c.tz = c.z; this.camVer++; }
  /** Bring everything into view. */
  fit(now = false) {
    const b = this.extent(), [t, r, bt, l] = small() ? [104, 20, 176, 20] : [76, 124, 76, 132], c = this.cam;
    const z = b ? clamp(Math.min((this.W - l - r) / b[2], (this.H - t - bt) / b[3]), 0.1, 1.15) : small() ? 0.7 : 1;
    c.tz = z; c.tx = (b ? b[0] + b[2] / 2 : 0) - (l - r) / 2 / z; c.ty = (b ? b[1] + b[3] / 2 : 0) - (t - bt) / 2 / z;
    if (now) this.jump();
  }
  /** x, y, width and height around everything, or null on an empty board. */
  extent(): [number, number, number, number] | null {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x: number, y: number, r: number) => { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); };
    for (const l of this.lines.values()) if (!l.dying) for (const [x, y] of l.p) add(x + l.x, y + l.y, l.w / 2);
    for (const n of this.notes.values()) if (!n.gone) { add(n.x, n.y, 0); add(n.x + n.w, n.y + n.h, 0); }
    return x1 > x0 ? [x0, y0, x1 - x0, y1 - y0] : null;
  }

  /* people */
  seat(people: Person[], me: string) {
    this.me = me;
    for (const p of people) {
      const g = this.guests.get(p.id) ?? this.#add(p);
      if (g.ink !== p.ink) { g.ver++; }
      Object.assign(g, p);
      const { color, on } = INKS[p.ink];
      for (const el of [g.el, g.cursor]) { el?.style.setProperty('--c', color); el?.style.setProperty('--on', on); }
      g.tab.textContent = p.id === me ? 'You' : p.name;
      if (g.cursor) g.cursor.querySelector('b')!.textContent = p.name;
      if (!p.here && p.id !== me) { g.in = false; this.#unfinished(g); }
    }
    for (const [id, g] of this.guests) if (!people.some((p) => p.id === id)) { g.el.remove(); g.cursor?.remove(); this.guests.delete(id); }
    this.tabs();
  }
  #add(p: Person): Guest {
    const used = new Set([...this.guests.values()].map((g) => g.slot)), slot = [0, 1, 2, 3, 4, 5].find((n) => !used.has(n)) ?? 0;
    const el = Object.assign(document.createElement('div'), { className: 'sheet' });
    el.innerHTML = '<div class="notes"></div><button class="tab" aria-pressed="true"></button>';
    this.stage.append(el);
    let cursor: HTMLElement | null = null;
    if (p.id !== this.me) {
      cursor = Object.assign(document.createElement('div'), { className: 'cursor', ariaHidden: 'true' });
      cursor.innerHTML = '<svg viewBox="0 0 24 24"><path d="M2 2l7 19 3.500-8.500L21 9z"/></svg><b></b>';
      this.cursors.append(cursor);
    }
    const g: Guest = { ...p, slot, rank: this.guests.size, on: true, el, tab: el.children[1] as HTMLButtonElement, home: el.children[0] as HTMLElement, ver: 0, cursor, k: calm || p.id === this.me ? 0 : 0.7, vk: 0, there: 0, see: 1, when: performance.now() + 160, painted: 0, late: 0, x: 0, y: 0, sx: this.W / 2, sy: this.H / 2, in: false, down: false, show: 0, queue: null };
    this.films.inks[slot].key = '';
    g.tab.onclick = () => { g.on = !g.on; g.el.classList.toggle('off', !g.on); g.tab.setAttribute('aria-pressed', `${g.on}`); };
    const solo = (on: boolean) => { this.stage.classList.toggle('solo', on && g.on); g.el.classList.toggle('one', on); };
    g.tab.onpointerenter = (e) => { if (e.pointerType === 'mouse') solo(true); };
    g.tab.onpointerleave = () => solo(false);
    this.guests.set(p.id, g);
    return g;
  }
  /** Everyone who is here or has left something on the board, you first. */
  present() {
    const busy = new Set([...this.lines.values(), ...(this.stand?.lines ?? [])].map((l) => l.by).concat([...this.notes.values()].map((n) => n.by)));
    return [...this.guests.values()].filter((g) => (this.only ? this.only.has(g.id) : true) && (this.only || g.here || g.id === this.me || busy.has(g.id))).sort((a, b) => +(b.id === this.me) - +(a.id === this.me));
  }
  tabs() {
    const list = this.points ? [...this.guests.values()].filter((g) => this.points!.has(g.id)).sort((a, b) => +(b.id === this.me) - +(a.id === this.me)) : this.present();
    for (const g of this.guests.values()) {
      const i = list.indexOf(g), pts = this.points?.get(g.id) ?? '';
      if (g.tab.dataset.points !== pts) { g.tab.dataset.points = pts; g.tab.classList.remove('up'); void g.tab.offsetWidth; if (pts) g.tab.classList.add('up'); }
      g.tab.hidden = i < 0;
      g.tab.style.setProperty('--i', `${i - (small() ? 0 : list.length / 2)}`);
      g.el.classList.toggle('away', !g.here && g.id !== this.me);
      g.tab.title = g.id === this.me ? 'Hide or show your sheet' : `Hide or show ${g.name}'s sheet`;
    }
  }
  /** Take everything off the sheets, but leave the people. */
  wipe() {
    for (const n of this.notes.values()) n.el.remove();
    this.lines.clear(); this.notes.clear(); this.stand = null;
    for (const g of this.guests.values()) { g.queue = null; g.down = false; g.ver++; }
  }
  /** Let these sheets fall onto the pile one by one. */
  drop(ids: string[], gap: number, each: (id: string, i: number) => void) {
    ids.forEach((id, i) => {
      const g = this.guests.get(id);
      if (!g) return;
      const when = performance.now() + (calm ? 0 : 200 + i * gap);
      if (!calm) { g.k = 0.62; g.vk = 0; g.there = 0; }
      g.when = when; g.late = when - 160;
      setTimeout(() => { this.thump = 1; each(id, i); }, calm ? 0 : 200 + i * gap + 300);
    });
  }
  clear() {
    this.only = this.points = null; this.lay = { k: 0, x: 0, y: 0, s: 1 };
    this.lines.clear(); this.notes.clear(); this.stand = null; this.me = '';
    for (const g of this.guests.values()) { g.el.remove(); g.cursor?.remove(); }
    this.guests.clear();
    this.stage.classList.remove('solo');
  }

  /* things on the board */
  /** Bring what is on screen in line with an item that changed. */
  show(i: Item) {
    const g = this.guests.get(i.by);
    if (i.kind === 'line') {
      const l = this.lines.get(i.id);
      if (i.gone) { if (l) l.dying = true; }
      else if (!l) { this.lines.set(i.id, this.line(i)); if (g) { g.ver++; if (!g.here) this.tabs(); } }
      else if (l.live) {
        if (g?.queue?.line === l) { g.queue.p.push(...pairs(i.p).slice(l.p.length + g.queue.p.length).map(([x, y]): Pt => [x + i.x, y + i.y])); this.#finish(g, l, i); } else this.#settle(l, i);
      } else { l.dying = false; l.tx = i.x; l.ty = i.y; }
      return;
    }
    let n = this.notes.get(i.id);
    if (!n && !i.gone) this.notes.set(i.id, (n = this.#note(i)));
    if (!n) return;
    n.gone = i.gone > 0; n.tx = i.x; n.ty = i.y;
    const p = n.el.firstElementChild as HTMLElement;
    if (n.text !== i.text && !p.isContentEditable) { n.text = i.text; p.textContent = i.text; this.measure(n); }
  }
  line(i: Pick<Item, 'id' | 'by' | 'x' | 'y' | 'w' | 'soft' | 'fill' | 'p'>, live = false): Line {
    return { id: i.id, by: i.by, x: i.x, y: i.y, tx: i.x, ty: i.y, w: i.w, soft: i.soft, fill: i.fill, p: pairs(i.p), k: 1, dying: false, live, drawn: 0, redo: true };
  }
  #settle(l: Line, i: Item) { l.x = l.tx = i.x; l.y = l.ty = i.y; l.p = pairs(i.p); l.live = false; l.redo = true; if (i.fill && !l.fill) { l.fill = true; l.k = calm ? 1 : 0.2; } const g = this.guests.get(l.by); if (g) g.ver++; }
  #finish(g: Guest, l: Line, i: Item) { const wait = () => { if (g.queue?.line === l && g.queue.p.length) return; this.ticks.delete(wait); if (g.queue?.line === l) g.queue = null; g.down = false; this.#settle(l, i); }; this.ticks.add(wait); }
  #unfinished(g: Guest) { g.queue = null; g.down = false; for (const [id, l] of this.lines) if (l.live && l.by === g.id) { this.lines.delete(id); g.ver++; } }
  #note(i: Item): Note {
    const el = Object.assign(document.createElement('div'), { className: 'note', tabIndex: 0 });
    el.dataset.id = i.id;
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', `Note by ${i.by === this.me ? 'you' : this.guests.get(i.by)?.name ?? 'someone'}`);
    const p = Object.assign(document.createElement('p'), { textContent: i.text, spellcheck: false });
    el.append(p);
    this.guests.get(i.by)?.home.append(el);
    const n: Note = { id: i.id, by: i.by, x: i.x, y: i.y, tx: i.x, ty: i.y, w: NOTE.w, h: NOTE.h, text: i.text, el, k: calm || this.quiet ? 1 : 0, vk: 0, lift: 0, held: false, gone: false, sx: 0, sy: 0, scale: 1, resting: false };
    this.measure(n);
    return n;
  }
  measure(n: Note) { n.h = Math.max(NOTE.h, n.el.offsetHeight); const g = this.guests.get(n.by); if (g) g.ver++; }
  /** Somebody else's pen moved. */
  live(by: string, m: Live) {
    const g = this.guests.get(by);
    if (!g || by === this.me) return;
    if (!g.in) [g.sx, g.sy] = this.on(m.x, m.y);
    g.in = m.in; g.x = m.x; g.y = m.y;
    if (!m.line) return;
    let l = this.lines.get(m.line.id);
    if (l && !l.live) return;
    const p = pairs(m.line.p);
    if (!l) { l = this.line({ id: m.line.id, by, x: 0, y: 0, w: m.line.w, soft: m.line.soft, fill: false, p: m.line.p.slice(0, 2) }, true); this.lines.set(l.id, l); g.queue = { line: l, p: p.slice(1) }; }
    else if (m.line.fresh) { l.p = p; l.redo = true; g.queue = { line: l, p: [] }; }
    else (g.queue?.line === l ? g.queue : (g.queue = { line: l, p: [] })).p.push(...p);
    g.down = true;
  }

  /* the films */
  peel(on: boolean, gap = 45) {
    this.peeled = on;
    const list = this.present();
    list.forEach((g, i) => (g.when = performance.now() + (on ? i : list.length - 1 - i) * gap));
  }
  /** Lay the title down, or lift it and let the letters slide away. */
  title(show: boolean) {
    const now = performance.now();
    this.#title.forEach((t, i) => {
      if (show) { if (t.there < 0.05) { t.k = calm ? 0 : 1; t.off = 0; } t.offTo = 0; t.to = 1; t.up = false; t.when = now + 500 + i * 90; }
      else { t.up = !calm; t.when = now + (3 - i) * 30; setTimeout(() => (t.offTo = 1), calm ? 0 : 240 + (3 - i) * 70); setTimeout(() => (t.to = 0), calm ? 0 : 620); }
    });
  }
  #frame(dt: number, now: number) {
    for (const f of this.ticks) f(dt, now);
    const c = this.cam;
    if (c.x !== c.tx || c.y !== c.ty || c.z !== c.tz) {
      c.x = damp(c.x, c.tx, 13, dt); c.y = damp(c.y, c.ty, 13, dt); c.z = damp(c.z, c.tz, 13, dt);
      if (Math.abs(c.x - c.tx) * c.z < 0.05 && Math.abs(c.y - c.ty) * c.z < 0.05 && Math.abs(c.z / c.tz - 1) < 1e-4) { c.x = c.tx; c.y = c.ty; c.z = c.tz; }
      this.camVer++;
    }
    for (const [id, l] of this.lines) {
      const g = this.guests.get(l.by);
      if (l.dying || l.k < 1) { l.k = calm ? +!l.dying : clamp(l.k + (l.dying ? -dt : dt) * (l.fill && !l.dying ? 3.5 : 7)); if (g) g.ver++; if (l.dying && l.k <= 0) { this.lines.delete(id); this.tabs(); } }
      if (l.x !== l.tx || l.y !== l.ty) {
        l.x = damp(l.x, l.tx, 26, dt); l.y = damp(l.y, l.ty, 26, dt);
        if (Math.hypot(l.x - l.tx, l.y - l.ty) < 0.05) { l.x = l.tx; l.y = l.ty; }
        if (g) g.ver++;
      }
    }
    this.#notes(dt);

    const m = this.#m, lift = this.peeled || this.lay.k > 0 || document.body.classList.contains('home');
    m.x = damp(m.x, lift ? this.mouse.x - 0.5 : 0, 7, dt); m.y = damp(m.y, lift ? this.mouse.y - 0.5 : 0, 7, dt);
    if (Math.abs(m.x) + Math.abs(m.y) < 1e-3 && !lift) m.x = m.y = 0;
    const L = this.#lay, bump = this.thump; this.thump = 0;
    L.x = damp(L.x, this.lay.x, 7, dt); L.y = damp(L.y, this.lay.y, 7, dt); L.s = damp(L.s, this.lay.s, 7, dt); L.bump = calm ? 0 : Math.max(L.bump, bump) * Math.exp(-9 * dt);
    if (L.bump < 0.004) L.bump = 0;
    if (Math.abs(L.x - this.lay.x) + Math.abs(L.y - this.lay.y) + Math.abs(L.s - this.lay.s) < 0.0006) Object.assign(L, { x: this.lay.x, y: this.lay.y, s: this.lay.s });
    const list = this.present(), out: FilmState[] = [];
    m.n = damp(m.n, Math.max(1, list.length), 9, dt);
    for (const g of this.guests.values()) {
      const i = list.length - 1 - list.indexOf(g), here = list.includes(g) && now >= g.late, up = Math.max(+this.peeled, this.lay.k);
      g.rank = damp(g.rank, i, 9, dt);
      g.there = damp(g.there, here ? 1 : 0, here ? 6 : 12, dt);
      this.#spring(g, now > g.when ? up : g.k, 120 - Math.min(5, i) * 9, dt);
      const seen = !g.on ? 0 : this.stage.classList.contains('solo') && !g.el.classList.contains('one') ? 0.09 : 1;
      g.see = damp(g.see, seen, 12, dt); if (Math.abs(g.see - seen) < 0.002) g.see = seen;
      const css = this.#pose(g.k, g.vk, g.rank, m.n);
      if (g.el.style.transform !== css) g.el.style.transform = css;
      out.push({ slot: g.slot, css, k: g.k, see: g.see, word: 0, there: g.there, color: colorOf(g.ink), shift: [0, 0] });
      this.#cursor(g, dt);
    }
    this.#title.forEach((t, i) => {
      t.there = damp(t.there, t.to, t.to ? 12 : 9, dt); if (t.there < 0.004 && !t.to) { t.there = 0; return; }
      this.#spring(t, now > t.when ? +t.up : t.k, 120 - i * 14, dt);
      for (let n = 0; n < 2; n++) { const d = dt / 2; t.voff = (t.voff + (t.offTo - t.off) * 60 * d) * Math.exp(-14 * d); t.off = calm ? t.offTo : t.off + t.voff * d; }
      const css = this.#pose(t.k, t.vk, i, 4);
      out.push({ slot: FILMS.REAL + i, css, k: t.k, see: 1, word: clamp(1.9 - t.off * 2), there: t.there, color: INKS[t.ink].color, shift: [m.x * (i - 1.5) * 9 + t.off * 1.18 * this.W, m.y * (i - 1.5) * 9] });
    });

    // The title looks at you.
    const home = document.body.classList.contains('home');
    this.#pupils.forEach((el, i) => {
      const e = this.films.eyes[i], t = e && this.#title[e.film], on = home && !!t && t.there > 0.9 && Math.abs(t.k) < 0.02 && Math.abs(t.off) < 0.02;
      el.classList.toggle('on', on);
      if (!on) return;
      const x = e.x + m.x * (e.film - 1.5) * 9, y = e.y + m.y * (e.film - 1.5) * 9, dx = this.mouse.x * this.W - x, dy = this.mouse.y * this.H - y, far = Math.hypot(dx, dy) || 1, r = Math.min(e.r * 0.62, far * 0.09);
      el.style.width = el.style.height = `${(e.r * 2).toFixed(1)}px`;
      el.style.translate = `${(x + (dx / far) * r - e.r).toFixed(1)}px ${(y + (dy / far) * r - e.r).toFixed(1)}px`;
    });
    let inked = false;
    const moving: (Note & { slot: number })[] = [], notes = [...this.notes.values()], lines = this.stand?.lines ?? [...this.lines.values()];
    for (const n of notes) if (!n.resting && n.k > 0.01) moving.push({ ...n, slot: this.guests.get(n.by)?.slot ?? 0 });
    if (this.#seen !== this.camVer) { this.#seen = this.camVer; this.#since = now; }
    this.films.moving = now - this.#since < 140;
    // While the view moves, one film is repainted per frame, the longest waiting first.
    const turn = [...this.guests.values()].filter((g) => g.there > 0.003).sort((a, b) => a.painted - b.painted);
    for (const g of turn) { const ink = this.films.inks[g.slot], before = ink.key; inked = this.films.inks[g.slot].draw(c, g.ver, this.camVer, lines.filter((l) => l.by === g.id), notes.filter((n) => n.by === g.id), colorOf(g.ink)) || inked; if (ink.key !== before) g.painted = now; }
    this.films.draw(c, out, moving, inked);
  }
  #spring(s: { k: number; vk: number }, to: number, stiff: number, dt: number) {
    if (calm) { s.k = to; return; }
    for (let n = 0; n < 2; n++) { const d = dt / 2; s.vk = (s.vk + (to - s.k) * stiff * d) * Math.exp(-1.72 * Math.sqrt(stiff) * d); s.k += s.vk * d; }
    if (Math.abs(s.k - to) < 0.0005 && Math.abs(s.vk) < 0.002) { s.k = to; s.vk = 0; }
  }
  #pose(k: number, vk: number, rank: number, n: number) {
    const L = this.#lay, moved = L.x !== 0 || L.y !== 0 || L.s !== 1 || L.bump > 0;
    if (Math.abs(k) < 0.0005 && Math.abs(vk) < 0.002 && !moved) return 'none';
    const s = small(), gap = (s ? 96 : 118) * Math.min(1, 3.4 / Math.max(1, n - 1)), { x, y } = this.#m;
    return `${moved ? `translate(${(L.x * this.W).toFixed(1)}px,${(L.y * this.H + L.bump * 5).toFixed(2)}px) scale(${(L.s * (1 - L.bump * 0.009)).toFixed(4)}) ` : ''}perspective(${s ? 1300 : 2100}px) translateY(${(k * 34).toFixed(2)}px) rotateX(${(k * (57 - y * 10)).toFixed(3)}deg) rotateZ(${(k * (-34 + x * 16)).toFixed(3)}deg) translateZ(${(k * (rank - (n - 1) / 2) * gap).toFixed(2)}px) scale(${(1 - k * 0.41).toFixed(4)})`;
  }
  #cursor(g: Guest, dt: number) {
    const q = g.queue;
    if (q) {
      const n = Math.min(q.p.length, Math.ceil(q.p.length * (1 - Math.exp(-dt / 0.045))));
      if (n) q.line.p.push(...q.p.splice(0, n));
      const tip = q.line.p[q.line.p.length - 1];
      [g.x, g.y] = [tip[0] + q.line.x, tip[1] + q.line.y];
    }
    if (!g.cursor) return;
    const [x, y] = this.on(g.x, g.y);
    g.sx = damp(g.sx, x, q ? 40 : 20, dt); g.sy = damp(g.sy, y, q ? 40 : 20, dt);
    g.show = damp(g.show, g.in && g.on && !this.stand ? 1 : 0, 9, dt);
    g.cursor.style.transform = `translate3d(${g.sx.toFixed(1)}px,${g.sy.toFixed(1)}px,0)`;
    g.cursor.style.opacity = g.show < 0.01 ? '0' : g.show.toFixed(2);
    g.cursor.classList.toggle('down', g.down);
  }
  #notes(dt: number) {
    const z = this.cam.z;
    for (const [id, n] of this.notes) {
      const want = (this.stand ? this.stand.note(id) : !n.gone) ? 1 : 0;
      n.lift = damp(n.lift, +n.held, 14, dt); if (Math.abs(n.lift - +n.held) < 0.002) n.lift = +n.held;
      if (calm) n.k = want;
      else { n.vk = (n.vk + (want - n.k) * 320 * dt) * Math.exp(-21 * dt); n.k = Math.max(0, n.k + n.vk * dt); if (Math.abs(n.k - want) < 0.001 && Math.abs(n.vk) < 0.01) { n.k = want; n.vk = 0; } }
      const far = n.x !== n.tx || n.y !== n.ty;
      if (far) { const k = n.held ? 60 : 22; n.x = damp(n.x, n.tx, k, dt); n.y = damp(n.y, n.ty, k, dt); if (Math.hypot(n.x - n.tx, n.y - n.ty) < 0.05) { n.x = n.tx; n.y = n.ty; } }
      // A resting note is painted on its film like a line. A moving one is drawn by the shader.
      const rest = n.k === 1 && n.lift === 0 && !far;
      if (rest !== n.resting) { n.resting = rest; const g = this.guests.get(n.by); if (g) g.ver++; }
      [n.sx, n.sy] = this.on(n.x + n.w / 2, n.y + n.h / 2);
      n.scale = z * n.k * (1 + n.lift * 0.05);
      const t = `translate(${n.sx.toFixed(2)}px,${n.sy.toFixed(2)}px) translate(-50%,-50%) scale(${n.scale.toFixed(4)})`;
      if (n.el.style.transform !== t) n.el.style.transform = t;
      n.el.style.visibility = n.k < 0.02 ? 'hidden' : 'visible';
      if (n.gone && n.k < 0.02 && !this.stand) { n.el.remove(); this.notes.delete(id); this.tabs(); }
    }
  }
}
export const pairs = (p: number[]): Pt[] => { const out: Pt[] = []; for (let i = 0; i < p.length; i += 2) out.push([p[i], p[i + 1]]); return out; };
