/** Plays a board back from its first line. Long pauses are cut short, so a week of drawing fits in half a minute. */
import type { Item } from '../shared/protocol.ts';
import type { Line } from './films.ts';
import { clamp, type Table } from './table.ts';
import { type Beat, timeline } from './timeline.ts';

export class Replay {
  at = 0;
  playing = true;
  length: number;
  #beats: Beat[];
  #lines = new Map<string, { line: Line; beat: Beat; all: Line['p'] }>();
  #notes = new Map<string, Beat>();
  #drawnAt = Infinity;

  constructor(private table: Table, items: Item[], private moved: () => void) {
    const t = timeline(items);
    this.#beats = t.beats; this.length = t.length;
    for (const beat of this.#beats) {
      if (beat.item.kind === 'note') {
        if (!beat.item.text) continue;
        this.#notes.set(beat.item.id, beat);
        // An erased note has left the page, so bring it back for the show.
        if (beat.item.gone && !table.notes.has(beat.item.id)) { table.show({ ...beat.item, gone: 0 }); table.notes.get(beat.item.id)!.gone = true; }
        continue;
      }
      const line = table.line(beat.item);
      this.#lines.set(beat.item.id, { line, beat, all: line.p });
    }
    table.stand = { lines: [], note: (id) => { const b = this.#notes.get(id); return !!b && this.at >= b.from && this.at < b.gone; } };
    table.ticks.add(this.#tick);
    this.#show();
  }
  seek(t: number) { this.at = clamp(t, 0, this.length); this.#show(); this.moved(); }
  toggle() { if (!this.playing && this.at >= this.length) this.at = 0; this.playing = !this.playing; this.#show(); this.moved(); }
  end() { this.table.ticks.delete(this.#tick); this.table.stand = null; this.#repaint(); }

  #tick = (dt: number) => {
    if (!this.playing) return;
    this.at = Math.min(this.length, this.at + dt * 1000);
    if (this.at >= this.length) this.playing = false;
    this.#show(); this.moved();
  };
  #repaint() { for (const g of this.table.guests.values()) g.ver++; }
  #show() {
    const on: Line[] = [];
    let again = this.at < this.#drawnAt;
    for (const { line, beat, all } of this.#lines.values()) {
      if (this.at < beat.from) continue;
      if (this.at >= beat.gone) { if (this.#drawnAt < beat.gone) again = true; continue; }
      const k = beat.to > beat.from ? clamp((this.at - beat.from) / (beat.to - beat.from)) : 1, n = Math.max(1, Math.ceil(all.length * k));
      line.live = k < 1;
      if (line.p.length !== n) line.p = k < 1 ? all.slice(0, n) : all;
      on.push(line);
    }
    this.table.stand!.lines = on;
    if (again) this.#repaint();
    this.#drawnAt = this.at;
  }
}
