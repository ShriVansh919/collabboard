/** The board itself: a pile of items and the three things that can happen to them. No drawing and no network in here. */
import type { Item, Op } from '../shared/protocol.ts';

export class Doc {
  items = new Map<string, Item>();
  /** Told about every item that changed. */
  changed: (item: Item) => void = () => {};

  /** Do one op. Gives back the op that undoes it, or null when nothing changed. */
  apply(op: Op, by: string, now = Date.now()): Op | null {
    if (op.do === 'put') {
      if (this.items.has(op.item.id)) return null;
      const item: Item = { ...op.item, by, at: now - op.ago, gone: 0 };
      this.items.set(item.id, item);
      this.changed(item);
      return { do: 'gone', ids: [item.id], gone: true };
    }
    if (op.do === 'set') {
      const item = this.items.get(op.id);
      if (!item) return null;
      const back: Op = { do: 'set', id: op.id };
      if (op.x !== undefined) { back.x = item.x; item.x = op.x; }
      if (op.y !== undefined) { back.y = item.y; item.y = op.y; }
      if (op.text !== undefined) { back.text = item.text; item.text = op.text; }
      this.changed(item);
      return back;
    }
    const hit = op.ids.map((id) => this.items.get(id)).filter((i): i is Item => !!i && !i.gone === op.gone);
    for (const item of hit) { item.gone = op.gone ? now : 0; this.changed(item); }
    return hit.length ? { do: 'gone', ids: hit.map((i) => i.id), gone: !op.gone } : null;
  }
  /** Take over the server's copy, then do again whatever it has not heard about yet. */
  load(items: Item[], unsent: Op[], me: string) {
    const old = this.items;
    this.items = new Map(items.map((i) => [i.id, i]));
    for (const op of unsent) { const f = this.changed; this.changed = () => {}; this.apply(op, me); this.changed = f; }
    for (const id of old.keys()) if (!this.items.has(id)) this.changed({ ...old.get(id)!, gone: 1 });
    for (const item of this.items.values()) this.changed(item);
  }
  /** In the order they were made. */
  all() { return [...this.items.values()].sort((a, b) => a.at - b.at); }
  shown() { return this.all().filter((i) => !i.gone); }
}

/** Your own steps, so undo never touches what somebody else did. */
export class Steps {
  #back: Op[] = [];
  #again: Op[] = [];
  constructor(private run: (op: Op) => Op | null, private changed: () => void) {}
  /** Remember how to undo something that was just done. */
  add(back: Op | null) { if (back) { this.#back.push(back); this.#again = []; this.changed(); } }
  undo() { this.#step(this.#back, this.#again); }
  redo() { this.#step(this.#again, this.#back); }
  #step(from: Op[], to: Op[]) {
    // Skip steps that no longer do anything, say because somebody else erased that line.
    while (from.length) { const back = this.run(from.pop()!); if (back) { to.push(back); break; } }
    this.changed();
  }
  get canUndo() { return this.#back.length > 0; }
  get canRedo() { return this.#again.length > 0; }
}
