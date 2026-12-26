# CollabBoard

A whiteboard you draw on together. Share a link and draw at the same time, no sign-up.

Every person draws on a clear sheet of their own. Where two inks cross they mix, and the whole pile can be peeled apart to see who drew what.

- **Live**: lines grow on the other screens while you draw them
- **Replay**: watch the board draw itself from the first line, with the pauses cut out
- **Clean shapes**: hold the pen still at the end of a rough box, circle, triangle, line or arrow
- **Safe offline**: what you draw without a connection waits, and is sent when you are back
- **Games**, see below
- Notes, undo and redo, zoom, save as a picture, mouse, touch and keyboard

## Games

- **Blind sheets**: everyone draws one part of a picture and nobody sees the rest. Then the sheets drop onto each other.
- **Guess it**: one draws a secret word, the others race to guess it.
- **Match it**: copy a picture using inks that mix where they cross. Alone or together, scored out of 100.
- **Today's picture**: one Match it round a day, the same for everyone.
- **One line**: a perfect circle, a straight line, a cat from memory.

The two o's of the logo are eyes. They follow the pen, and shut while nobody may peek. Every ink has its own note.

## How it works

Each board is one [Cloudflare Durable Object](https://developers.cloudflare.com/durable-objects/): a tiny server with its own SQLite database. Everyone on the board holds a WebSocket to it. It sleeps while nobody draws.

Only three things can happen to a board: `put` (add a line or a note), `set` (move it or change its text) and `gone` (erase it, or bring it back). Doing one twice changes nothing, so after a lost connection the browser simply sends again whatever was not confirmed. Undo is the opposite op, and replay works because nothing is really deleted.

The rules of the games are pure functions in `src/shared/game.ts`. The server runs them for friends and the browser runs the same file when you play alone. Secrets stay on the server: hidden sheets and the word are never sent early, so there is nothing to peek at.

A line in progress is only passed on, never saved. The finished line is.

| Where | What |
| --- | --- |
| `src/shared/protocol.ts` | The messages, and the checks on everything that arrives |
| `src/server/room.ts` | One board: people, saving, passing messages on |
| `src/shared/game.ts` | The rules of the games |
| `src/client/play.ts` | Runs a game on screen |
| `src/client/doc.ts` | The board as data, and undo |
| `src/client/sync.ts` | The queue, reconnecting, catching up |
| `src/client/films.ts` | The WebGL shader that stacks the sheets and mixes the inks |
| `src/client/table.ts` | People, notes, camera and motion |
| `src/client/hand.ts`, `shapes.ts` | Mouse, touch, keyboard, clean shapes |

You are recognised by a random key in your browser. The server only shows others a hash of it.

## Run it

```sh
npm install
npm run dev      # http://127.0.0.1:4601
npm test
npm run deploy   # needs a Cloudflare account
```
