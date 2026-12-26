/** Your hand: mouse, finger, pen and keyboard. Turns what you do into ops. */
import { MAX, newId, type Op } from '../shared/protocol.ts';
import type { Line } from './films.ts';
import type { Pt } from './letters.ts';
import { guess, off, outline, type Shape, spread } from './shapes.ts';
import { calm, clamp, lerp, NOTE, type Note, type Table } from './table.ts';

export type Tool = 'draw' | 'fill' | 'note' | 'erase' | 'move';
export interface Desk {
  /** Do an op, here and for everyone. Gives back its undo. */ act(op: Op): Op | null;
  /** Remember an undo step. */ step(back: Op | null): void;
  undo(): void; redo(): void;
  text(id: string): string;
  /** A rough shape just became a clean one. */ snapped?(line: Line): void;
  /** After a line is finished. */ drew?(line: Line): void;
}
type Act =
  | { t: 'draw'; line: Line; tip: Pt; since: number; still: number; at: Pt; goal: Pt; shape: Shape | null; from: Pt[] | null; to: Pt[]; morph: number }
  | { t: 'rub'; ids: string[] } | { t: 'pan'; v: Pt; when: number } | { t: 'pinch' }
  | { t: 'drag'; line?: Line; note?: Note; start: Pt; from: Pt; sent: number };

const within = (x: number, y: number, p: Pt[]) => p.reduce((on, [ax, ay], i) => { const [bx, by] = p[(i + 1) % p.length]; return ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax) ? !on : on; }, false);
/** How much a closed line holds. */
const area = (p: Pt[]) => Math.abs(p.reduce((n, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return n + x * v - u * y; }, 0) / 2);
const round = (n: number) => Math.round(n * 10) / 10;

export class Hand {
  tool: Tool = 'draw';
  w = 7;
  soft = false;
  /** In a game the view stays put. */ fixed = false;
  /** Off while watching, replaying or peeled. */ on = false;
  /** Called when the tool should change by itself or by a key. */ pick: (t: Tool) => void = () => {};
  key: (k: string) => void = () => {};
  /** In a game you only rub out your own lines. */ yours = (by: string) => by === this.table.me;
  act: Act | null = null;
  pointer: { x: number; y: number; in: boolean } = { x: 0, y: 0, in: false };
  #touch = new Map<number, Pt>();
  #space = false;

  constructor(private table: Table, private desk: Desk) {
    const st = table.stage;
    st.addEventListener('pointerdown', this.#down);
    st.addEventListener('pointermove', this.#move);
    st.addEventListener('pointerup', this.#up);
    st.addEventListener('pointercancel', this.#up);
    addEventListener('pointermove', (e) => { if (e.isPrimary) Object.assign(this.pointer, { x: e.clientX, y: e.clientY, in: true }); });
    document.documentElement.addEventListener('pointerleave', () => (this.pointer.in = false));
    st.addEventListener('dblclick', (e) => { const n = this.#note(e); if (n && this.on) this.#edit(n); });
    st.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!this.on || this.fixed) return;
      const u = e.deltaMode ? 30 : 1, c = table.cam;
      if (e.ctrlKey || e.metaKey) table.zoom(Math.exp(-clamp(e.deltaY * u, -60, 60) * 0.01), e.clientX, e.clientY);
      else { const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY]; c.tx += (dx * u) / c.tz; c.ty += (dy * u) / c.tz; }
    }, { passive: false });
    addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false }); // no page zoom by accident
    addEventListener('keydown', this.#keys);
    addEventListener('keyup', (e) => { if (e.key === ' ') { this.#space = false; st.classList.remove('hand'); } });
    table.ticks.add((_, now) => this.#tick(now));
  }
  /** Drop whatever the hand is doing. */
  stop() {
    if (this.act?.t === 'draw') this.#lose(this.act.line);
    this.act = null; this.#touch.clear();
    this.table.stage.classList.remove('grab');
    (document.activeElement as HTMLElement | null)?.closest?.('.note') && (document.activeElement as HTMLElement).blur();
  }
  #lose(l: Line) { this.table.lines.delete(l.id); this.#mine().ver++; }
  #mine() { return this.table.guests.get(this.table.me)!; }
  #note(e: Event) { const el = (e.target as Element).closest?.<HTMLElement>('.note'); return el ? this.table.notes.get(el.dataset.id!) : undefined; }
  #hit(x: number, y: number) {
    const r = 9 / this.table.cam.z, near = (l: Line) => (l.fill && within(x - l.x, y - l.y, l.p)) || l.p.some((q, i) => off([x - l.x, y - l.y], l.p[Math.max(0, i - 1)], q) < l.w / 2 + r);
    return [...this.table.lines.values()].findLast((l) => !l.dying && !l.live && (!this.fixed || this.yours(l.by)) && this.table.guests.get(l.by)?.on !== false && near(l));
  }

  #down = (e: PointerEvent) => {
    const editing = document.activeElement as HTMLElement | null, note = this.#note(e);
    if (editing?.isContentEditable && note?.el.contains(editing)) return;
    editing?.blur?.();
    if (!this.on || !this.table.me) return;
    const t = this.table, st = t.stage, here: Pt = [e.clientX, e.clientY], [x, y] = t.at(...here), now = performance.now();
    st.setPointerCapture(e.pointerId);
    this.#touch.set(e.pointerId, here);
    if (this.#touch.size === 2 && !this.fixed) { if (this.act?.t === 'draw') this.#lose(this.act.line); this.#place(); this.act = { t: 'pinch' }; return; }
    if (this.#touch.size > (this.fixed ? 1 : 2)) return;
    if (this.fixed && (e.button || (this.tool !== 'draw' && this.tool !== 'fill' && this.tool !== 'erase'))) return;
    if (e.button === 1 || this.#space) this.act = { t: 'pan', v: [0, 0], when: 0 };
    else if (e.button) return;
    else if (this.tool === 'erase') { this.act = { t: 'rub', ids: [] }; if (note) this.#rub([note.id]); else this.#wipe(x, y); }
    else if (note) { note.held = true; note.el.focus({ preventScroll: true }); this.act = { t: 'drag', note, start: [x, y], from: [note.tx, note.ty], sent: now }; }
    else if (this.tool === 'draw' || this.tool === 'fill') {
      const line = t.line({ id: newId(), by: t.me, x: 0, y: 0, w: this.w, soft: this.soft, fill: false, p: [x, y] }, true);
      t.lines.set(line.id, line);
      this.act = { t: 'draw', line, tip: [x, y], since: now, still: now, at: here, goal: [x, y], shape: null, from: null, to: [], morph: 0 };
    } else if (this.tool === 'note') {
      const id = newId();
      this.desk.act({ do: 'put', ago: 0, item: { id, kind: 'note', ms: 0, x: round(x - NOTE.w / 2), y: round(y - NOTE.h / 2), w: 7, soft: false, fill: false, p: [], text: '' } });
      this.act = null; this.#touch.delete(e.pointerId);
      const made = t.notes.get(id);
      e.preventDefault();
      if (made) this.#edit(made, true);
      this.pick('draw');
    } else { const line = this.#hit(x, y); this.act = line ? { t: 'drag', line, start: [x, y], from: [line.tx, line.ty], sent: now } : { t: 'pan', v: [0, 0], when: 0 }; }
    st.classList.toggle('grab', this.act?.t === 'pan' || this.act?.t === 'drag');
  };
  #move = (e: PointerEvent) => {
    const old = this.#touch.get(e.pointerId), a = this.act, t = this.table;
    if (!old || !a) return;
    const here: Pt = [e.clientX, e.clientY], [x, y] = t.at(...here), now = performance.now();
    this.#touch.set(e.pointerId, here);
    if (a.t === 'pinch') {
      const o = [...this.#touch].find(([id]) => id !== e.pointerId)?.[1];
      if (!o) return;
      t.zoom(Math.hypot(here[0] - o[0], here[1] - o[1]) / Math.max(1, Math.hypot(old[0] - o[0], old[1] - o[1])), (here[0] + o[0]) / 2, (here[1] + o[1]) / 2);
      t.jump(); t.pan((here[0] - old[0]) / 2, (here[1] - old[1]) / 2);
    } else if (a.t === 'pan') { a.v = [here[0] - old[0], here[1] - old[1]]; a.when = now; t.pan(...a.v); }
    else if (a.t === 'rub') this.#wipe(x, y);
    else if (a.t === 'drag') {
      const thing = (a.line ?? a.note)!;
      thing.tx = round(a.from[0] + x - a.start[0]); thing.ty = round(a.from[1] + y - a.start[1]);
      if (now - a.sent > 120) { a.sent = now; this.desk.act({ do: 'set', id: thing.id, x: thing.tx, y: thing.ty }); }
    } else if (a.shape) {
      // Still holding a clean shape: stretch it from the end you hold.
      const s = a.shape, dx = (here[0] - old[0]) / t.cam.z, dy = (here[1] - old[1]) / t.cam.z, open = s.kind === 'line' || s.kind === 'arrow';
      if (open) s.b = [s.b[0] + dx, s.b[1] + dy];
      else { const f = (i: 0 | 1, d: number, at: number) => { (Math.abs(at - s.a[i]) < Math.abs(at - s.b[i]) ? s.a : s.b)[i] += d; }; f(0, dx, x); f(1, dy, y); }
      a.line.p = outline(s); a.line.redo = true; a.from = null;
    } else {
      if (Math.hypot(here[0] - a.at[0], here[1] - a.at[1]) > 5) { a.still = now; a.at = here; }
      const more = e.getCoalescedEvents?.() ?? [];
      for (const c of more.length ? more : [e]) this.#ink(a, ...t.at(c.clientX, c.clientY));
    }
  };
  /** The tip trails the hand a little, which is what makes a line come out smooth. */
  #ink(a: Extract<Act, { t: 'draw' }>, x: number, y: number) {
    a.goal = [x, y];
    a.tip[0] += (x - a.tip[0]) * 0.5; a.tip[1] += (y - a.tip[1]) * 0.5;
    const l = a.line.p[a.line.p.length - 1];
    if (Math.hypot(a.tip[0] - l[0], a.tip[1] - l[1]) * this.table.cam.z >= 2.2) a.line.p.push([a.tip[0], a.tip[1]]);
  }
  #up = (e: PointerEvent) => {
    const a = this.act, t = this.table;
    if (!this.#touch.delete(e.pointerId) || !a) return;
    if (a.t === 'pinch' && this.#touch.size) return;
    this.act = null;
    t.stage.classList.remove('grab');
    if (a.t === 'draw') this.#keep(a);
    else if (a.t === 'rub') { if (a.ids.length) this.desk.step({ do: 'gone', ids: a.ids, gone: false }); }
    else if (a.t === 'drag') this.#place(a);
    else if (a.t === 'pan' && performance.now() - a.when < 60) { t.cam.tx -= (a.v[0] * 9) / t.cam.z; t.cam.ty -= (a.v[1] * 9) / t.cam.z; }
  };
  #keep(a: Extract<Act, { t: 'draw' }>) {
    const t = this.table;
    let p = a.shape ? outline(a.shape) : [...a.line.p, [...a.goal] as Pt];
    if (p.length > MAX.points) p = spread(p, MAX.points);
    const [x, y] = [round(p[0][0]), round(p[0][1])], ms = Math.round(performance.now() - a.since);
    this.desk.step(this.desk.act({ do: 'put', ago: ms, item: { id: a.line.id, kind: 'line', ms, x, y, w: a.line.w, soft: a.line.soft, fill: this.tool === 'fill' && area(p) > 260, p: p.flatMap((q) => [round(q[0] - x), round(q[1] - y)]), text: '' } }));
    this.desk.drew?.(t.lines.get(a.line.id) ?? a.line);
  }
  /** Time is up: keep the line you were in the middle of. */
  finish() { const a = this.act; this.act = null; this.#touch.clear(); if (a?.t === 'draw') this.#keep(a); this.stop(); }
  /** Put down what was being dragged. */
  #place(a = this.act) {
    if (a?.t !== 'drag') return;
    const thing = (a.line ?? a.note)!;
    if (a.note) a.note.held = false;
    if (Math.hypot(thing.tx - a.from[0], thing.ty - a.from[1]) < 1) return;
    this.desk.act({ do: 'set', id: thing.id, x: thing.tx, y: thing.ty });
    this.desk.step({ do: 'set', id: thing.id, x: a.from[0], y: a.from[1] });
  }
  #wipe(x: number, y: number) {
    const l = this.#hit(x, y), n = [...this.table.notes.values()].filter((n) => !n.gone && x > n.x && x < n.x + n.w && y > n.y && y < n.y + n.h);
    this.#rub([...(l ? [l.id] : []), ...n.map((i) => i.id)]);
  }
  #rub(ids: string[]) { if (this.act?.t === 'rub' && ids.length && this.desk.act({ do: 'gone', ids, gone: true })) this.act.ids.push(...ids); }

  #tick(now: number) {
    const a = this.act;
    if (a?.t !== 'draw') return;
    if (!a.shape) this.#ink(a, ...a.goal); // catch up when the hand slows down or stops
    if (!a.shape && now - a.still > 420 && a.line.p.length > 5) {
      a.still = Infinity;
      const s = guess([...a.line.p, [...a.tip] as Pt]);
      if (s) { a.shape = s; a.to = spread(outline(s), 72); a.from = spread(a.line.p, 72); a.morph = now; navigator.vibrate?.(8); this.desk.snapped?.(a.line); }
    }
    if (a.shape && a.from) {
      const k = calm ? 1 : clamp((now - a.morph) / 190), e = 1 - (1 - k) ** 3;
      // A closed line may start anywhere, so begin the clean one at the nearest point.
      if (k === 1) { a.line.p = outline(a.shape); a.from = null; } else a.line.p = a.from.map((q, i) => [lerp(q[0], a.to[i][0], e), lerp(q[1], a.to[i][1], e)]);
      a.line.redo = true;
    }
  }

  /* notes */
  #edit(n: Note, fresh = false) {
    const p = n.el.firstElementChild as HTMLElement, before = this.desk.text(n.id);
    let timer = 0;
    n.el.classList.add('edit');
    p.contentEditable = 'plaintext-only';
    if (p.contentEditable !== 'plaintext-only') p.contentEditable = 'true';
    p.focus({ preventScroll: true });
    getSelection()?.selectAllChildren(p); getSelection()?.collapseToEnd();
    const text = () => p.innerText.replace(/\n$/, '').slice(0, MAX.text), send = () => { clearTimeout(timer); timer = 0; if (text() !== this.desk.text(n.id)) this.desk.act({ do: 'set', id: n.id, text: text() }); };
    const input = () => { n.text = text(); this.table.measure(n); timer ||= window.setTimeout(send, 300); };
    const type = (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { p.blur(); n.el.focus({ preventScroll: true }); } };
    p.addEventListener('input', input);
    p.addEventListener('keydown', type);
    p.addEventListener('blur', () => {
      p.removeEventListener('input', input); p.removeEventListener('keydown', type);
      const said = text();
      send();
      p.contentEditable = 'false'; p.textContent = n.text = said; this.table.measure(n);
      n.el.classList.remove('edit');
      if (!said.trim()) { const back = this.desk.act({ do: 'gone', ids: [n.id], gone: true }); if (!fresh) this.desk.step(back); }
      else if (fresh) this.desk.step({ do: 'gone', ids: [n.id], gone: true });
      else if (said !== before) this.desk.step({ do: 'set', id: n.id, text: before });
    }, { once: true });
  }
  #keys = (e: KeyboardEvent) => {
    const el = document.activeElement as HTMLElement | null, k = e.key.toLowerCase(), t = this.table;
    if (el?.isContentEditable || el?.tagName === 'INPUT') return;
    if (!this.on) return this.key(e.ctrlKey || e.metaKey || e.altKey ? '' : k);
    const note = el?.classList.contains('note') ? t.notes.get(el.dataset.id!) : undefined, step = { arrowleft: [-12, 0], arrowright: [12, 0], arrowup: [0, -12], arrowdown: [0, 12] }[k];
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z') e.shiftKey ? this.desk.redo() : this.desk.undo(); else if (k === 'y') this.desk.redo(); else return;
      return e.preventDefault();
    }
    if (e.altKey) return;
    if (note && step) this.desk.step(this.desk.act({ do: 'set', id: note.id, x: note.tx + step[0], y: note.ty + step[1] }));
    else if (note && k === 'enter') this.#edit(note);
    else if (note && (k === 'delete' || k === 'backspace')) this.desk.step(this.desk.act({ do: 'gone', ids: [note.id], gone: true }));
    else if (k === ' ' && el?.tagName !== 'BUTTON') { this.#space = true; t.stage.classList.add('hand'); }
    else if (this.fixed && ' 0+=-nv'.includes(k)) return;
    else if (k === '0') t.fit();
    else if (k === '+' || k === '=') t.zoom(1.25);
    else if (k === '-') t.zoom(0.8);
    else if (k === 'd' || k === 'f' || k === 'n' || k === 'e' || k === 'v') this.pick(({ d: 'draw', f: 'fill', n: 'note', e: 'erase', v: 'move' } as const)[k]);
    else return this.key(k);
    e.preventDefault();
  };
}
