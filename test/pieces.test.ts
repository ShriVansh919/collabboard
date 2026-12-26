import { describe, expect, it } from 'vitest';
import { Doc, Steps } from '../src/client/doc.ts';
import { arc, dense, type Pt } from '../src/client/letters.ts';
import { circle, DARES, line, trace } from '../src/client/dares.ts';
import { timeline } from '../src/client/timeline.ts';
import { guess, outline, spread } from '../src/client/shapes.ts';
import { cleanOp, type Item, type Op } from '../src/shared/protocol.ts';

/** A shaky hand, but the same shake every time. */
const shaky = (p: Pt[], by = 5): Pt[] => dense(p, 9).map(([x, y], i) => [x + Math.sin(i * 1.7) * by, y + Math.cos(i * 2.3) * by]);
const put = (id: string, x = 0): Op => ({ do: 'put', ago: 0, item: { id, kind: 'line', ms: 10, x, y: 0, w: 7, soft: false, fill: false, p: [0, 0, 5, 5], text: '' } });

describe('clean shapes', () => {
  it.each([
    ['circle', arc(100, 100, 80, 74, -80, 270)],
    ['box', [[0, 0], [180, 4], [176, 120], [3, 118], [2, 8]] as Pt[]],
    ['triangle', [[90, 0], [180, 150], [0, 148], [86, 6]] as Pt[]],
    ['line', [[0, 0], [220, 90]] as Pt[]],
    ['arrow', [[0, 0], [200, 10], [170, -14], [200, 10], [172, 34]] as Pt[]],
    ['arrow', [[0, 0], [140, 40], [260, 20], [230, -2], [260, 20], [236, 50]] as Pt[]],
  ])('knows a rough %s', (kind, p) => expect(guess(shaky(p, 3))?.kind).toBe(kind));
  it('leaves a scribble alone', () => {
    expect(guess(dense([[0, 0], [60, 90], [120, 0], [180, 90], [240, 0], [200, 160]]))).toBeNull();
    expect(guess([[0, 0], [3, 3], [5, 1]])).toBeNull();
  });
  it('keeps the size you drew', () => {
    const o = outline(guess(shaky(arc(100, 100, 80, 74, -80, 270), 2))!), xs = o.map((p) => p[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(155);
  });
  it('spreads points evenly', () => expect(spread([[0, 0], [10, 0], [100, 0]], 5).map((q) => q[0])).toEqual([0, 25, 50, 75, 100]));
});

describe('the board', () => {
  it('gives the same board when the same op arrives twice', () => {
    const d = new Doc();
    expect(d.apply(put('line-1'), 'a')).not.toBeNull();
    expect(d.apply(put('line-1', 50), 'b')).toBeNull();
    expect(d.items.get('line-1')).toMatchObject({ by: 'a', x: 0 });
  });
  it('undoes and redoes only your own steps', () => {
    const d = new Doc(), s = new Steps((op) => d.apply(op, 'me'), () => {});
    s.add(d.apply(put('mine-1'), 'me'));
    d.apply(put('theirs'), 'you');
    s.add(d.apply({ do: 'set', id: 'mine-1', x: 40 }, 'me'));
    s.undo(); expect(d.items.get('mine-1')!.x).toBe(0);
    s.undo(); expect(d.shown().map((i) => i.id)).toEqual(['theirs']);
    s.redo(); s.redo(); expect(d.items.get('mine-1')).toMatchObject({ x: 40, gone: 0 });
  });
  it('skips an undo that somebody else already did', () => {
    const d = new Doc(), s = new Steps((op) => d.apply(op, 'me'), () => {});
    s.add(d.apply(put('first1'), 'me')); s.add(d.apply(put('second'), 'me'));
    d.apply({ do: 'gone', ids: ['second'], gone: true }, 'you');
    s.undo();
    expect(d.shown()).toEqual([]);
  });
  it('keeps unsent work when the server copy arrives', () => {
    const d = new Doc();
    d.apply(put('offline'), 'me');
    d.load([], [put('offline')], 'me');
    expect(d.shown().map((i) => i.id)).toEqual(['offline']);
  });
});

describe('checks on what arrives', () => {
  it('refuses broken ops', () => {
    for (const bad of [null, {}, { do: 'put' }, { do: 'put', item: { id: 'x' } }, { do: 'gone', ids: ['<script>'], gone: true }, { do: 'set', id: 5 }]) expect(cleanOp(bad)).toBeNull();
    expect(cleanOp({ ...put('good-1'), item: { ...(put('good-1') as any).item, p: [1, 'x'] } })).toBeNull();
  });
  it('drops extra fields and trims long text', () => {
    const op: any = cleanOp({ do: 'put', item: { id: 'note-1', kind: 'note', x: 0, y: 0, w: 7, ms: 0, p: [], text: 'a'.repeat(999), by: 'someone else' } });
    expect(op.item.text).toHaveLength(280);
    expect(op.item.by).toBeUndefined();
  });
});

describe('replay', () => {
  const item = (id: string, at: number, ms: number, gone = 0) => ({ id, at, ms, gone }) as Item;
  it('cuts long pauses but keeps the order', () => {
    const { beats, length } = timeline([item('a', 0, 1000), item('b', 9e8, 1000), item('c', 9e8 + 500, 1000, 18e8)]);
    expect(length).toBeLessThan(3000);
    expect(beats[1].from).toBeGreaterThan(beats[0].to);
    expect(beats[2].from).toBeLessThan(beats[1].to); // drawn at the same time, so replayed at the same time
    expect(beats[2].gone).toBeGreaterThan(beats[2].to);
  });
  it('never takes longer than half a minute', () => expect(timeline(Array.from({ length: 900 }, (_, i) => item(`${i}`, i * 5000, 2000))).length).toBeLessThanOrEqual(30_001));
  it('copes with an empty board', () => expect(timeline([]).length).toBe(0));
});

describe('one line', () => {
  it('knows a good circle from a bad one', () => {
    const good = circle(arc(0, 0, 150, 150, 0, 360)), egg = circle(arc(0, 0, 150, 110, 0, 360)), half = circle(arc(0, 0, 150, 150, 0, 200));
    expect(good).toBeGreaterThan(97); expect(egg).toBeLessThan(65); expect(half).toBeLessThan(egg);
  });
  it('scores a line by how straight it is', () => { expect(line([[0, 0], [400, 30]])).toBe(100); expect(line([[0, 0], [200, 40], [400, 0]])).toBeLessThan(30); });
  it('gives full marks for a perfect trace, wherever and however big', () => {
    for (const d of DARES) for (const g of [d.guide, d.recall]) if (g) expect(d.score(g)).toBe(100);
    const cat = DARES[5].recall!; expect(trace(cat.map((p) => p.map(([x, y]) => [x * 0.6 + 90, y * 0.6 - 40])), cat, true)).toBeGreaterThan(95);
  });
});
