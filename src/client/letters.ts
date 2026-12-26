/** A one-line alphabet, so pens can write words the same way they draw. y goes down, baseline is 0, small letters are 1 tall. */
export type Pt = [number, number];
const T = Math.PI / 180;
export const arc = (cx: number, cy: number, rx: number, ry: number, a: number, b: number, n = Math.ceil(Math.abs(b - a) / 11)): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = (a + ((b - a) * i) / n) * T;
    return [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry];
  });
const o = () => arc(0.5, -0.5, 0.5, 0.5, -60, -420);
const stem = (x: number, a: number, b = 0): Pt[] => [[x, a], [x, b]];
const arch = (x: number): Pt[] => [[x, -0.45], ...arc(x + 0.42, -0.55, 0.42, 0.45, 180, 360), [x + 0.84, 0]];
const LETTERS: Record<string, [number, ...Pt[][]]> = {
  a: [1, o(), stem(1, -1)],
  b: [1, o(), stem(0, -1.75)],
  c: [0.88, arc(0.5, -0.5, 0.5, 0.5, -48, -312)],
  d: [1, o(), stem(1, -1.75)],
  e: [1, [[0.02, -0.5], ...arc(0.5, -0.5, 0.5, 0.5, 0, -318)]],
  f: [0.62, [...arc(0.6, -1.35, 0.36, 0.4, -60, -180), [0.24, 0]], [[-0.04, -1], [0.58, -1]]],
  g: [1, o(), [[1, -1], ...arc(0.5, 0.2, 0.5, 0.48, 0, 150)]],
  h: [0.84, stem(0, -1.75), arch(0)],
  i: [0, stem(0, -1), stem(0, -1.45, -1.4)],
  k: [0.8, stem(0, -1.75), [[0.74, -1], [0.02, -0.42]], [[0.24, -0.58], [0.8, 0]]],
  l: [0, stem(0, -1.75)],
  m: [1.68, stem(0, -1), arch(0), arch(0.84)],
  n: [0.84, stem(0, -1), arch(0)],
  o: [1, o()],
  p: [1, stem(0, -1, 0.7), o()],
  r: [0.6, [[0, -0.45], ...arc(0.45, -0.52, 0.45, 0.48, 180, 295)], stem(0, -1)],
  s: [0.78, [...arc(0.4, -0.75, 0.35, 0.25, -30, -262), ...arc(0.38, -0.26, 0.39, 0.26, -82, 150)]],
  t: [0.66, [[0.26, -1.5], ...arc(0.6, -0.32, 0.34, 0.32, 180, 80)], [[-0.04, -1], [0.62, -1]]],
  u: [0.9, [[0, -1], ...arc(0.45, -0.45, 0.45, 0.45, 180, 0)], stem(0.9, -1)],
  y: [0.9, [[0, -1], [0.45, -0.05]], [[0.9, -1], [0.2, 0.62]]],
};
export function write(text: string, x: number, y: number, size: number, gap = 0.42): Pt[][] {
  const out: Pt[][] = [];
  let at = 0;
  for (const ch of text) {
    const [w, ...lines] = LETTERS[ch];
    for (const l of lines) out.push(dense(l.map(([a, b]): Pt => [x + (at + a) * size, y + b * size]), size * 0.09));
    at += w + gap;
  }
  return out;
}
/** Even steps along a line, so a pen moves at an even speed. */
export function dense(p: Pt[], step = 7): Pt[] {
  const out = [p[0]];
  for (let i = 1; i < p.length; i++) {
    const [ax, ay] = p[i - 1], [bx, by] = p[i], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}
/** A soft curve through a few points. */
export function curve(...p: Pt[]): Pt[] {
  const q = [p[0], ...p, p[p.length - 1]], out: Pt[] = [];
  for (let i = 1; i < q.length - 2; i++) for (let k = 0; k < 14; k++) {
    const t = k / 14, f = (n: 0 | 1) => 0.5 * (2 * q[i][n] + (q[i + 1][n] - q[i - 1][n]) * t + (2 * q[i - 1][n] - 5 * q[i][n] + 4 * q[i + 1][n] - q[i + 2][n]) * t * t + (3 * q[i][n] - q[i - 1][n] - 3 * q[i + 1][n] + q[i + 2][n]) * t ** 3);
    out.push([f(0), f(1)]);
  }
  return dense([...out, p[p.length - 1]]);
}
