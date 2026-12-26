/** Keeps this browser and the server in step. Everything you do waits in a queue until the server says it has it, so a lost connection loses nothing. */
import { type Item, type Live, MAX, type Op, type Person, type ToBrowser, type ToServer } from '../shared/protocol.ts';
import type { View } from '../shared/game.ts';
import type { Doc } from './doc.ts';

export interface News {
  people(people: Person[], you: string): void;
  title(title: string): void;
  live(by: string, live: Live): void;
  /** False when the line has been down for a moment. */ online(on: boolean): void;
  /** Runs anything that changes the board, in order, once the board is on the table. */ load(run: () => void): void;
  ready(): void;
  game(view: View | null): void;
  gitems(round: number, items: Item[]): void;
  gop(round: number, by: string, op: Op): void;
  said(by: string, text: string, how: 'right' | 'close' | 'wrong'): void;
}
/** Remembering is a bonus: a private window may refuse. */
export const memory = {
  get<T>(key: string, or: T): T { try { return JSON.parse(localStorage.getItem(key)!) ?? or; } catch { return or; } },
  set(key: string, v: unknown) { try { v === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)); } catch { /* full or refused */ } },
};

export class Sync {
  me = '';
  #ws: WebSocket | null = null;
  #queue: Op[];
  #sent = 0; // how many ops at the front of the queue are on their way
  #n = 0;
  #tries = 0;
  #open = false;
  #over = false;
  #timer = 0;
  #late = 0;
  #beat = 0;
  #heard = 0;
  #items: Item[] = [];

  constructor(private url: string, private box: string, private doc: Doc, public who: { key: string; name: string; ink: number }, private news: News) {
    this.#queue = memory.get<Op[]>(box, []);
    addEventListener('online', this.#now);
    document.addEventListener('visibilitychange', this.#now);
    addEventListener('pagehide', this.#save);
    this.#beat = window.setInterval(() => {
      if (!this.#open) return;
      if (Date.now() - this.#heard > 45_000) this.#ws?.close();
      else this.#ws?.send('ping');
    }, 20_000);
    this.#connect();
  }
  /** Send something the board has already done on screen. */
  push(op: Op) { this.#queue.push(op); this.#save(); this.#flush(); }
  live(live: Live) { if (this.#open && this.me && this.#ws!.bufferedAmount < 60_000) this.#say({ t: 'live', live }); }
  title(title: string) { this.#say({ t: 'title', title }); }
  rename(name: string, ink: number) { Object.assign(this.who, { name, ink }); this.#say({ t: 'me', name, ink }); }
  /** Games do not wait in the queue: a late line is of no use there. */
  play(m: Extract<ToServer, { t: 'play' | 'gop' }>) { this.#say(m); }
  close() {
    this.#over = true;
    clearTimeout(this.#timer); clearTimeout(this.#late); clearInterval(this.#beat);
    removeEventListener('online', this.#now); document.removeEventListener('visibilitychange', this.#now); removeEventListener('pagehide', this.#save);
    this.#save();
    this.#ws?.close();
  }
  get waiting() { return this.#queue.length; }

  #save = () => memory.set(this.box, this.#queue.length ? this.#queue : null);
  #now = () => { if (!this.#over && !this.#ws && document.visibilityState === 'visible') { this.#tries = 0; this.#connect(); } };
  #say(m: ToServer) { if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send(JSON.stringify(m)); }
  #connect() {
    clearTimeout(this.#timer);
    const ws = (this.#ws = new WebSocket(this.url));
    ws.onopen = () => { this.#heard = Date.now(); this.#items = []; this.#say({ t: 'join', ...this.who }); };
    ws.onmessage = (e) => { this.#heard = Date.now(); if (e.data !== 'pong') this.#hear(JSON.parse(e.data)); };
    ws.onclose = () => {
      this.#ws = null; this.#open = false; this.#sent = 0;
      if (this.#over) return;
      this.#late ||= window.setTimeout(() => this.news.online(false), 1200);
      this.#timer = window.setTimeout(() => this.#connect(), Math.min(8000, 400 * 2 ** this.#tries++) * (0.7 + Math.random() * 0.6));
    };
  }
  #hear(m: ToBrowser) {
    if (this.#over) return;
    if (m.t === 'hi') { this.me = m.you; this.news.people(m.people, m.you); this.news.title(m.title); }
    else if (m.t === 'items') {
      this.#items.push(...m.items);
      if (!m.last) return;
      if (!this.me) this.#queue = [];
      const items = this.#items;
      this.news.load(() => this.doc.load(items, this.#queue, this.me));
      this.#items = []; this.#open = true; this.#tries = 0;
      clearTimeout(this.#late); this.#late = 0;
      this.news.online(true); this.news.ready();
      this.#flush();
    } else if (m.t === 'done') {
      for (const [id, at] of Object.entries(m.at)) { const i = this.doc.items.get(id); if (i) i.at = at; }
      this.#queue.splice(0, this.#sent); this.#sent = 0;
      this.#save(); this.#flush();
    } else if (m.t === 'ops') this.news.load(() => { for (const op of m.ops) this.doc.apply(op, m.by, m.now); });
    else if (m.t === 'live') this.news.live(m.by, m.live);
    else if (m.t === 'people') this.news.people(m.people, this.me);
    else if (m.t === 'game') this.news.game(m.view);
    else if (m.t === 'gitems') this.news.gitems(m.round, m.items);
    else if (m.t === 'gop') this.news.gop(m.round, m.by, m.op);
    else if (m.t === 'said') this.news.said(m.by, m.text, m.how);
    else if (m.t === 'title') this.news.title(m.title);
  }
  #flush() {
    if (!this.#open || this.#sent || !this.#queue.length) return;
    let size = 0;
    const ops: Op[] = [];
    for (const op of this.#queue) { size += JSON.stringify(op).length; if (ops.length && (ops.length >= MAX.batch || size > MAX.bytes * 0.8)) break; ops.push(op); }
    this.#sent = ops.length;
    this.#say({ t: 'ops', n: ++this.#n, ops });
  }
}
