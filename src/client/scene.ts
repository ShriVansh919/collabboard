/** What the example friends draw: the ground plan for a winter fest. */
import { arc, curve, dense, type Pt, write } from './letters.ts';

export type Job = { w: number; soft?: boolean; p: Pt[]; note?: undefined } | { note: string; x: number; y: number };
const L = (w: number, ...p: Pt[]): Job => ({ w, p: dense(p) });
const say = (text: string, x: number, y: number, size: number, w = 6): Job[] => write(text, x, y, size).map((p) => ({ w, p }));
const note = (x: number, y: number, note: string): Job => ({ note, x, y });
/** Colouring in, with the fat end of a marker. */
const fill = (w: number, ...p: Pt[]): Job => ({ w, soft: true, p: dense(p) });
const scallop = (w: number, x: number, y: number, r: number, n: number, up = -1): Job => ({ w, p: dense(Array.from({ length: n }, (_, i) => arc(x + r + i * 2 * r, y, r, r * 1.1, 180, up < 0 ? 360 : 0, 8)).flat(), 6) });
const hang = (x0: number, x1: number, y: number, sag: number): Pt[] => Array.from({ length: 25 }, (_, i) => { const t = i / 24; return [x0 + (x1 - x0) * t, y + sag * 4 * t * (1 - t)]; });
const bulbs = (line: Pt[], w: number): Job[] => [3, 7, 12, 17, 21].map((i) => ({ w, p: dense(arc(line[i][0], line[i][1] + 19, 9, 11, -90, 270)) }));
const stall = (x: number, y: number): Job[] => [
  L(6, [x - 52, y - 40], [x - 38, y - 78], [x + 38, y - 78], [x + 52, y - 40]),
  scallop(6, x - 52, y - 40, 13, 4, 1),
  L(6, [x - 42, y - 22], [x - 42, y + 44], [x + 42, y + 44], [x + 42, y - 22]),
  L(6, [x - 42, y + 8], [x + 42, y + 8]),
];
const left = hang(-690, -236, -352, 74), right = hang(236, 690, -352, 74);

export const script: Record<string, Job[]> = {
  meera: [
    L(7, [-212, -104], [212, -104], [262, -44], [-262, -44], [-212, -104]),
    { w: 7, p: dense([[-190, -106], [-190, -230], ...arc(0, -230, 190, 118, 180, 360), [190, -106]]) },
    ...say('stage', -83, -148, 38, 8),
    note(-690, -214, 'Sound check at 4'),
    { w: 30, soft: true, p: curve([-566, 268], [-480, 312], [-372, 288], [-284, 214], [-190, 196], [-100, 222]) },
    L(9, [-122, 184], [-86, 228], [-140, 250]),
    fill(34, [-196, -76], [196, -76]),
    note(-226, 284, 'Leave a clear path from the gate'),
    fill(46, [-592, 192], [-592, 318]),
  ],
  kabir: [
    { w: 5, p: dense(left) },
    ...bulbs(left, 5),
    ...stall(410, 24),
    ...stall(540, 24),
    ...stall(670, 24),
    ...say('food', 474, 142, 32, 7),
    { w: 5, p: dense(right) },
    ...bulbs(right, 5),
    note(292, 212, 'Who brings the extra lights?'),
    fill(58, [-196, 28], [196, 28], [214, 80], [-214, 80], [-236, 134], [236, 134]),
  ],
  zoya: [
    { w: 62, soft: true, p: dense([[-150, -300], [-92, -70]]) },
    { w: 62, soft: true, p: dense([[150, -300], [92, -70]]) },
    scallop(6, -196, 36, 28, 7),
    scallop(6, -224, 88, 28, 8),
    scallop(6, -252, 140, 28, 9),
    { w: 8, p: dense([[-652, 330], [-652, 214], ...arc(-592, 214, 60, 64, 180, 360), [-532, 330]]) },
    L(6, [-652, 226], [-532, 226]),
    ...say('gate', -640, 392, 28, 7),
    fill(34, [374, -36], [446, -36]),
    fill(34, [504, -36], [576, -36]),
    fill(34, [634, -36], [706, -36]),
    note(512, 222, 'Chai counter goes first'),
  ],
};
