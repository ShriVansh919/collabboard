/** Draws the board. Every person has a film of their own; one shader looks down through all of them and multiplies the inks it meets. */
import { INKS } from '../shared/protocol.ts';
import type { Pt } from './letters.ts';

export interface Line {
  id: string; by: string; x: number; y: number; w: number; soft: boolean; fill: boolean; p: Pt[];
  /** 0 to 1: fades in and out with undo and the eraser. */ k: number; dying: boolean;
  /** Still growing under somebody's pen. */ live: boolean;
  /** Points already on the film, and whether the whole line must be painted again. */ drawn: number; redo: boolean;
  tx: number; ty: number;
}
export interface Cam { x: number; y: number; z: number }
export interface FilmNote { by: string; x: number; y: number; w: number; h: number; sx: number; sy: number; scale: number; k: number; resting: boolean }
type Box = [number, number, number, number];

/** Ink is painted a little past the edges of the screen, so moving the board has something to slide in. */
const PAD = 110, DRIFT = 80;
const REAL = 6, TITLE = 4, ALL = REAL + TITLE, MOVING = 12;
export const FILMS = { REAL, TITLE, ALL };
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** Run a line through a 2D canvas as one smooth path. */
export function trace(c: CanvasRenderingContext2D, p: Pt[]) {
  const last = p[p.length - 1];
  c.beginPath();
  c.moveTo(p[0][0], p[0][1]);
  if (p.length < 3) c.lineTo(last[0] + 0.01, last[1]);
  else {
    for (let i = 1; i < p.length - 1; i++) c.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
    c.lineTo(last[0], last[1]);
  }
}
/** Film marker: flat colour, with the ink gathered along both edges of a thick line. */
export function paint(c: CanvasRenderingContext2D, l: Pick<Line, 'x' | 'y' | 'w' | 'soft' | 'fill' | 'p' | 'k'>, color: string) {
  c.save();
  c.translate(l.x, l.y);
  c.lineCap = c.lineJoin = 'round';
  c.globalCompositeOperation = 'multiply';
  c.strokeStyle = c.fillStyle = color;
  if (l.fill) {
    trace(c, l.p); c.closePath();
    c.globalAlpha = l.k * 0.74; c.fill();
    c.globalAlpha = l.k * 0.35; c.lineWidth = 2.5; c.stroke();
    return c.restore();
  }
  c.globalAlpha = l.k * (l.soft ? 0.74 : 0.95);
  c.lineWidth = l.w;
  trace(c, l.p);
  c.stroke();
  if (l.w > 20) { c.globalCompositeOperation = 'destination-out'; c.globalAlpha = 0.14 * l.k; c.lineWidth = l.w - 5; c.stroke(); }
  c.restore();
}

const SHADER = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform vec2 uSize; uniform mat3 uInv[${ALL}]; uniform vec3 uInk[${ALL}]; uniform vec4 uFilm[${ALL}]; uniform vec2 uShift[${TITLE}]; uniform vec3 uSlide[${REAL}];
uniform sampler2D uT0, uT1, uT2, uT3, uT4, uT5, uWord; uniform int uNotes; uniform vec4 uNote[${MOVING}]; uniform vec3 uNoteR[${MOVING}];
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
vec4 ink(int i, vec2 u) { return i == 0 ? texture(uT0, u) : i == 1 ? texture(uT1, u) : i == 2 ? texture(uT2, u) : i == 3 ? texture(uT3, u) : i == 4 ? texture(uT4, u) : texture(uT5, u); }
float band(float x, float a, float b, float s) { return smoothstep(a - s, a, x) * (1. - smoothstep(b, b + s, x)); }
void main() {
  vec2 p = vec2(uv.x, 1. - uv.y) * uSize - uSize * .5;
  vec2 g = (uv - vec2(.5, .55)) * vec2(1., 1.12);
  vec3 col = mix(vec3(1.), vec3(.915, .94, .86), smoothstep(.28, .86, length(g)));
  for (int i = 0; i < ${ALL}; i++) {
    float k = uFilm[i].x, see = uFilm[i].y, there = uFilm[i].w; if (there < .003) continue;
    vec3 h = uInv[i] * vec3(p, 1.); vec2 q = h.xy / h.z, u = q / uSize + .5;            // where this pixel lands on film i
    float d = box(q, uSize * .5, 16. * min(1., k * 4.)), w = max(fwidth(d), .001), in_ = k < .001 ? 1. : clamp(.5 - d / w, 0., 1.);
    if (in_ <= 0.) continue;
    vec3 t = vec3(1.);
    if (i < ${REAL}) {
      // The ink may have been painted a moment ago, for another view: slide it to where it belongs now.
      vec2 v = (q * uSlide[i].z + uSlide[i].xy) / (uSize + ${2 * PAD}.) + .5; vec4 c = ink(i, v) * step(0., min(min(v.x, v.y), min(1. - v.x, 1. - v.y))); t = mix(t, c.rgb + 1. - c.a, see);
      for (int n = 0; n < uNotes; n++) if (int(uNoteR[n].z) == i) t *= mix(vec3(1.), uInk[i], .34 * clamp(.5 - box(q - uNote[n].xy, uNote[n].zw, 4. * uNoteR[n].x) / max(w, 1.), 0., 1.) * uNoteR[n].y * see);
    } else if (uFilm[i].z > .003) t = mix(t, uInk[i], texture(uWord, u - uShift[i - ${REAL}])[i - ${REAL}] * uFilm[i].z);
    if (k > .001) {
      float s = u.x * .94 + u.y * .34, gloss = band(s, .60, .66, .10) * .8 + band(s, .90, .92, .04) * .55, rim = smoothstep(-2.4 * w - 1., -.4, d);
      t *= mix(vec3(1.), mix(vec3(1.), uInk[i], .135 * (1. - gloss)) * mix(vec3(1.), uInk[i], rim * .55), min(1., k * 1.6));
    }
    col *= mix(vec3(1.), t, in_ * there);
  }
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
  o = vec4(col, 1);
}`;
const CORNERS = '#version 300 es\nout vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0,1);}';

/** The CSS transform of a film, turned round: from the screen back to the film. */
function inverse(css: string) {
  const m = new DOMMatrix(css), [a, b, c, d, e, f, g, h, i] = [m.m11, m.m21, m.m41, m.m12, m.m22, m.m42, m.m14, m.m24, m.m44];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C);
  return [A, B, C, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d].map((v) => v * k);
}

const plain: CanvasRenderingContext2DSettings = { willReadFrequently: true }; // keep these in ordinary memory: handing them to WebGL is then much quicker, above all in Firefox
/** The ink on one film. Finished lines stay painted; only the bit around a moving pen is sent to the graphics chip again. */
class Ink {
  done = document.createElement('canvas').getContext('2d', plain)!;
  /** The view it was painted for. */ cam: Cam = { x: 0, y: 0, z: 1 };
  key = '';
  look = '';
  has = new Set<Line>();
  empty = true;
  constructor(private films: Films, private unit: number, public tex: WebGLTexture) {}

  draw(now: Cam, ver: number, camVer: number, lines: Line[], notes: FilmNote[], color: string) {
    const { W, H, d, gl } = this.films, w = Math.round((W + 2 * PAD) * d), h = Math.round((H + 2 * PAD) * d), look = [ver, w, h, color].join(), key = `${look},${camVer}`, c = this.done;
    let fresh = key !== this.key;
    if (fresh && look === this.look && this.key) {
      // Only the view moved. Keep sliding the old picture until it runs out or everything stands still.
      const old = this.cam, far = Math.max(Math.abs(now.x - old.x), Math.abs(now.y - old.y)) * now.z > DRIFT || now.z / old.z < 0.84 || now.z / old.z > 1.3;
      if ((this.films.moving && !far) || this.films.spent) fresh = false;
      else this.films.spent = true;
    }
    if (fresh) this.cam = { x: now.x, y: now.y, z: now.z };
    const cam = this.cam, z = cam.z * d;
    const place = (t: CanvasRenderingContext2D, dx = 0, dy = 0) => t.setTransform(z, 0, 0, z, w / 2 - cam.x * z - dx, h / 2 - cam.y * z - dy);
    let dirty: Box | null = null, sent = false;
    const live: Line[] = [];
    const grow = (l: Line, from: number) => {
      const r = l.w / 2 + 3 / z;
      for (let i = Math.max(0, from); i < l.p.length; i++) {
        const x = (l.p[i][0] + l.x - cam.x) * z + w / 2, y = (l.p[i][1] + l.y - cam.y) * z + h / 2, e = r * z;
        dirty = dirty ? [Math.min(dirty[0], x - e), Math.min(dirty[1], y - e), Math.max(dirty[2], x + e), Math.max(dirty[3], y + e)] : [x - e, y - e, x + e, y + e];
      }
    };
    if (fresh) {
      this.key = key; this.look = look; this.has.clear();
      if (c.canvas.width !== w || c.canvas.height !== h) { c.canvas.width = w; c.canvas.height = h; } else { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); }
    }
    place(c);
    for (const l of lines) {
      if (l.live) { live.push(l); if (fresh || l.redo) grow(l, 0); else if (l.drawn < l.p.length) grow(l, l.drawn - 3); continue; }
      if (this.has.has(l)) continue;
      paint(c, l, color);
      this.has.add(l);
      if (!fresh) grow(l, 0);
    }
    if (fresh) {
      for (const n of notes) if (n.resting) { c.globalAlpha = 0.34; c.fillStyle = color; c.beginPath(); c.roundRect(n.x, n.y, n.w, n.h, 4); c.fill(); c.globalAlpha = 1; }
      const nothing = !lines.length && !notes.length;
      if (!nothing || !this.empty) {
        gl.activeTexture(gl.TEXTURE0 + this.unit); gl.bindTexture(gl.TEXTURE_2D, this.tex);
        if (nothing) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c.canvas);
        this.empty = nothing; sent = true;
      }
    }
    if (dirty) {
      const [x0, y0, x1, y1] = [Math.max(0, Math.floor(dirty[0])), Math.max(0, Math.floor(dirty[1])), Math.min(w, Math.ceil(dirty[2])), Math.min(h, Math.ceil(dirty[3]))];
      if (x1 > x0 && y1 > y0) {
        const p = this.films.patch;
        p.canvas.width = x1 - x0; p.canvas.height = y1 - y0;
        p.drawImage(c.canvas, -x0, -y0);
        place(p, x0, y0);
        for (const l of live) paint(p, l, color);
        gl.activeTexture(gl.TEXTURE0 + this.unit); gl.bindTexture(gl.TEXTURE_2D, this.tex);
        if (this.empty) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c.canvas); this.empty = false; }
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, gl.RGBA, gl.UNSIGNED_BYTE, p.canvas);
        sent = true;
      }
    }
    for (const l of lines) { l.drawn = l.p.length; l.redo = false; }
    return sent;
  }
}

export interface FilmState { slot: number; css: string; k: number; see: number; word: number; there: number; color: string; shift: Pt }

export class Films {
  W = 1; H = 1; d = 1;
  gl: WebGL2RenderingContext;
  patch = document.createElement('canvas').getContext('2d', plain)!;
  /** Whether a whole film was already repainted this frame, only because the view moved. */ spent = false;
  moving = false;
  inks: Ink[];
  #u = new Map<string, WebGLUniformLocation | null>();
  #program: WebGLProgram;
  #word: WebGLTexture;
  #last = '';
  /** The holes in the two o's of the title, where its eyes go. */ eyes: { x: number; y: number; r: number; film: number }[] = [];

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    const pr = (this.#program = gl.createProgram());
    for (const [t, s] of [[gl.VERTEX_SHADER, CORNERS], [gl.FRAGMENT_SHADER, SHADER]] as const) {
      const x = gl.createShader(t)!;
      gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(pr, x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x));
    }
    gl.linkProgram(pr); gl.useProgram(pr);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const texture = (n: number) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.uniform1i(this.#at(n < REAL ? `uT${n}` : 'uWord'), n);
      return t;
    };
    this.inks = Array.from({ length: REAL }, (_, i) => new Ink(this, i, texture(i)));
    this.#word = texture(REAL);
  }
  #at(name: string) { if (!this.#u.has(name)) this.#u.set(name, this.gl.getUniformLocation(this.#program, name)); return this.#u.get(name)!; }
  size(W: number, H: number) {
    this.W = W; this.H = H;
    this.d = Math.min(devicePixelRatio || 1, W * H > 1.6e6 ? 1.5 : 2);
    this.canvas.width = Math.round(W * this.d); this.canvas.height = Math.round(H * this.d);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.#last = '';
  }
  /** The title, one colour channel per film. */
  word() {
    const { W, H, d, gl } = this, small = W <= 760, size = small ? W * 0.265 : Math.min(W * 0.141, H * 0.3), gap = -0.092 * size, whose = [0, 1, 2, 3, 0, 2, 1, 3, 0, 1, 2];
    const w = Math.round(W * d), h = Math.round(H * d), out = new Uint8ClampedArray(w * h * 4), canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), c = canvas.getContext('2d', { willReadFrequently: true })!;
    c.font = `900 ${size}px Mona`; c.fontStretch = 'expanded';
    const at: [string, number, number][] = [];
    this.eyes = [];
    (small ? ['Collab', 'Board'] : ['CollabBoard']).forEach((row, j) => {
      const wide = [...row].map((ch) => c.measureText(ch).width + gap);
      let x = (W - wide.reduce((a, b) => a + b) + gap) / 2;
      [...row].forEach((ch, n) => {
        const y = H * (small ? 0.36 : 0.415) + size * (small ? j * 0.86 : 0.36), m = c.measureText(ch);
        if (ch === 'o') this.eyes.push({ x: x + (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, y: y - (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2, r: size * 0.062, film: whose[at.length] });
        at.push([ch, x, y]); x += wide[n];
      });
    });
    for (let i = 0; i < TITLE; i++) {
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); c.setTransform(d, 0, 0, d, 0, 0);
      at.forEach(([ch, x, y], n) => whose[n] === i && c.fillText(ch, x, y));
      const px = c.getImageData(0, 0, w, h).data;
      for (let n = i, m = 3; m < px.length; n += 4, m += 4) out[n] = px[m];
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.activeTexture(gl.TEXTURE0 + REAL); gl.bindTexture(gl.TEXTURE_2D, this.#word);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, new ImageData(out, w, h));
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.#last = '';
  }
  draw(cam: Cam, films: FilmState[], moving: (FilmNote & { slot: number })[], inked: boolean) {
    const { gl, W, H } = this;
    const inv = new Float32Array(ALL * 9), hue = new Float32Array(ALL * 3), film = new Float32Array(ALL * 4), shift = new Float32Array(TITLE * 2), note = new Float32Array(MOVING * 4), noteR = new Float32Array(MOVING * 3), slide = new Float32Array(REAL * 3);
    this.inks.forEach((i, n) => slide.set([(cam.x - i.cam.x) * i.cam.z, (cam.y - i.cam.y) * i.cam.z, i.cam.z / cam.z], n * 3));
    this.spent = false;
    for (const f of films) {
      const flat = f.css === 'none';
      inv.set(flat ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : inverse(f.css), f.slot * 9);
      hue.set(rgb(f.color), f.slot * 3);
      film.set([flat ? 0 : Math.min(1.2, Math.max(0.001, f.k)), f.see, f.word, f.there], f.slot * 4);
      if (f.slot >= REAL && f.word > 0.003) shift.set([f.shift[0] / W, f.shift[1] / H], (f.slot - REAL) * 2);
    }
    moving = moving.slice(-MOVING);
    moving.forEach((n, i) => {
      note.set([n.sx - W / 2, n.sy - H / 2, (n.w / 2) * n.scale, (n.h / 2) * n.scale], i * 4);
      noteR.set([n.scale, Math.min(1, n.k * 2), n.slot], i * 3);
    });
    // Nothing moved: leave the last picture up and let the computer rest.
    const now = [inv, hue, film, shift, note, noteR, slide].map((a) => a.join()).join('|') + moving.length;
    if (now === this.#last && !inked) return;
    this.#last = now;
    gl.uniform2f(this.#at('uSize'), W, H);
    gl.uniformMatrix3fv(this.#at('uInv'), false, inv); gl.uniform3fv(this.#at('uInk'), hue); gl.uniform4fv(this.#at('uFilm'), film); gl.uniform2fv(this.#at('uShift'), shift); gl.uniform3fv(this.#at('uSlide'), slide);
    gl.uniform1i(this.#at('uNotes'), moving.length); gl.uniform4fv(this.#at('uNote'), note); gl.uniform3fv(this.#at('uNoteR'), noteR);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
export const colorOf = (ink: number) => INKS[ink]?.color ?? INKS[0].color;
export const MOST_MOVING = MOVING;
