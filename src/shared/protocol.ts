/** What the browser and the server say to each other, and the checks both sides rely on. */

import type { Kind, View } from './game.ts';

/** One ink per person, so a board holds at most six people. */
export const INKS = [
  { name: 'Grape', color: '#7a2bd6', on: '#ffffff' },
  { name: 'Pink', color: '#ff3d8b', on: '#2b1035' },
  { name: 'Sun', color: '#ffc800', on: '#2b1035' },
  { name: 'Teal', color: '#00b295', on: '#2b1035' },
  { name: 'Tomato', color: '#f4391c', on: '#ffffff' },
  { name: 'Night', color: '#2b1035', on: '#ffffff' },
];
export const MAX = { name: 20, title: 40, text: 280, points: 3000, items: 4000, batch: 50, bytes: 400_000 };

export interface Person { id: string; name: string; ink: number; here: boolean }

/** A line or a note. Nothing is ever really removed: `gone` keeps the time it was erased, which undo and replay need. */
export interface Item {
  id: string;
  by: string;
  kind: 'line' | 'note';
  /** When it was started, in ms. */ at: number;
  /** How long drawing it took, in ms. */ ms: number;
  x: number;
  y: number;
  w: number;
  soft: boolean;
  /** A closed line filled with ink. */ fill: boolean;
  /** x, y, x, y… counted from the item's own x and y. */ p: number[];
  text: string;
  gone: number;
}

/** The only three things that can happen to a board. Doing one twice changes nothing, so sending again is always safe. */
export type Op =
  | { do: 'put'; item: Omit<Item, 'by' | 'at' | 'gone'>; /** ms since it was started */ ago: number }
  | { do: 'set'; id: string; x?: number; y?: number; text?: string }
  | { do: 'gone'; ids: string[]; gone: boolean };

/** Moves too quick to be worth saving: where the pen is and the line that is growing under it. */
export interface Live { x: number; y: number; in: boolean; line?: { id: string; w: number; soft: boolean; fresh: boolean; p: number[] } }

export type ToServer =
  | { t: 'join'; key: string; name: string; ink: number }
  | { t: 'ops'; n: number; ops: Op[] }
  | { t: 'live'; live: Live }
  | { t: 'me'; name: string; ink: number }
  | { t: 'title'; title: string }
  | { t: 'play'; do: 'start'; kind: Kind }
  | { t: 'play'; do: 'next' | 'stop' | 'done' }
  | { t: 'play'; do: 'vote'; id: string }
  | { t: 'play'; do: 'mark'; score: number }
  | { t: 'play'; do: 'guess'; text: string }
  | { t: 'gop'; round: number; op: Op };

export type ToBrowser =
  | { t: 'hi'; you: string; title: string; people: Person[] }
  | { t: 'items'; items: Item[]; last: boolean }
  | { t: 'done'; n: number; at: Record<string, number> }
  | { t: 'ops'; by: string; ops: Op[]; now: number }
  | { t: 'live'; by: string; live: Live }
  | { t: 'people'; people: Person[] }
  | { t: 'title'; title: string }
  /** The game as this person may see it, or null when there is none. */
  | { t: 'game'; view: View | null }
  /** Everything drawn this round that this person may see. */
  | { t: 'gitems'; round: number; items: Item[] }
  | { t: 'gop'; round: number; by: string; op: Op }
  | { t: 'said'; by: string; text: string; how: 'right' | 'close' | 'wrong' };

const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 10) / 10)) : null);
const FAR = 1e6;
export const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{6,24}$/.test(v);
export const words = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
export const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16);

function points(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length % 2 || v.length > MAX.points * 2) return null;
  const p = v.map((n) => num(n, -FAR, FAR));
  return p.includes(null) ? null : (p as number[]);
}
/** Turn whatever arrived into a safe op, or null. */
export function cleanOp(v: any): Op | null {
  if (v?.do === 'gone') return Array.isArray(v.ids) && v.ids.length <= 500 && v.ids.every(isId) && typeof v.gone === 'boolean' ? { do: 'gone', ids: v.ids, gone: v.gone } : null;
  if (v?.do === 'set') {
    if (!isId(v.id)) return null;
    const op: Op = { do: 'set', id: v.id }, x = num(v.x, -FAR, FAR), y = num(v.y, -FAR, FAR);
    if (x !== null) op.x = x;
    if (y !== null) op.y = y;
    if (typeof v.text === 'string') op.text = v.text.slice(0, MAX.text);
    return op;
  }
  if (v?.do !== 'put') return null;
  const i = v.item, x = num(i?.x, -FAR, FAR), y = num(i?.y, -FAR, FAR), w = num(i?.w, 1, 100), p = points(i?.p), ms = num(i?.ms, 0, 6e5);
  if (!isId(i?.id) || x === null || y === null || w === null || p === null || ms === null || (i.kind !== 'line' && i.kind !== 'note') || (i.kind === 'line' && p.length < 2)) return null;
  return { do: 'put', ago: num(v.ago, 0, 864e5) ?? 0, item: { id: i.id, kind: i.kind, ms, x, y, w, soft: i.soft === true, fill: i.fill === true, p: i.kind === 'line' ? p : [], text: typeof i.text === 'string' ? i.text.slice(0, MAX.text) : '' } };
}
export function cleanLive(v: any): Live | null {
  const x = num(v?.x, -FAR, FAR), y = num(v?.y, -FAR, FAR);
  if (x === null || y === null) return null;
  const live: Live = { x, y, in: v.in === true }, l = v.line;
  if (l) {
    const p = points(l.p), w = num(l.w, 1, 100);
    if (!isId(l.id) || !p || w === null) return null;
    live.line = { id: l.id, w, soft: l.soft === true, fresh: l.fresh === true, p };
  }
  return live;
}
