import { describe, expect, it } from 'vitest';
import { apart, begin, deal, done, guess, mark, next, presence, tick, view } from '../src/shared/game.ts';
import { SUBJECTS } from '../src/shared/subjects.ts';

const word = (used: string[]) => ['mango', 'rocket', 'tiger', 'owl'][used.length % 4];
const game = (kind: 'blind' | 'guess' | 'match', n = 3) => begin(kind, ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, n), 0, 7, word)!;

describe('rounds', () => {
  it('needs friends for the games that need friends', () => { expect(begin('blind', ['a'], 0, 1, word)).toBeNull(); expect(begin('match', ['a'], 0, 1, word)).not.toBeNull(); });
  it('runs by the clock from start to end', () => {
    const g = game('blind'); let now = 0, turns = 0;
    while (g.phase !== 'end' && turns++ < 50) { now = g.ends; expect(tick(g, now - 1, word)).toBe(false); expect(tick(g, now, word)).toBe(true); }
    expect([g.round, turns]).toEqual([3, 9]);
  });
  it('gives every player a turn to draw', () => {
    const g = game('guess', 3), who = new Set<string>();
    while (g.phase !== 'end') { who.add(g.drawer); next(g, 0, word); }
    expect([...who].sort()).toEqual(['a', 'b', 'c']);
  });
});
describe('blind sheets', () => {
  it('hands out every part once', () => {
    for (let n = 2; n <= 6; n++) { const all = Object.values(deal(game('blind', n))).flat().sort(); expect(all).toEqual(Array.from({ length: n === 2 ? 4 : n }, (_, i) => i)); }
  });
  it('keeps every part on the sheet', () => { for (const s of SUBJECTS) { expect(s.parts).toHaveLength(6); for (const [, a, b, c, d] of s.parts) expect(a < c && b < d && a >= -450 && c <= 450 && b >= -300 && d <= 300).toBe(true); } });
  it('counts votes, but not for yourself', () => {
    const g = game('blind'); next(g, 0, word); next(g, 0, word);
    expect(done(g, 'a', 0, word, 'a')).toBe(false);
    done(g, 'a', 0, word, 'b'); done(g, 'c', 0, word, 'b'); next(g, 0, word);
    expect(g.players.map((p) => p.score)).toEqual([0, 2, 0]);
  });
});
describe('guess it', () => {
  it('pays quick guesses more, and the one who draws too', () => {
    const g = game('guess'); next(g, 0, word);
    expect(guess(g, g.drawer, 'mango', 0)).toBeNull();
    expect(guess(g, 'b', 'mangi', 0)).toBe('close');
    expect(guess(g, 'b', 'apple', 0)).toBe('wrong');
    expect(guess(g, 'b', 'Mango!', 1000)).toBe('right');
    expect(guess(g, 'c', 'mangos', 60_000)).toBe('right');
    expect(g.phase).toBe('show');
    const [a, b, c] = g.players.map((p) => p.score);
    expect(b).toBeGreaterThan(c); expect(a).toBe(60);
  });
  it('shows the first letter only after half the time', () => {
    const g = game('guess'); next(g, 0, word);
    expect(view(g, 'b', 1000).word).toBe('_____'); expect(view(g, 'b', 40_000).word).toBe('m____'); expect(view(g, 'a', 0).word).toBe('mango');
  });
  it('measures how far two words are apart', () => expect([apart('cat', 'cat'), apart('cat', 'cart'), apart('cat', 'dog')]).toEqual([0, 1, 3]));
  it('moves on when the one who draws leaves', () => { const g = game('guess'); next(g, 0, word); presence(g, new Set(['b', 'c']), 0); expect(g.phase).toBe('show'); });
});
it('takes one team result per round in match it', () => { const g = game('match'); next(g, 0, word); next(g, 0, word); expect(mark(g, 'a', 140)).toBe(true); expect(mark(g, 'b', 3)).toBe(false); expect(g.marks).toEqual([100]); });
