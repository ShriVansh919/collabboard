/** One line: small things to draw in one go, with a score. */
import { arc, dense, type Pt } from './letters.ts';

export interface Dare { id: string; name: string; ask: string; /** Drawn faintly under your pen. */ guide?: Pt[][]; /** Shown first, then hidden. */ recall?: Pt[][]; seconds?: number; score(lines: Pt[][]): number }
const mid = (p: Pt[]): Pt => [p.reduce((n, q) => n + q[0], 0) / p.length, p.reduce((n, q) => n + q[1], 0) / p.length];
const gap = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const cut = (n: number) => Math.round(Math.min(100, Math.max(0, n)));
const span = (p: Pt[]) => Math.max(Math.max(...p.map((q) => q[0])) - Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1])) - Math.min(...p.map((q) => q[1])));

export function circle(p: Pt[]) {
  p = dense(p, 5);
  const c = mid(p), r = p.map((q) => gap(q, c)), m = r.reduce((a, b) => a + b, 0) / r.length;
  if (m < 30) return 0;
  const off = Math.sqrt(r.reduce((n, v) => n + (v - m) ** 2, 0) / r.length) / m, round = p.reduce((n, q, i) => { if (!i) return 0; let d = Math.atan2(q[1] - c[1], q[0] - c[0]) - Math.atan2(p[i - 1][1] - c[1], p[i - 1][0] - c[0]); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return n + d; }, 0);
  return cut(101 - off * 420 - Math.abs(Math.abs(round) / (2 * Math.PI) - 1) * 160 - (gap(p[0], p[p.length - 1]) / m) * 14);
}
export function line(p: Pt[]) {
  p = dense(p, 5);
  const a = p[0], b = p[p.length - 1], l = gap(a, b);
  if (l < 220) return 0;
  const off = Math.sqrt(p.reduce((n, q) => n + (((b[0] - a[0]) * (a[1] - q[1]) - (a[0] - q[0]) * (b[1] - a[1])) / l) ** 2, 0) / p.length) / l;
  return cut(101 - off * 1700);
}
/** How close a drawing is to an outline. With `free`, place and size do not matter. */
export function trace(lines: Pt[][], shape: Pt[][], free = false) {
  let a = lines.flatMap((p) => dense(p, 6)), b = shape.flatMap((p) => dense(p, 6));
  const size = span(b);
  if (a.length < 4 || span(a) < size * 0.3) return 0;
  if (free) { const box = (p: Pt[]) => { const x = p.map((q) => q[0]), y = p.map((q) => q[1]), s = span(p); return p.map(([u, v]): Pt => [((u - (Math.min(...x) + Math.max(...x)) / 2) / s) * size, ((v - (Math.min(...y) + Math.max(...y)) / 2) / s) * size]); }; a = box(a); b = box(b); }
  const miss = (p: Pt[], q: Pt[]) => p.reduce((n, u) => n + Math.min(size * 0.3, q.reduce((m, v) => Math.min(m, gap(u, v)), Infinity)), 0) / p.length / size;
  return cut(103 - (miss(a, b) + miss(b, a)) * 560);
}
const star: Pt[] = [0, 2, 4, 1, 3, 0].map((i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5; return [Math.cos(a) * 200, 14 + Math.sin(a) * 200]; });
const house: Pt[] = [[-130, 190], [-130, -30], [0, -180], [130, -30], [-130, -30], [130, 190], [-130, 190], [130, -30], [130, 190]];
const cat: Pt[][] = [
  [...arc(0, 30, 160, 140, -50, 230)], [[-103, -77], [-132, -196], [-40, -106]], [[103, -77], [132, -196], [40, -106]],
  arc(-58, 6, 13, 18, 0, 360), arc(58, 6, 13, 18, 0, 360), [[-15, 56], [15, 56], [0, 74], [-15, 56]], [[0, 74], [-26, 96], [-50, 84]], [[0, 74], [26, 96], [50, 84]],
  [[80, 60], [190, 44]], [[80, 78], [190, 86]], [[-80, 60], [-190, 44]], [[-80, 78], [-190, 86]],
];
export const DARES: Dare[] = [
  { id: 'circle', name: 'Circle', ask: 'Draw a perfect circle', score: (l) => circle(l[0]) },
  { id: 'line', name: 'Line', ask: 'Draw one long, straight line', score: (l) => line(l[0]) },
  { id: 'square', name: 'Square', ask: 'Draw a perfect square', score: (l) => trace(l, [[[-150, -150], [150, -150], [150, 150], [-150, 150], [-150, -150]]], true) },
  { id: 'star', name: 'Star', ask: 'Trace the star without lifting your pen', guide: [star], score: (l) => trace(l, [star]) },
  { id: 'house', name: 'House', ask: 'Trace the house without lifting your pen', guide: [house], score: (l) => trace(l, [house]) },
  { id: 'cat', name: 'Cat', ask: 'Look closely, then draw it from memory', recall: cat, seconds: 12, score: (l) => trace(l, cat, true) },
];
