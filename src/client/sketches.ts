/** Drawings that play by themselves: previews on the Play page, and what the scripted friends draw in a solo round of Blind sheets. */
import type { Item } from '../shared/protocol.ts';
import { DARES } from './dares.ts';
import { arc, curve, dense, type Pt } from './letters.ts';
import { target, today } from './pictures.ts';

const box = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[(x0 + x1) / 2, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0], [(x0 + x1) / 2, y0]];
const O = (x: number, y: number, rx: number, ry = rx): Pt[] => arc(x, y, rx, ry, -90, 270);
const zig = (x0: number, x1: number, y: number, h: number, n: number): Pt[] => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y + (i % 2 ? h : 0)]);
/** By subject number: the second and the third part. The first one is always yours. */
export const HALVES: Record<number, [Pt[][], Pt[][]]> = {
  1: [[box(-150, -96, 150, 112), O(0, 6, 46), O(0, 6, 20), [[-120, -66], [-60, -66]], [[-120, -42], [-76, -42]], O(104, -62, 12), O(104, -26, 12), zig(-120, 120, 82, 14, 12)],
    [[[-90, 116], [-90, 210]], [[-54, 116], [-54, 210]], [[54, 116], [54, 210]], [[90, 116], [90, 210]], box(-140, 210, -28, 270), box(28, 210, 140, 270), [[-88, 160], [-56, 160]], [[56, 160], [88, 160]]]],
  2: [[curve([-120, -74], [-160, 20], [-112, 112], [0, 124], [112, 112], [160, 20], [120, -74]), O(0, 40, 14), O(-70, -10, 18), O(66, 4, 24), O(-60, 74, 12), O(84, 74, 10), curve([-140, 60], [-60, 90], [40, 84], [146, 56])],
    [curve([-80, 118], [-110, 190], [-90, 236]), curve([80, 118], [110, 190], [90, 236]), curve([-60, 236], [-170, 226], [-180, 276], [-60, 278], [-60, 236]), curve([60, 236], [170, 226], [180, 276], [60, 278], [60, 236]), [[-150, 276], [-150, 258]], [[-120, 278], [-120, 258]], [[150, 276], [150, 258]], [[120, 278], [120, 258]]]],
  3: [[[[-320, 116], [-320, 30], [-200, 10], [-130, -64], [130, -64], [196, 10], [320, 30], [320, 116], [-320, 116]], [[-176, 10], [-116, -44], [-10, -44], [-10, 10], [-176, 10]], [[16, 10], [16, -44], [112, -44], [166, 10], [16, 10]], [[-60, 40], [-28, 40]], O(298, 58, 13), [[-320, 74], [-290, 74]]],
    [O(-190, 176, 70), O(-190, 176, 26), O(190, 176, 70), O(190, 176, 26), [[-190, 150], [-190, 202]], [[-216, 176], [-164, 176]], [[190, 150], [190, 202]], [[164, 176], [216, 176]], [[-110, 256], [110, 256]]]],
  4: [[box(-190, -100, 190, 102), box(-34, 6, 34, 102), O(20, 56, 4), box(-150, -62, -74, 10), box(74, -62, 150, 10), [[-112, -62], [-112, 10]], [[-150, -26], [-74, -26]], [[112, -62], [112, 10]], [[74, -26], [150, -26]]],
    [[[-150, 106], [-60, 106], [-40, 170], [-170, 170], [-150, 106]], [[60, 106], [150, 106], [170, 170], [40, 170], [60, 106]], [[-160, 176], [-140, 250], [-122, 200], [-105, 282], [-86, 200], [-66, 250], [-48, 176]], [[48, 176], [66, 250], [86, 200], [105, 282], [122, 200], [140, 250], [160, 176]]]],
};
const HEAD: Pt[][] = [box(-110, -262, 110, -112), O(-46, -196, 22), O(46, -196, 22), O(-46, -196, 6), O(46, -196, 6), zig(-54, 54, -142, 12, 8), [[0, -262], [0, -280]], [[-110, -200], [-128, -200]], [[110, -200], [128, -200]]];

export type Preview = 'today' | 'blind' | 'guess' | 'match' | 'line';
/** A little film of the game, drawn by the three preview sheets p0, p1 and p2. */
export function preview(kind: Preview): Item[] {
  const out: Item[] = [], now = Date.now() - 1e6, pen = [0, 0, 0];
  const add = (who: number, p: Pt[], fill = false, together = true) => {
    const q = dense(p, 7), ms = Math.max(140, q.length * 13), at = together ? pen[who] : Math.max(...pen);
    out.push({ id: `${kind}-${out.length}-pv`, by: `p${who}`, kind: 'line', at: now + at, ms, x: 0, y: 0, w: fill ? 4 : 9, soft: false, fill, p: q.flat(), text: '', gone: 0 });
    pen[who] = at + ms + 90;
  };
  if (kind === 'blind') [HEAD, ...HALVES[1]].forEach((part, i) => part.forEach((p) => add(i, p)));
  else if (kind === 'guess') DARES[5].recall!.forEach((p) => add(0, p));
  else if (kind === 'line') add(2, DARES[3].guide![0]);
  else for (const s of target(kind === 'today' ? today() : 19, [0, 1, 2]).shapes) add(s.ink, s.p, true, false);
  return out;
}
