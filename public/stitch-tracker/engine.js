// Reads a cross stitch chart out of a PDF or picture.
// Everything works on rendered pixels, so it does not matter whether the PDF
// draws its symbols as fonts, vector shapes or images.
import * as pdfjs from './vendor/pdf.js';
import { DMC } from './dmc.js';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.js', import.meta.url).href;

const DETECT_SIZE = 1800; // px on the long side of a page while looking for the grid
const MAX_AREA = 9e6; // px per page picture; iOS refuses canvases over 16.7 MP
const B = 12; // a cell is compared as B x B blocks
const BB = B * B;

export const dmcByCode = new Map(DMC.map((d) => [d[0].toUpperCase(), d]));
dmcByCode.set('WHITE', dmcByCode.get('BLANC'));
const pause = () => new Promise((r) => setTimeout(r));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

export function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
const ctx2d = (c) => c.getContext('2d', { willReadFrequently: true });

/* ---------- opening files ---------- */

// A source is { pages: [page] }. A page has w, h (its own units), draw(canvas, a, d, e, f), text().
export async function openFile(file, askPassword) {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const isPdf = String.fromCharCode(...head).includes('%PDF');
  return isPdf ? openPdf(file, askPassword) : openImage(file);
}

async function openPdf(file, askPassword) {
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    standardFontDataUrl: new URL('./vendor/standard_fonts/', import.meta.url).href,
  });
  task.onPassword = async (set, reason) => {
    const pw = askPassword && (await askPassword(reason === 2));
    if (pw) set(pw);
    else task.destroy();
  };
  const doc = await task.promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    let vp = p.getViewport({ scale: 1 });
    pages.push({
      no: i,
      w: vp.width,
      h: vp.height,
      rot: 0,
      turn(deg) {
        this.rot = deg;
        vp = p.getViewport({ scale: 1, rotation: (((p.rotate + deg) % 360) + 360) % 360 });
        this.w = vp.width;
        this.h = vp.height;
      },
      async draw(canvas, a, d, e, f) {
        const g = ctx2d(canvas);
        g.fillStyle = '#fff';
        g.fillRect(0, 0, canvas.width, canvas.height);
        await p.render({ canvasContext: g, viewport: vp, transform: [a, 0, 0, d, e, f] }).promise;
        p.cleanup();
      },
      // for the screen: keeps the parsed page, so the next zoom step is quick, and can be stopped
      live(canvas, a, d, e, f) {
        const g = canvas.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, canvas.width, canvas.height);
        return p.render({ canvasContext: g, viewport: vp, transform: [a, 0, 0, d, e, f] });
      },
      async text() {
        const tc = await p.getTextContent();
        const out = [];
        for (const it of tc.items) {
          if (!it.str || !it.str.trim()) continue;
          const m = pdfjs.Util.transform(vp.transform, it.transform);
          const size = Math.hypot(m[2], m[3]) || 8;
          const ux = m[0] / (Math.hypot(m[0], m[1]) || 1);
          const uy = m[1] / (Math.hypot(m[0], m[1]) || 1);
          // split an item into words, spreading its width over its characters
          const re = /\S+/g;
          let k;
          while ((k = re.exec(it.str))) {
            const s0 = (k.index / it.str.length) * it.width;
            const s1 = ((k.index + k[0].length) / it.str.length) * it.width;
            const mid = (s0 + s1) / 2;
            out.push({
              s: k[0],
              x: m[4] + ux * mid + uy * size * 0.35,
              y: m[5] + uy * mid - Math.abs(ux) * size * 0.35,
              x0: m[4] + ux * s0,
              x1: m[4] + ux * s1,
              size,
              up: uy < -0.9 ? 90 : uy > 0.9 ? -90 : 0,
            });
          }
        }
        return out;
      },
    });
  }
  return { pages, kind: 'pdf', close: () => task.destroy() };
}

async function openImage(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  return {
    kind: 'image',
    pages: [
      {
        no: 1,
        w,
        h,
        async draw(canvas, a, d, e, f) {
          const g = ctx2d(canvas);
          g.fillStyle = '#fff';
          g.fillRect(0, 0, canvas.width, canvas.height);
          g.imageSmoothingQuality = 'high';
          g.drawImage(img, e, f, w * a, h * d);
        },
        text: async () => [],
      },
    ],
  };
}

/* ---------- finding the grid ---------- */

async function grayPage(page, size = DETECT_SIZE, angle = 0) {
  const s = size / Math.max(page.w, page.h);
  let c = newCanvas(page.w * s, page.h * s);
  await page.draw(c, s, s, 0, 0);
  if (angle) {
    const r = newCanvas(c.width, c.height);
    const g = ctx2d(r);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, r.width, r.height);
    g.translate(r.width / 2, r.height / 2);
    g.rotate((-angle * Math.PI) / 180);
    g.drawImage(c, -c.width / 2, -c.height / 2);
    c = r;
  }
  const { data, width, height } = ctx2d(c).getImageData(0, 0, c.width, c.height);
  const g = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (data[j] * 77 + data[j + 1] * 151 + data[j + 2] * 28) >> 8;
  return { g, w: width, h: height, s };
}

function transpose({ g, w, h, s }) {
  const t = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t[x * h + y] = g[y * w + x];
  return { g: t, w: h, h: w, s };
}

// For every x: how many pixels belong to long thin vertical strokes.
function lineProfile({ g, w, h }, minRun = 28) {
  const L = new Float32Array(w);
  const run = new Uint16Array(w); // rows since the stroke began
  const hits = new Uint16Array(w); // rows of it that were really drawn
  const gap = new Uint8Array(w);
  const end = (x) => {
    if (run[x] >= minRun && hits[x] > run[x] * 0.4) L[x] += run[x];
    run[x] = hits[x] = gap[x] = 0;
  };
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 4; x < w - 4; x++) {
      const v = g[o + x];
      const a = g[o + x - 2];
      const b = g[o + x + 2];
      const c = g[o + x - 4];
      const d = g[o + x + 4];
      const dark = Math.max(Math.min(a, b), Math.min(c, d)) - v;
      const light = v - Math.max(a, b);
      if (dark > 9 || light > 14) {
        run[x]++;
        hits[x]++;
        gap[x] = 0;
      } else if (run[x]) {
        // dotted grid lines are common: bridge short gaps
        if (++gap[x] > 3) end(x);
        else run[x]++;
      }
    }
  }
  for (let x = 0; x < w; x++) end(x);
  return L;
}

function peaksOf(L) {
  const top = [...L].sort((a, b) => b - a);
  const ref = top[Math.min(8, top.length - 1)];
  const min = Math.max(40, ref * 0.12);
  const out = [];
  for (let x = 1; x < L.length - 1; x++) {
    if (L[x] < min) continue;
    // a line covers one to five pixels: take the weighted centre of the bump
    let e = x;
    let sum = 0;
    let mom = 0;
    let hi = 0;
    while (e < L.length && L[e] >= min && e - x < 9) {
      sum += L[e];
      mom += L[e] * e;
      hi = Math.max(hi, L[e]);
      e++;
    }
    out.push({ x: mom / sum + 0.5, v: hi });
    x = e;
  }
  return out;
}

function bestPitch(pk, minPitch = 6, maxPitch = 190) {
  const H = new Float32Array(maxPitch * 2 + 4);
  for (let i = 0; i < pk.length; i++)
    for (let j = i + 1; j < pk.length; j++) {
      const d = pk[j].x - pk[i].x;
      if (d > maxPitch) break;
      if (d >= minPitch) H[Math.round(d * 2)] += Math.min(pk[i].v, pk[j].v);
    }
  const S = H.map((_, i) => (H[i - 2] || 0) * 0.5 + (H[i - 1] || 0) + H[i] + (H[i + 1] || 0) + (H[i + 2] || 0) * 0.5);
  const max = Math.max(...S);
  if (!max) return 0;
  for (let i = 1; i < S.length - 1; i++) if (S[i] >= 0.72 * max && S[i] >= S[i - 1] && S[i] >= S[i + 1]) return i / 2;
  return 0;
}

// Longest run of evenly spaced lines. Returns { x0, p, n } with n cells.
function comb(pk, p) {
  let best = null;
  const tol = Math.max(1.3, p * 0.07);
  for (let s = 0; s < pk.length; s++) {
    const pts = [[0, pk[s].x, pk[s].v]];
    let k = 0;
    let at = pk[s].x;
    let step = p;
    let sum = pk[s].v;
    for (let j = s + 1; j < pk.length; ) {
      let hit = -1;
      let jump = 0;
      for (let m = 1; m <= 3 && hit < 0; m++) {
        let bd = tol;
        for (let q = j; q < pk.length && pk[q].x < at + step * m + tol; q++) {
          const d = Math.abs(pk[q].x - at - step * m);
          if (d < bd) {
            bd = d;
            hit = q;
            jump = m;
          }
        }
      }
      if (hit < 0) break;
      k += jump;
      at = pk[hit].x;
      sum += pk[hit].v;
      pts.push([k, at, pk[hit].v]);
      if (k > 5) step = (at - pts[0][1]) / k;
      j = hit + 1;
    }
    if (!best || sum > best.sum) best = { sum, pts };
    if (pk.length - s < best.pts.length) break;
  }
  if (!best || best.pts.length < 2) return null;
  // a box of the colour key can line up with the grid: drop end lines much weaker than the rest
  const mid = median(best.pts.map((q) => q[2]));
  while (best.pts.length > 2 && best.pts[best.pts.length - 1][2] < mid * 0.2) best.pts.pop();
  while (best.pts.length > 2 && best.pts[0][2] < mid * 0.2) best.pts.shift();
  const k0 = best.pts[0][0];
  for (const q of best.pts) q[0] -= k0;
  const n = best.pts.length;
  const mk = best.pts.reduce((a, q) => a + q[0], 0) / n;
  const mx = best.pts.reduce((a, q) => a + q[1], 0) / n;
  let num = 0;
  let den = 0;
  for (const [k, x] of best.pts) {
    num += (k - mk) * (x - mx);
    den += (k - mk) ** 2;
  }
  const slope = num / den;
  return { x0: mx - mk * slope, p: slope, n: best.pts[n - 1][0], hits: n, sum: best.sum };
}

// Edge energy per column inside a band of rows
function edgeProfile({ g, w, h }, y0 = 0, y1 = h) {
  const E = new Float32Array(w);
  for (let y = Math.max(0, y0 | 0); y < Math.min(h, y1 | 0); y++) {
    const o = y * w;
    for (let x = 1; x < w - 1; x++) E[x] += Math.abs(g[o + x + 1] - g[o + x - 1]);
  }
  return E;
}
function autocorr(E, a, b, lag) {
  let m = 0;
  for (let x = a; x < b; x++) m += E[x];
  m /= b - a;
  let num = 0;
  let den = 0;
  for (let x = a; x < b; x++) den += (E[x] - m) ** 2;
  const i = Math.floor(lag);
  const f = lag - i;
  for (let x = a; x < b - i - 1; x++) num += (E[x] - m) * ((E[x + i] - m) * (1 - f) + (E[x + i + 1] - m) * f);
  return den ? (num / den) * ((b - a) / Math.max(1, b - a - lag)) : 0;
}

function axisFromLines(im, prior) {
  const pk = peaksOf(lineProfile(im));
  if (pk.length < 2) return null;
  if (prior) {
    const c = comb(pk, prior);
    return c && Math.abs(c.p - prior) < prior * 0.05 ? c : null;
  }
  const p = bestPitch(pk);
  const c = p && comb(pk, p);
  return c && c.hits >= 7 && c.hits > c.n * 0.6 ? c : null;
}

// Charts that only draw every 5th or 10th line: look for a finer rhythm between the lines.
function subdivide(im, ax, other) {
  if (ax.p < 45) return ax;
  const E = edgeProfile(im, other.x0, other.x0 + other.p * other.n);
  const a = Math.max(0, Math.round(ax.x0));
  const b = Math.min(im.w, Math.round(ax.x0 + ax.p * ax.n));
  const cap = median(E.subarray(a, b)) * 2.2;
  for (let x = 0; x < E.length; x++) E[x] = Math.min(E[x], cap); // heavy lines would drown the symbols
  for (const k of [10, 5]) {
    const q = ax.p / k;
    if (q < 6) continue;
    const at = autocorr(E, a, b, q);
    const half = autocorr(E, a, b, q * 0.5);
    if (at > 0.3 && at > half + 0.15) return widen(E, { ...ax, p: q, n: ax.n * k });
  }
  return ax;
}

// The outer cells beyond the last heavy line still belong to the chart when they are as busy as the rest.
function widen(E, ax) {
  const strip = (i) => {
    let s = 0;
    const a = ax.x0 + i * ax.p;
    if (a < 0 || a + ax.p > E.length) return 0;
    for (let x = Math.round(a + ax.p * 0.15); x < a + ax.p * 0.85; x++) s += E[x];
    return s;
  };
  const mid = median(Array.from({ length: ax.n }, (_, i) => strip(i)));
  let lo = 0;
  let hi = ax.n;
  while (lo > -10 && strip(lo - 1) > mid * 0.2) lo--;
  while (hi < ax.n + 10 && strip(hi) > mid * 0.2) hi++;
  return { ...ax, x0: ax.x0 + lo * ax.p, n: hi - lo };
}

// Charts without any lines: use the rhythm of the symbols or colour tiles.
function axisFromRhythm(im) {
  const E = edgeProfile(im);
  // the busiest uninterrupted stretch: leaves out page numbers and titles
  const big = [...E].sort((x, y) => y - x)[Math.floor(im.w * 0.1)] * 0.1;
  let a = 0;
  let b = 0;
  let top0 = 0;
  for (let x = 0; x < im.w; ) {
    if (E[x] < big) {
      x++;
      continue;
    }
    let last = x;
    let sum = 0;
    let q = x;
    for (; q < im.w && q - last < 14; q++)
      if (E[q] >= big) {
        last = q;
        sum += E[q];
      }
    if (sum > top0) [top0, a, b] = [sum, x, last];
    x = q;
  }
  if (b - a < 80) return null;
  const ac = [];
  for (let lag = 7; lag <= 90; lag += 0.25) ac.push([lag, autocorr(E, a, b, lag)]);
  const top = Math.max(...ac.map((q) => q[1]));
  if (top < 0.35) return null;
  let p = 0;
  for (let i = 1; i < ac.length - 1; i++)
    if (ac[i][1] > top * 0.8 && ac[i][1] >= ac[i - 1][1] && ac[i][1] >= ac[i + 1][1]) {
      p = ac[i][0];
      break;
    }
  if (!p) return null;
  // sharpen the pitch on longer and longer lags
  for (const far of [3, 9, 27, 60]) {
    if (far * p > (b - a) * 0.6) break;
    let bp = p;
    let bv = -9;
    const span = Math.min(0.35, (p * 0.3) / far);
    for (let q = p - span; q <= p + span; q += span / 12) {
      const v = autocorr(E, a, b, q * far);
      if (v > bv) [bv, bp] = [v, q];
    }
    p = bp;
  }
  const N = 24;
  const fold = new Float32Array(N);
  for (let x = a; x < b; x++) fold[Math.floor((((x + 0.5) % p) / p) * N) % N] += E[x];
  const hi = fold.indexOf(Math.max(...fold));
  const mean = fold.reduce((s, v) => s + v, 0) / N;
  let phase;
  if (fold[hi] > mean * 4) phase = (hi + 0.5) / N; // tile edges
  else {
    let lo = 0;
    let lv = Infinity;
    for (let i = 0; i < N; i++) {
      const v = fold[i] + fold[(i + 1) % N] + fold[(i + N - 1) % N] + 0.5 * (fold[(i + 2) % N] + fold[(i + N - 2) % N]);
      if (v < lv) [lv, lo] = [v, i];
    }
    phase = (lo + 0.5) / N;
  }
  const first = Math.floor((a + 1 - phase * p) / p + 0.25);
  const last = Math.ceil((b - 1 - phase * p) / p - 0.25);
  return { x0: (first + phase) * p, p, n: last - first, hits: 0 };
}

// How completely the lines of `lines` run through the strip y0..y1 (0 to 1).
function crossing({ g, w, h }, lines, y0, y1) {
  y0 = Math.max(0, Math.round(y0));
  y1 = Math.min(h, Math.round(y1));
  if (y1 - y0 < 3) return 0;
  let hit = 0;
  let all = 0;
  for (let i = 0; i <= lines.n; i++) {
    const cx = Math.round(lines.x0 + lines.p * i - 0.5);
    if (cx < 5 || cx > w - 6) continue;
    for (let y = y0; y < y1; y++) {
      all++;
      for (let x = cx - 1; x <= cx + 1; x++) {
        const o = y * w + x;
        if (Math.min(g[o - 2], g[o + 2]) - g[o] > 9 || Math.min(g[o - 4], g[o + 4]) - g[o] > 9 || g[o] - Math.max(g[o - 2], g[o + 2]) > 14) {
          hit++;
          break;
        }
      }
    }
  }
  return all ? hit / all : 0;
}
// A row belongs to the grid only if the column lines run through it: cuts off a colour key that happens to line up.
function fitEnds(im, lines, ax) {
  const at = (i) => crossing(im, lines, ax.x0 + ax.p * (i + 0.1), ax.x0 + ax.p * (i + 0.9));
  const mid = median(Array.from({ length: ax.n }, (_, i) => at(i)));
  let lo = 0;
  let hi = ax.n;
  while (hi - lo > 1 && at(hi - 1) < mid * 0.35) hi--;
  while (hi - lo > 1 && at(lo) < mid * 0.35) lo++;
  if (hi === ax.n) while (hi < ax.n + 60 && (at(hi) > mid * 0.4 || (at(hi) > mid * 0.15 && at(hi + 1) > mid * 0.5))) hi++;
  if (!lo) while (lo > -60 && (at(lo - 1) > mid * 0.4 || (at(lo - 1) > mid * 0.15 && at(lo - 2) > mid * 0.5))) lo--;
  return { ...ax, x0: ax.x0 + lo * ax.p, n: hi - lo };
}

function gridIn(im, prior) {
  const t = transpose(im);
  const px = prior && prior.px * im.s;
  const py = prior && prior.py * im.s;
  let X = axisFromLines(im, px);
  let Y = axisFromLines(t, py);
  let how = 'lines';
  if (X && Y) {
    if (!prior) {
      const x2 = subdivide(im, X, Y);
      const y2 = subdivide(t, Y, X);
      if (x2 !== X && y2 !== Y) [X, Y] = [x2, y2];
    } else if (Math.max(X.n, Y.n) < 4) return null;
    Y = fitEnds(im, X, Y);
    X = fitEnds(t, Y, X);
  } else if (!prior) {
    how = 'rhythm';
    X = axisFromRhythm(im);
    Y = X && axisFromRhythm(t);
  }
  if (!X || !Y || X.n < 1 || Y.n < 1) return null;
  const ratio = X.p / Y.p;
  if (ratio < 0.7 || ratio > 1.43) return null;
  if (!prior && (X.n < 6 || Y.n < 6)) return null;
  return { x: X.x0 / im.s, y: Y.x0 / im.s, px: X.p / im.s, py: Y.p / im.s, cols: X.n, rows: Y.n, how };
}

// Tilt of the grid lines in degrees, measured by following them down the page strip by strip.
function tilt(im, ax) {
  const n = 14;
  const reach = Math.floor(ax.p * 0.4);
  const strips = [];
  for (let i = 0; i < n; i++) {
    const y0 = Math.floor((im.h * i) / n);
    const y1 = Math.floor((im.h * (i + 1)) / n);
    strips.push(lineProfile({ g: im.g.subarray(y0 * im.w, y1 * im.w), w: im.w, h: y1 - y0 }, 14));
  }
  const slopes = [];
  for (let i = 1; i < n; i++) {
    const [A, C] = [strips[i - 1], strips[i]];
    let best = 0;
    let at = null;
    for (let d = -reach; d <= reach; d++) {
      let v = 0;
      for (let x = reach + 1; x < im.w - reach - 1; x++) v += A[x] * (C[x + d] + 0.5 * (C[x + d - 1] + C[x + d + 1]));
      if (v > best) [best, at] = [v, d];
    }
    if (at !== null) slopes.push(at);
  }
  if (slopes.length < 4) return 0;
  // the middle values, averaged: whole-pixel steps of single strips even out
  slopes.sort((p, q) => p - q);
  const cut = Math.floor(slopes.length / 5);
  const mid = slopes.slice(cut, slopes.length - cut);
  return (-Math.atan(mid.reduce((q, v) => q + v, 0) / mid.length / (im.h / n)) * 180) / Math.PI;
}

// Grid of a page in page units, or null. `quad` lists its corners clockwise from the top left.
export async function detectGrid(page, prior, tryAngles) {
  const im = await grayPage(page);
  let g = gridIn(im, prior);
  const straighten = async (a) => {
    for (let k = 0; k < 3 && Math.abs(a) < 5; k++) {
      const turned = await grayPage(page, DETECT_SIZE, a);
      const h = gridIn(turned, prior);
      if (!h || h.how !== 'lines' || h.cols * h.rows < g.cols * g.rows * 0.6) break;
      g = { ...h, angle: a };
      const more = tilt(turned, { p: h.px * im.s });
      if (Math.abs(more) < 0.04) break;
      a += more;
    }
  };
  if (g && g.how === 'lines') {
    const a = tilt(im, { p: g.px * im.s });
    if (Math.abs(a) > 0.1) await straighten(a);
  }
  if ((!g || g.how === 'rhythm') && tryAngles) {
    // a scan that is not quite straight
    let best = null;
    const small = 1100;
    for (let a = -3; a <= 3.01; a += 0.5) {
      if (!a) continue;
      const L = lineProfile(await grayPage(page, small, a), 24);
      const top = [...L].sort((x, y) => y - x).slice(0, 20).reduce((s, v) => s + v, 0);
      if (!best || top > best.top) best = { a, top };
      await pause();
    }
    for (const a of [best.a, best.a - 0.25, best.a + 0.25]) {
      const h = gridIn(await grayPage(page, DETECT_SIZE, a), prior);
      if (h && h.how === 'lines' && (!g || g.how === 'rhythm' || h.cols * h.rows > g.cols * g.rows)) g = { ...h, angle: a };
    }
    if (g && g.angle) await straighten(g.angle);
  }
  if (!g) return null;
  const x1 = g.x + g.px * g.cols;
  const y1 = g.y + g.py * g.rows;
  g.quad = [[g.x, g.y], [x1, g.y], [x1, y1], [g.x, y1]];
  if (g.angle) {
    const r = (g.angle * Math.PI) / 180;
    const cx = page.w / 2;
    const cy = page.h / 2;
    g.quad = g.quad.map(([x, y]) => [
      cx + (x - cx) * Math.cos(r) - (y - cy) * Math.sin(r),
      cy + (x - cx) * Math.sin(r) + (y - cy) * Math.cos(r),
    ]);
  }
  return g;
}

/* ---------- cutting the grid into equal cells ---------- */

export function cellSize(grids, most = 32) {
  let c = most;
  for (const g of grids) c = Math.min(c, Math.sqrt(MAX_AREA / (g.cols * g.rows)), 4096 / g.cols, 4096 / g.rows);
  return Math.max(8, Math.floor(c / 2) * 2);
}

const isStraight = ([a, b, c, d]) => Math.abs(a[1] - b[1]) + Math.abs(a[0] - d[0]) + Math.abs(b[0] - c[0]) + Math.abs(c[1] - d[1]) < 0.01;
// Where in the PDF a chart page is, so that it can be drawn again at any size
const placeOf = (src, p) => (src.kind === 'pdf' && isStraight(p.grid.quad) ? { i: src.pages.indexOf(p.page), rot: p.page.rot, box: [...p.grid.quad[0], ...p.grid.quad[2]] } : null);

// Finds those places for a chart that was saved without them, by comparing pictures.
// blobs = the saved page pictures with their cols and rows
export async function findPlaces(src, saved) {
  const K = 6;
  const small = (draw, cols, rows) => {
    const c = newCanvas(cols * K, rows * K);
    const g = ctx2d(c);
    g.imageSmoothingQuality = 'high';
    g.drawImage(draw, 0, 0, c.width, c.height);
    return g.getImageData(0, 0, c.width, c.height).data;
  };
  const all = (await analyse(src)).flatMap((v) => v.pages).filter((p) => placeOf(src, p));
  const seen = new Map();
  const out = [];
  for (const q of saved) {
    const bmp = await createImageBitmap(q.blob);
    const want = small(bmp, q.cols, q.rows);
    bmp.close();
    let best = null;
    let low = 14; // mean difference per colour channel; the same page stays far below, another style far above
    for (const p of all) {
      if (p.grid.cols !== q.cols || p.grid.rows !== q.rows) continue;
      if (!seen.has(p)) seen.set(p, small(await gridPicture(p.page, p.grid, cellSize([p.grid], 24)), q.cols, q.rows));
      const have = seen.get(p);
      let d = 0;
      for (let i = 0; i < have.length; i++) d += Math.abs(have[i] - want[i]);
      d /= have.length * 0.75;
      if (d < low) [low, best] = [d, p];
    }
    out.push(best && placeOf(src, best));
    await pause();
  }
  return out;
}

// Picture of the grid only, with every cell exactly C x C pixels.
export async function gridPicture(page, g, C) {
  const W = g.cols * C;
  const H = g.rows * C;
  const [a, b, c, d] = g.quad;
  const straight = isStraight(g.quad);
  const out = newCanvas(W, H);
  if (straight) {
    const sx = W / (b[0] - a[0]);
    const sy = H / (d[1] - a[1]);
    await page.draw(out, sx, sy, -a[0] * sx, -a[1] * sy);
    return out;
  }
  // four corners of a crooked scan or photo: undo the perspective
  const s = Math.min(Math.sqrt(MAX_AREA / (page.w * page.h)), (C / Math.min(g.px || 1e9, (b[0] - a[0]) / g.cols)) * 1.2);
  const src = newCanvas(page.w * s, page.h * s);
  await page.draw(src, s, s, 0, 0);
  const S = ctx2d(src).getImageData(0, 0, src.width, src.height);
  const D = new ImageData(W, H);
  const q = g.quad.map((p) => [p[0] * s, p[1] * s]);
  const dx1 = q[1][0] - q[2][0];
  const dx2 = q[3][0] - q[2][0];
  const sx = q[0][0] - q[1][0] + q[2][0] - q[3][0];
  const dy1 = q[1][1] - q[2][1];
  const dy2 = q[3][1] - q[2][1];
  const sy = q[0][1] - q[1][1] + q[2][1] - q[3][1];
  const det = dx1 * dy2 - dx2 * dy1;
  const hg = (sx * dy2 - dx2 * sy) / det;
  const hh = (dx1 * sy - sx * dy1) / det;
  const ha = q[1][0] - q[0][0] + hg * q[1][0];
  const hb = q[3][0] - q[0][0] + hh * q[3][0];
  const hd = q[1][1] - q[0][1] + hg * q[1][1];
  const he = q[3][1] - q[0][1] + hh * q[3][1];
  const sw = src.width;
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const z = hg * u + hh * v + 1;
      const fx = clamp((ha * u + hb * v + q[0][0]) / z - 0.5, 0, sw - 1.001);
      const fy = clamp((hd * u + he * v + q[0][1]) / z - 0.5, 0, src.height - 1.001);
      const ix = fx | 0;
      const iy = fy | 0;
      const tx = fx - ix;
      const ty = fy - iy;
      const o = (iy * sw + ix) * 4;
      const p = (y * W + x) * 4;
      for (let k = 0; k < 3; k++)
        D.data[p + k] =
          (S.data[o + k] * (1 - tx) + S.data[o + 4 + k] * tx) * (1 - ty) +
          (S.data[o + sw * 4 + k] * (1 - tx) + S.data[o + sw * 4 + 4 + k] * tx) * ty;
      D.data[p + 3] = 255;
    }
  }
  ctx2d(out).putImageData(D, 0, 0);
  return out;
}

// One feature vector per cell: B x B blurred colour blocks, then the background colour.
const F = BB * 3 + 3;
function cellFeatures(canvas, g, C) {
  const { data } = ctx2d(canvas).getImageData(0, 0, canvas.width, canvas.height);
  const W = canvas.width;
  const out = new Uint8Array(g.cols * g.rows * F);
  const inset = Math.max(1, Math.round(C * 0.125));
  const edge = Array.from({ length: B + 1 }, (_, i) => Math.round(inset + (i * (C - 2 * inset)) / B));
  const raw = new Float32Array(BB * 3);
  const ring = [];
  for (let i = 0; i < BB; i++) if (i < B || i >= BB - B || i % B === 0 || i % B === B - 1) ring.push(i);
  for (let r = 0; r < g.rows; r++)
    for (let c = 0; c < g.cols; c++) {
      for (let by = 0; by < B; by++)
        for (let bx = 0; bx < B; bx++) {
          let R = 0;
          let G = 0;
          let Bl = 0;
          let n = 0;
          const y1 = Math.max(edge[by + 1], edge[by] + 1);
          const x1 = Math.max(edge[bx + 1], edge[bx] + 1);
          for (let y = edge[by]; y < y1; y++)
            for (let x = edge[bx]; x < x1; x++) {
              const o = ((r * C + y) * W + c * C + x) * 4;
              R += data[o];
              G += data[o + 1];
              Bl += data[o + 2];
              n++;
            }
          const k = (by * B + bx) * 3;
          raw[k] = R / n;
          raw[k + 1] = G / n;
          raw[k + 2] = Bl / n;
        }
      const at = (r * g.cols + c) * F;
      for (let by = 0; by < B; by++)
        for (let bx = 0; bx < B; bx++)
          for (let k = 0; k < 3; k++) {
            let s = 0;
            let n = 0;
            for (let y = Math.max(0, by - 1); y <= Math.min(B - 1, by + 1); y++)
              for (let x = Math.max(0, bx - 1); x <= Math.min(B - 1, bx + 1); x++) {
                s += raw[(y * B + x) * 3 + k];
                n++;
              }
            out[at + (by * B + bx) * 3 + k] = s / n;
          }
      for (let k = 0; k < 3; k++) out[at + BB * 3 + k] = median(ring.map((i) => raw[i * 3 + k]));
    }
  return out;
}

/* ---------- grouping equal cells into symbols ---------- */

function compare(f, o, m, tolBg, tolG) {
  for (let k = BB * 3; k < F; k++) if (Math.abs(f[o + k] - m[k]) > tolBg) return Infinity;
  let sum = 0;
  for (let i = 0; i < BB * 3; i += 3) {
    const d = (Math.abs(f[o + i] - m[i]) + Math.abs(f[o + i + 1] - m[i + 1]) + Math.abs(f[o + i + 2] - m[i + 2])) / 3;
    if (d > tolG) return Infinity;
    sum += d;
  }
  return sum / BB;
}

function clusterOnce(feats, tolBg, tolG) {
  const cl = [];
  const cache = new Map();
  const ids = feats.map((f) => new Uint16Array(f.length / F));
  feats.forEach((f, pi) => {
    for (let i = 0, o = 0; o < f.length; i++, o += F) {
      let h = 2166136261;
      for (let k = 0; k < F; k++) h = Math.imul(h ^ f[o + k], 16777619);
      let id = cache.get(h);
      if (id === undefined) {
        let bd = Infinity;
        for (let c = 0; c < cl.length; c++) {
          const d = compare(f, o, cl[c].m, tolBg, tolG * cl[c].soft);
          if (d < bd) [bd, id] = [d, c];
        }
        if (id === undefined) {
          if (cl.length >= 1500) return;
          id = cl.length;
          const m = Float32Array.from(f.subarray(o, o + F));
          // pale symbols differ less from each other than black ones do: judge them more strictly
          let ink = 0;
          for (let k = 0; k < BB * 3; k += 3) ink = Math.max(ink, (Math.abs(m[k] - m[BB * 3]) + Math.abs(m[k + 1] - m[BB * 3 + 1]) + Math.abs(m[k + 2] - m[BB * 3 + 2])) / 3);
          cl.push({ m, n: 0, at: [pi, i], soft: clamp(ink / 190, 0.35, 1) });
        }
        cache.set(h, id);
      }
      const c = cl[id];
      c.n++;
      if (c.n < 40) for (let k = 0; k < F; k++) c.m[k] += (f[o + k] - c.m[k]) / c.n;
      ids[pi][i] = id;
    }
  });
  return { cl, ids };
}

// Distance that ignores the third of the cell that differs most (backstitch crossing it, a highlighter mark...)
// Such a line always runs out over the edge of the cell; a dot inside a circle does not, and is a different symbol.
function looseDistance(a, b, keep = 0.66, strict = true) {
  const d = new Float32Array(BB);
  for (let i = 0; i < BB; i++) d[i] = (Math.abs(a[i * 3] - b[i * 3]) + Math.abs(a[i * 3 + 1] - b[i * 3 + 1]) + Math.abs(a[i * 3 + 2] - b[i * 3 + 2])) / 3;
  let edge = 0;
  let inner = 0;
  for (let i = 0; i < BB; i++)
    if (d[i] > 30) {
      if (i < B || i >= BB - B || i % B === 0 || i % B === B - 1) edge++;
      else inner++;
    }
  if (strict && inner && !edge) return Infinity;
  if (strict) {
    // a line can cover ink but not remove it: b is out if its symbol is missing from a
    let gone = 0;
    const off = (m, i) => Math.abs(m[i * 3] - b[BB * 3]) + Math.abs(m[i * 3 + 1] - b[BB * 3 + 1]) + Math.abs(m[i * 3 + 2] - b[BB * 3 + 2]);
    for (let i = 0; i < BB; i++) if (off(b, i) > 120 && off(a, i) < 45) gone++;
    if (gone > 2) return Infinity;
  }
  d.sort();
  let s = 0;
  const n = Math.floor(BB * keep);
  for (let i = 0; i < n; i++) s += d[i];
  return s / n;
}

// Grain of the paper: how much neighbouring blocks along the edge of a cell differ. Zero for real PDF drawings.
function grain(feats) {
  const v = [];
  for (const f of feats) {
    const step = Math.max(1, Math.floor(f.length / F / 800)) * F;
    for (let o = 0; o + F <= f.length; o += step) {
      const d = [];
      for (let i = 0; i < B - 1; i++) d.push(Math.abs(f[o + i * 3 + 1] - f[o + i * 3 + 4]));
      v.push(d.sort((p, q) => p - q)[2]);
    }
  }
  return v.length ? v.reduce((a, b) => a + Math.min(b, 8), 0) / v.length : 0;
}

function clusterCells(feats, C, shapeAt) {
  const noise = grain(feats);
  const total = feats.reduce((s, f) => s + f.length / F, 0);
  const small = Math.max(3, total * 0.0004);
  let res;
  const levels = [[8, 30], [13, 50], [20, 70], [32, 90]];
  if (noise > 0.9) levels.shift();
  if (noise > 3) levels.shift();
  for (const [bg, gl] of levels) {
    res = clusterOnce(feats, bg, gl);
    const inBig = res.cl.reduce((s, c) => s + (c.n >= small ? c.n : 0), 0);
    res.level = bg;
    if (res.cl.length < 1500 && inBig > total * 0.965 && res.cl.filter((c) => c.n >= small).length < 160) break;
  }
  const { cl, ids } = res;
  const to = cl.map((_, i) => i);
  const root = (i) => (to[i] === i ? i : (to[i] = root(to[i])));
  const by = cl.map((_, i) => i).sort((a, b) => cl[b].n - cl[a].n);
  if (cl.length < 700) {
    const shapes = cl.map(shapeAt);
    by.forEach((i, k) => {
      const same = by.slice(0, k).find((j) => to[j] === j && sameShape(shapes[i], shapes[j], C, noise > 0.9));
      if (same !== undefined) to[i] = same;
    });
  }
  const counts = new Map();
  ids.forEach((a) => {
    for (let i = 0; i < a.length; i++) {
      a[i] = root(a[i]);
      counts.set(a[i], (counts.get(a[i]) || 0) + 1);
    }
  });
  const order = [...counts].sort((a, b) => b[1] - a[1]).map((q) => q[0]);
  const pos = new Map(order.map((id, i) => [id, i]));
  ids.forEach((a) => a.forEach((v, i) => (a[i] = pos.get(v))));
  return { ids, small, clusters: order.map((id) => ({ ...cl[id], n: counts.get(id) })), level: res.level };
}

// Cells crossed by backstitch end up as rare extra symbols: hand them to the symbol underneath.
// With a colour key we know which symbols are real, so more of them can be folded in safely.
function foldRare(clusters, codes, small, round) {
  const total = clusters.reduce((q, c) => q + c.n, 0);
  const keyed = codes.filter(Boolean).length > 1;
  const limit = keyed ? Math.max(small, total * 0.003) : small;
  const real = clusters.map((c, i) => i).filter((i) => codes[i] || clusters[i].n >= limit);
  return clusters.map((c, i) => {
    if (codes[i] || c.n >= limit) return i;
    const tries = [[0.66, 16, 1.35, true]];
    if (keyed) tries.push([0.5, 16, 1.35, true]);
    if (keyed && round && c.n <= small) tries.push([0.4, 20, 1.35, true], [0.4, 34, 1.08, false]);
    for (const [keep, max, lead, strict] of tries) {
      const d = real.map((j) => [looseDistance(c.m, clusters[j].m, keep, strict), j]).sort((a, b) => a[0] - b[0]);
      if (d.length && d[0][0] < max && (d.length < 2 || d[1][0] > d[0][0] * lead + 1.5)) return d[0][1];
    }
    if (keyed && round && c.n <= small) {
      // almost hidden under a line, with no trace of a symbol: bare fabric
      const bare = real.find((j) => clusters[j].d.blank && looseDistance(c.m, clusters[j].m, 0.3) < 12);
      if (bare !== undefined) return bare;
    }
    return i;
  });
}

const sat = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b);
function describe(c) {
  const bg = [...c.m.slice(BB * 3)].map(Math.round);
  let ink = 0;
  let far = 0;
  let glyph = [0, 0, 0];
  for (let i = 0; i < BB; i++) {
    const d = (Math.abs(c.m[i * 3] - bg[0]) + Math.abs(c.m[i * 3 + 1] - bg[1]) + Math.abs(c.m[i * 3 + 2] - bg[2])) / 3;
    if (d > 22) ink++;
    if (d > far) {
      far = d;
      glyph = [c.m[i * 3], c.m[i * 3 + 1], c.m[i * 3 + 2]].map(Math.round);
    }
  }
  const plain = ink < 2;
  return { bg, glyph, plain, blank: plain && Math.min(...bg) > 236 && sat(...bg) < 14 };
}

/* ---------- where each page sits in the whole chart ---------- */

function axisOffsets(words, g) {
  const res = { col: [], row: [] };
  const x1 = g.x + g.px * g.cols;
  const y1 = g.y + g.py * g.rows;
  for (const w of words) {
    if (!/^\d{1,4}$/.test(w.s)) continue;
    const v = +w.s;
    const inX = w.x > g.x - g.px && w.x < x1 + g.px;
    const inY = w.y > g.y - g.py && w.y < y1 + g.py;
    const gapY = Math.max(3 * g.py, 22);
    const gapX = Math.max(3 * g.px, 26);
    if (inX && ((w.y < g.y && w.y > g.y - gapY) || (w.y > y1 && w.y < y1 + gapY))) res.col.push([(w.x - g.x) / g.px, v]);
    if (inY && ((w.x < g.x && w.x > g.x - gapX) || (w.x > x1 && w.x < x1 + gapX))) res.row.push([(w.y - g.y) / g.py, v]);
  }
  const vote = (list) => {
    // most common (label - position); page numbers and titles are outvoted
    let best = null;
    for (const [u, v] of list) {
      const near = list.filter(([a, b]) => Math.abs(b - a - (v - u)) < 0.35);
      if (!best || near.length > best.n) best = { n: near.length, d: near.reduce((s, [a, b]) => s + b - a, 0) / near.length };
    }
    return best && (best.n > 1 || list.length === 1) ? best : null;
  };
  return { col: vote(res.col), row: vote(res.row) };
}

function wholeOffsets(list) {
  // labels sit on the line or in the middle of the cell; remove that shared fraction before rounding
  let s = 0;
  let c = 0;
  for (const d of list) {
    s += Math.sin(2 * Math.PI * d);
    c += Math.cos(2 * Math.PI * d);
  }
  const f = Math.atan2(s, c) / (2 * Math.PI);
  return list.map((d) => Math.round(d - f));
}

// Places pages that carry no numbers: across then down, or down then across.
export function tilePages(pages, across, order = 'row', overlap = 0) {
  const n = pages.length;
  const down = Math.ceil(n / across);
  const cell = (i) => (order === 'row' ? [i % across, Math.floor(i / across)] : [Math.floor(i / down), i % down]);
  const w = [];
  const h = [];
  pages.forEach((p, i) => {
    const [a, b] = cell(i);
    w[a] = Math.max(w[a] || 0, p.grid.cols);
    h[b] = Math.max(h[b] || 0, p.grid.rows);
  });
  const start = (l, k) => l.slice(0, k).reduce((s, v) => s + (v || 0) - overlap, 0);
  pages.forEach((p, i) => {
    const [a, b] = cell(i);
    p.c0 = start(w, a);
    p.r0 = start(h, b);
  });
}
export function guessTiling(pages) {
  const n = pages.length;
  let best = { cost: Infinity };
  for (let across = 1; across <= n; across++) {
    if (n % across) continue;
    for (const order of ['row', 'col']) {
      const down = n / across;
      let cost = Math.abs(Math.log(across / down)) * 0.5;
      pages.forEach((p, i) => {
        const [a, b] = order === 'row' ? [i % across, Math.floor(i / across)] : [Math.floor(i / down), i % down];
        const top = pages[order === 'row' ? a : a * down];
        const left = pages[order === 'row' ? b * across : b];
        if (p.grid.cols !== top.grid.cols) cost += 3;
        if (p.grid.rows !== left.grid.rows) cost += 3;
        // a short page belongs at the right or bottom edge
        if (a < across - 1 && p.grid.cols < pages[0].grid.cols) cost += 2;
        if (b < down - 1 && p.grid.rows < pages[0].grid.rows) cost += 2;
      });
      if (cost < best.cost - 1e-6) best = { cost, across, order };
    }
  }
  return best;
}

function placeGroup(g) {
  const P = g.pages;
  const ok = (k) => P.every((p) => p.axis[k]);
  g.placed = P.length === 1 ? 'single' : 'labels';
  if (P.length > 1 && ok('col') && ok('row')) {
    const cs = wholeOffsets(P.map((p) => p.axis.col.d));
    const rs = wholeOffsets(P.map((p) => p.axis.row.d));
    P.forEach((p, i) => Object.assign(p, { c0: cs[i], r0: rs[i] }));
  } else {
    if (P.length > 1) g.placed = 'guess';
    const t = guessTiling(P);
    g.tiling = { across: t.across || 1, order: t.order || 'row', overlap: 0 };
    tilePages(P, g.tiling.across, g.tiling.order);
  }
  normalise(g);
}
export function normalise(g) {
  const c = Math.min(...g.pages.map((p) => p.c0));
  const r = Math.min(...g.pages.map((p) => p.r0));
  for (const p of g.pages) {
    p.c0 -= c;
    p.r0 -= r;
  }
  g.cols = Math.max(...g.pages.map((p) => p.c0 + p.grid.cols));
  g.rows = Math.max(...g.pages.map((p) => p.r0 + p.grid.rows));
}

// One PDF often repeats the chart in several styles or sizes: split the pages into those versions.
function splitVersions(charts) {
  const groups = [];
  for (const p of charts) {
    const near = (q) => Math.abs(q.grid.px / p.grid.px - 1) < 0.04;
    const fits = (g, anyLook) => {
      if (!near(g.pages[0])) return false;
      const numbered = p.axis.col && p.axis.row;
      if (g.look !== p.look && !(anyLook && numbered && g.look !== 'colour' && p.look !== 'colour')) return false;
      if (!numbered) return true;
      return !g.pages.some(
        (q) => q.axis.col && q.axis.row && Math.abs(q.axis.col.d - p.axis.col.d) < 0.9 && Math.abs(q.axis.row.d - p.axis.row.d) < 0.9,
      );
    };
    const g = groups.find((q) => fits(q, false)) || groups.find((q) => fits(q, true));
    if (g) g.pages.push(p);
    else groups.push({ look: p.look, pages: [p] });
  }
  return groups;
}

// colour tiles, coloured symbols or black and white
function lookOf(feats) {
  let tiles = 0;
  let inked = 0;
  let used = 0;
  let glyphs = 0;
  const n = feats.length / F;
  const step = Math.max(1, Math.floor(n / 1500));
  for (let i = 0; i < n; i += step) {
    const d = describe({ m: feats.subarray(i * F, i * F + F) });
    if (d.blank) continue;
    used++;
    if (!d.plain) glyphs++;
    if (sat(...d.bg) > 26 || Math.max(...d.bg) < 205) tiles++;
    else if (sat(...d.glyph) > 50) inked++;
  }
  if (!used) return 'empty';
  if (glyphs < used * 0.25) return 'colour';
  return tiles > used * 0.3 ? 'tiles' : inked > used * 0.3 ? 'ink' : 'mono';
}

/* ---------- colour key ---------- */

// Shape of the mark inside a box: B x B ink density of its bounding box, independent of colour and size.
function shapeOf(img, W, x0, y0, x1, y1) {
  x0 = Math.max(0, Math.round(x0));
  y0 = Math.max(0, Math.round(y0));
  x1 = Math.round(x1);
  y1 = Math.min(img.length / 4 / W, Math.round(y1));
  if (x1 - x0 < 4 || y1 - y0 < 4) return null;
  const at = (x, y) => (y * W + x) * 4;
  const ring = [[], [], []];
  for (let x = x0; x < x1; x++) for (const y of [y0, y1 - 1]) for (let k = 0; k < 3; k++) ring[k].push(img[at(x, y) + k]);
  for (let y = y0; y < y1; y++) for (const x of [x0, x1 - 1]) for (let k = 0; k < 3; k++) ring[k].push(img[at(x, y) + k]);
  const bg = ring.map(median);
  let max = 0;
  const w = x1 - x0;
  const h = y1 - y0;
  const D = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = at(x + x0, y + y0);
      const d = (Math.abs(img[o] - bg[0]) + Math.abs(img[o + 1] - bg[1]) + Math.abs(img[o + 2] - bg[2])) / 3;
      D[y * w + x] = d;
      if (d > max) max = d;
    }
  if (max < 25) return { bg, none: true };
  let ax = w;
  let bx = -1;
  let ay = h;
  let by = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (D[y * w + x] > max * 0.45) {
        if (x < ax) ax = x;
        if (x > bx) bx = x;
        if (y < ay) ay = y;
        if (y > by) by = y;
      }
  const gw = bx - ax + 1;
  const gh = by - ay + 1;
  const v = new Float32Array(BB);
  // keep the aspect ratio: fit the longer side, centre the other
  const side = Math.max(gw, gh);
  const ox = ax + gw / 2 - side / 2;
  const oy = ay + gh / 2 - side / 2;
  const SS = 3;
  for (let j = 0; j < B * SS; j++)
    for (let i = 0; i < B * SS; i++) {
      const x = Math.floor(ox + ((i + 0.5) / (B * SS)) * side);
      const y = Math.floor(oy + ((j + 0.5) / (B * SS)) * side);
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      v[Math.floor(j / SS) * B + Math.floor(i / SS)] += Math.min(1, D[y * w + x] / (max * 0.8)) / (SS * SS);
    }
  return { bg, v, side, cx: ax + gw / 2, cy: ay + gh / 2, ink: colourAt(D, w, h, max, (x, y) => at(x + x0, y + y0), img) };
}
function colourAt(D, w, h, max, at, img) {
  const s = [0, 0, 0];
  let n = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (D[y * w + x] > max * 0.8) {
        for (let k = 0; k < 3; k++) s[k] += img[at(x, y) + k];
        n++;
      }
  return s.map((v) => v / n);
}
// The same symbol drawn a pixel higher or lower, as happens from one page to the next
function sameShape(a, b, C, scan) {
  if (!a || !b || a.none || b.none) return false;
  const off = Math.max(1.6, C * (scan ? 0.13 : 0.07));
  if (Math.abs(a.cx - b.cx) > off || Math.abs(a.cy - b.cy) > off || Math.abs(a.side - b.side) > off) return false;
  // thin strokes look paler or darker depending on how they fall on the pixels, but keep their hue
  const la = (a.ink[0] + a.ink[1] + a.ink[2]) / 3;
  const lb = (b.ink[0] + b.ink[1] + b.ink[2]) / 3;
  if (Math.abs(la - lb) > 95) return false;
  for (let k = 0; k < 3; k++) if (Math.abs(a.bg[k] - b.bg[k]) > (scan ? 26 : 12) || Math.abs(a.ink[k] - la - b.ink[k] + lb) > (scan ? 40 : 24)) return false;
  const d = shapeDistance(a, b);
  for (let i = 0; i < BB; i++) if (Math.abs(a.soft[i] - b.soft[i]) > (scan ? 0.4 : 0.25)) return false;
  return d < (scan ? 0.22 : 0.16);
}
function soften(v) {
  const o = new Float32Array(BB);
  for (let y = 0; y < B; y++)
    for (let x = 0; x < B; x++) {
      let q = 0;
      for (let j = Math.max(0, y - 1); j <= Math.min(B - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(B - 1, x + 1); i++) q += v[j * B + i];
      o[y * B + x] = q / 9;
    }
  return o;
}
function shapeDistance(a, b) {
  if (!a || !b || a.none || b.none) return 1;
  const gap = (p, q) => {
    let s = 0;
    let m = 0;
    for (let i = 0; i < BB; i++) {
      s += Math.abs(p[i] - q[i]);
      m += Math.max(p[i], q[i]);
    }
    return s / Math.max(m, BB * 0.1);
  };
  // softened as well, so that thin outlines a hair apart still count as alike
  a.soft ||= soften(a.v);
  b.soft ||= soften(b.v);
  return (gap(a.v, b.v) + gap(a.soft, b.soft)) / 2;
}

function keyRows(words) {
  const lines = [];
  for (const w of [...words].sort((a, b) => a.y - b.y)) {
    const l = lines[lines.length - 1];
    if (l && Math.abs(l.y - w.y) < Math.max(2.5, w.size * 0.45)) l.words.push(w);
    else lines.push({ y: w.y, words: [w] });
  }
  const code = (s) => {
    const m = /^(?:DMC)?[-:#]?(\d{1,4}|B5200|ECRU|BLANC|WHITE)$/i.exec(s);
    let c = m && m[1].toUpperCase();
    if (c && c.length === 1) c = '0' + c; // DMC 1 to 35 are often printed without the zero
    return c && dmcByCode.has(c) ? dmcByCode.get(c)[0] : null;
  };
  // tokens that line up in a column; the thread column is the one where nearly everything is a DMC number
  const cols = [];
  for (const l of lines) {
    l.words.sort((a, b) => a.x0 - b.x0);
    for (const w of l.words) {
      if (!/^(DMC)?[-:#]?(\d{1,5}([.,]\d+)?|B5200)$/i.test(w.s) && !code(w.s)) continue;
      if (/^white$/i.test(w.s) && !code(w.s)) continue;
      let c = cols.find((q) => Math.abs(q.x0 - w.x0) < 3 || Math.abs(q.x1 - w.x1) < 3 || Math.abs(q.x - w.x) < 3);
      if (!c) cols.push((c = { x0: w.x0, x1: w.x1, x: w.x, list: [] }));
      c.list.push({ w, l, code: code(w.s) });
    }
  }
  for (const c of cols) {
    const good = c.list.filter((q) => q.code);
    c.good = good.length / c.list.length;
    c.uniq = new Set(good.map((q) => q.code)).size / Math.max(1, good.length);
    c.dmc = c.list.filter((q) => /dmc/i.test(q.w.s) || q.l.words.some((o) => /^dmc/i.test(o.s))).length / c.list.length;
    c.named = good.filter((q) => {
      const n = dmcByCode.get(q.code.toUpperCase())[1].toLowerCase().split(/\W+/);
      return q.l.words.some((o) => o.s.length > 2 && n.includes(o.s.toLowerCase()));
    }).length / Math.max(1, good.length);
    c.score = c.good * 0.5 + c.uniq * 0.15 + c.dmc * 0.2 + c.named * 0.4;
  }
  const best = Math.max(0, ...cols.map((c) => c.score));
  const keep = cols.filter((c) => c.good > 0.8 && c.uniq > 0.5 && c.score > best - 0.2 && (c.list.length > 1 || c.score > 0.7));
  const rows = [];
  for (const l of lines) {
    const hits = keep.flatMap((c) => c.list.filter((q) => q.l === l && q.code)).sort((a, b) => a.w.x0 - b.w.x0);
    // skip a second number that is not a second block of the key, such as a skein count
    hits.forEach((q, i) => {
      const from = i ? hits[i - 1].w.x1 : 0;
      const to = i + 1 < hits.length ? hits[i + 1].w.x0 : Infinity;
      const nums = l.words.filter((w) => w !== q.w && w.x0 >= from && w.x0 < to && /^\d[\d,]*$/.test(w.s)).map((w) => +w.s.replace(/,/g, ''));
      rows.push({ code: q.code, w: q.w, y: q.w.y, from, to, nums, line: l });
    });
  }
  return rows;
}

async function readKey(page, words, charts, clusters, shapes) {
  const g = charts.find((c) => c.page === page)?.grid;
  const outside = g ? words.filter((w) => w.y > g.y + g.py * g.rows + 2 || w.y < g.y - 2 || w.x > g.x + g.px * g.cols + 2 || w.x < g.x - 2) : words;
  const ax = charts.find((c) => c.page === page)?.axis || {};
  const isLabel = (w) =>
    /^\d+$/.test(w.s) &&
    ((ax.col && Math.abs(+w.s - (w.x - g.x) / g.px - ax.col.d) < 0.35) || (ax.row && Math.abs(+w.s - (w.y - g.y) / g.py - ax.row.d) < 0.35));
  const rows = keyRows(outside.filter((w) => !isLabel(w)));
  if (!rows.length) return [];
  const s = Math.min(3, Math.sqrt(MAX_AREA / (page.w * page.h)));
  const cv = newCanvas(page.w * s, page.h * s);
  await page.draw(cv, s, s, 0, 0);
  const W = cv.width;
  const H = cv.height;
  const img = ctx2d(cv).getImageData(0, 0, W, H).data;
  const ys = [...new Set(rows.map((r) => Math.round(r.y * 2) / 2))].sort((a, b) => a - b);
  const gaps = ys.slice(1).map((y, i) => y - ys[i]).filter((v) => v > 4);
  const gap = gaps.length ? median(gaps) : 16;
  const out = [];
  for (const r of rows) {
    const half = Math.min(gap * 0.56, 24);
    const y0 = Math.max(0, Math.round((r.y - half) * s));
    const y1 = Math.min(H, Math.round((r.y + half) * s));
    const cands = [];
    const isInk = (o) => img[o] < 215 || img[o + 1] < 215 || img[o + 2] < 215;
    // horizontal rules of a table run past the symbol: ignore those rows
    const rule = new Uint8Array(H);
    {
      const a = Math.max(0, Math.round((r.w.x0 - 60) * s));
      const b = Math.min(W, Math.round((r.w.x1 + 30) * s));
      for (let y = y0; y < y1; y++) {
        let n = 0;
        for (let x = a; x < b; x++) if (isInk((y * W + x) * 4)) n++;
        if (n > (b - a) * 0.9) rule[y] = 1;
      }
    }
    const scan = (fromX, toX) => {
      const a = Math.max(0, Math.round(fromX * s));
      const b = Math.min(W, Math.round(toX * s));
      const segs = [];
      let st = -1;
      for (let x = a; x <= b; x++) {
        let ink = 0;
        if (x < b)
          for (let y = y0; y < y1; y++) {
            if (!rule[y] && isInk((y * W + x) * 4)) ink++;
          }
        const on = ink > 0;
        if (on && st < 0) st = x;
        if (!on && st >= 0) {
          segs.push([st, x]);
          st = -1;
        }
      }
      const max = (y1 - y0) * 1.6;
      // a tile that fills its whole table cell: the symbol sits in the middle
      for (const [p, q] of segs)
        if (q - p >= max && q - p < max * 6) boxes(Math.round((p + q - y1 + y0) / 2), Math.round((p + q + y1 - y0) / 2));
      for (let i = 0; i < segs.length; i++)
        for (let j = i; j < Math.min(segs.length, i + 4) && segs[j][1] - segs[i][0] < max; j++) {
          const [p, q] = [segs[i][0], segs[j][1]];
          if (q - p < 3) continue;
          const px = (p + q) / 2 / s;
          if (outside.some((w) => w.s.length > 1 && /^[\w.,'-]+$/.test(w.s) && px > w.x0 - 1 && px < w.x1 + 1 && Math.abs(w.y - r.y) < half)) continue;
          boxes(p, q);
          if (q - p > (y1 - y0) * 1.1) {
            boxes(p, (p + q) >> 1);
            boxes((p + q) >> 1, q);
          }
        }
    };
    const boxes = (p, q) => {
      // vertical extent of the ink around the middle of the row
      const rowInk = (y) => {
        if (rule[y]) return 0;
        let n = 0;
        for (let x = p; x < q; x++) if (isInk((y * W + x) * 4)) n++;
        return n;
      };
      let t = y0;
      let b = y1;
      while (t < b && !rowInk(t)) t++;
      while (b > t && !rowInk(b - 1)) b--;
      if (b - t < 3) return;
      const pad = 2;
      cands.push(shapeOf(img, W, p - pad, t - pad, q + pad, b + pad));
      for (const k of [0.1, 0.17, 0.23]) {
        const i = Math.max(2, Math.round(Math.min(q - p, b - t) * k));
        cands.push(shapeOf(img, W, p + i, t + i, q - i, b - i));
      }
    };
    const left = r.line.words.filter((w) => w.x1 < r.w.x0 && w.x0 >= r.from && w.s.length > 2 && /[a-z]{3}/i.test(w.s) && !/^dmc$/i.test(w.s));
    scan(Math.max(r.from, left.length ? 0 : r.w.x0 - 260), r.w.x0 - 1);
    if (!cands.some((c) => c && !c.none)) scan(r.w.x1 + 1, Math.min(r.to, r.w.x1 + 260));
    out.push({
      code: r.code,
      nums: r.nums,
      shape: shapes.map((q, i) => {
        // a chart of plain colour squares is matched on the colour sample instead
        if (clusters[i].d.plain && !clusters[i].d.blank)
          return Math.min(1, ...cands.map((c) => (c && c.none ? (Math.abs(c.bg[0] - clusters[i].d.bg[0]) + Math.abs(c.bg[1] - clusters[i].d.bg[1]) + Math.abs(c.bg[2] - clusters[i].d.bg[2])) / 60 : 1)));
        return Math.min(1, ...cands.map((c) => shapeDistance(c, q)));
      }),
    });
  }
  return out;
}

// How badly each symbol fits a line of the key: shape first, then the printed stitch count and the colour.
function keyCost(row, clusters) {
  const hex = dmcByCode.get(row.code.toUpperCase())[2];
  const rgb = [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16));
  const total = clusters.reduce((q, c) => q + c.n, 0);
  return clusters.map((c, i) => {
    let d = row.shape[i] + (c.n < total * 0.003 ? 0.15 : 0); // a very rare one is more likely a damaged cell
    if (row.nums.includes(c.n)) d -= c.n > 9 ? 0.6 : 0.25;
    else if (c.n > 60 && row.nums.some((v) => Math.abs(v - c.n) < c.n * 0.02)) d -= 0.3;
    const col = sat(...c.d.bg) > 26 ? c.d.bg : sat(...c.d.glyph) > 50 ? c.d.glyph : null;
    if (col) d += (rgb.reduce((q, v, k) => q + Math.abs(v - col[k]), 0) / 765) * 0.9 - 0.08;
    return d;
  });
}

function matchKey(rows, clusters, small) {
  const n = clusters.length;
  const all = [];
  rows.forEach((r, i) => keyCost(r, clusters).forEach((d, j) => d < (clusters[j].n >= small ? 0.42 : 0.3) && all.push([d, i, j])));
  all.sort((a, b) => a[0] - b[0]);
  const code = new Array(n).fill(null);
  const used = new Set();
  for (const [, i, j] of all) {
    if (code[j] || used.has(rows[i].code) || !clusters[j].n) continue;
    code[j] = rows[i].code;
    used.add(rows[i].code);
  }
  return code;
}

/* ---------- putting it together ---------- */

// Does a page of this PDF carry one of the shop names, for example in the line at its foot?
export async function carries(src, names) {
  if (src.kind !== 'pdf') return false;
  for (const p of src.pages) {
    const all = (await p.text()).map((w) => w.s).join('').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (names.some((n) => all.includes(n))) return true;
  }
  return false;
}

// Finds every chart page. Returns versions = [{ look, pages, cols, rows, placed }], best first.
export async function analyse(src, onStep = () => {}) {
  const found = new Array(src.pages.length).fill(null);
  for (const [i, p] of src.pages.entries()) {
    onStep('grid', i, src.pages.length);
    p.words = await p.text();
    // landscape charts are often printed sideways: turn the page so that its text is upright
    for (const deg of [90, -90])
      if (p.words.length > 4 && p.words.filter((w) => w.up === deg).length > p.words.length * 0.6) {
        p.turn(deg);
        p.words = await p.text();
        break;
      }
    found[i] = await detectGrid(p, null, src.pages.length <= 40);
    await pause();
  }
  // narrow last pages have too few lines on their own: retry them with the size found elsewhere
  const sizes = found.filter((g) => g && g.how === 'lines');
  if (sizes.length)
    for (const [i, p] of src.pages.entries()) {
      if (found[i] && found[i].how === 'lines') continue;
      found[i] = null;
      for (const prior of new Set(sizes.map((g) => g))) {
        if (sizes.indexOf(prior) && sizes.slice(0, sizes.indexOf(prior)).some((g) => Math.abs(g.px / prior.px - 1) < 0.02)) continue;
        const g = await detectGrid(p, prior);
        if (g) {
          found[i] = g;
          break;
        }
      }
    }
  const charts = [];
  for (const [i, p] of src.pages.entries()) if (found[i]) charts.push({ page: p, grid: found[i] });
  return buildVersions(src, charts, onStep);
}

export async function buildVersions(src, charts, onStep = () => {}) {
  for (const [i, c] of charts.entries()) {
    onStep('cells', i, charts.length);
    c.axis = c.grid.manual && !c.page.words?.length ? {} : axisOffsets(c.page.words || [], c.grid);
    const C = 16;
    c.look = lookOf(cellFeatures(await gridPicture(c.page, c.grid, Math.min(C, cellSize([c.grid]))), c.grid, Math.min(C, cellSize([c.grid]))));
    await pause();
  }
  const versions = splitVersions(charts.filter((c) => c.look !== 'empty'));
  versions.forEach(placeGroup);
  const most = Math.max(0, ...versions.map((v) => Math.max(...v.pages.map((p) => p.grid.px / Math.max(p.page.w, p.page.h)))));
  const area = Math.max(0, ...versions.map((v) => v.cols * v.rows));
  versions.forEach((v, i) => {
    const size = v.pages[0].grid.px / Math.max(v.pages[0].page.w, v.pages[0].page.h) / most;
    v.rank = (v.look === 'colour' ? 0 : 2) + (v.cols * v.rows) / area + size * 0.5 - i * 0.01 + (v.pages[0].grid.how === 'lines' ? 1 : 0);
  });
  versions.sort((a, b) => b.rank - a.rank);
  return versions;
}

// Reads one version completely: a symbol number for every cell, plus the symbols and page pictures.
export async function readVersion(src, v, onStep = () => {}) {
  const C = cellSize(v.pages.map((p) => p.grid));
  const pics = [];
  const feats = [];
  for (const [i, p] of v.pages.entries()) {
    onStep('read', i, v.pages.length);
    const cv = await gridPicture(p.page, p.grid, C);
    feats.push(cellFeatures(cv, p.grid, C));
    pics.push(cv);
    await pause();
  }
  onStep('symbols', 0, 1);
  await pause();
  const margin = Math.max(1, Math.round(C * 0.1));
  const crop = (c) => {
    const [pi, i] = c.at;
    const g = v.pages[pi].grid;
    const t = newCanvas(C, C);
    ctx2d(t).drawImage(pics[pi], -(i % g.cols) * C, -Math.floor(i / g.cols) * C);
    return t;
  };
  const shapeAt = (c) => shapeOf(ctx2d(crop(c)).getImageData(0, 0, C, C).data, C, margin, margin, C - margin, C - margin);
  let { ids, clusters, level, small } = clusterCells(feats, C, shapeAt);
  for (const c of clusters) c.d = describe(c);
  let shapes = clusters.map(shapeAt);
  onStep('key', 0, 1);
  const rows = [];
  for (const p of src.pages) if (p.words?.length) rows.push(...(await readKey(p, p.words, v.pages, clusters, shapes)));
  const sure = ids.map((a) => Uint32Array.from(a, (id) => clusters[id].n));
  const from = new Uint32Array(v.cols * v.rows);
  let codes;
  for (let round = 0; round < 3; round++) {
    // folding changes the counts, and right counts make the key match better: go round again
    codes = matchKey(rows, clusters, small);
    const to = foldRare(clusters, codes, small, round);
    const keep = clusters.map((_, i) => i).filter((i) => to[i] === i);
    const now = new Map(keep.map((id, i) => [id, i]));
    to.forEach((j, i) => j !== i && (clusters[j].n += clusters[i].n));
    ids.forEach((a) => a.forEach((id, i) => (a[i] = now.get(to[id]))));
    clusters = keep.map((i) => clusters[i]);
    shapes = keep.map((i) => shapes[i]);
    codes = keep.map((i) => codes[i]);
    for (const q of rows) q.shape = keep.map((i) => q.shape[i]);
  }
  const cells = new Uint16Array(v.cols * v.rows); // 0 = nothing there, otherwise symbol number + 1
  v.pages.forEach((p, pi) => {
    for (let r = 0; r < p.grid.rows; r++)
      for (let c = 0; c < p.grid.cols; c++) {
        const at = (p.r0 + r) * v.cols + p.c0 + c;
        const id = ids[pi][r * p.grid.cols + c];
        const old = cells[at];
        // where pages overlap, trust the more common symbol: the repeated strip is often shaded
        const n = sure[pi][r * p.grid.cols + c];
        if (!old || (clusters[old - 1].d.blank && !clusters[id].d.blank) || (!clusters[id].d.blank && n > from[at])) {
          cells[at] = id + 1;
          from[at] = n;
        }
      }
  });
  for (const c of clusters) c.n = 0;
  for (const id of cells) if (id) clusters[id - 1].n++;
  // now that repeated strips are gone the counts are exact: match the key one last time
  codes = matchKey(rows, clusters, small);

  // the symbols for the thread list, from a larger picture where there is room for one
  const big = cellSize(v.pages.map((p) => p.grid), 72);
  const edge = Math.round(big * 0.1);
  const pic = new Array(clusters.length);
  for (const [pi, p] of v.pages.entries()) {
    const mine = clusters.map((c, i) => [c, i]).filter(([c]) => c.at[0] === pi && c.n > 0);
    if (!mine.length) continue;
    const from = big > C && src.kind === 'pdf' ? await gridPicture(p.page, p.grid, big) : null;
    const k = from ? big : C;
    const m = from ? edge : margin;
    for (const [c, i] of mine) {
      const small = newCanvas(k - 2 * m, k - 2 * m);
      ctx2d(small).drawImage(from || pics[pi], -(c.at[1] % p.grid.cols) * k - m, -Math.floor(c.at[1] / p.grid.cols) * k - m);
      pic[i] = small.toDataURL('image/png');
    }
  }
  const used = clusters.map((c) => c.n > 0);
  const symbols = clusters.map((c, i) => {
    const dmc = codes[i] && dmcByCode.get(codes[i].toUpperCase());
    const own = sat(...c.d.bg) > 26 || (c.d.plain && !c.d.blank) ? c.d.bg : sat(...c.d.glyph) > 50 ? c.d.glyph : null;
    const hex = (q) => '#' + q.map((k) => clamp(k, 0, 255).toString(16).padStart(2, '0')).join('');
    return {
      pic: pic[i],
      code: dmc ? dmc[0] : '',
      name: dmc ? dmc[1] : '',
      hex: dmc ? '#' + dmc[2] : own ? hex(own) : '',
      fabric: c.d.blank && !dmc,
    };
  });
  // drop symbols that only existed in repeated strips
  const slot = [];
  used.forEach((u, i) => u && slot.push(i));
  const back = new Map(slot.map((i, k) => [i + 1, k + 1]));
  cells.forEach((id, i) => id && (cells[i] = back.get(id)));
  const kept = slot.map((i) => symbols[i]);
  return { C, cols: v.cols, rows: v.rows, cells, symbols: kept, look: v.look, level, keyCodes: [...new Set(rows.map((r) => r.code))], pictures: v.pages.map((p, i) => ({ canvas: pics[i], c0: p.c0, r0: p.r0, cols: p.grid.cols, rows: p.grid.rows, place: placeOf(src, p) })) };
}
