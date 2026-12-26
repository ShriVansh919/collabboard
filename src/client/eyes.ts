/** The soul of the place: the two o's of CollabBoard, looking around. They follow the pen, shut when nobody may peek, and beam when you do well. */
export type Mood = 'open' | 'shut' | 'wide' | 'happy';
const all: Eyes[] = [];

export class Eyes {
  #pupils: SVGGElement;
  #x = 0;
  #y = 0;
  constructor(public el: HTMLElement) {
    el.classList.add('eyes');
    el.innerHTML = `<svg viewBox="0 0 124 76" aria-hidden="true">
      <g class="rims"><circle cx="37" cy="38" r="27" stroke="#ffc800"/><circle cx="87" cy="38" r="27" stroke="#7a2bd6"/></g>
      <g class="pupils"><circle cx="37" cy="38" r="8.500"/><circle cx="87" cy="38" r="8.500"/></g>
      <g class="lids"><path d="M27 36q10 9 20 0M77 36q10 9 20 0"/></g><g class="smile"><path d="M27 42q10-12 20 0M77 42q10-12 20 0"/></g></svg>`;
    this.#pupils = el.querySelector('.pupils')!;
    all.push(this);
  }
  mood(m: Mood) { this.el.dataset.mood = m; return this; }
  look(tx: number, ty: number, dt: number) {
    if (!this.el.offsetParent && getComputedStyle(this.el).position !== 'fixed') return;
    const r = this.el.getBoundingClientRect(), dx = tx - r.x - r.width / 2, dy = ty - r.y - r.height / 2, d = Math.hypot(dx, dy) || 1, k = Math.min(9, d * 0.08), e = 1 - Math.exp(-14 * dt);
    this.#x += ((dx / d) * k - this.#x) * e; this.#y += ((dy / d) * k - this.#y) * e;
    this.#pupils.setAttribute('transform', `translate(${this.#x.toFixed(1)} ${this.#y.toFixed(1)})`);
  }
}
export function lookAt(x: number, y: number, dt: number) { for (const e of all) e.look(x, y, dt); }
export function moods(m: Mood) { for (const e of all) e.mood(m); }
(function blink() {
  document.body.classList.add('blink');
  setTimeout(() => document.body.classList.remove('blink'), 130);
  setTimeout(blink, 2200 + Math.random() * 4200);
})();
