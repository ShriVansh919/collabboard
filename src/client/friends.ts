/** The example board's three friends. They are scripted: nobody is really there. */
import { newId, type Op } from '../shared/protocol.ts';
import type { Line } from './films.ts';
import { dense, type Pt } from './letters.ts';
import { type Job, script } from './scene.ts';
import { calm, clamp, type Guest, lerp, type Table } from './table.ts';

const glide = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
interface Friend { g: Guest; jobs: Job[]; wait: number; way: { a: Pt; b: Pt; t: number; d: number; bow: number } | null; side: number; line: Line | null; n: number; since: number; rest: Pt | null }
const round = (n: number) => Math.round(n * 10) / 10;

export class Friends {
  #all: Friend[];
  #quick = 2.6;
  constructor(private table: Table, private act: (op: Op, by: string) => void) {
    this.#all = Object.keys(script).map((id, i) => ({ g: table.guests.get(id)!, jobs: [...script[id]], wait: 0.15 + i * 0.22, way: null, side: 1, line: null, n: 0, since: 0, rest: null }));
    for (const f of this.#all) { f.g.in = true; f.g.y = 420; }
    table.ticks.add(this.#tick);
  }
  end() { this.table.ticks.delete(this.#tick); }
  #tick = (dt: number, now: number) => {
    if (this.table.stand) return; // they wait while a replay runs
    for (const f of this.#all) this.#step(f, dt, now);
    if (this.#quick > 1.25 && this.#all.every((f) => f.jobs.length < 5)) this.#quick = 1.25;
  };
  #go(f: Friend, b: Pt, dt: number, rate: number) {
    if (!f.way) { const a: Pt = [f.g.x, f.g.y], d = Math.hypot(b[0] - a[0], b[1] - a[1]); f.way = { a, b, t: 0, d: clamp(d / 1100, 0.14, 1.5) / rate, bow: d * 0.09 * (f.side = -f.side) }; }
    const w = f.way;
    w.t = calm ? 1 : Math.min(1, w.t + dt / w.d);
    const e = glide(w.t), nx = w.a[1] - w.b[1], ny = w.b[0] - w.a[0], l = Math.hypot(nx, ny) || 1, bow = Math.sin(e * Math.PI) * w.bow;
    f.g.x = lerp(w.a[0], w.b[0], e) + (nx / l) * bow; f.g.y = lerp(w.a[1], w.b[1], e) + (ny / l) * bow;
    if (w.t < 1) return false;
    f.way = null;
    return true;
  }
  #step(f: Friend, dt: number, now: number) {
    if (f.wait > 0 && !calm) return void (f.wait -= dt);
    const j = f.jobs[0], g = f.g;
    if (!j) {
      if (calm) return;
      f.rest ??= [(Math.random() - 0.5) * 1260, (Math.random() - 0.5) * 690];
      if (this.#go(f, f.rest, dt, 0.42)) { f.rest = null; f.wait = 0.8 + Math.random() * 2.6; }
      return;
    }
    if (j.note !== undefined) {
      if (!this.#go(f, [j.x + 150, j.y + 90], dt, this.#quick)) return;
      this.act({ do: 'put', ago: 0, item: { id: newId(), kind: 'note', ms: 0, x: j.x, y: j.y, w: 7, soft: false, fill: false, p: [], text: j.note } }, g.id);
      f.jobs.shift(); f.wait = 0.25 / this.#quick;
      return;
    }
    if (!f.line) {
      if (!this.#go(f, j.p[0], dt, this.#quick)) return;
      f.line = this.table.line({ id: newId(), by: g.id, x: 0, y: 0, w: j.w, soft: !!j.soft, fill: false, p: [...j.p[0]] }, true);
      this.table.lines.set(f.line.id, f.line);
      f.n = 0; f.since = now; g.down = true;
    }
    // slow at both ends, quick in the middle, like a wrist
    const N = j.p.length - 1, pace = (0.35 + 1.1 * Math.sin(Math.PI * clamp(f.n / N, 0.03, 0.97))) * 105 * this.#quick;
    f.n = calm ? N : Math.min(N, f.n + pace * dt);
    for (let i = f.line.p.length; i <= f.n; i++) f.line.p.push(j.p[i]);
    const a = j.p[Math.floor(f.n)], b = j.p[Math.min(N, Math.floor(f.n) + 1)];
    g.x = lerp(a[0], b[0], f.n % 1); g.y = lerp(a[1], b[1], f.n % 1);
    if (f.n < N) return;
    const [x, y] = j.p[0], ms = Math.round(now - f.since);
    this.act({ do: 'put', ago: ms, item: { id: f.line.id, kind: 'line', ms, x: round(x), y: round(y), w: j.w, soft: !!j.soft, fill: false, p: j.p.flatMap((q) => [round(q[0] - x), round(q[1] - y)]), text: '' } }, g.id);
    f.line = null; g.down = false; f.jobs.shift();
    if (!f.jobs.length) f.wait = 0.6;
  }
  /** Whoever is free comes over and adds something to what you drew. */
  answer(l: Line) {
    const p = l.p.map(([x, y]): Pt => [x + l.x, y + l.y]), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), size = Math.max(x1 - x0, y1 - y0), [ex, ey] = p[p.length - 1];
    const free = this.#all.filter((f) => f.g.on && !f.jobs.length && !f.line);
    if (!free.length || size < 30 || calm) return;
    const f = free.reduce((a, b) => (Math.hypot(b.g.x - ex, b.g.y - ey) < Math.hypot(a.g.x - ex, a.g.y - ey) ? b : a));
    f.way = null; f.wait = 0.12;
    if (size > 50 && Math.hypot(p[0][0] - ex, p[0][1] - ey) < size * 0.35) {
      // colour it in: one zigzag that stays inside the shape
      const zig: Pt[] = [], gap = clamp(size / 9, 11, 26);
      for (let y = y0 + gap * 0.8, flip = false; y < y1 - gap * 0.4; y += gap) {
        const cut = p.flatMap(([ax, ay], i) => { const [bx, by] = p[(i + 1) % p.length]; return ay > y !== by > y ? [ax + ((y - ay) / (by - ay)) * (bx - ax)] : []; });
        const a = Math.min(...cut) + gap * 0.7, b = Math.max(...cut) - gap * 0.7;
        if (cut.length < 2 || b <= a) continue;
        zig.push(flip ? [b, y] : [a, y], flip ? [a, y] : [b, y]);
        flip = !flip;
      }
      if (zig.length > 1) return void f.jobs.push({ w: 7, p: dense(zig, 8) });
    }
    const r = clamp(size * 0.09, 14, 30);
    for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + (i - 1) * 0.8; f.jobs.push({ w: 6, p: dense([[ex + Math.cos(a) * r, ey - 6 + Math.sin(a) * r], [ex + Math.cos(a) * r * 2, ey - 6 + Math.sin(a) * r * 2]]) }); }
  }
}
