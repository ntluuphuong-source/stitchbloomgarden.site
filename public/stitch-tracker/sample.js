// A small original design so the app can be tried without a file. Left half; the right half mirrors it.
import { dmcByCode, newCanvas } from './engine.js';
const HALF = `
.............|.........R..R|.........RR.R|.........RRRR|..R..R...RPRR|..RR.RR..RPPR|..RRRRR..RRPR|..RPPRR...RRR|..RPPRR....RR|...RRR......G|....G.......G|....G...L...G|..L.G..LL...G|..LLG.LLL..LG|...LG.LL..LLG|....GGL...L.G|.....GG.....G|......GG....G|.......GGG..G|.........GGGG|....BBBBBBBBB|....BYBYBYBYB|....BBBBBBBBB|.....BBBYBBBB|.....BBYYYBBY|.....BBBYBBBB|.....BBBBBBBB|......BBBBBBB|.............`.trim().split('|');
const KEY = { R: ['321', '♥'], P: ['3326', '○'], G: ['699', '▲'], L: ['703', '/'], B: ['798', '■'], Y: ['743', '✚'] };
export function sampleChart() {
  const C = 32;
  const lines = HALF.map((l) => l + [...l].reverse().join('').slice(1));
  const cols = lines[0].length;
  const rows = lines.length;
  const ids = Object.keys(KEY);
  const cells = new Uint16Array(cols * rows);
  const cv = newCanvas(cols * C, rows * C);
  const g = cv.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, cv.width, cv.height);
  g.strokeStyle = '#b9b2b2';
  for (let c = 0; c <= cols; c++) g.strokeRect(c * C, 0, 0, rows * C);
  for (let r = 0; r <= rows; r++) g.strokeRect(0, r * C, cols * C, 0);
  g.font = `${C * 0.62}px "DejaVu Sans", "Segoe UI Symbol", "Apple Symbols", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#111';
  const done = new Uint8Array(cols * rows);
  lines.forEach((l, r) =>
    [...l].forEach((ch, c) => {
      const k = ids.indexOf(ch);
      cells[r * cols + c] = k < 0 ? ids.length + 1 : k + 1;
      if (k >= 0) {
        g.fillText(KEY[ch][1], (c + 0.5) * C, (r + 0.54) * C);
        if (r > 21 || (r > 19 && c < 14)) done[r * cols + c] = 1;
      }
    }),
  );
  const symbols = ids.map((k) => {
    const d = dmcByCode.get(KEY[k][0]);
    const i = cells.indexOf(ids.indexOf(k) + 1);
    const t = newCanvas(C - 4, C - 4);
    t.getContext('2d').drawImage(cv, -(i % cols) * C - 2, -Math.floor(i / cols) * C - 2);
    return { pic: t.toDataURL(), code: d[0], name: d[1], hex: '#' + d[2], fabric: false };
  });
  const blank = newCanvas(C - 4, C - 4);
  blank.getContext('2d').fillStyle = '#fff';
  blank.getContext('2d').fillRect(0, 0, C, C);
  symbols.push({ pic: blank.toDataURL(), code: '', name: '', hex: '', fabric: true });
  return { C, cols, rows, cells, symbols, look: 'mono', pictures: [{ canvas: cv, c0: 0, r0: 0, cols, rows }], done };
}
