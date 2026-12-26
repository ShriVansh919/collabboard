import { runDurableObjectAlarm } from 'cloudflare:test';
import { env as bindings, exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { Env } from '../src/server/index.ts';
import type { Op, ToBrowser, ToServer } from '../src/shared/protocol.ts';

const env = bindings as Env;
const site = 'https://board.test', call = (path: string, init?: RequestInit) => (exports as any).default.fetch(new Request(site + path, init)) as Promise<Response>;
const make = async () => ((await (await call('/api/boards', { method: 'POST', headers: { 'CF-Connecting-IP': crypto.randomUUID() } })).json()) as { id: string }).id;
const put = (id: string, text = ''): Op => ({ do: 'put', ago: 1000, item: { id, kind: text ? 'note' : 'line', ms: 10, x: 0, y: 0, w: 7, soft: false, fill: false, p: [0, 0, 5, 5], text } });

/** Somebody with the board open. */
async function visit(board: string, key: string, ink = 0) {
  const ws = (await call(`/api/boards/${board}/live`, { headers: { Upgrade: 'websocket', Origin: site } })).webSocket!;
  const got: ToBrowser[] = [], wake: (() => void)[] = [];
  let closed = 0;
  ws.addEventListener('message', (e) => { got.push(JSON.parse(e.data as string)); wake.splice(0).forEach((f) => f()); });
  ws.addEventListener('close', (e) => { closed = e.code; wake.splice(0).forEach((f) => f()); });
  ws.accept();
  const say = (m: ToServer) => ws.send(JSON.stringify(m));
  const wait = async <T extends ToBrowser['t']>(t: T, ok: (m: any) => boolean = () => true): Promise<Extract<ToBrowser, { t: T }>> => {
    for (;;) {
      const i = got.findIndex((m) => m.t === t && ok(m));
      if (i >= 0) return got.splice(i, 1)[0] as any;
      await new Promise<void>((r) => wake.push(r));
    }
  };
  say({ t: 'join', key: key.padEnd(20, '-'), name: key, ink });
  const hi = await wait('hi'), items = await wait('items');
  const g = await wait('game');
  if (g.view) got.unshift(g);
  return { ws, say, wait, got, hi, items: items.items, me: hi.you, closed: async () => { while (!closed) await new Promise<void>((r) => wake.push(r)); return closed; } };
}

describe('a board', () => {
  it('only exists once it was made', async () => {
    expect((await call('/api/boards/nothing-here')).status).toBe(404);
    expect(await (await call(`/api/boards/${await make()}`)).json()).toEqual({ title: '', people: [] });
  });
  it('turns other websites away', async () => {
    expect((await call('/api/boards', { method: 'POST', headers: { Origin: 'https://evil.test' } })).status).toBe(403);
  });
  it('shows what one person draws to the other, and saves it', async () => {
    const id = await make(), a = await visit(id, 'ana'), b = await visit(id, 'ben');
    a.say({ t: 'live', live: { x: 5, y: 6, in: true } });
    expect(await b.wait('live')).toMatchObject({ by: a.me, live: { x: 5, y: 6 } });
    a.say({ t: 'ops', n: 1, ops: [put('line-1'), put('note-1', 'Bring marigolds')] });
    expect(Object.keys((await a.wait('done')).at)).toEqual(['line-1', 'note-1']);
    expect((await b.wait('ops')).ops).toHaveLength(2);
    b.say({ t: 'ops', n: 1, ops: [{ do: 'gone', ids: ['line-1'], gone: true }, { do: 'set', id: 'note-1', x: 70, text: 'Bring roses' }] });
    await a.wait('ops');
    const c = await visit(id, 'cat');
    expect(c.items.find((i) => i.id === 'line-1')!.gone).toBeGreaterThan(0);
    expect(c.items.find((i) => i.id === 'note-1')).toMatchObject({ by: a.me, x: 70, text: 'Bring roses', gone: 0 });
  });
  it('takes the same line only once', async () => {
    const id = await make(), a = await visit(id, 'ana'), b = await visit(id, 'ben');
    a.say({ t: 'ops', n: 1, ops: [put('line-1')] }); await a.wait('done');
    a.say({ t: 'ops', n: 2, ops: [put('line-1')] }); expect((await a.wait('done')).at).toEqual({});
    b.say({ t: 'ops', n: 1, ops: [put('line-1')] }); await b.wait('done');
    expect((await visit(id, 'cat')).items).toMatchObject([{ id: 'line-1', by: a.me }]);
  });
  it('knows you again, but never tells others your key', async () => {
    const id = await make(), a = await visit(id, 'ana', 3);
    a.ws.close();
    const again = await visit(id, 'ana', 1);
    expect(again.me).toBe(a.me);
    expect(again.hi.people).toMatchObject([{ ink: 3, here: true }]);
    expect(JSON.stringify(again.hi)).not.toContain('ana---');
  });
  it('gives everyone their own ink, and lets a seventh person only watch', async () => {
    const id = await make(), all = [];
    for (const n of 'abcdef') { const v = await visit(id, n, 0); v.say({ t: 'ops', n: 1, ops: [put(`line-${n}`)] }); await v.wait('done'); all.push(v); }
    expect(new Set((await visit(id, 'f')).hi.people.map((p) => p.ink)).size).toBe(6);
    const g = await visit(id, 'g');
    expect(g.me).toBe('');
    g.say({ t: 'ops', n: 1, ops: [put('line-g')] });
    all[0].say({ t: 'live', live: { x: 1, y: 1, in: true } });
    await g.wait('live'); // still sees everything
    expect((await visit(id, 'a')).items.some((i) => i.id === 'line-g')).toBe(false);
  });
  it('frees the seat of someone who left without drawing', async () => {
    const id = await make();
    for (const n of 'abcdef') { const v = await visit(id, n); v.ws.close(); }
    expect((await visit(id, 'g')).me).not.toBe('');
  });
  it('tells the others when someone leaves', async () => {
    const id = await make(), a = await visit(id, 'ana'), b = await visit(id, 'ben');
    b.ws.close();
    expect((await a.wait('people', (m) => m.people.some((p: any) => p.id === b.me && !p.here))).people).toHaveLength(2);
  });
  it('shuts out nonsense and floods', async () => {
    const id = await make(), a = await visit(id, 'ana'), b = await visit(id, 'ben');
    a.ws.send('{nope');
    expect(await a.closed()).toBe(1007);
    for (let i = 0; i < 400; i++) b.say({ t: 'live', live: { x: i, y: 0, in: true } });
    expect(await b.closed()).toBe(1008);
  });
  it('throws an empty board away, and keeps one with a line on it', async () => {
    const empty = await make(), used = await make(), a = await visit(used, 'ana');
    a.say({ t: 'ops', n: 1, ops: [put('line-1')] }); await a.wait('done'); a.ws.close();
    await runDurableObjectAlarm(env.BOARDS.getByName(empty)); await runDurableObjectAlarm(env.BOARDS.getByName(used));
    expect((await call(`/api/boards/${empty}`)).status).toBe(404);
    expect((await call(`/api/boards/${used}`)).status).toBe(200);
  });
});

describe('games on a board', () => {
  const phase = (p: string) => (m: any) => m.view?.phase === p;
  it('keeps blind sheets secret until everyone is done', async () => {
    const id = await make(), a = await visit(id, 'ana'), b = await visit(id, 'ben');
    a.say({ t: 'play', do: 'start', kind: 'blind' });
    const ready = await a.wait('game', phase('ready'));
    expect(ready.view!.parts[a.me]).toHaveLength(2);
    await runDurableObjectAlarm(env.BOARDS.getByName(id)); // the clock only moves when a phase is really over
    await a.wait('game', phase('draw')); await b.wait('game', phase('draw'));
    a.say({ t: 'gop', round: 1, op: put('blind-1') });
    a.say({ t: 'live', live: { x: 1, y: 1, in: true } });
    a.say({ t: 'play', do: 'done' });
    await b.wait('game', (m) => m.view?.players.some((p: any) => p.done));
    expect(b.got.some((m) => m.t === 'gop' || m.t === 'live')).toBe(false);
    b.say({ t: 'play', do: 'done' });
    expect((await b.wait('gitems', (m) => m.items.length > 0)).items).toMatchObject([{ id: 'blind-1', by: a.me }]);
    a.say({ t: 'play', do: 'stop' });
    await b.wait('game', (m) => m.view === null);
    expect((await visit(id, 'cat')).items).toEqual([]); // the board itself was left alone
  }, 12_000);
  it('never sends the secret word to those who guess', async () => {
    const id = await make(), a = await visit(id, 'ana'), b = await visit(id, 'ben');
    a.say({ t: 'play', do: 'start', kind: 'guess' });
    const mine = (await a.wait('game', phase('draw'))).view!, theirs = (await b.wait('game', phase('draw'))).view!;
    const word = mine.drawer === a.me ? mine.word : theirs.word, other = mine.drawer === a.me ? b : a, drawer = other === a ? b : a;
    expect((mine.drawer === a.me ? theirs : mine).word).toMatch(/^_+$/);
    other.say({ t: 'gop', round: 1, op: put('cheat-1') }); // not your turn
    other.say({ t: 'play', do: 'guess', text: 'zzzz' });
    expect(await drawer.wait('said')).toMatchObject({ text: 'zzzz', how: 'wrong' });
    other.say({ t: 'play', do: 'guess', text: ` ${word.toUpperCase()}! ` });
    expect(await drawer.wait('said')).toMatchObject({ text: '', how: 'right' });
    const end = (await other.wait('game', phase('show'))).view!;
    expect(end.players.find((p) => p.id === other.me)!.score).toBeGreaterThan(90);
    expect(drawer.got.some((m) => m.t === 'gop')).toBe(false);
  }, 12_000);
  it('ends when only one player is left', async () => {
    const id = await make(), a = await visit(id, 'ana'), b = await visit(id, 'ben');
    a.say({ t: 'play', do: 'start', kind: 'guess' });
    await a.wait('game', phase('ready')); b.ws.close();
    await a.wait('game', phase('end'));
  });
});
