/** Hold the pen still at the end of a rough box, circle, triangle, line or arrow, and it becomes a clean one. */
import { arc, dense, type Pt } from './letters.ts';

export interface Shape { kind: 'line' | 'arrow' | 'box' | 'circle' | 'triangle'; a: Pt; b: Pt }
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const length = (p: Pt[]) => p.reduce((n, q, i) => (i ? n + dist(p[i - 1], q) : 0), 0);
/** How far a point is from the straight piece between a and b. */
export function off(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}
const straight = (p: Pt[]) => Math.max(...p.map((q) => off(q, p[0], p[p.length - 1]))) / Math.max(1, dist(p[0], p[p.length - 1]));

export function guess(raw: Pt[]): Shape | null {
  if (raw.length < 3) return null;
  const p = dense(raw, 4), len = length(p), first = p[0], last = p[p.length - 1];
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), w = x1 - x0, h = y1 - y0, size = Math.max(w, h);
  if (size < 24) return null;
  if (straight(p) < 0.09 && dist(first, last) > len * 0.88) return { kind: 'line', a: first, b: last };

  if (dist(first, last) < size * 0.32 && Math.min(w, h) > size * 0.18) {
    // Closed: see which outline of the same size the points hug best.
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, mean = (f: (q: Pt) => number) => p.reduce((n, q) => n + f(q), 0) / p.length / size;
    const edges = (c: Pt[]) => (q: Pt) => Math.min(...c.map((a, i) => off(q, a, c[(i + 1) % c.length])));
    const tries: [Shape['kind'], number][] = [
      ['circle', mean((q) => Math.abs(Math.hypot((q[0] - cx) / (w / 2), (q[1] - cy) / (h / 2)) - 1) * (Math.min(w, h) / 2))],
      ['box', mean(edges([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]))],
      ['triangle', mean(edges([[cx, y0], [x1, y1], [x0, y1]]))],
    ];
    const [kind, miss] = tries.reduce((a, b) => (b[1] < a[1] ? b : a));
    return miss < 0.055 ? { kind, a: [x0, y0], b: [x1, y1] } : null;
  }
  // An arrow: a straight run to the point furthest away, then a short wiggle for the head.
  const most = Math.max(...p.map((q) => dist(first, q))), tip = p.findIndex((q) => dist(first, q) > most * 0.965), shaft = p.slice(0, tip + 1), rest = len - length(shaft);
  const reach = dist(first, p[tip]);
  if (reach > 40 && straight(shaft) < 0.16 && rest > reach * 0.08 && rest < reach * 1.4 && p.slice(tip).every((q) => dist(q, p[tip]) < reach * 0.55)) return { kind: 'arrow', a: first, b: p[tip] };
  return null;
}
export function outline({ kind, a, b }: Shape): Pt[] {
  if (kind === 'line') return dense([a, b]);
  if (kind === 'arrow') {
    const l = dist(a, b), t = Math.atan2(b[1] - a[1], b[0] - a[0]), r = Math.min(34, l * 0.35), wing = (s: number): Pt => [b[0] - Math.cos(t + s * 0.56) * r, b[1] - Math.sin(t + s * 0.56) * r];
    return dense([a, b, wing(1), b, wing(-1)]);
  }
  const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])], cx = (x0 + x1) / 2;
  if (kind === 'circle') return arc(cx, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, -90, 270, 60);
  // Start halfway along a side, so the join never sits on a corner.
  return dense(kind === 'box' ? [[cx, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0], [cx, y0]] : [[cx, y1], [x0, y1], [cx, y0], [x1, y1], [cx, y1]]);
}
/** n points spread evenly along a line, for morphing one line into another. */
export function spread(p: Pt[], n: number): Pt[] {
  const len = length(p), out: Pt[] = [p[0]];
  let i = 1, done = 0;
  for (let k = 1; k < n - 1; k++) {
    const want = (len * k) / (n - 1);
    while (i < p.length - 1 && done + dist(p[i - 1], p[i]) < want) done += dist(p[i - 1], p[i++]);
    const t = (want - done) / (dist(p[i - 1], p[i]) || 1);
    out.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t]);
  }
  return [...out, p[p.length - 1]];
}
