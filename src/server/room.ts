/** One board. Keeps its people and items in SQLite, and passes messages between everyone who has it open. */
import { DurableObject } from 'cloudflare:workers';
import { cleanLive, cleanOp, INKS, type Item, MAX, type Op, type Person, type ToBrowser, type ToServer, words } from '../shared/protocol.ts';
import { begin, done, type Game, guess, type Kind, mark, mayDraw, maySee, NEEDS, next, presence, tick, view } from '../shared/game.ts';
import type { Env } from './index.ts';
import { WORDS } from './words.ts';

const DAY = 864e5;
type Seat = { id: string; name: string; ink: number };

export class BoardRoom extends DurableObject<Env> {
  sql = this.ctx.storage.sql;
  /** How many messages each connection may still send. Refills with time. */
  budget = new WeakMap<WebSocket, { left: number; at: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answers "still there?" without waking the room up, so an idle board costs nothing.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /* before anyone is connected */
  async make() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS board (title TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, name TEXT NOT NULL, ink INTEGER NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, person TEXT NOT NULL, at INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS game (data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS play (id TEXT PRIMARY KEY, person TEXT NOT NULL, at INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL);
    `);
    if (!this.made()) this.sql.exec("INSERT INTO board VALUES ('')");
    await this.ctx.storage.setAlarm(Date.now() + DAY);
  }
  async about() {
    if (!this.made()) return null;
    return { title: this.title(), people: this.people() };
  }
  /** The alarm clock: ends a round of a game, or throws away a board nobody drew on after a day. */
  async alarm() {
    const g = this.game();
    if (g) {
      if (g.phase === 'end') return this.stop();
      if (tick(g, Date.now() + 40, this.word)) return this.turn(g);
      return void (await this.ctx.storage.setAlarm(g.ends));
    }
    if (this.count()) return;
    if (this.ctx.getWebSockets().length) return void (await this.ctx.storage.setAlarm(Date.now() + DAY));
    await this.ctx.storage.deleteAll();
    this.#n = -1;
  }
  made() {
    if (!this.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'board'").toArray().length) return false;
    return this.sql.exec('SELECT 1 FROM board').toArray().length > 0;
  }
  title() { return this.sql.exec<{ title: string }>('SELECT title FROM board').one().title; }
  /** Counted once, then kept in mind: counting reads every row. */
  #n = -1;
  count() { return this.#n >= 0 ? this.#n : (this.#n = this.made() ? this.sql.exec<{ n: number }>('SELECT count(*) n FROM items').one().n : 0); }

  /* people */
  who(ws: WebSocket): string { return ws.deserializeAttachment() ?? ''; }
  seats() { return this.sql.exec<Seat>('SELECT id, name, ink FROM people ORDER BY rowid').toArray(); }
  people(): Person[] {
    const here = new Set(this.ctx.getWebSockets().map((w) => this.who(w)));
    return this.seats().map((p) => ({ ...p, here: here.has(p.id) }));
  }
  /** Find this person's seat, or give them one. Empty when all six are taken: then they can only watch. */
  async sit(key: string, name: string, wish: number): Promise<string> {
    // The key stays secret. Others only ever see this fingerprint of it, so nobody can pose as somebody else.
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${this.ctx.id}:${key}`));
    const id = [...new Uint8Array(hash)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
    let seats = this.seats();
    if (seats.some((p) => p.id === id)) {
      this.sql.exec('UPDATE people SET name = ? WHERE id = ?', name, id);
      return id;
    }
    if (seats.length >= INKS.length) {
      const here = new Set(this.ctx.getWebSockets().map((w) => this.who(w)));
      const idle = seats.find((p) => !here.has(p.id) && !this.sql.exec('SELECT 1 FROM items WHERE person = ? LIMIT 1', p.id).toArray().length);
      if (!idle) return '';
      this.sql.exec('DELETE FROM people WHERE id = ?', idle.id);
      seats = this.seats();
    }
    this.sql.exec('INSERT INTO people VALUES (?, ?, ?)', id, name, this.freeInk(seats, wish));
    return id;
  }
  freeInk(others: Seat[], wish: number) {
    const taken = new Set(others.map((p) => p.ink));
    return INKS[wish] && !taken.has(wish) ? wish : INKS.findIndex((_, i) => !taken.has(i));
  }

  /* messages */
  async fetch(req: Request) {
    const origin = req.headers.get('Origin');
    if (!origin || !this.made()) return new Response('No such board', { status: 404 });
    if (this.ctx.getWebSockets().length >= 40) return new Response('Too many people', { status: 503 });
    const { 0: browser, 1: mine } = new WebSocketPair();
    this.ctx.acceptWebSocket(mine); // the room may sleep while this stays open
    return new Response(null, { status: 101, webSocket: browser });
  }
  send(ws: WebSocket, m: ToBrowser) { try { ws.send(JSON.stringify(m)); } catch { /* it just left */ } }
  tell(m: ToBrowser, except?: WebSocket) {
    const text = JSON.stringify(m);
    for (const ws of this.ctx.getWebSockets()) if (ws !== except && ws.deserializeAttachment() !== null) try { ws.send(text); } catch { /* it just left */ }
  }
  allowed(ws: WebSocket) {
    const now = Date.now(), b = this.budget.get(ws) ?? { left: 150, at: now };
    b.left = Math.min(150, b.left + ((now - b.at) / 1000) * 50) - 1;
    b.at = now;
    this.budget.set(ws, b);
    return b.left > 0;
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > MAX.bytes || !this.allowed(ws)) return ws.close(1008, 'Too much');
    let m: ToServer;
    try { m = JSON.parse(raw); } catch { return ws.close(1007, 'Not JSON'); }
    if (m?.t === 'join') return this.join(ws, m);
    const me = this.who(ws);
    if (!me) return; // watching only
    if (m?.t === 'live') {
      const live = cleanLive(m.live), g = this.game();
      if (live && g?.phase !== 'show' && g && !mayDraw(g, me)) delete live.line;
      if (live && !(g && !maySee(g, me, ''))) this.tell({ t: 'live', by: me, live }, ws);
    } else if (m?.t === 'play') this.play(ws, me, m);
    else if (m?.t === 'gop') this.gop(ws, me, m.round, m.op); else if (m?.t === 'ops') this.ops(ws, me, m.n, m.ops);
    else if (m?.t === 'title') {
      this.sql.exec('UPDATE board SET title = ?', words(m.title, MAX.title));
      this.tell({ t: 'title', title: this.title() }, ws);
    } else if (m?.t === 'me') {
      const others = this.seats().filter((p) => p.id !== me), old = this.seats().find((p) => p.id === me)!;
      const ink = INKS[m.ink] && !others.some((p) => p.ink === m.ink) ? m.ink : old.ink;
      this.sql.exec('UPDATE people SET name = ?, ink = ? WHERE id = ?', words(m.name, MAX.name) || old.name, ink, me);
      this.tell({ t: 'people', people: this.people() });
    }
  }
  async join(ws: WebSocket, m: Extract<ToServer, { t: 'join' }>) {
    if (typeof m.key !== 'string' || m.key.length < 16 || m.key.length > 64) return ws.close(1008, 'Bad key');
    const id = await this.sit(m.key, words(m.name, MAX.name) || 'Guest', m.ink);
    ws.serializeAttachment(id);
    this.send(ws, { t: 'hi', you: id, title: this.title(), people: this.people() });
    let pack: Item[] = [], size = 0;
    for (const row of this.sql.exec<{ id: string; person: string; at: number; gone: number; data: string }>('SELECT * FROM items ORDER BY at, rowid')) {
      pack.push({ ...JSON.parse(row.data), id: row.id, by: row.person, at: row.at, gone: row.gone });
      if ((size += row.data.length) > 200_000) { this.send(ws, { t: 'items', items: pack, last: false }); pack = []; size = 0; }
    }
    this.send(ws, { t: 'items', items: pack, last: true });
    this.tell({ t: 'people', people: this.people() }, ws);
    const g = this.game();
    if (g) { if (presence(g, this.here(), Date.now())) this.turn(g); else this.showGame(ws, g); }
    else this.send(ws, { t: 'game', view: null });
  }
  ops(ws: WebSocket, me: string, n: number, list: unknown) {
    if (!Array.isArray(list) || list.length > MAX.batch) return ws.close(1008, 'Too much');
    const now = Date.now(), at: Record<string, number> = {}, good: Op[] = [];
    this.ctx.storage.transactionSync(() => {
      for (const v of list) {
        const op = cleanOp(v);
        if (op && this.keep(op, me, now, at)) good.push(op);
      }
    });
    this.send(ws, { t: 'done', n, at });
    if (good.length) this.tell({ t: 'ops', by: me, ops: good, now }, ws);
  }
  /** Save one op. False when it changes nothing. */
  keep(op: Op, me: string, now: number, at: Record<string, number>) {
    if (op.do === 'gone') {
      let hit = 0;
      for (const id of op.ids) hit += this.sql.exec('UPDATE items SET gone = ? WHERE id = ? AND (gone = 0) = ?', op.gone ? now : 0, id, op.gone ? 1 : 0).rowsWritten;
      return hit > 0;
    }
    if (op.do === 'set') {
      const row = this.sql.exec<{ data: string }>('SELECT data FROM items WHERE id = ?', op.id).toArray()[0];
      if (!row) return false;
      const { do: _, id, ...change } = op;
      this.sql.exec('UPDATE items SET data = ? WHERE id = ?', JSON.stringify({ ...JSON.parse(row.data), ...change }), id);
      return true;
    }
    const { id, ...data } = op.item, when = Math.round(now - op.ago);
    if (this.count() >= MAX.items) {
      // Full: make room by letting go of what was erased longest ago.
      this.sql.exec('DELETE FROM items WHERE id IN (SELECT id FROM items WHERE gone > 0 ORDER BY gone LIMIT 100)');
      this.#n = -1;
      if (this.count() >= MAX.items) return false;
    }
    const made = this.sql.exec('INSERT INTO items (id, person, at, data) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING', id, me, when, JSON.stringify(data)).rowsWritten > 0;
    if (made) { at[id] = when; this.#n++; }
    return made;
  }

  async webSocketClose(ws: WebSocket) { this.left(ws); }
  async webSocketError(ws: WebSocket) { this.left(ws); }
  left(ws: WebSocket) {
    const me = this.who(ws);
    ws.serializeAttachment(null);
    if (!me) return;
    this.tell({ t: 'people', people: this.people() }, ws);
    const g = this.game();
    if (g && presence(g, this.here(), Date.now())) this.here().size ? this.turn(g) : this.stop();
  }

  /* games */
  here() { return new Set(this.ctx.getWebSockets().map((w) => this.who(w)).filter(Boolean)); }
  word = (used: string[]) => { const left = WORDS.filter((w) => !used.includes(w)); return left[Math.floor(Math.random() * left.length)]; };
  /** undefined: not looked up since the room woke. */
  #game: Game | null | undefined;
  game(): Game | null {
    if (this.#game === undefined) { const row = this.sql.exec<{ data: string }>('SELECT data FROM game').toArray()[0]; this.#game = row ? (JSON.parse(row.data) as Game) : null; }
    return this.#game;
  }
  /** Save the game, set the clock and show everyone their side of it. */
  turn(g: Game, fresh = false) {
    this.#game = g;
    this.sql.exec('DELETE FROM game'); this.sql.exec('INSERT INTO game VALUES (?)', JSON.stringify(g));
    if (fresh || g.phase === 'ready') this.sql.exec('DELETE FROM play');
    this.ctx.storage.setAlarm(g.ends);
    for (const ws of this.ctx.getWebSockets()) if (ws.deserializeAttachment() !== null) this.showGame(ws, g, g.phase === 'show');
  }
  stop() {
    this.#game = null;
    this.sql.exec('DELETE FROM game'); this.sql.exec('DELETE FROM play');
    this.ctx.storage.setAlarm(Date.now() + DAY);
    this.tell({ t: 'game', view: null });
  }
  showGame(ws: WebSocket, g: Game, items = true) {
    const me = this.who(ws);
    this.send(ws, { t: 'game', view: view(g, me, Date.now()) });
    if (!items || g.phase === 'ready') return;
    const rows = this.sql.exec<{ id: string; person: string; at: number; gone: number; data: string }>('SELECT * FROM play ORDER BY at, rowid').toArray().filter((r) => maySee(g, r.person, me));
    this.send(ws, { t: 'gitems', round: g.round, items: rows.map((r) => ({ ...JSON.parse(r.data), id: r.id, by: r.person, at: r.at, gone: r.gone })) });
  }
  play(ws: WebSocket, me: string, m: Extract<ToServer, { t: 'play' }>) {
    const now = Date.now(), g = this.game();
    if (m.do === 'start') {
      if ((g && g.phase !== 'end') || !Object.hasOwn(NEEDS, m.kind)) return;
      const here = this.here(), made = begin(m.kind as Kind, this.seats().map((p) => p.id).filter((id) => here.has(id)), now, Math.floor(Math.random() * 1e6), this.word);
      if (made) this.turn(made, true);
      return;
    }
    if (!g || !g.players.some((p) => p.id === me)) return;
    if (m.do === 'stop') this.stop();
    else if (m.do === 'next') { if (g.phase === 'show') { next(g, now, this.word); this.turn(g); } }
    else if (m.do === 'done') { if (done(g, me, now, this.word)) this.turn(g); }
    else if (m.do === 'vote') { if (done(g, me, now, this.word, String(m.id))) this.turn(g); }
    else if (m.do === 'mark') { if (mark(g, me, m.score)) this.turn(g); }
    else if (m.do === 'guess') {
      const text = words(m.text, 30), how = guess(g, me, text, now);
      if (!how) return;
      // Never tell the others what a right or nearly right guess was.
      if (how === 'wrong') this.tell({ t: 'said', by: me, text, how });
      else { this.send(ws, { t: 'said', by: me, text, how }); if (how === 'right') this.tell({ t: 'said', by: me, text: '', how }, ws); }
      if (how === 'right') this.turn(g);
    }
  }
  /** A line drawn in a game. Kept apart from the board, and passed on only to those who may see it. */
  gop(ws: WebSocket, me: string, n: number, raw: unknown) {
    const g = this.game(), op = cleanOp(raw), now = Date.now();
    if (!g || !op || n !== g.round || !(mayDraw(g, me) || (g.phase === 'show' && op.do === 'put' && now < g.ends - g.lasts + 1500))) return;
    if (op.do === 'put') {
      if (op.item.kind !== 'line' || this.sql.exec<{ n: number }>('SELECT count(*) n FROM play').one().n > 800) return;
      const { id, ...data } = op.item;
      if (!this.sql.exec('INSERT INTO play (id, person, at, data) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING', id, me, Math.round(now - op.ago), JSON.stringify(data)).rowsWritten) return;
    } else if (op.do === 'gone') { for (const id of op.ids) this.sql.exec('UPDATE play SET gone = ? WHERE id = ? AND person = ?', op.gone ? now : 0, id, me); }
    else return;
    for (const w of this.ctx.getWebSockets()) if (w !== ws && w.deserializeAttachment() !== null && maySee(g, me, this.who(w))) this.send(w, { t: 'gop', round: g.round, by: me, op });
  }
}
