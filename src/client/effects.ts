/** Ink that flies: drops, splashes and rings. The canvas only wakes up while something is moving. */
import { calm } from './table.ts';

interface Drop { x: number; y: number; vx: number; vy: number; r: number; t: number; life: number; c: string; ring?: boolean }
const canvas = document.querySelector<HTMLCanvasElement>('.fx')!, c = canvas.getContext('2d')!;
let drops: Drop[] = [], running = false, last = 0;

function frame(now: number) {
  const dt = Math.min(0.04, (now - last) / 1000), d = Math.min(devicePixelRatio || 1, 1.5);
  last = now;
  if (canvas.width !== Math.round(innerWidth * d) || canvas.height !== Math.round(innerHeight * d)) { canvas.width = Math.round(innerWidth * d); canvas.height = Math.round(innerHeight * d); }
  c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, innerWidth, innerHeight); c.globalCompositeOperation = 'multiply';
  drops = drops.filter((p) => (p.t += dt) < p.life);
  for (const p of drops) {
    if (p.t < 0) continue;
    const k = p.t / p.life;
    c.fillStyle = c.strokeStyle = p.c;
    if (p.ring) { c.globalAlpha = (1 - k) * 0.8; c.lineWidth = 5 * (1 - k); c.beginPath(); c.arc(p.x, p.y, p.r * (0.55 + 0.6 * (1 - (1 - k) ** 3)), 0, 7); c.stroke(); continue; }
    const drag = Math.exp(-3.2 * dt);
    p.vx *= drag; p.vy = p.vy * drag + 620 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    // Quick drops stretch along their path.
    const v = Math.hypot(p.vx, p.vy), long = 1 + Math.min(1.1, v / 700), r = p.r * Math.min(1, p.t * 18) * (k > 0.6 ? 1 - ((k - 0.6) / 0.4) ** 2 : 1);
    c.globalAlpha = 0.86; c.save(); c.translate(p.x, p.y); c.rotate(Math.atan2(p.vy, p.vx)); c.beginPath(); c.ellipse(0, 0, Math.max(0, r * long), Math.max(0, r / long), 0, 0, 7); c.fill(); c.restore();
  }
  if (drops.length) requestAnimationFrame(frame); else { running = false; c.clearRect(0, 0, innerWidth, innerHeight); }
}
function go() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
export function burst(x: number, y: number, colors: string[], n = 26, power = 1) {
  if (calm) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, v = (180 + Math.random() ** 2 * 900) * power;
    drops.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 260 * power, r: 4 + Math.random() ** 3 * 22 * Math.sqrt(power), t: -Math.random() * 0.05, life: 0.7 + Math.random() * 0.8, c: colors[i % colors.length] });
  }
  go();
}
export function ring(x: number, y: number, r: number, color: string) { if (!calm) { drops.push({ x, y, vx: 0, vy: 0, r, t: 0, life: 0.5, c: color, ring: true }); go(); } }
export function party(colors: string[]) { for (const [i, [x, y]] of [[0.22, 0.4], [0.76, 0.34], [0.5, 0.62]].entries()) setTimeout(() => burst(innerWidth * x, innerHeight * y, colors, 34, 1.25), calm ? 0 : i * 190); }
