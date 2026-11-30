// GALETHIEF — build program (program/v1). Node 22, standard library only.
//   node main.ts <outDir>        (or MAKEFUN_OUTPUT_DIR, or /output)
// Copies game/ into the output dir, renders four seeded screenshots with
// the real Sim.step + render.js onto a software canvas, runs a 180 s bot
// playtest, and writes dossier.json with buildDossier from
// vendor/makefun-game.ts. No clock, no Math.random, no network: two runs
// write byte-identical output.
import { buildDossier } from './vendor/makefun-game.ts';
import { createHash } from 'node:crypto';
import {
  chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync,
  rmSync, statSync, writeFileSync
} from 'node:fs';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { createContext, runInContext } from 'node:vm';

const SEED = 1130;
const CANVAS_W = 1280;
const CANVAS_H = 480;
const SS = 4; // vertical supersampling factor
const PNG_MAX = 262144;

// ---------------------------------------------------------------- CRC32

const CRC_TABLE: number[] = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE.push(c >>> 0);
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

// Paeth predictor, as the PNG spec defines it.
function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

// Encode raw RGB rows (width * 3 bytes each) as a PNG with per-row
// adaptive filtering and maximum deflate. Deterministic.
function encodePngRgb(width: number, height: number, rgb: Uint8Array): Uint8Array {
  const stride = width * 3;
  const raw = new Uint8Array(height * (stride + 1));
  const prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const row = rgb.subarray(y * stride, (y + 1) * stride);
    let bestType = 0;
    let bestScore = Infinity;
    let bestRow: Uint8Array | null = null;
    for (let type = 0; type < 5; type++) {
      const filtered = new Uint8Array(stride);
      for (let x = 0; x < stride; x++) {
        const left = x >= 3 ? row[x - 3]! : 0;
        const up = prev[x]!;
        const upLeft = x >= 3 ? prev[x - 3]! : 0;
        let v = row[x]!;
        if (type === 1) v = (v - left) & 0xff;
        else if (type === 2) v = (v - up) & 0xff;
        else if (type === 3) v = (v - ((left + up) >> 1)) & 0xff;
        else if (type === 4) v = (v - paeth(left, up, upLeft)) & 0xff;
        filtered[x] = v;
      }
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const s = filtered[x]!;
        score += s < 128 ? s : 256 - s;
      }
      if (score < bestScore) { bestScore = score; bestType = type; bestRow = filtered; }
    }
    raw[y * (stride + 1)] = bestType;
    raw.set(bestRow!, y * (stride + 1) + 1);
    prev.set(row);
  }
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width);
  iv.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  const idat = deflateSync(raw, { level: 9 });
  return concatBytes([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', new Uint8Array(idat.buffer, idat.byteOffset, idat.byteLength)),
    pngChunk('IEND', new Uint8Array(0))
  ]);
}

// Indexed-color fallback: quantize to the 216 web-safe colors.
function encodePngPalette(width: number, height: number, rgb: Uint8Array): Uint8Array {
  const stride = width;
  const indexed = new Uint8Array(width * height);
  const palette = new Uint8Array(216 * 3);
  for (let i = 0; i < 216; i++) {
    palette[i * 3] = Math.floor(i / 36) * 51;
    palette[i * 3 + 1] = Math.floor((i % 36) / 6) * 51;
    palette[i * 3 + 2] = (i % 6) * 51;
  }
  for (let p = 0; p < width * height; p++) {
    const r = Math.round(rgb[p * 3]! / 51);
    const g = Math.round(rgb[p * 3 + 1]! / 51);
    const b = Math.round(rgb[p * 3 + 2]! / 51);
    indexed[p] = r * 36 + g * 6 + b;
  }
  const raw = new Uint8Array(height * (stride + 1));
  const prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const row = indexed.subarray(y * stride, (y + 1) * stride);
    let bestType = 0;
    let bestScore = Infinity;
    let bestRow: Uint8Array | null = null;
    for (let type = 0; type < 5; type++) {
      const filtered = new Uint8Array(stride);
      for (let x = 0; x < stride; x++) {
        const left = x >= 1 ? row[x - 1]! : 0;
        const up = prev[x]!;
        const upLeft = x >= 1 ? prev[x - 1]! : 0;
        let v = row[x]!;
        if (type === 1) v = (v - left) & 0xff;
        else if (type === 2) v = (v - up) & 0xff;
        else if (type === 3) v = (v - ((left + up) >> 1)) & 0xff;
        else if (type === 4) v = (v - paeth(left, up, upLeft)) & 0xff;
        filtered[x] = v;
      }
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const s = filtered[x]!;
        score += s < 128 ? s : 256 - s;
      }
      if (score < bestScore) { bestScore = score; bestType = type; bestRow = filtered; }
    }
    raw[y * (stride + 1)] = bestType;
    raw.set(bestRow!, y * (stride + 1) + 1);
    prev.set(row);
  }
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width);
  iv.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 3; // indexed color
  const idat = deflateSync(raw, { level: 9 });
  return concatBytes([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('PLTE', palette),
    pngChunk('IDAT', new Uint8Array(idat.buffer, idat.byteOffset, idat.byteLength)),
    pngChunk('IEND', new Uint8Array(0))
  ]);
}

// ---------------------------------------------------------------- software canvas

type Pt = [number, number];

interface PathSub { pts: Pt[]; closed: boolean; }

function parseColor(s: string): [number, number, number, number] {
  if (s.startsWith('#')) {
    const h = s.slice(1);
    if (h.length === 6) {
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
    }
    if (h.length === 3) {
      return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), 1];
    }
  }
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  return [0, 0, 0, 1];
}

class SoftCanvas {
  width: number;
  height: number;
  devH: number;
  pixels: Uint8ClampedArray;
  ctx: SoftCtx;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.devH = height * SS;
    this.pixels = new Uint8ClampedArray(width * this.devH * 4);
    for (let i = 0; i < this.pixels.length; i += 4) this.pixels[i + 3] = 255;
    this.ctx = new SoftCtx(this);
  }

  // Average each column of SS device rows into one output row.
  toRgb(): Uint8Array {
    const out = new Uint8Array(this.width * this.height * 3);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        let r = 0, g = 0, b = 0;
        for (let s = 0; s < SS; s++) {
          const idx = ((y * SS + s) * this.width + x) * 4;
          r += this.pixels[idx]!;
          g += this.pixels[idx + 1]!;
          b += this.pixels[idx + 2]!;
        }
        const o = (y * this.width + x) * 3;
        out[o] = Math.round(r / SS);
        out[o + 1] = Math.round(g / SS);
        out[o + 2] = Math.round(b / SS);
      }
    }
    return out;
  }

  toPng(): Uint8Array {
    const rgb = this.toRgb();
    const png = encodePngRgb(this.width, this.height, rgb);
    if (png.length <= PNG_MAX) return png;
    return encodePngPalette(this.width, this.height, rgb);
  }
}

interface SavedState {
  m: number[];
  fill: string;
  stroke: string;
  lw: number;
  alpha: number;
  dash: number[];
}

class SoftCtx {
  canvas: SoftCanvas;
  // fields declared before the constructor, per the design note.
  m: number[];
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  globalAlpha: number;
  dash: number[];
  stack: SavedState[];
  path: PathSub[];
  cur: Pt | null;
  subStart: Pt | null;

  constructor(canvas: SoftCanvas) {
    this.canvas = canvas;
    this.m = [1, 0, 0, 1, 0, 0];
    this.fillStyle = '#000000';
    this.strokeStyle = '#000000';
    this.lineWidth = 1;
    this.globalAlpha = 1;
    this.dash = [];
    this.stack = [];
    this.path = [];
    this.cur = null;
    this.subStart = null;
  }

  save(): void {
    this.stack.push({
      m: this.m.slice(), fill: this.fillStyle, stroke: this.strokeStyle,
      lw: this.lineWidth, alpha: this.globalAlpha, dash: this.dash.slice()
    });
  }

  restore(): void {
    const s = this.stack.pop();
    if (!s) return;
    this.m = s.m;
    this.fillStyle = s.fill;
    this.strokeStyle = s.stroke;
    this.lineWidth = s.lw;
    this.globalAlpha = s.alpha;
    this.dash = s.dash;
  }

  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.m = [a, b, c, d, e, f];
  }

  translate(x: number, y: number): void {
    const m = this.m;
    this.m = [m[0], m[1], m[2], m[3], m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }

  rotate(a: number): void {
    const cos = Math.cos(a), sin = Math.sin(a);
    const m = this.m;
    this.m = [
      m[0] * cos + m[2] * sin, m[1] * cos + m[3] * sin,
      m[0] * -sin + m[2] * cos, m[1] * -sin + m[3] * cos,
      m[4], m[5]
    ];
  }

  scale(x: number, y: number): void {
    const m = this.m;
    this.m = [m[0] * x, m[1] * x, m[2] * y, m[3] * y, m[4], m[5]];
  }

  setLineDash(d: number[]): void { this.dash = d.slice(); }

  // User space -> device pixels (y supersampled).
  xform(x: number, y: number): Pt {
    const m = this.m;
    return [m[0] * x + m[2] * y + m[4], (m[1] * x + m[3] * y + m[5]) * SS];
  }

  beginPath(): void {
    this.path = [];
    this.cur = null;
    this.subStart = null;
  }

  moveTo(x: number, y: number): void {
    const p = this.xform(x, y);
    this.path.push({ pts: [p], closed: false });
    this.cur = p;
    this.subStart = p;
  }

  lineTo(x: number, y: number): void {
    const p = this.xform(x, y);
    if (this.path.length === 0) { this.moveTo(x, y); return; }
    this.path[this.path.length - 1]!.pts.push(p);
    this.cur = p;
  }

  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void {
    if (!this.cur) { this.moveTo(cx, cy); }
    const from = this.cur!;
    const end = this.xform(x, y);
    const ctrl = this.xform(cx, cy);
    const sub = this.path[this.path.length - 1]!;
    for (let i = 1; i <= 12; i++) {
      const t = i / 12;
      const mt = 1 - t;
      sub.pts.push([
        mt * mt * from[0] + 2 * mt * t * ctrl[0] + t * t * end[0],
        mt * mt * from[1] + 2 * mt * t * ctrl[1] + t * t * end[1]
      ]);
    }
    this.cur = end;
  }

  arc(x: number, y: number, r: number, start: number, end: number): void {
    const span = end - start;
    const n = Math.max(8, Math.ceil(Math.abs(span) / 0.12));
    for (let i = 0; i <= n; i++) {
      const a = start + span * (i / n);
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      if (i === 0 && this.cur && Math.abs(this.cur[0] - this.xform(px, py)[0]) < 0.01) continue;
      if (i === 0 && this.path.length > 0 && this.cur) this.lineTo(px, py);
      else if (i === 0) this.moveTo(px, py);
      else this.lineTo(px, py);
    }
  }

  rect(x: number, y: number, w: number, h: number): void {
    this.moveTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x + w, y + h);
    this.lineTo(x, y + h);
    this.closePath();
  }

  closePath(): void {
    const sub = this.path[this.path.length - 1];
    if (sub) sub.closed = true;
    if (this.subStart) this.cur = this.subStart;
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    this.beginPath();
    this.rect(x, y, w, h);
    this.fill();
  }

  // Non-zero winding fill over the current path.
  fill(): void {
    const [r, g, b, a] = parseColor(this.fillStyle);
    const alpha = a * this.globalAlpha;
    if (alpha <= 0) return;
    const cv = this.canvas;
    const W = cv.width, H = cv.devH;
    for (const sub of this.path) {
      const pts = sub.pts;
      if (pts.length < 2) continue;
      let minY = Infinity, maxY = -Infinity;
      for (const p of pts) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
      const y0 = Math.max(0, Math.floor(minY));
      const y1 = Math.min(H - 1, Math.ceil(maxY));
      const edges: { x1: number; y1: number; x2: number; y2: number }[] = [];
      const n = pts.length;
      const count = sub.closed ? n : n - 1;
      for (let i = 0; i < count; i++) {
        const p1 = pts[i]!;
        const p2 = pts[(i + 1) % n]!;
        if (p1[1] === p2[1]) continue;
        edges.push({ x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1] });
      }
      for (let y = y0; y <= y1; y++) {
        const yc = y + 0.5;
        const xs: { x: number; dir: number }[] = [];
        for (const e of edges) {
          if ((e.y1 <= yc && e.y2 > yc) || (e.y2 <= yc && e.y1 > yc)) {
            const t = (yc - e.y1) / (e.y2 - e.y1);
            xs.push({ x: e.x1 + t * (e.x2 - e.x1), dir: e.y2 > e.y1 ? 1 : -1 });
          }
        }
        if (xs.length === 0) continue;
        xs.sort((p, q) => p.x - q.x);
        let winding = 0;
        for (let i = 0; i < xs.length; i++) {
          winding += xs[i]!.dir;
          if (winding !== 0 && i + 1 < xs.length) {
            const x0 = Math.max(0, Math.ceil(xs[i]!.x));
            const x1 = Math.min(W, Math.floor(xs[i + 1]!.x));
            for (let x = x0; x < x1; x++) {
              const idx = (y * W + x) * 4;
              const inv = 1 - alpha;
              cv.pixels[idx] = Math.round(r * alpha + cv.pixels[idx]! * inv);
              cv.pixels[idx + 1] = Math.round(g * alpha + cv.pixels[idx + 1]! * inv);
              cv.pixels[idx + 2] = Math.round(b * alpha + cv.pixels[idx + 2]! * inv);
              cv.pixels[idx + 3] = 255;
            }
          }
        }
      }
    }
  }

  stroke(): void {
    const [r, g, b, a] = parseColor(this.strokeStyle);
    const alpha = a * this.globalAlpha;
    if (alpha <= 0) return;
    // Average device scale for the line width.
    const sx = Math.sqrt(this.m[0] * this.m[0] + this.m[1] * this.m[1]);
    const sy = Math.sqrt(this.m[2] * this.m[2] + this.m[3] * this.m[3]) * SS;
    const hw = (this.lineWidth * (sx + sy) / 2) / 2;
    const cv = this.canvas;
    const W = cv.width, H = cv.devH;
    const dash = this.dash;
    const strokeSeg = (p1: Pt, p2: Pt): void => {
      const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 0.001) return;
      const nx = -dy / len * hw, ny = dx / len * hw;
      const quad: Pt[] = [
        [p1[0] + nx, p1[1] + ny], [p2[0] + nx, p2[1] + ny],
        [p2[0] - nx, p2[1] - ny], [p1[0] - nx, p1[1] - ny]
      ];
      // Fill the quad with the same winding filler.
      const saved = this.path;
      this.path = [{ pts: quad, closed: true }];
      const keepFill = this.fillStyle;
      this.fillStyle = this.strokeStyle;
      const keepAlpha = this.globalAlpha;
      this.globalAlpha = alpha;
      this.fillRaw(r, g, b);
      this.fillStyle = keepFill;
      this.globalAlpha = keepAlpha;
      this.path = saved;
    };
    for (const sub of this.path) {
      const pts = sub.pts;
      if (pts.length < 2) continue;
      const segs: [Pt, Pt][] = [];
      const n = pts.length;
      const count = sub.closed ? n : n - 1;
      for (let i = 0; i < count; i++) segs.push([pts[i]!, pts[(i + 1) % n]!]);
      if (dash.length === 0) {
        for (const s of segs) strokeSeg(s[0], s[1]);
      } else {
        let di = 0;
        let remain = dash[0]!;
        let on = true;
        for (const s of segs) {
          let [ax, ay] = s[0];
          const [bx, by] = s[1];
          let left = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
          while (left > 0.001) {
            const step = Math.min(remain, left);
            const t = step / Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
            const nx = ax + (bx - ax) * t;
            const ny = ay + (by - ay) * t;
            if (on) strokeSeg([ax, ay], [nx, ny]);
            ax = nx; ay = ny;
            left -= step;
            remain -= step;
            if (remain <= 0.001) {
              di = (di + 1) % dash.length;
              remain = dash[di]!;
              on = !on;
            }
          }
        }
      }
    }
  }

  // Fill the current path with an explicit color, bypassing fillStyle.
  fillRaw(r: number, g: number, b: number): void {
    const alpha = this.globalAlpha;
    const cv = this.canvas;
    const W = cv.width, H = cv.devH;
    for (const sub of this.path) {
      const pts = sub.pts;
      if (pts.length < 2) continue;
      let minY = Infinity, maxY = -Infinity;
      for (const p of pts) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
      const y0 = Math.max(0, Math.floor(minY));
      const y1 = Math.min(H - 1, Math.ceil(maxY));
      const edges: { x1: number; y1: number; x2: number; y2: number }[] = [];
      const n = pts.length;
      const count = sub.closed ? n : n - 1;
      for (let i = 0; i < count; i++) {
        const p1 = pts[i]!;
        const p2 = pts[(i + 1) % n]!;
        if (p1[1] === p2[1]) continue;
        edges.push({ x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1] });
      }
      for (let y = y0; y <= y1; y++) {
        const yc = y + 0.5;
        const xs: { x: number; dir: number }[] = [];
        for (const e of edges) {
          if ((e.y1 <= yc && e.y2 > yc) || (e.y2 <= yc && e.y1 > yc)) {
            const t = (yc - e.y1) / (e.y2 - e.y1);
            xs.push({ x: e.x1 + t * (e.x2 - e.x1), dir: e.y2 > e.y1 ? 1 : -1 });
          }
        }
        if (xs.length === 0) continue;
        xs.sort((p, q) => p.x - q.x);
        let winding = 0;
        for (let i = 0; i < xs.length; i++) {
          winding += xs[i]!.dir;
          if (winding !== 0 && i + 1 < xs.length) {
            const x0 = Math.max(0, Math.ceil(xs[i]!.x));
            const x1 = Math.min(W, Math.floor(xs[i + 1]!.x));
            for (let x = x0; x < x1; x++) {
              const idx = (y * W + x) * 4;
              const inv = 1 - alpha;
              cv.pixels[idx] = Math.round(r * alpha + cv.pixels[idx]! * inv);
              cv.pixels[idx + 1] = Math.round(g * alpha + cv.pixels[idx + 1]! * inv);
              cv.pixels[idx + 2] = Math.round(b * alpha + cv.pixels[idx + 2]! * inv);
              cv.pixels[idx + 3] = 255;
            }
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------- game loading

const BANNED = /\bMath\.random\b|\bDate\b|\bfetch\s*\(|https?:\/\//;

function listFiles(dir: string, base: string): string[] {
  const out: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const e of entries) {
    const rel = base ? base + '/' + e.name : e.name;
    if (e.isDirectory()) out.push(...listFiles(join(dir, e.name), rel));
    else if (e.isFile()) out.push(rel);
  }
  return out;
}

function clearDirContents(dir: string): void {
  mkdirSync(dir, { recursive: true });
  for (const e of readdirSync(dir)) {
    rmSync(join(dir, e), { recursive: true, force: true });
  }
}

// cpSync keeps the source modes, so a read-only repository would leave
// read-only copies behind that a later run into the same output dir could
// not clear. Normalize the copied tree to ordinary writable modes.
function chmodTree(dir: string): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { chmodTree(p); chmodSync(p, 0o755); }
    else if (e.isFile()) chmodSync(p, 0o644);
  }
}

function loadGame(repoRoot: string): any {
  const sandbox: any = { console };
  createContext(sandbox);
  const gameDir = join(repoRoot, 'game');
  for (const f of ['js/rng.js', 'js/data.js', 'js/font.js', 'js/world.js', 'js/sim.js', 'js/render.js']) {
    const code = readFileSync(join(gameDir, f), 'utf8');
    runInContext(code, sandbox, { filename: f });
  }
  return sandbox.Gale;
}

// ---------------------------------------------------------------- scenarios

function stepN(Gale: any, g: any, n: number, input: any): void {
  for (let i = 0; i < n; i++) Gale.simStep(g, 1 / 60, input || {});
}

function renderShot(Gale: any, g: any): Uint8Array {
  const canvas = new SoftCanvas(CANVAS_W, CANVAS_H);
  Gale.render(canvas.ctx, g);
  return canvas.toPng();
}

function startWave1(Gale: any): any {
  const g = Gale.createSim(SEED);
  Gale.simStep(g, 1 / 60, { enter: true });
  return g;
}

// 01 — sail: the MAGPIE under full sail on a beam reach, Haven and a
// compass rose in frame, wind streaks on the water.
function shotSail(Gale: any): Uint8Array {
  const g = startWave1(Gale);
  const haven = Gale.havenOf(g.world);
  // Start clear of Haven's shore, sail a beam reach across a fixed frame
  // that keeps the ship mid-frame, Haven below and a compass rose above.
  g.player.x = haven.x - 250;
  g.player.y = haven.y - 200;
  g.player.heading = -0.32;
  g.player.sail = 3;
  g.camera = { x: haven.x - 50, y: haven.y - 350 };
  stepN(Gale, g, 360, {});
  return renderShot(Gale, g);
}

// 02 — ledger: the crew roster open over the chart.
function shotLedger(Gale: any): Uint8Array {
  const g = startWave1(Gale);
  g.gold = 245;
  g.rations = 40;
  g.morale = 76;
  g.crew = 22;
  g.cargo = { RUM: 2, SPICE: 2, SILK: 3 };
  g.player.sail = 2;
  g.ui.roster = true;
  stepN(Gale, g, 5, {});
  return renderShot(Gale, g);
}

// 03 — horizon: a Corsair on the edge of sight, a Merchant far out (only
// in the lookout bar), the Haven fort on the horizon.
function shotHorizon(Gale: any): Uint8Array {
  const g = startWave1(Gale);
  const haven = Gale.havenOf(g.world);
  g.enemies = [];
  // Sail east past Haven: the Corsair sits 620px ahead at the right edge
  // of sight (clear of the island by 300px of sea), the Merchant 1300px
  // out shows only in the lookout bar, and Haven's fort rides the
  // bottom-right horizon.
  g.player.x = haven.x - 650;
  g.player.y = haven.y - 320;
  g.player.heading = 0;
  g.player.sail = 2;
  const corsair = Gale.makeShip('corsair', g.player.x + 620, g.player.y - 30, Math.PI);
  corsair.sail = 2;
  const merchant = Gale.makeShip('merchant', g.player.x + 1300, g.player.y + 120, Math.PI / 2);
  merchant.sail = 2;
  g.enemies = [corsair, merchant];
  stepN(Gale, g, 30, {});
  return renderShot(Gale, g);
}

// 04 — cannon: a Cutter at the starboard beam, aim held, gold fan, range
// ring, six dashed parabolas and the red lead marker.
function shotCannon(Gale: any): Uint8Array {
  const g = startWave1(Gale);
  const p = g.player;
  g.enemies = [];
  p.heading = -Math.PI / 2;
  p.sail = 2;
  p.speed = 55;
  const cutter = Gale.makeShip('cutter', p.x + 290, p.y, 0);
  cutter.sail = 2;
  g.enemies = [cutter];
  const aimWorld = { x: cutter.x, y: cutter.y };
  // One real volley, then 0.3 s of flight so the balls read mid-arc.
  Gale.simStep(g, 1 / 60, { aimWorld, fireStarboard: true });
  g.ui.showArc = true;
  stepN(Gale, g, 18, { aimWorld });
  g.ui.showArc = true;
  return renderShot(Gale, g);
}

// ---------------------------------------------------------------- bot playtest

// The bot takes a struck merchant first (a free prize, and one less ship
// holding the wave open), then the most wounded ship — a 1-hull cutter
// that gets away keeps the wave open forever.
function botTarget(Gale: any, g: any): any {
  let best: any = null, bestFrac = 2, bd = 1e9;
  // A struck merchant is a free prize and one less ship holding the wave
  // open: take her first, before chasing the next fight.
  for (const e of g.enemies) {
    if (!e.alive || !e.surrendered) continue;
    const d = Gale.dist(e.x, e.y, g.player.x, g.player.y);
    if (d < bd) { bd = d; best = e; }
  }
  if (best) return { enemy: best, dist: bd };
  for (const e of g.enemies) {
    if (!e.alive || e.surrendered) continue;
    // A fleeing ship far away is not worth a stern chase: it will either
    // be driven off the chart or come back into range on its own.
    const d0 = Gale.dist(e.x, e.y, g.player.x, g.player.y);
    if (e.fleeing && d0 > 600) continue;
    const frac = e.hull / e.maxHull;
    const d = d0;
    if (frac < bestFrac - 0.05 || (Math.abs(frac - bestFrac) <= 0.05 && d < bd)) {
      best = e; bestFrac = frac; bd = d;
    }
  }
  // If every target is a distant runner, take the nearest of them anyway.
  if (!best) {
    for (const e of g.enemies) {
      if (!e.alive || e.surrendered) continue;
      const d = Gale.dist(e.x, e.y, g.player.x, g.player.y);
      if (d < bd) { bd = d; best = e; }
    }
  }
  return { enemy: best, dist: bd };
}

function botInput(Gale: any, g: any): any {
  const input: any = {};
  const p = g.player;
  if (g.phase === 'title') { input.enter = true; return input; }
  if (g.phase === 'shop') {
    if (p.hull < 60 && g.gold >= 30) input.buy = '1';
    else if (g.rations < 40 && g.gold >= 12) input.buy = '3';
    else input.enter = true;
    return input;
  }
  if (g.phase !== 'sailing') return input;
  const near = botTarget(Gale, g);
  const enemy = near.enemy;
  if (enemy && enemy.surrendered) {
    // Close in to take the prize; no guns needed.
    const toPrize = Math.atan2(enemy.y - p.y, enemy.x - p.x);
    const diff = Gale.angleDiff(p.heading, toPrize);
    if (diff > 0.05) input.right = true;
    else if (diff < -0.05) input.left = true;
    if (p.sail < 3) input.sailUp = true;
    return input;
  }
  if (!enemy) { input.sailUp = p.sail < 3; return input; }
  const toEnemy = Math.atan2(enemy.y - p.y, enemy.x - p.x);
  const d = near.dist;
  // Close to 300px, then circle to keep the enemy on a beam: cannon
  // balls only bite in the last stretch of flight, so the bot fights
  // close. Once the enemy sits on a beam inside range, hold the course
  // and keep firing instead of turning away from the firing line.
  const beamP = p.heading - Math.PI / 2;
  const beamS = p.heading + Math.PI / 2;
  const aligned = Math.min(
    Math.abs(Gale.angleDiff(beamP, toEnemy)),
    Math.abs(Gale.angleDiff(beamS, toEnemy))
  ) < 20 * Math.PI / 180;
  let desired: number;
  if (aligned && d < 340) desired = p.heading;
  else if (d > 320) desired = toEnemy;
  else {
    const side = Gale.angleDiff(p.heading, toEnemy) >= 0 ? 1 : -1;
    desired = toEnemy + Math.PI / 2 * side;
  }
  // Never point closer than 52 degrees off the wind.
  const offWind = Math.abs(Gale.angleDiff(desired, g.wind.dir)) * 180 / Math.PI;
  if (offWind < 52) {
    const side = Gale.angleDiff(desired, g.wind.dir) >= 0 ? 1 : -1;
    desired = g.wind.dir + side * 52 * Math.PI / 180;
  }
  const diff = Gale.angleDiff(p.heading, desired);
  if (diff > 0.05) input.right = true;
  else if (diff < -0.05) input.left = true;
  const wf = Gale.windFactor(p.heading, g.wind.dir);
  if (wf > 0.3 && p.sail < 3) input.sailUp = true;
  if (wf <= 0.3 && p.sail > 1) input.sailDown = true;
  // Fire when the enemy sits near a beam inside close range.
  if (d < 320) {
    const tof = d / 380;
    const aimWorld = {
      x: enemy.x + Math.cos(enemy.heading) * enemy.speed * tof,
      y: enemy.y + Math.sin(enemy.heading) * enemy.speed * tof
    };
    input.aimWorld = aimWorld;
    const beamP = p.heading - Math.PI / 2;
    const beamS = p.heading + Math.PI / 2;
    const ma = Math.atan2(aimWorld.y - p.y, aimWorld.x - p.x);
    const dp = Math.abs(Gale.angleDiff(beamP, ma));
    const ds = Math.abs(Gale.angleDiff(beamS, ma));
    if (Math.min(dp, ds) < 25 * Math.PI / 180) {
      if (dp < ds) input.firePort = true;
      else input.fireStarboard = true;
    }
  }
  // Gust to close on a fleeing ship as well as to escape one.
  if (g.stolen >= 50 && (d < 450 || enemy.fleeing)) input.gust = true;
  if (g.stolen >= 40 && p.reload > 1) input.volley = true;
  return input;
}

function runPlaytest(Gale: any): any {
  const g = Gale.createSim(SEED);
  const steps = 180 * 60;
  for (let i = 0; i < steps; i++) {
    Gale.simStep(g, 1 / 60, botInput(Gale, g));
    if (g.phase === 'won' || g.phase === 'lost') break;
  }
  // The loop above is the whole playtest: 180 s at 1/60 s, or until the
  // game ends. Nothing here reads a clock, so the record is deterministic.
  const hits = g.stats.hits;
  const shots = g.stats.shotsFired;
  return {
    program: 'program/v1',
    seed: SEED,
    duration_s: 180,
    outcome: g.phase,
    waves_cleared: g.stats.wavesCleared,
    score: g.score,
    gold: g.gold,
    crew: g.crew,
    hull: Math.round(g.player.hull),
    shots_fired: shots,
    hits: hits,
    hit_rate: shots > 0 ? Math.round(hits / shots * 1000) / 1000 : 0,
    wind_stolen: Math.round(g.stats.windStolen),
    crates_picked: g.stats.cratesPicked,
    sunk: g.stats.sunk,
    captured: g.stats.captured,
    gust_used: g.stats.gustUsed,
    volley_used: g.stats.volleyUsed
  };
}

// ---------------------------------------------------------------- main

function main(): void {
  const repoRoot = resolve(process.argv[1] ? join(process.argv[1], '..') : '.');
  const outDir = resolve(process.argv[2] || process.env.MAKEFUN_OUTPUT_DIR || '/output');
  const gameDir = join(repoRoot, 'game');

  // The output directory itself is never deleted; only its contents.
  clearDirContents(outDir);

  // Banned-token scan over the shipped game files.
  const files = listFiles(gameDir, '');
  for (const f of files) {
    const text = readFileSync(join(gameDir, f), 'utf8');
    if (BANNED.test(text)) throw new Error('banned token in game/' + f);
  }

  // Copy game/ in sorted order.
  mkdirSync(join(outDir, 'game'), { recursive: true });
  cpSync(gameDir, join(outDir, 'game'), { recursive: true });
  chmodTree(join(outDir, 'game'));

  const Gale = loadGame(repoRoot);

  // Bot playtest first; its record ships inside game/ as a source file.
  const playtest = runPlaytest(Gale);
  writeFileSync(
    join(outDir, 'game', 'playtest.json'),
    JSON.stringify(playtest, null, 2) + '\n'
  );

  // Four seeded screenshots through the real sim and renderer.
  const shots: [string, Uint8Array][] = [
    ['01-sail.png', shotSail(Gale)],
    ['02-ledger.png', shotLedger(Gale)],
    ['03-horizon.png', shotHorizon(Gale)],
    ['04-cannon.png', shotCannon(Gale)]
  ];
  mkdirSync(join(outDir, 'screenshots'), { recursive: true });
  for (const [name, bytes] of shots) {
    if (bytes.length > PNG_MAX) throw new Error('screenshot over 256 KiB: ' + name + ' (' + bytes.length + ')');
    writeFileSync(join(outDir, 'screenshots', name), bytes);
  }

  const dossier = buildDossier(outDir, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648
  });
  writeFileSync(join(outDir, 'dossier.json'), dossier);

  const sha = createHash('sha256').update(dossier).digest('hex');
  process.stdout.write(
    'GALETHIEF built: 4 screenshots, playtest outcome=' + playtest.outcome +
    ' waves=' + playtest.waves_cleared + ' score=' + playtest.score +
    ', dossier sha256=' + sha + '\n'
  );
}

main();
