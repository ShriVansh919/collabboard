/** When everything happens in a replay. */
import type { Item } from '../shared/protocol.ts';

const PAUSE = 350, LONGEST = 30_000;
export interface Beat { item: Item; from: number; to: number; gone: number }

/** Work out when everything happens on a clock without dead time. */
export function timeline(items: Item[]): { beats: Beat[]; length: number } {
  const marks = items.flatMap((i): [number, number][] => [[i.at, i.at + i.ms], ...(i.gone ? [[i.gone, i.gone] as [number, number]] : [])]).sort((a, b) => a[0] - b[0]);
  // Glue overlapping moments into busy stretches, then put the stretches a short pause apart.
  const busy: { from: number; to: number; at: number }[] = [];
  for (const [from, to] of marks) {
    const last = busy[busy.length - 1];
    if (last && from <= last.to + PAUSE) last.to = Math.max(last.to, to);
    else busy.push({ from, to, at: last ? last.at + last.to - last.from + PAUSE : 0 });
  }
  const end = busy[busy.length - 1], raw = end ? end.at + end.to - end.from : 0, speed = Math.max(1.6, raw / LONGEST);
  const when = (t: number) => { let b = busy[0]; for (const x of busy) if (x.from <= t) b = x; else break; return (b.at + t - b.from) / speed; };
  return { beats: items.map((item) => ({ item, from: when(item.at), to: when(item.at + item.ms), gone: item.gone ? when(item.gone) : Infinity })), length: raw / speed };
}
