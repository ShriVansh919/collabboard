/** Small sounds, made on the spot. Every ink has a note of its own, and any of them sound good together. */
import { memory } from './sync.ts';

const NOTES = [392, 523.25, 587.33, 659.25, 783.99, 880]; // G C D E G A
let ctx: AudioContext | null = null, out: GainNode | null = null;
export const sound = {
  on: memory.get('cb:sound', true),
  toggle() { this.on = !this.on; memory.set('cb:sound', this.on); if (this.on) this.ink(1); return this.on; },
  /** Browsers only allow sound after a click, so this is called from one. */
  wake() {
    if (!this.on || ctx) return void ctx?.resume();
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try {
      ctx = new AudioContext();
      out = ctx.createGain(); out.gain.value = 0.32;
      const echo = ctx.createDelay(1), back = ctx.createGain(), wet = ctx.createGain(), soft = ctx.createBiquadFilter();
      echo.delayTime.value = 0.17; back.gain.value = 0.26; wet.gain.value = 0.22; soft.type = 'lowpass'; soft.frequency.value = 1900;
      out.connect(ctx.destination); out.connect(echo); echo.connect(soft); soft.connect(back); back.connect(echo); soft.connect(wet); wet.connect(ctx.destination);
    } catch { ctx = null; }
  },
  pluck(f: number, after = 0, vol = 1, long = 0.5) {
    if (!this.on || !ctx || !out || ctx.state !== 'running') return;
    const t = ctx.currentTime + after;
    // A wooden bar: the note, plus a quick knock two octaves up.
    for (const [m, v, l] of [[1, 0.5, long], [3.93, 0.16, 0.07]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f * m; o.connect(g); g.connect(out);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v * vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, t + l);
      o.start(t); o.stop(t + l + 0.02);
    }
  },
  ink(i: number, after = 0, vol = 1) { this.pluck(NOTES[i % 6], after, vol); },
  tick(last = false) { this.pluck(last ? 784 : 523, 0, last ? 0.8 : 0.45, last ? 0.6 : 0.12); },
  /** Something landed on the table. */
  thud() { this.pluck(98, 0, 1.5, 0.22); },
  pop() { this.pluck(988, 0, 0.3, 0.08); },
  right() { this.ink(1); this.ink(3, 0.08); this.ink(4, 0.16); },
  close() { this.pluck(587, 0, 0.6, 0.15); this.pluck(554, 0.11, 0.6, 0.2); },
  star(i: number) { this.pluck([523, 659, 988][i], 0, 1, 0.8); },
  win() { [0, 1, 3, 4, 5].forEach((n, i) => this.ink(n, i * 0.085)); this.pluck(1046, 0.46, 1, 1.2); this.pluck(1318, 0.46, 0.6, 1.2); },
};
