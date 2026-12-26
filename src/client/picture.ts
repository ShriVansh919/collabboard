/** Saves the board as a PNG: the same inks, on white, cut to what is on it. */
import { colorOf, paint } from './films.ts';
import type { Table } from './table.ts';

export async function picture(table: Table, title: string) {
  const box = table.extent();
  if (!box) return false;
  const edge = 60, [x, y, w, h] = [box[0] - edge, box[1] - edge, box[2] + edge * 2, box[3] + edge * 2], k = Math.min(2, 8000 / Math.max(w, h));
  const make = () => { const c = Object.assign(document.createElement('canvas'), { width: Math.ceil(w * k), height: Math.ceil(h * k) }).getContext('2d')!; c.setTransform(k, 0, 0, k, -x * k, -y * k); return c; };
  const out = make();
  out.fillStyle = '#fff'; out.fillRect(x, y, w, h);
  await document.fonts.load('650 18px Mona');
  for (const g of table.present()) {
    if (!g.on) continue; // a hidden sheet stays out of the picture
    const film = make(), color = colorOf(g.ink);
    for (const l of table.lines.values()) if (l.by === g.id && !l.dying) paint(film, l, color);
    for (const n of table.notes.values()) if (n.by === g.id && !n.gone) { film.globalAlpha = 0.34; film.fillStyle = color; film.beginPath(); film.roundRect(n.x, n.y, n.w, n.h, 4); film.fill(); film.globalAlpha = 1; }
    out.save(); out.setTransform(1, 0, 0, 1, 0, 0); out.globalCompositeOperation = 'multiply'; out.drawImage(film.canvas, 0, 0); out.restore();
  }
  out.fillStyle = '#2b1035'; out.font = '650 18.5px Mona'; out.textBaseline = 'top'; out.letterSpacing = '-0.22px';
  for (const n of table.notes.values()) {
    if (n.gone || table.guests.get(n.by)?.on === false) continue;
    // Ask the page itself where each line of the note breaks.
    const p = n.el.firstElementChild as HTMLElement, node = p.firstChild, text = n.text;
    let row = '', top = NaN, line = 0;
    const put = () => { if (row.trim()) out.fillText(row.trim(), n.x + 16, n.y + 16 + line * 22.6); };
    if (node) for (let i = 0; i < text.length; i++) {
      const r = document.createRange();
      r.setStart(node, i); r.setEnd(node, i + 1);
      const at = r.getBoundingClientRect().top;
      if (text[i] !== '\n' && Number.isFinite(top) && at > top + 2) { put(); row = ''; line++; }
      if (text[i] !== '\n') top = at;
      row += text[i] === '\n' ? ' ' : text[i];
    }
    put();
  }
  const blob = await new Promise<Blob | null>((r) => out.canvas.toBlob(r, 'image/png'));
  if (!blob) return false;
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'CollabBoard'}.png` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return true;
}
