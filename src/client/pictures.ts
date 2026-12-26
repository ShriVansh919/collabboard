/** The pictures you copy in Match it, and how alike two pictures are. Everything is made of filled shapes in up to three inks. */
import { arc, curve, dense, type Pt } from './letters.ts';
import { paint } from './films.ts';

export const FRAME = { w: 560, h: 420 };
export interface Shape { ink: number; p: Pt[] }
type Raw = [slot: number, p: Pt[]];
const E = (x: number, y: number, rx: number, ry = rx, a = 0, b = 360) => arc(x, y, rx, ry, a, b, 48);
const P = (...p: Pt[]) => p;
/** A closed soft outline through these points. */
const S = (...p: Pt[]) => curve(...p, p[0]);
const heart = (x: number, y: number, r: number): Pt[] => Array.from({ length: 49 }, (_, i) => { const t = (i / 48) * 6.2832; return [x + r * Math.sin(t) ** 3, y - (r / 16) * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]; });

const RAW: Record<string, Raw[]> = {
  'three circles': [[0, E(-62, -38, 118)], [1, E(62, -38, 118)], [2, E(0, 66, 118)]],
  'a sunset': [[0, E(0, -20, 128)], [1, P([-262, 40], [262, 40], [262, 182], [-262, 182])], [2, P([-190, 40], [190, 40], [110, 120], [-110, 120])]],
  'a fish': [[0, S([-190, 0], [-80, -104], [80, -84], [150, 0], [80, 84], [-80, 104])], [1, P([100, 0], [250, -112], [250, 112])], [2, E(-104, -24, 30)]],
  'an ice cream': [[1, P([-88, 0], [88, 0], [0, 200])], [0, E(0, -56, 104)], [2, E(0, -128, 52)]],
  'a mushroom': [[0, [...E(0, 20, 190, 190, 180, 360), [190, 20], [-190, 20]]], [1, P([-62, -10], [62, -10], [80, 188], [-80, 188])], [2, E(-76, -72, 36)], [2, E(72, -56, 44)]],
  'a sail boat': [[0, P([-20, -190], [-20, 70], [-190, 70])], [1, P([10, -150], [10, 70], [170, 70])], [2, P([-220, 40], [220, 40], [140, 160], [-140, 160])]],
  'two hearts': [[0, heart(-62, 0, 136)], [1, heart(74, 26, 124)]],
  'a tulip': [[0, S([0, -196], [66, -120], [84, -20], [0, 40], [-84, -20], [-66, -120])], [1, S([-120, -150], [-40, -80], [20, 20], [-70, 34], [-128, -40])], [1, S([120, -150], [40, -80], [-20, 20], [70, 34], [128, -40])], [2, P([-13, 10], [13, 10], [13, 200], [-13, 200])]],
  'a house': [[1, P([-130, -30], [130, -30], [130, 180], [-130, 180])], [0, P([0, -200], [186, 0], [-186, 0])], [2, P([-42, 56], [42, 56], [42, 180], [-42, 180])]],
  'a planet': [[0, E(0, 0, 126)], [1, E(0, 6, 250, 54)], [2, E(-40, -40, 44)]],
  'a melon slice': [[2, E(0, -80, 230, 230, 0, 180)], [0, E(0, -80, 184, 184, 0, 180)], [1, E(0, -80, 120, 120, 0, 180)]],
  'a mountain': [[2, P([-262, 180], [-90, -110], [82, 180])], [0, P([-60, 180], [100, -170], [262, 180])], [1, E(-190, -130, 58)]],
  'a balloon': [[0, E(0, -56, 138, 146)], [1, E(0, -56, 60, 146)], [2, P([-46, 124], [46, 124], [36, 198], [-36, 198])]],
  'a cat': [[0, E(0, 36, 158, 136)], [1, P([-152, -186], [-20, -78], [-150, 16])], [1, P([152, -186], [20, -78], [150, 16])], [2, E(0, 72, 62, 42)]],
  'a tent': [[0, P([0, -170], [230, 160], [-230, 160])], [1, P([0, -170], [90, 160], [-90, 160])], [2, E(176, -130, 48)]],
  'a flower': [[0, E(0, -96, 74)], [0, E(0, 96, 74)], [1, E(-96, 0, 74)], [1, E(96, 0, 74)], [2, E(0, 0, 66)]],
};
const NAMES = Object.keys(RAW), TURNS = [[0, 1, 2], [1, 2, 0], [2, 0, 1], [1, 0, 2], [0, 2, 1], [2, 1, 0]];
/** The picture for a number: which one, in which inks, and maybe mirrored. */
export function target(seed: number, inks: number[]): { name: string; shapes: Shape[] } {
  const name = NAMES[seed % NAMES.length], turn = TURNS[Math.floor(seed / 3) % 6], flip = Math.floor(seed / NAMES.length) % 2 ? -1 : 1;
  return { name, shapes: RAW[name].map(([slot, p]) => ({ ink: inks[turn[slot] % inks.length], p: dense(p, 4).map(([x, y]): Pt => [x * flip, y]) })) };
}
/** One picture a day, the same for everyone. */
export const today = (now = new Date()) => Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5) * 5 + 2;

/** How alike two masks are, 0 to 1. Being one pixel off is forgiven. */
export function alike(a: Uint8Array, b: Uint8Array, w: number) {
  const near = (m: Uint8Array, i: number) => m[i] || m[i - 1] || m[i + 1] || m[i - w] || m[i + w];
  let na = 0, nb = 0, ha = 0, hb = 0;
  for (let i = 0; i < a.length; i++) { if (a[i]) { na++; if (near(b, i)) ha++; } if (b[i]) { nb++; if (near(a, i)) hb++; } }
  if (!na || !nb) return na === nb ? 1 : 0;
  const found = ha / na, clean = hb / nb;
  return found + clean ? (2 * found * clean) / (found + clean) : 0;
}
export const points = (likeness: number[]) => { const m = likeness.reduce((a, b) => a + b, 0) / Math.max(1, likeness.length); return Math.round(Math.min(1, Math.max(0, (m - 0.25) / 0.71)) * 100); };
export const stars = (score: number) => (score >= 90 ? 3 : score >= 75 ? 2 : score >= 50 ? 1 : 0);

const W = 140, H = 105, pad = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
type Stroke = Parameters<typeof paint>[1];
const filled = (p: Pt[]): Stroke => ({ x: 0, y: 0, w: 4, soft: false, fill: true, k: 1, p });
function mask(lines: Stroke[]) {
  const c = pad!, k = W / FRAME.w;
  c.canvas.width = W; c.canvas.height = H;
  c.setTransform(k, 0, 0, k, W / 2, H / 2);
  for (const l of lines) paint(c, l, '#000');
  const px = c.getImageData(0, 0, W, H).data, out = new Uint8Array(W * H);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4 + 3] > 90 ? 1 : 0;
  return out;
}
/** Compare what was drawn with the target, ink by ink. */
export function compare(shapes: Shape[], drawn: Map<number, Stroke[]>) {
  return points([...new Set(shapes.map((s) => s.ink))].map((ink) => alike(mask(shapes.filter((s) => s.ink === ink).map((s) => filled(s.p))), mask(drawn.get(ink) ?? []), W)));
}
/** Paint the target into a small canvas, inks mixing as they do on the films. */
export function sample(canvas: HTMLCanvasElement, shapes: Shape[], color: (ink: number) => string) {
  const c = canvas.getContext('2d')!, k = canvas.width / FRAME.w;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height);
  c.setTransform(k, 0, 0, k, canvas.width / 2, canvas.height / 2);
  for (const s of shapes) paint(c, filled(s.p), color(s.ink));
}
