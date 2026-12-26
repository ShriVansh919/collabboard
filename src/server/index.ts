/** The front door: makes boards and passes everything about one board to that board's own room. */
import { isId } from '../shared/protocol.ts';
import type { BoardRoom } from './room.ts';
export { BoardRoom } from './room.ts';

export interface Env { BOARDS: DurableObjectNamespace<BoardRoom>; NEW_BOARDS: RateLimit }

const no = (status: number, error: string) => Response.json({ error }, { status });
/** Ten letters and digits: about 59 bits, far too many to guess. */
const boardId = () => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => abc[n % abc.length]).join('');
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url), [, api, boards, id, what] = url.pathname.split('/');
    if (api !== 'api' || boards !== 'boards') return no(404, 'Not found');
    // Only our own pages may use this, so another site cannot act for a visitor.
    const from = req.headers.get('Origin');
    if (from && new URL(from).host !== url.host) return no(403, 'Wrong site');

    if (!id) {
      if (req.method !== 'POST') return no(405, 'Use POST');
      const { success } = await env.NEW_BOARDS.limit({ key: req.headers.get('CF-Connecting-IP') ?? 'local' });
      if (!success) return no(429, 'Too many new boards. Try again in a minute.');
      const made = boardId();
      await env.BOARDS.getByName(made).make();
      return Response.json({ id: made }, { status: 201 });
    }
    if (!isId(id)) return no(404, 'No such board');
    const room = env.BOARDS.getByName(id);
    if (what === 'live') return req.headers.get('Upgrade') === 'websocket' ? room.fetch(req) : no(426, 'Use a WebSocket');
    const about = what ? null : await room.about();
    return about ? Response.json(about, { headers: { 'Cache-Control': 'no-store' } }) : no(404, 'No such board');
  },
} satisfies ExportedHandler<Env>;
