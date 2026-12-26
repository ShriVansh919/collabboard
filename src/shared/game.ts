/** The rules of the three games for friends. Pure functions on one plain object, so the server, the browser and the tests all run the same rules. */
import { SUBJECTS } from './subjects.ts';

export type Kind = 'blind' | 'guess' | 'match';
export type Phase = 'ready' | 'draw' | 'show' | 'end';
export interface Player { id: string; score: number; /** points this round */ got: number; done: boolean; vote: string; here: boolean }
export interface Game {
  kind: Kind; phase: Phase; round: number; rounds: number;
  /** When this phase is over, and how long it lasts. */ ends: number; lasts: number;
  players: Player[]; seed: number; drawer: string; word: string; used: string[]; marks: number[];
}
/** What one person may know. The secret word is only in here for whoever draws it. */
export interface View {
  kind: Kind; phase: Phase; round: number; rounds: number; left: number; lasts: number; players: Player[]; seed: number; drawer: string; word: string; marks: number[];
  /** Which parts of the picture everyone draws, by person. */ parts: Record<string, number[]>;
}
export const NEEDS: Record<Kind, number> = { blind: 2, guess: 2, match: 1 };
const LONG: Record<Kind, Record<Phase, number>> = {
  blind: { ready: 5200, draw: 60_000, show: 60_000, end: 600_000 },
  guess: { ready: 4200, draw: 70_000, show: 7000, end: 600_000 },
  match: { ready: 4200, draw: 80_000, show: 14_000, end: 600_000 },
};

function phase(g: Game, to: Phase, now: number) { g.phase = to; g.lasts = LONG[g.kind][to]; g.ends = now + g.lasts; }
const inside = (g: Game) => g.players.filter((p) => p.here);

export function begin(kind: Kind, ids: string[], now: number, seed: number, word: (used: string[]) => string): Game | null {
  if (ids.length < NEEDS[kind]) return null;
  const g: Game = {
    kind, phase: 'ready', round: 0, rounds: kind === 'guess' ? (ids.length < 4 ? ids.length * 2 : ids.length) : 3, ends: 0, lasts: 0,
    players: ids.map((id) => ({ id, score: 0, got: 0, done: false, vote: '', here: true })), seed, drawer: '', word: '', used: [], marks: [],
  };
  return round(g, now, word);
}
function round(g: Game, now: number, word: (used: string[]) => string): Game {
  g.round++; g.seed++;
  for (const p of g.players) Object.assign(p, { got: 0, done: false, vote: '' });
  if (g.kind === 'guess') {
    // Next in line, skipping whoever left.
    for (let i = 0; i < g.players.length; i++) { const p = g.players[(g.round - 1 + i) % g.players.length]; if (p.here) { g.drawer = p.id; break; } }
    g.word = word(g.used); g.used.push(g.word);
  }
  phase(g, 'ready', now);
  return g;
}
/** Close the drawing and show what everyone made. */
function show(g: Game, now: number) {
  if (g.kind === 'guess') {
    const right = g.players.filter((p) => p.id !== g.drawer && p.done).length, others = Math.max(1, g.players.length - 1), d = g.players.find((p) => p.id === g.drawer);
    if (d) { d.got = Math.round((60 * right) / others); d.score += d.got; }
  }
  for (const p of g.players) p.done = false;
  phase(g, 'show', now);
}
/** Move on. Called when time is up, and when somebody presses Next. */
export function next(g: Game, now: number, word: (used: string[]) => string) {
  if (g.phase === 'ready') phase(g, 'draw', now);
  else if (g.phase === 'draw') show(g, now);
  else if (g.phase === 'show') {
    if (g.kind === 'blind') for (const p of g.players) { const to = g.players.find((q) => q.id === p.vote); if (to) { to.score++; to.got++; } }
    if (g.round >= g.rounds || inside(g).length < NEEDS[g.kind]) phase(g, 'end', now); else round(g, now, word);
  }
}
/** Let time pass. True when something changed. */
export function tick(g: Game, now: number, word: (used: string[]) => string) {
  if (g.phase === 'end' || now < g.ends) return false;
  next(g, now, word);
  return true;
}
/** "I am ready", or a vote. Once everyone has done it, there is no point in waiting. */
export function done(g: Game, id: string, now: number, word: (used: string[]) => string, vote = '') {
  const p = g.players.find((q) => q.id === id);
  if (!p || g.kind === 'guess' || (g.phase !== 'draw' && g.phase !== 'show')) return false;
  if (vote) {
    if (g.kind !== 'blind' || g.phase !== 'show' || vote === id || g.players.length < 3 || !g.players.some((q) => q.id === vote)) return false;
    p.vote = vote;
    return true;
  }
  p.done = true;
  if (inside(g).every((q) => q.done)) next(g, now, word);
  return true;
}
const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '');
/** Letters that must change to turn a into b. Stops caring above two. */
export function apart(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const was = row; row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(was[j] + 1, row[j - 1] + 1, was[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return row[b.length];
}
export function guess(g: Game, id: string, text: string, now: number): 'right' | 'close' | 'wrong' | null {
  const p = g.players.find((q) => q.id === id), a = plain(text), b = plain(g.word);
  if (g.kind !== 'guess' || g.phase !== 'draw' || !p || p.done || id === g.drawer || !a) return null;
  if (a !== b && a !== `${b}s`) return b.length > 3 && apart(a, b) === 1 ? 'close' : 'wrong';
  p.done = true; p.got = 40 + Math.round((60 * Math.max(0, g.ends - now)) / g.lasts); p.score += p.got;
  if (inside(g).every((q) => q.done || q.id === g.drawer)) show(g, now);
  return 'right';
}
/** The team's result in Match it, worked out by the players' own browsers. */
export function mark(g: Game, id: string, score: number) {
  if (g.kind !== 'match' || g.phase !== 'show' || !Number.isFinite(score) || g.marks.length >= g.round || !g.players.some((p) => p.id === id)) return false;
  g.marks.push(Math.round(Math.min(100, Math.max(0, score))));
  return true;
}
/** Someone came or went. True when that changes the game. */
export function presence(g: Game, here: Set<string>, now: number) {
  let hit = false;
  for (const p of g.players) if (p.here !== here.has(p.id)) { p.here = here.has(p.id); hit = true; }
  if (!hit || g.phase === 'end') return hit;
  if (g.kind !== 'match' && inside(g).length < 2 && g.phase !== 'show') phase(g, 'end', now);
  else if (g.phase === 'draw' && g.kind === 'guess' && !g.players.find((p) => p.id === g.drawer)?.here) show(g, now);
  return true;
}
/** Hand out the parts: two each for two people, one each for more. */
export function deal(g: Pick<Game, 'kind' | 'players' | 'round' | 'seed'>): Record<string, number[]> {
  if (g.kind !== 'blind') return {};
  const n = g.players.length, all = Math.min(n === 2 ? 4 : n, SUBJECTS[g.seed % SUBJECTS.length].parts.length), out: Record<string, number[]> = {};
  for (let i = 0; i < all; i++) (out[g.players[(i + g.round) % n].id] ??= []).push(i);
  return out;
}
export function mayDraw(g: Game, id: string) { return g.phase === 'draw' && g.players.some((p) => p.id === id) && (g.kind !== 'guess' || g.drawer === id); }
/** Blind sheets stay hidden until everyone is done. */
export const maySee = (g: Game, by: string, id: string) => g.kind !== 'blind' || g.phase === 'show' || g.phase === 'end' || by === id;

export function view(g: Game, id: string, now: number): View {
  const { kind, phase, round, rounds, lasts, seed, drawer, marks } = g, parts = deal(g), open = phase === 'show' || phase === 'end', left = Math.max(0, g.ends - now);
  let word = '';
  if (kind === 'guess') {
    // Others see how long the word is, and its first letter once half the time is gone.
    word = open || drawer === id || g.players.find((p) => p.id === id && p.done) ? g.word : [...g.word].map((c, i) => (i === 0 && phase === 'draw' && left < lasts / 2 ? c : '_')).join('');
  }
  const players = g.players.map((p) => ({ ...p, vote: p.id === id ? p.vote : '' }));
  return { kind, phase, round, rounds, left, lasts, players, seed, drawer, word, marks, parts };
}
