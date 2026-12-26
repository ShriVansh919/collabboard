/** The Play page: a short list on the left, and the chosen game playing by itself on tilted sheets beside it. */
import type { Kind } from '../shared/game.ts';
import { INKS } from '../shared/protocol.ts';
import { DARES } from './dares.ts';
import { stars, today } from './pictures.ts';
import { Replay } from './replay.ts';
import { type Preview, preview } from './sketches.ts';
import { sound } from './sound.ts';
import { memory } from './sync.ts';
import { small, type Table } from './table.ts';

const mark = (n: number) => (n ? `${n} ${'★'.repeat(stars(n))}` : '');
export class Hub {
  #replay: Replay | null = null;
  #rest = 0;
  #now: Preview = 'today';
  constructor(private table: Table, private friends: (k: Kind) => void) {}
  open(pick: Preview = this.#now) {
    document.body.classList.add('hub', 'split');
    this.table.seat([1, 2, 3].map((ink, i) => ({ id: `p${i}`, name: INKS[ink].name, ink, here: true })), '');
    for (const g of this.table.guests.values()) { g.k = 0.9; g.when = 0; g.there = 0; }
    this.choose(pick);
  }
  close() { this.#stop(); document.body.classList.remove('hub', 'split'); }
  #stop() { clearTimeout(this.#rest); this.#replay?.end(); this.#replay = null; }
  choose(k: Preview) {
    this.#now = k;
    const link = (text: string, href: string, main = false) => Object.assign(document.createElement('a'), { textContent: text, href, className: main ? 'main' : '' });
    const pals = (kind: Kind, main = true) => Object.assign(document.createElement('button'), { textContent: 'Play with friends', className: main ? 'main' : '', onclick: () => this.friends(kind) });
    const games: [Preview, string, string, () => HTMLElement[]][] = [
      ['today', 'Today’s picture', 'Copy it as closely as you can. A new one every day, the same for everyone.', () => [link(memory.get(`cb:day:${today()}`, 0) ? 'Play again' : 'Play', '/play/today', true)]],
      ['blind', 'Blind sheets', 'Everyone draws one part and nobody sees the rest. Then the sheets drop.', () => [pals('blind'), link('Try it alone', '/play/blind')]],
      ['guess', 'Guess it', 'One of you draws a secret word. The others race to guess it.', () => [pals('guess')]],
      ['match', 'Match it', 'Copy a picture with inks that mix where they cross.', () => [link('Play alone', '/play/match', true), pals('match', false)]],
      ['line', 'One line', 'Six small dares for a steady hand.', () => DARES.map((d) => { const a = link(d.name, `/play/${d.id}`), b = memory.get(`cb:best:${d.id}`, 0); if (b) a.append(Object.assign(document.createElement('small'), { textContent: mark(b) })); a.classList.add('dare'); return a; })],
    ];
    document.querySelector('.games')!.replaceChildren(...games.map(([id, name, about, acts]) => {
      const li = document.createElement('li'), h = document.createElement('h2'), b = Object.assign(document.createElement('button'), { textContent: name, onclick: () => { sound.wake(); if (id !== this.#now) { sound.ink(games.findIndex((g) => g[0] === id)); this.choose(id); } } });
      h.append(b); li.append(h);
      if (id === 'today') { const n = memory.get(`cb:day:${today()}`, 0); if (n) h.append(Object.assign(document.createElement('small'), { textContent: mark(n) })); }
      b.setAttribute('aria-expanded', `${id === k}`);
      if (id === k) { li.className = 'on'; const row = Object.assign(document.createElement('div'), { className: 'go-row' }); row.append(...acts()); li.append(Object.assign(document.createElement('p'), { textContent: about }), row); }
      return li;
    }));
    this.#stop();
    const t = this.table, items = preview(k), s = small();
    t.lay = s ? { k: 0.42, x: 0.04, y: k === 'line' ? -0.31 : -0.27, s: k === 'line' ? 0.42 : 0.56 } : { k: k === 'blind' ? 0.8 : 0.4, x: k === 'blind' ? 0.215 : 0.25, y: 0.01, s: 0.8 };
    const z = Math.min(t.W * (s ? 0.9 : 0.5), t.H * 0.8) / 560;
    Object.assign(t.cam, { tx: 0, ty: 0, tz: z }); t.jump();
    const play = () => { this.#replay = new Replay(t, items, () => { if (this.#replay && !this.#replay.playing && !this.#rest) this.#rest = window.setTimeout(() => { this.#rest = 0; this.#replay?.seek(0); if (this.#replay) this.#replay.playing = true; }, 2600); }); };
    this.#rest = 0;
    play();
  }
}
