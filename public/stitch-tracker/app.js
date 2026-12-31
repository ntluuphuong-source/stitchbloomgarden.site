import { TEXT } from './text.js';
import * as store from './store.js';
import * as engine from './engine.js';
import { sampleChart } from './sample.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const memo = {
  get: (k) => { try { return localStorage.getItem('stitch-' + k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem('stitch-' + k, v); } catch { /* private window */ } },
};

/* ---------- language ---------- */
let lang = memo.get('lang') || ((navigator.languages || [navigator.language]).some((l) => /^vi/i.test(l)) ? 'vi' : 'en');
const t = (k, v = {}) => (TEXT[k] ? TEXT[k][lang === 'vi' ? 0 : 1] : k).replace(/\{(\w+)\}/g, (_, n) => v[n]);
const num = (n) => Number(n).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US');
function speak() {
  if (document.querySelector('meta[name=stitch-shops]')) document.querySelector('[data-t=openHint]')?.setAttribute('data-t', 'openHintShop');
  document.documentElement.lang = lang;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  for (const e of document.querySelectorAll('[data-l]')) e.title = e.ariaLabel = t(e.dataset.l);
  if (!$('ads').hidden) showAdsButton();
  for (const b of $('lang').children) b.ariaPressed = String(b.dataset.lang === lang);
}
$('lang').onclick = (e) => {
  const pick = e.target.closest('[data-lang]')?.dataset.lang;
  if (!pick || pick === lang) return;
  lang = pick;
  memo.set('lang', lang);
  speak();
  home();
};

/* ---------- moving between screens ---------- */
let view = 'home';
function show(name) {
  view = name;
  document.body.dataset.view = name;
  for (const m of document.querySelectorAll('main')) m.hidden = m.id !== name;
  const hash = name === 'home' ? '' : '#' + name;
  if (location.hash !== hash) {
    try { history[name === 'home' ? 'replaceState' : 'pushState'](null, '', hash || location.pathname + location.search); } catch { /* framed */ }
  }
  scrollTo(0, 0);
}
addEventListener('popstate', () => {
  const want = location.hash.slice(1) || 'home';
  if (want === view) return;
  if (want === 'check' && view === 'grid' && imp?.data) showCheck();
  else goHome();
});
async function goHome() {
  await saveNow();
  dropSharp();
  cur = null;
  imp = null;
  show('home');
  home();
}
for (const b of document.querySelectorAll('[data-go]')) b.onclick = goHome;
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => e.target === d && d.id !== 'dAsk' && d.close());

function ask(title, text, { input, yes = t('ok'), no = true, type = 'text' } = {}) {
  return new Promise((ok) => {
    $('qTitle').textContent = title;
    $('qText').textContent = text || '';
    $('qText').hidden = !text;
    $('qIn').hidden = input === undefined;
    $('qIn').type = type;
    $('qIn').value = input || '';
    $('qYes').textContent = yes;
    $('qNo').hidden = !no;
    let result = null;
    $('qYes').onclick = () => { result = input === undefined ? true : $('qIn').value; $('dAsk').close(); };
    $('qNo').onclick = () => $('dAsk').close();
    $('qIn').onkeydown = (e) => e.key === 'Enter' && $('qYes').click();
    $('dAsk').onclose = () => ok(result);
    $('dAsk').showModal();
  });
}

/* ---------- waiting screen: a little stitched motif fills up ---------- */
const STAR = ['....X.X....', '...XX.XX...', '..X.XXX.X..', '.XX.XXX.XX.', 'XXXXX.XXXXX', '..XX.X.XX..', 'XXXXX.XXXXX', '.XX.XXX.XX.', '..X.XXX.X..', '...XX.XX...', '....X.X....'];
let stop = false;
function busy(step, part) {
  if (stop) throw new Error('stopped');
  $('busy').hidden = false;
  $('busyText').textContent = t('busy_' + step);
  if (part === undefined) $('busyBar').removeAttribute('value');
  else $('busyBar').value = part;
  const g = $('busyPic').getContext('2d');
  g.clearRect(0, 0, 150, 150);
  g.lineWidth = 3.4;
  g.lineCap = 'round';
  const order = { open: 0, grid: 0.1, cells: 0.45, read: 0.6, symbols: 0.85, key: 0.9, save: 1 };
  const next = { open: 0.1, grid: 0.45, cells: 0.6, read: 0.85, symbols: 0.9, key: 1, save: 1 };
  const at = order[step] + (next[step] - order[step]) * (part || 0);
  STAR.forEach((l, y) => [...l].forEach((c, x) => c === 'X' && cross(g, 9 + x * 12, 9 + y * 12, 12, (10 - y) / 11 < at ? '#c22a3b' : '#c22a3b33')));
}
function cross(g, x, y, s, colour) {
  const m = s * 0.16;
  g.strokeStyle = colour;
  g.beginPath();
  g.moveTo(x + m, y + s - m);
  g.lineTo(x + s - m, y + m);
  g.moveTo(x + m, y + m);
  g.lineTo(x + s - m, y + s - m);
  g.stroke();
}
$('busyStop').onclick = () => { stop = true; };
const idle = () => { $('busy').hidden = true; stop = false; };

function drawBand() {
  const c = $('motif');
  const w = c.clientWidth;
  const d = Math.min(2, devicePixelRatio || 1);
  c.width = w * d;
  c.height = 104 * d;
  const g = c.getContext('2d');
  g.scale(d, d);
  g.lineCap = 'round';
  g.lineWidth = 1.9;
  const s = 7;
  const HEART = ['..........', '.XX...XX..', 'XXXX.XXXX.', 'XXXXXXXXX.', '.XXXXXXX..', '..XXXXX...', '...XXX....', '....X.....'];
  const n = Math.ceil(w / s) + 26;
  for (let x = 0; x < n; x++) for (const y of [0, 14]) if (y === 0 ? x % 4 < 2 : (x + 2) % 4 < 2) cross(g, x * s, y * s, s, '#ffffffb0');
  for (let u = 0; u * s < w + 180; u += 24) {
    STAR.forEach((l, y) => [...l].forEach((k, x) => k === 'X' && cross(g, (u + x) * s, (y + 2) * s, s, '#fff')));
    HEART.forEach((l, y) => [...l].forEach((k, x) => k === 'X' && cross(g, (u + 13 + x) * s, (y + 3) * s, s, '#ffc3c8')));
  }
}
new ResizeObserver(drawBand).observe($('motif'));

/* ---------- home ---------- */
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const PLAIN = '#4a8f6d';
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const totals = (s) => {
  let all = 0;
  let done = 0;
  for (let i = 0; i < s.cells.length; i++) {
    const id = s.cells[i];
    if (!id || s.symbols[id - 1].fabric) continue;
    all++;
    if (s.done[i]) done++;
  }
  return { all, done };
};
const percent = ({ all, done }) => (all ? (done === all ? 100 : Math.min(99.9, Math.floor((done / all) * 1000) / 10)) : 0);

// stitched cells in full colour, the rest pale: the picture appears as you work
function paintProgress(canvas, s) {
  canvas.width = s.cols;
  canvas.height = s.rows;
  const g = canvas.getContext('2d');
  const im = g.createImageData(s.cols, s.rows);
  const col = s.symbols.map((q) => (q.fabric ? null : rgb(q.hex || PLAIN)));
  for (let i = 0; i < s.cells.length; i++) {
    const c = s.cells[i] && col[s.cells[i] - 1];
    const k = s.done[i] ? 1 : 0.3;
    for (let j = 0; j < 3; j++) im.data[i * 4 + j] = c ? c[j] * k + 250 * (1 - k) : 252;
    im.data[i * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0);
}

async function home() {
  $('nostore').hidden = store.lasting;
  const list = (await store.all('states')).sort((a, b) => b.used - a.used);
  $('cards').replaceChildren(
    ...list.map((s) => {
      const n = totals(s);
      const pic = el('canvas');
      paintProgress(pic, s);
      const k = Math.min(250 / s.cols, 210 / s.rows);
      pic.style.width = s.cols * k + 'px';
      pic.style.height = s.rows * k + 'px';
      const open = el('button', { onclick: () => openChart(s.id) }, pic);
      open.ariaLabel = s.name;
      const bar = el('div', { className: 'prog' }, el('i'));
      bar.firstChild.style.width = percent(n) + '%';
      const del = el('button', {
        textContent: t('del'),
        onclick: async () => {
          if (!(await ask(t('delQ'), t('delT', { n: s.name }), { yes: t('del') }))) return;
          await store.remove('states', s.id);
          await store.remove('charts', s.id);
          if (s.sample) memo.set('nosample', '1');
          home();
        },
      });
      return el('article', { className: 'card' }, open, el('b', { textContent: s.name }), bar, el('div', { className: 'meta' }, el('span', { textContent: `${percent(n)}% · ${num(n.done)} / ${num(n.all)}` }), del));
    }),
  );
}

/* ---------- the shop's patterns, a slowly moving row ---------- */
let adsMoving = !matchMedia('(prefers-reduced-motion:reduce)').matches && memo.get('adsStop') !== '1';
let adsRest = 0; // stands still until this moment, after a touch or swipe
let adsHeld = false; // pointer or keyboard focus is on it
function showAdsButton() {
  $('adsStop').title = $('adsStop').ariaLabel = t(adsMoving ? 'rowStop' : 'rowGo');
  $('adsStop').querySelector('use').setAttribute('href', adsMoving ? '#i-pause' : '#i-play');
}
async function startAds() {
  // shop.json comes from the website build; copies of the app hosted elsewhere simply have no row
  let list;
  try {
    if (!navigator.onLine) return;
    const r = await fetch('shop.json');
    list = r.ok && await r.json();
  } catch { return; }
  if (!Array.isArray(list) || list.length < 8) return;
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  const row = $('adsRow');
  const card = (p, copy) => {
    const a = el('a', { href: p.url, target: '_blank', rel: 'noopener', draggable: false },
      el('img', { src: p.image, alt: '', width: 150, height: 150, loading: 'lazy', draggable: false }), el('span', { textContent: p.name }));
    if (copy) { a.tabIndex = -1; a.ariaHidden = 'true'; }
    return a;
  };
  const some = list.slice(0, 30);
  row.replaceChildren(...some.map((p) => card(p)), ...some.map((p) => card(p, true))); // twice, so that it can run round
  $('ads').hidden = false;
  showAdsButton();
  const rest = (ms) => { adsRest = performance.now() + ms; };
  row.onpointerenter = (e) => { if (e.pointerType === 'mouse') adsHeld = true; };
  row.onpointerleave = () => { adsHeld = false; };
  row.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) adsHeld = true; });
  row.addEventListener('focusout', () => { adsHeld = false; });
  for (const n of ['touchstart', 'touchmove', 'wheel']) row.addEventListener(n, () => rest(4000), { passive: true });
  let x = 0;
  let was = performance.now();
  const go = (now) => {
    const dt = Math.min(100, now - was);
    was = now;
    if (view === 'home' && !document.hidden) {
      const round = row.children[some.length].offsetLeft - row.children[0].offsetLeft;
      if (adsMoving && !adsHeld && now > adsRest && round) {
        x = (x + dt * 0.035) % round; // 35 px a second
        row.scrollLeft = x;
      } else x = round ? row.scrollLeft % round : 0; // go on from where the person left it
    }
    requestAnimationFrame(go);
  };
  requestAnimationFrame(go);
}
$('adsStop').onclick = () => {
  adsMoving = !adsMoving;
  memo.set('adsStop', adsMoving ? '0' : '1');
  showAdsButton();
};

/* ---------- importing ---------- */
let imp = null; // { src, versions, pick, data, file }

$('open').onclick = () => $('file').click();
$('file').onchange = () => {
  const f = $('file').files[0];
  $('file').value = '';
  if (f) take(f);
};
addEventListener('dragover', (e) => {
  e.preventDefault();
  if (view === 'home') $('drop').hidden = false;
});
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').hidden = true; });
addEventListener('drop', (e) => {
  e.preventDefault();
  $('drop').hidden = true;
  const f = e.dataTransfer.files[0];
  if (f && view === 'home') take(f);
});

// The website copy opens the shop's own patterns only; without this list every chart opens
const SHOPS = (document.querySelector('meta[name=stitch-shops]')?.content || '').split(/\s+/).filter(Boolean);
const refuse = async () => { idle(); await ask(t('notOurs'), t('notOursT'), { no: false }); };
const step = (name, i, n) => busy(name, n > 1 ? i / n : undefined);
async function take(file) {
  try {
    busy('open');
    if (/\.json$/i.test(file.name) || file.type === 'application/json') {
      const { chart, state } = store.unpack(await file.text());
      if (SHOPS.length && !state.sample) {
        const pdf = chart.pdf && await engine.openFile(chart.pdf);
        const ours = pdf && await engine.carries(pdf, SHOPS);
        pdf?.close?.();
        if (!ours) return refuse();
      }
      const old = await store.get('states', state.id);
      if (old) chart.id = state.id = newId(); // keep what is already here
      state.used = Date.now();
      await store.put('charts', chart);
      await store.put('states', state);
      idle();
      return openChart(state.id);
    }
    const src = await engine.openFile(file, (again) => {
      $('busy').hidden = true;
      return ask(t('pw'), t('pwT'), { input: '', type: 'password' });
    });
    if (SHOPS.length && !(await engine.carries(src, SHOPS))) return refuse();
    imp = { file, src, name: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() };
    imp.versions = await engine.analyse(src, step);
    if (!imp.versions.length) {
      idle();
      openGrid(t('noGrid'));
      return;
    }
    await readPick(0);
  } catch (e) {
    const stopped = stop;
    idle();
    if (stopped) return;
    console.error(e);
    if (view !== 'home') await goHome();
    await ask(t('badFile'), t('badFileT'), { no: false });
  }
}
async function readPick(i) {
  imp.pick = i;
  imp.data = await engine.readVersion(imp.src, imp.versions[i], step);
  idle();
  showCheck();
}
const guarded = async (fn) => {
  try {
    await fn();
  } catch (e) {
    const stopped = stop;
    idle();
    if (!stopped) {
      console.error(e);
      await ask(t('noneRead'), t('noneReadT'), { no: false });
    }
  }
};

function overview(d) {
  // the whole chart in one modest picture, used when zoomed out
  const k = Math.max(2, Math.min(d.C, 14, Math.floor(Math.sqrt(8e6 / (d.cols * d.rows))), Math.floor(4000 / Math.max(d.cols, d.rows))));
  const c = engine.newCanvas(d.cols * k, d.rows * k);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  for (const p of d.pictures) g.drawImage(p.canvas, p.c0 * k, p.r0 * k, p.cols * k, p.rows * k);
  return c;
}

function showCheck() {
  show('check');
  const d = imp.data;
  const v = imp.versions[imp.pick];
  d.over = overview(d);
  const p = $('preview');
  p.width = d.over.width;
  p.height = d.over.height;
  p.getContext('2d').drawImage(d.over, 0, 0);
  $('pname').value = imp.name;
  const count = new Array(d.symbols.length).fill(0);
  for (const id of d.cells) if (id) count[id - 1]++;
  const real = d.symbols.map((s, i) => [s, count[i]]).filter(([s]) => !s.fabric);
  const unnamed = real.filter(([s]) => !s.code).length;
  $('facts').replaceChildren(
    ...[
      ['size', `${d.cols} × ${d.rows}`],
      ['stitches', num(real.reduce((a, q) => a + q[1], 0))],
      ['colourN', num(real.length)],
      ['pagesN', num(v.pages.length)],
    ].flatMap(([k, x]) => [el('dt', { textContent: t(k) }), el('dd', { textContent: x })]),
  );
  const notes = [];
  if (v.placed === 'guess') notes.push(t('noteGuess'));
  if (real.length > 110) notes.push(t('noteMany'));
  else if (unnamed) notes.push(t('noteNames', { n: unnamed }));
  $('note').textContent = notes.join(' ');
  $('note').hidden = !notes.length;
  $('verBox').hidden = imp.versions.length < 2;
  $('ver').replaceChildren(...imp.versions.map((q, i) => el('option', { value: i, textContent: `${t('look_' + q.look)}, ${q.cols} × ${q.rows} (${t('page')} ${pageRange(q)})` })));
  $('ver').value = imp.pick;
  $('layBox').hidden = v.pages.length < 2;
  $('layBox').open = v.placed === 'guess';
  const across = v.tiling?.across || new Set(v.pages.map((q) => q.c0)).size;
  $('across').value = across;
  $('across').max = v.pages.length;
  $('order').value = v.tiling?.order || (v.pages[1] && v.pages[1].c0 > v.pages[0].c0 ? 'row' : 'col');
  $('overlap').value = v.tiling?.overlap || 0;
}
const pageRange = (v) => {
  const n = v.pages.map((p) => p.page.no);
  return n.length > 1 ? `${Math.min(...n)}–${Math.max(...n)}` : n[0];
};
$('ver').onchange = () => {
  imp.name = $('pname').value;
  guarded(() => readPick(+$('ver').value));
};
$('relay').onclick = () => {
  const v = imp.versions[imp.pick];
  imp.name = $('pname').value;
  v.tiling = { across: Math.min(v.pages.length, Math.max(1, +$('across').value || 1)), order: $('order').value, overlap: Math.max(0, +$('overlap').value || 0) };
  engine.tilePages(v.pages, v.tiling.across, v.tiling.order, v.tiling.overlap);
  engine.normalise(v);
  v.placed = 'manual';
  guarded(() => readPick(imp.pick));
};
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), type, q));

async function keep(d, name, extra = {}) {
  const id = newId();
  const pictures = [];
  for (const [i, p] of d.pictures.entries()) {
    busy('save', i / d.pictures.length);
    pictures.push({ c0: p.c0, r0: p.r0, cols: p.cols, rows: p.rows, place: p.place, blob: await toBlob(p.canvas, 'image/jpeg', 0.92) });
  }
  const over = await toBlob(d.over || overview(d), 'image/jpeg', 0.9);
  const { file, ...rest } = extra;
  const state = {
    id, name, cols: d.cols, rows: d.rows, cells: d.cells, symbols: d.symbols, done: d.done || new Uint8Array(d.cells.length), parks: {}, days: {}, used: Date.now(),
    style: d.look === 'tiles' || d.look === 'colour' ? 'marker' : 'thread', ...rest,
  };
  await store.put('charts', { id, C: d.C, pictures, over, pdf: file || null });
  await store.put('states', state);
  return id;
}
$('start').onclick = () =>
  guarded(async () => {
    const id = await keep(imp.data, $('pname').value.trim() || imp.name, { file: imp.file });
    idle();
    imp = null;
    navigator.storage?.persist?.().catch(() => {});
    openChart(id);
  });

/* ---------- grid by hand ---------- */
let gr = null;
function openGrid(message) {
  const known = new Map(imp.versions.flatMap((v, k) => v.pages.map((p) => [p.page, { grid: p.grid, on: k === (imp.pick || 0) }])));
  const first = [...known.values()].find((k) => k.on)?.grid;
  gr = {
    i: 0,
    drag: -1,
    pages: imp.src.pages.map((page) => {
      const k = known.get(page);
      const g = k?.grid;
      const w = page.w;
      const h = page.h;
      return { page, on: k ? k.on : !imp.versions.length && imp.src.pages.length === 1, quad: (g ? g.quad : [[w * 0.1, h * 0.1], [w * 0.9, h * 0.1], [w * 0.9, h * 0.8], [w * 0.1, h * 0.8]]).map((q) => [...q]), cols: g?.cols || first?.cols || 50, rows: g?.rows || first?.rows || 70 };
    }),
  };
  const at = gr.pages.findIndex((p) => p.on);
  gr.i = Math.max(0, at);
  show('grid');
  gridPage();
  if (message) ask(t('gridTitle'), message, { no: false });
}
async function gridPage() {
  const p = gr.pages[gr.i];
  $('gno').textContent = `${gr.i + 1} / ${gr.pages.length}`;
  $('gprev').disabled = !gr.i;
  $('gnext').disabled = gr.i === gr.pages.length - 1;
  $('gon').checked = p.on;
  $('gcols').value = p.cols;
  $('grows').value = p.rows;
  if (!p.pic) {
    const s = 1500 / Math.max(p.page.w, p.page.h);
    p.s = s;
    const c = engine.newCanvas(p.page.w * s, p.page.h * s);
    await p.page.draw(c, s, s, 0, 0);
    for (const q of gr.pages) q.pic = null; // one page picture at a time is enough
    p.pic = c;
  }
  if (gr.pages[gr.i] === p) drawGrid();
}
function drawGrid() {
  const p = gr.pages[gr.i];
  if (!p.pic) return;
  const c = $('gpage');
  if (c.width !== p.pic.width || c.height !== p.pic.height) {
    c.width = p.pic.width;
    c.height = p.pic.height;
  }
  const g = c.getContext('2d');
  g.drawImage(p.pic, 0, 0);
  const q = p.quad.map(([x, y]) => [x * p.s, y * p.s]);
  const on = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const line = (a, b) => { g.moveTo(...a); g.lineTo(...b); };
  g.lineWidth = 1;
  g.strokeStyle = '#1d62b899';
  g.beginPath();
  for (let i = 0; i <= p.cols; i++) line(on(q[0], q[1], i / p.cols), on(q[3], q[2], i / p.cols));
  for (let i = 0; i <= p.rows; i++) line(on(q[0], q[3], i / p.rows), on(q[1], q[2], i / p.rows));
  g.stroke();
  const r = (13 * c.width) / Math.max(1, c.clientWidth);
  for (const [x, y] of q) {
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fillStyle = '#b01e2e66';
    g.fill();
    g.lineWidth = r / 5;
    g.strokeStyle = '#b01e2e';
    g.stroke();
    g.beginPath();
    line([x - r, y], [x + r, y]);
    line([x, y - r], [x, y + r]);
    g.lineWidth = 1;
    g.stroke();
  }
}
{
  const c = $('gpage');
  const pos = (e) => {
    const b = c.getBoundingClientRect();
    const p = gr.pages[gr.i];
    return [((e.clientX - b.left) / b.width) * p.page.w, ((e.clientY - b.top) / b.height) * p.page.h];
  };
  let off = [0, 0];
  c.onpointerdown = (e) => {
    const [x, y] = pos(e);
    const p = gr.pages[gr.i];
    const d = p.quad.map((q) => Math.hypot(q[0] - x, q[1] - y));
    gr.drag = d.indexOf(Math.min(...d));
    off = [p.quad[gr.drag][0] - x, p.quad[gr.drag][1] - y]; // the dot keeps its distance, so the finger does not hide it
    p.on = $('gon').checked = true;
    c.setPointerCapture(e.pointerId);
  };
  c.onpointermove = (e) => {
    if (!gr || gr.drag < 0) return;
    const [x, y] = pos(e);
    gr.pages[gr.i].quad[gr.drag] = [x + off[0], y + off[1]];
    requestAnimationFrame(drawGrid);
  };
  c.onpointerup = c.onpointercancel = () => { if (gr) gr.drag = -1; };
}
const turn = (d) => { gr.i = Math.min(gr.pages.length - 1, Math.max(0, gr.i + d)); gridPage(); };
$('gprev').onclick = () => turn(-1);
$('gnext').onclick = () => turn(1);
$('gon').onchange = () => { gr.pages[gr.i].on = $('gon').checked; };
$('gcols').oninput = $('grows').oninput = () => {
  const p = gr.pages[gr.i];
  p.cols = Math.min(400, Math.max(1, Math.round(+$('gcols').value) || 1));
  p.rows = Math.min(400, Math.max(1, Math.round(+$('grows').value) || 1));
  p.on = $('gon').checked = true;
  drawGrid();
};
$('gsame').onclick = () => {
  const a = gr.pages[gr.i];
  for (const p of gr.pages) if (p.on) Object.assign(p, { quad: a.quad.map(([x, y]) => [(x / a.page.w) * p.page.w, (y / a.page.h) * p.page.h]), cols: a.cols, rows: a.rows });
  drawGrid();
};
$('gridBack').onclick = () => (imp.data ? showCheck() : goHome());
$('toGrid').onclick = () => { imp.name = $('pname').value; openGrid(); };
$('gok').onclick = () =>
  guarded(async () => {
    busy('cells');
    const charts = gr.pages.filter((p) => p.on).map((p) => {
      const q = p.quad;
      return { page: p.page, grid: { quad: q.map((c) => [...c]), x: q[0][0], y: q[0][1], px: (q[1][0] - q[0][0] + q[2][0] - q[3][0]) / 2 / p.cols, py: (q[3][1] - q[0][1] + q[2][1] - q[1][1]) / 2 / p.rows, cols: p.cols, rows: p.rows, how: 'lines', manual: true } };
    });
    if (!charts.length || charts.some((c) => !(c.grid.px > 0 && c.grid.py > 0))) throw new Error('no usable grid');
    const versions = await engine.buildVersions(imp.src, charts, step);
    if (!versions.length) throw new Error('nothing in the grid');
    imp.versions = versions;
    await readPick(0);
  });

/* ---------- the chart ---------- */
let cur = null; // { chart, state, over, bitmaps, n, left, layer, ... }
let tool = 'pan';
let sel = 0; // highlighted symbol number, 0 = none
const cv = $('chart');
const g2 = cv.getContext('2d');
const V = { s: 10, x: 0, y: 0 }; // css pixels per cell, position of the chart corner
const undoList = [];
const redoList = [];

async function openChart(id) {
  const state = await store.get('states', id);
  const chart = await store.get('charts', id);
  if (!state || !chart) return home();
  state.used = Date.now();
  sel = 0;
  undoList.length = redoList.length = 0;
  dropSharp();
  const layer = engine.newCanvas(state.cols, state.rows);
  cur = { state, chart, over: null, bitmaps: new Map(), layer, lg: layer.getContext('2d'), dirty: true };
  cur.im = cur.lg.createImageData(state.cols, state.rows);
  recount();
  show('work');
  $('wname').textContent = state.name;
  setTool(memo.get('tool') || 'pen');
  drawPalette();
  resize(); // after the palette is filled, because it takes room from the chart on phones
  showLock();
  if (state.view) Object.assign(V, state.view);
  else fit();
  const mine = cur;
  createImageBitmap(chart.over).then((b) => {
    mine.over = b;
    draw();
  });
  awake();
}
let lock = null;
async function awake() {
  // long stitching sessions: keep the screen from switching off
  try { lock = await navigator.wakeLock.request('screen'); } catch { lock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNow();
  else if (cur) awake();
});

function recount() {
  const { state } = cur;
  cur.n = new Array(state.symbols.length).fill(0);
  cur.left = new Array(state.symbols.length).fill(0);
  for (let i = 0; i < state.cells.length; i++) {
    const id = state.cells[i];
    if (!id) continue;
    cur.n[id - 1]++;
    if (!state.done[i]) cur.left[id - 1]++;
  }
}
const stitched = (i) => cur.state.cells[i] && !cur.state.symbols[cur.state.cells[i] - 1].fabric;

let saveTimer = 0;
let savedOk = true;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 500);
}
async function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!cur) return;
  cur.state.view = { ...V };
  try {
    await store.put('states', cur.state);
    savedOk = true;
  } catch (e) {
    console.error(e);
    if (savedOk) toast(t('full'), 6000);
    savedOk = false;
  }
}

/* drawing */
let W = 0;
let H = 0;
let D = 1;
const RULE = 24;
function resize() {
  const b = $('stage').getBoundingClientRect();
  if (!b.width) return;
  D = Math.min(3, devicePixelRatio || 1);
  [W, H] = [b.width, b.height];
  cv.width = Math.round(W * D);
  cv.height = Math.round(H * D);
  draw();
}
new ResizeObserver(() => cur && resize()).observe($('stage'));
const minZoom = () => Math.min((W - RULE) / cur.state.cols, (H - RULE) / cur.state.rows) * 0.7;
function fit() {
  const { cols, rows } = cur.state;
  V.s = Math.min((W - RULE - 12) / cols, (H - RULE - 12) / rows);
  V.x = RULE + (W - RULE - cols * V.s) / 2;
  V.y = RULE + (H - RULE - rows * V.s) / 2;
  draw();
}
function zoom(k, x, y) {
  const s = Math.min(90, Math.max(minZoom(), V.s * k));
  V.x = x - ((x - V.x) * s) / V.s;
  V.y = y - ((y - V.y) * s) / V.s;
  V.s = s;
  hold();
  draw();
}
function hold() {
  const { cols, rows } = cur.state;
  V.x = Math.min(W - 60, Math.max(60 - cols * V.s, V.x));
  V.y = Math.min(H - 60, Math.max(60 - rows * V.s, V.y));
}
let frame = 0;
const draw = () => { if (!frame) frame = requestAnimationFrame(paint); };

// marker pens; the first one wins when several suit the chart equally well
const PENS = { pink: '#ff2e9a', orange: '#ff7a00', purple: '#8b3dff', cyan: '#00b8d9', green: '#26965c' };
const PEN_ALPHA = 195;
// The pen whose ink looks least like the colours printed in the chart
function autoPen() {
  const { state, n } = cur;
  // unfinished cells keep the printed colour, also after a thread was replaced
  const there = state.symbols.map((s, i) => [s.fabric ? 0 : n[i], (s.was || s).hex]).filter(([k, hex]) => k && hex).map(([k, hex]) => [Math.sqrt(k), lab(hex)]);
  let best = 'pink';
  let low = Infinity;
  for (const [name, hex] of Object.entries(PENS)) {
    const p = lab(hex);
    let v = 0;
    for (const [k, q] of there) v += k * Math.exp(-((Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / 40) ** 2));
    if (v < low - 0.01) [low, best] = [v, name];
  }
  return best;
}
const FADE = [255, 255, 255, 215];
function paintLayer() {
  const { state, im, lg } = cur;
  const d = im.data;
  const col = state.symbols.map((q) => rgb(q.hex || PLAIN));
  const tint = state.style === 'fade' ? FADE : [...rgb(PENS[state.pen] || PENS[autoPen()]), PEN_ALPHA];
  for (let i = 0, o = 0; i < state.cells.length; i++, o += 4) {
    const id = state.cells[i];
    let r = 255;
    let g = 255;
    let b = 255;
    let a = 0;
    if (id && state.done[i]) {
      if (state.style === 'thread') [r, g, b, a] = [...col[id - 1], 255];
      else [r, g, b, a] = tint;
    }
    if (sel && id !== sel) {
      // everything but the chosen colour steps back
      if (a === 255) [r, g, b] = [r * 0.3 + 178, g * 0.3 + 178, b * 0.3 + 178];
      else [r, g, b, a] = [255, 255, 255, 205];
    } else if (sel && !state.done[i]) [r, g, b, a] = [255, 214, 0, 105];
    d[o] = r;
    d[o + 1] = g;
    d[o + 2] = b;
    d[o + 3] = a;
  }
  lg.putImageData(im, 0, 0);
  cur.dirty = false;
}
const LIMIT = /iPhone|iPad|Android/i.test(navigator.userAgent) || navigator.maxTouchPoints > 2 ? 26e6 : 80e6;
function bitmapOf(i) {
  const had = cur.bitmaps.get(i);
  if (had) {
    cur.bitmaps.delete(i);
    cur.bitmaps.set(i, had); // most recently used last
    return had.bmp;
  }
  const mine = cur;
  const slot = { bmp: null };
  cur.bitmaps.set(i, slot);
  createImageBitmap(cur.chart.pictures[i].blob).then((b) => {
    slot.bmp = b;
    let sum = 0;
    for (const [k, q] of [...mine.bitmaps].reverse()) {
      sum += q.bmp ? q.bmp.width * q.bmp.height : 0;
      if (sum > LIMIT && k !== i && q.bmp) {
        q.bmp.close();
        mine.bitmaps.delete(k);
      }
    }
    if (mine === cur) draw();
  });
  return null;
}
/* Sharp picture of the part in view, drawn from the PDF itself at screen size.
   The saved page pictures fill in while moving, and are all there is for photos and scans. */
let sharpTimer = 0;
let sharpJob = null;
function dropSharp() {
  clearTimeout(sharpTimer);
  sharpJob?.stop();
  sharpJob = null;
  if (cur?.src) cur.src.then((s) => s.close?.(), () => {});
}
function covers(z) {
  // is the picture still right for this view?
  const l = Math.max(0, V.x) - V.x;
  const u = Math.max(0, V.y) - V.y;
  const r = Math.min(W, V.x + cur.state.cols * V.s) - V.x;
  const b = Math.min(H, V.y + cur.state.rows * V.s) - V.y;
  return z && z.s === V.s && z.d === D && z.x <= l + 1 && z.y <= u + 1 && z.x + z.canvas.width / D >= r - 1 && z.y + z.canvas.height / D >= b - 1;
}
function sharpenSoon() {
  if (cur.dull || !cur.chart.pdf || covers(cur.sharp) || (sharpJob && covers(sharpJob.z))) return;
  clearTimeout(sharpTimer);
  sharpTimer = setTimeout(sharpen, 120);
}
async function sharpen() {
  const mine = cur;
  if (!mine || view !== 'work' || mine.dull) return;
  sharpJob?.stop();
  const px = V.s * D;
  const [X, Y] = [Math.round(V.x * D), Math.round(V.y * D)];
  const { cols, rows } = mine.state;
  // the view and some room around it, in screen pixels
  const m = Math.round(Math.min(W, H) * D * 0.2);
  const x0 = Math.max(-m, X);
  const y0 = Math.max(-m, Y);
  const x1 = Math.min(Math.round(W * D) + m, X + Math.ceil(cols * px));
  const y1 = Math.min(Math.round(H * D) + m, Y + Math.ceil(rows * px));
  if (x1 <= x0 || y1 <= y0) return;
  const parts = [];
  for (const p of mine.chart.pictures) {
    const l = Math.max(x0, Math.round(X + p.c0 * px));
    const t = Math.max(y0, Math.round(Y + p.r0 * px));
    const r = Math.min(x1, Math.round(X + (p.c0 + p.cols) * px));
    const b = Math.min(y1, Math.round(Y + (p.r0 + p.rows) * px));
    if (r > l && b > t) parts.push({ p, l, t, w: r - l, h: b - t });
  }
  // a big chart seen from far away: the small overview does, its symbols cannot be read anyway
  if (!parts.length || parts.length > 6) return;
  let task = null;
  let off = false;
  const z = { s: V.s, d: D, x: (x0 - X) / D, y: (y0 - Y) / D, canvas: engine.newCanvas(x1 - x0, y1 - y0) };
  const job = { z, stop() { off = true; task?.cancel(); } };
  sharpJob = job;
  try {
    mine.src ||= engine.openFile(mine.chart.pdf);
    const src = await mine.src;
    if (mine.chart.pictures.some((p) => p.place === undefined)) await addPlaces(mine, src);
    if (off || mine !== cur) return;
    const g = z.canvas.getContext('2d');
    for (const { p, l, t, w, h } of parts) {
      if (!p.place) { mine.dull = true; return; }
      const page = src.pages[p.place.i];
      if (page.rot !== p.place.rot) page.turn(p.place.rot);
      const [a, b, c, d] = p.place.box;
      const sx = (p.cols * px) / (c - a);
      const sy = (p.rows * px) / (d - b);
      const part = engine.newCanvas(w, h);
      task = page.live(part, sx, sy, X + p.c0 * px - l - a * sx, Y + p.r0 * px - t - b * sy);
      await task.promise;
      if (off) return;
      g.drawImage(part, l - x0, t - y0);
    }
    if (mine !== cur) return;
    mine.sharp = z;
    draw();
  } catch (e) {
    if (off) return;
    console.warn('no sharp picture', e); // the saved pictures stay
    mine.dull = true;
  } finally {
    if (sharpJob === job) sharpJob = null;
  }
}
// charts saved by an earlier version of the app do not know their place in the PDF yet
function addPlaces(mine, src) {
  mine.finding ||= (async () => {
    const { chart } = mine;
    const found = await engine.findPlaces(src, chart.pictures);
    chart.pictures.forEach((p, i) => { p.place = found[i]; });
    if (await store.get('states', chart.id)) await store.put('charts', chart);
  })();
  return mine.finding;
}
function paint() {
  frame = 0;
  if (!cur || !W) return;
  if (cur.dirty) paintLayer();
  const { state, chart } = cur;
  const { cols, rows } = state;
  const { s, x, y } = V;
  const g = g2;
  g.setTransform(D, 0, 0, D, 0, 0);
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#fff';
  g.fillRect(x, y, cols * s, rows * s);
  const c0 = Math.max(0, Math.floor(-x / s));
  const r0 = Math.max(0, Math.floor(-y / s));
  const c1 = Math.min(cols, Math.ceil((W - x) / s));
  const r1 = Math.min(rows, Math.ceil((H - y) / s));
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  if (cur.over) g.drawImage(cur.over, x, y, cols * s, rows * s);
  const fine = !cur.over || s * D > (cur.over.width / cols) * 1.15;
  if (fine)
    chart.pictures.forEach((p, i) => {
      if (p.c0 >= c1 || p.r0 >= r1 || p.c0 + p.cols <= c0 || p.r0 + p.rows <= r0) return;
      const b = bitmapOf(i);
      if (b) g.drawImage(b, x + p.c0 * s, y + p.r0 * s, p.cols * s, p.rows * s);
    });
  const z = cur.sharp;
  if (z && z.s >= Math.min(s, chart.C / D) * 0.9) {
    // on whole screen pixels, so that nothing is blurred by resampling
    const k = s / z.s;
    g.drawImage(z.canvas, Math.round(x * D) / D + z.x * k, Math.round(y * D) / D + z.y * k, (z.canvas.width / D) * k, (z.canvas.height / D) * k);
  }
  sharpenSoon();
  g.imageSmoothingEnabled = false;
  g.drawImage(cur.layer, x, y, cols * s, rows * s);
  g.imageSmoothingEnabled = true;

  if (s >= 8 && state.style === 'thread') {
    // finished cells become little thread crosses
    const by = new Map();
    for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) {
      const i = r * cols + c;
      if (!state.done[i]) continue;
      const id = state.cells[i];
      if (!by.has(id)) by.set(id, []);
      by.get(id).push(x + c * s, y + r * s);
    }
    g.lineCap = 'round';
    for (const [id, pts] of by) {
      const [R, G, B] = rgb(state.symbols[id - 1].hex || PLAIN);
      const pale = sel && id !== sel ? 0.35 : 1;
      const lum = (R + G + B) / 3;
      const shift = lum > 90 ? -48 : 62;
      const m = s * 0.2;
      const lines = [
        [`rgba(${R + shift},${G + shift},${B + shift},${pale * 0.75})`, s * 0.34, 0],
        [`rgba(${R},${G},${B},${pale})`, s * 0.22, 0],
      ];
      for (const back of [true, false])
        for (const [style, w] of lines) {
          g.strokeStyle = style;
          g.lineWidth = w;
          g.beginPath();
          for (let k = 0; k < pts.length; k += 2) {
            const [a, b] = [pts[k], pts[k + 1]];
            if (back) { g.moveTo(a + m, b + m); g.lineTo(a + s - m, b + s - m); }
            else { g.moveTo(a + m, b + s - m); g.lineTo(a + s - m, b + m); }
          }
          g.stroke();
        }
    }
  }
  // ten by ten lines
  g.strokeStyle = '#2b141799';
  g.lineWidth = s > 6 ? 1.6 : 0.6;
  g.beginPath();
  for (let c = Math.ceil(c0 / 10) * 10; c <= c1; c += 10) { g.moveTo(x + c * s, y + r0 * s); g.lineTo(x + c * s, y + r1 * s); }
  for (let r = Math.ceil(r0 / 10) * 10; r <= r1; r += 10) { g.moveTo(x + c0 * s, y + r * s); g.lineTo(x + c1 * s, y + r * s); }
  g.stroke();
  // parked threads
  for (const key of Object.keys(state.parks)) {
    const i = +key;
    const c = i % cols;
    const r = Math.floor(i / cols);
    if (c < c0 || c >= c1 || r < r0 || r >= r1) continue;
    const k = Math.max(s, 7);
    const [px, py] = [x + c * s, y + r * s];
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(px + k * 0.62, py);
    g.lineTo(px, py + k * 0.62);
    g.closePath();
    g.fillStyle = state.symbols[state.cells[i] - 1]?.hex || PLAIN;
    g.fill();
    g.lineJoin = 'round';
    for (const [style, w] of [['#fff', 5], ['#0b57d0', 2.4]]) {
      g.strokeStyle = style;
      g.lineWidth = w;
      g.stroke();
      g.strokeRect(px, py, k, k);
    }
  }
  if (stroke?.box) {
    const [a, b] = stroke.box;
    const bx = Math.min(a[0], b[0]);
    const by = Math.min(a[1], b[1]);
    const bw = Math.abs(a[0] - b[0]) + 1;
    const bh = Math.abs(a[1] - b[1]) + 1;
    g.fillStyle = '#1d62b833';
    g.fillRect(x + bx * s, y + by * s, bw * s, bh * s);
    g.strokeStyle = '#1d62b8';
    g.lineWidth = 2;
    g.strokeRect(x + bx * s, y + by * s, bw * s, bh * s);
    g.font = '600 14px "Be Vietnam Pro",sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'bottom';
    g.fillStyle = '#1d62b8';
    g.fillText(`${bw} × ${bh}`, x + bx * s + 2, Math.max(RULE + 18, y + by * s - 4));
  }
  // rulers
  const dark = matchMedia('(prefers-color-scheme:dark)').matches ? document.documentElement.dataset.theme !== 'light' : document.documentElement.dataset.theme === 'dark';
  g.fillStyle = dark ? '#271c1e' : '#f3f0ef';
  g.fillRect(0, 0, W, RULE);
  g.fillRect(0, 0, RULE, H);
  g.fillStyle = dark ? '#d9c8c8' : '#5a4648';
  g.font = '500 12px "Be Vietnam Pro",sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const every = s * 10 >= 24 ? 10 : s * 20 >= 24 ? 20 : s * 50 >= 24 ? 50 : 100;
  for (let c = every; c <= cols; c += every) { const u = x + c * s; if (u > RULE + 8 && u < W) g.fillText(c, u, RULE / 2); }
  for (let r = every; r <= rows; r += every) {
    const u = y + r * s;
    if (u < RULE + 8 || u > H) continue;
    g.save();
    g.translate(RULE / 2, u);
    g.rotate(-Math.PI / 2);
    g.fillText(r, 0, 0);
    g.restore();
  }
}

/* marking */
let stroke = null; // the gesture in progress
function put(i, value, list) {
  const { state } = cur;
  if (!stitched(i) || state.done[i] === value) return;
  if (sel && state.cells[i] !== sel) return;
  state.done[i] = value;
  cur.left[state.cells[i] - 1] += value ? -1 : 1;
  list.push(i);
}
function flip(list) {
  // undo and redo: every cell in the list changes back
  const { state } = cur;
  let sum = 0;
  for (const i of list) {
    state.done[i] ^= 1;
    sum += state.done[i] ? 1 : -1;
    cur.left[state.cells[i] - 1] -= state.done[i] ? 1 : -1;
  }
  log(sum);
  cur.dirty = true;
  refresh();
  draw();
  saveSoon();
}
function log(n) {
  if (!n) return;
  const k = today();
  cur.state.days[k] = (cur.state.days[k] || 0) + n;
}
function commit(list) {
  if (!list.length) return;
  const v = cur.state.done[list[0]];
  log(v ? list.length : -list.length);
  undoList.push(list);
  if (undoList.length > 300) undoList.shift();
  redoList.length = 0;
  if (sel && v && !cur.left[sel - 1]) toast(t('allDone'));
  refresh();
  saveSoon();
}
$('undo').onclick = () => { const l = undoList.pop(); if (l) { redoList.push(l); flip(l); } };
$('redo').onclick = () => { const l = redoList.pop(); if (l) { undoList.push(l); flip(l); } };
$('fit').onclick = fit;
$('mFit').onclick = () => { $('dMenu').close(); fit(); saveSoon(); };

function block(a, b) {
  // all eligible cells done already: clear them, otherwise finish them
  const { cols, rows } = cur.state;
  const ids = [];
  for (let r = Math.max(0, Math.min(a[1], b[1])); r <= Math.min(rows - 1, Math.max(a[1], b[1])); r++)
    for (let c = Math.max(0, Math.min(a[0], b[0])); c <= Math.min(cols - 1, Math.max(a[0], b[0])); c++) {
      const i = r * cols + c;
      if (stitched(i) && (!sel || cur.state.cells[i] === sel)) ids.push(i);
    }
  const value = ids.every((i) => cur.state.done[i]) ? 0 : 1;
  const list = [];
  for (const i of ids) put(i, value, list);
  cur.dirty = true;
  commit(list);
}
const cellAt = (px, py) => [Math.floor((px - V.x) / V.s), Math.floor((py - V.y) / V.s)];
const inside = ([c, r]) => c >= 0 && r >= 0 && c < cur.state.cols && r < cur.state.rows;

const fingers = new Map();
let pinch = null;
const at = (e) => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
let space = false;
cv.onpointerdown = (e) => {
  if (!cur) return;
  cv.focus({ preventScroll: true });
  cv.setPointerCapture(e.pointerId);
  const p = at(e);
  fingers.set(e.pointerId, p);
  if (fingers.size === 2) {
    // second finger: it was a pinch all along, so take back what the first one marked
    if (stroke?.list?.length) {
      for (const i of stroke.list) { cur.state.done[i] ^= 1; cur.left[cur.state.cells[i] - 1] -= cur.state.done[i] ? 1 : -1; }
      cur.dirty = true;
    }
    stroke = null;
    const [a, b] = [...fingers.values()];
    pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
    draw();
    return;
  }
  if (fingers.size > 2) return;
  const cell = cellAt(...p);
  const use = e.button === 1 || e.button === 2 || space || cur.state.locked ? 'pan' : tool;
  stroke = { use, from: p, last: p, cell, moved: false, list: [], plain: use !== tool || cur.state.locked };
  if (use === 'pen') {
    if (!inside(cell)) return;
    const i = cell[1] * cur.state.cols + cell[0];
    stroke.value = stitched(i) && (!sel || cur.state.cells[i] === sel) ? (cur.state.done[i] ? 0 : 1) : null;
    if (stroke.value !== null) { put(i, stroke.value, stroke.list); cur.dirty = true; }
    draw();
  } else if (use === 'rect') {
    stroke.box = [cell, cell];
    draw();
  }
};
cv.onpointermove = (e) => {
  if (!fingers.has(e.pointerId) || !cur) return;
  const p = at(e);
  fingers.set(e.pointerId, p);
  if (pinch && fingers.size >= 2) {
    const [a, b] = [...fingers.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    V.x += m[0] - pinch.m[0];
    V.y += m[1] - pinch.m[1];
    zoom(d / Math.max(1, pinch.d), m[0], m[1]);
    pinch = { d, m };
    return;
  }
  if (!stroke) return;
  if (Math.hypot(p[0] - stroke.from[0], p[1] - stroke.from[1]) > 6) stroke.moved = true;
  if (stroke.use === 'pen') {
    // fill the cells between two events so that a quick swipe leaves no holes
    for (const q of e.getCoalescedEvents?.().map(at).concat([p]) || [p]) {
      const [c, r] = cellAt(...q);
      const n = Math.max(Math.abs(c - stroke.cell[0]), Math.abs(r - stroke.cell[1]), 1);
      for (let k = 1; k <= n; k++) {
        const x = Math.round(stroke.cell[0] + ((c - stroke.cell[0]) * k) / n);
        const y = Math.round(stroke.cell[1] + ((r - stroke.cell[1]) * k) / n);
        if (!inside([x, y])) continue;
        const i = y * cur.state.cols + x;
        // with a colour highlighted the swipe may start beside it: the first matching cell decides
        if (stroke.value == null && stitched(i) && (!sel || cur.state.cells[i] === sel)) stroke.value = cur.state.done[i] ? 0 : 1;
        if (stroke.value != null) put(i, stroke.value, stroke.list);
      }
      stroke.cell = [c, r];
    }
    cur.dirty = true;
  } else if (stroke.use === 'rect') stroke.box[1] = cellAt(...p);
  else {
    V.x += p[0] - stroke.last[0];
    V.y += p[1] - stroke.last[1];
    hold();
  }
  stroke.last = p;
  draw();
};
const up = (e) => {
  if (!fingers.delete(e.pointerId) || !cur) return;
  if (pinch) {
    if (!fingers.size) { pinch = null; saveSoon(); }
    return;
  }
  const q = stroke;
  stroke = null;
  if (!q) return;
  if (e.type === 'pointercancel') { if (q.list.length) commit(q.list); return draw(); }
  if (q.use === 'pen') commit(q.list);
  else if (q.use === 'rect') block(...q.box);
  else if (!q.moved && !q.plain && inside(q.cell)) {
    const [c, r] = q.cell;
    const i = r * cur.state.cols + c;
    if (q.use === 'ten') {
      const [a, b] = [Math.floor(c / 10) * 10, Math.floor(r / 10) * 10];
      block([a, b], [a + 9, b + 9]);
    } else if (q.use === 'pin') {
      if (cur.state.parks[i]) delete cur.state.parks[i];
      else if (stitched(i)) cur.state.parks[i] = 1;
      saveSoon();
    } else choose(stitched(i) && cur.state.cells[i] !== sel ? cur.state.cells[i] : 0);
  } else {
    if (cur.state.locked && !q.moved && !e.button) toast(t('lockedTap'));
    saveSoon();
  }
  draw();
};
cv.onpointerup = cv.onpointercancel = up;
cv.oncontextmenu = (e) => e.preventDefault();
cv.addEventListener('wheel', (e) => {
  if (!cur) return;
  e.preventDefault();
  if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
    V.x -= e.deltaX || e.deltaY;
    hold();
    draw();
  } else zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.0022)), ...at(e));
}, { passive: false });
for (const n of ['gesturestart', 'gesturechange']) addEventListener(n, (e) => view === 'work' && e.preventDefault());

const KEYS = { h: 'pan', d: 'pen', r: 'rect', t: 'ten', p: 'pin' };
addEventListener('keydown', (e) => {
  if (view !== 'work' || document.querySelector('dialog[open]') || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (cur.state.locked && (KEYS[k] || k === 'n' || k === 'escape')) return toast(t('lockedTap'));
  if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) {
    e.preventDefault();
    $(k === 'y' || e.shiftKey ? 'redo' : 'undo').click();
  } else if (e.ctrlKey || e.metaKey || e.altKey) return;
  else if (k === 'l') $('lock').click();
  else if (KEYS[k]) setTool(KEYS[k]);
  else if (k === '+' || k === '=') zoom(1.25, W / 2, H / 2);
  else if (k === '-') zoom(0.8, W / 2, H / 2);
  else if (k === '0') fit();
  else if (k === 'n' && sel) nearest();
  else if (k === 'escape') choose(0);
  else if (k === ' ' && e.target === cv) { e.preventDefault(); space = true; }
  else if (/^arrow/.test(k) && e.target === cv) {
    e.preventDefault();
    V.x += k === 'arrowleft' ? 80 : k === 'arrowright' ? -80 : 0;
    V.y += k === 'arrowup' ? 80 : k === 'arrowdown' ? -80 : 0;
    hold();
    draw();
  }
});
addEventListener('keyup', (e) => { if (e.key === ' ') space = false; });

/* lock: during a break nothing can be marked or picked, only moved and zoomed */
function showLock() {
  const on = !!cur.state.locked;
  $('lock').ariaPressed = String(on);
  $('lock').title = $('lock').ariaLabel = t(on ? 'unlock' : 'lock');
  $('lock').querySelector('use').setAttribute('href', on ? '#i-lock' : '#i-unlock');
  $('work').classList.toggle('locked', on);
  for (const id of ['tools', 'pal', 'active']) $(id).inert = on;
  cv.style.cursor = on || tool === 'pan' ? 'grab' : 'crosshair';
  refresh();
}
$('lock').onclick = () => {
  cur.state.locked = !cur.state.locked;
  $('pal').classList.remove('open');
  showLock();
  toast(t(cur.state.locked ? 'lockedNow' : 'unlockedNow'));
  saveSoon();
};
// a click on the switched-off panels lands on the frame around them
$('work').addEventListener('click', (e) => { if (e.target === $('work') && cur?.state.locked) toast(t('lockedTap')); });

const HINT = { pan: 'hPan', pen: 'hPen', rect: 'hRect', ten: 'hTen', pin: 'hPin' };
function setTool(name) {
  if (!HINT[name]) name = 'pen';
  tool = name;
  memo.set('tool', name);
  for (const b of $('tools').children) b.ariaPressed = String(b.dataset.tool === name);
  cv.style.cursor = name === 'pan' ? 'grab' : 'crosshair';
  toast(t(HINT[name]));
}
$('tools').onclick = (e) => { const b = e.target.closest('button'); if (b) setTool(b.dataset.tool); };
let toastTimer = 0;
function toast(text, ms = 2600) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), ms);
}

/* threads */
function choose(id) {
  sel = id;
  $('pal').classList.remove('open');
  cur.dirty = true;
  refresh();
  if (id) document.querySelector(`.sym[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  draw();
}
const label = (s) => s.code || t('unknown');
function drawPalette() {
  const { state, n, left } = cur;
  const how = memo.get('sort') || 'n';
  $('sort').value = how;
  $('hideDone').checked = memo.get('hideDone') === '1';
  const ids = state.symbols.map((_, i) => i).filter((i) => !state.symbols[i].fabric && n[i] && (!$('hideDone').checked || left[i]));
  ids.sort((a, b) =>
    how === 'code' ? (state.symbols[a].code || '~').localeCompare(state.symbols[b].code || '~', 'en', { numeric: true })
    : how === 'left' ? (left[a] || 1e9) - (left[b] || 1e9)
    : n[b] - n[a]);
  const at = $('list').scrollTop;
  $('list').replaceChildren(
    ...ids.map((i) => {
      const s = state.symbols[i];
      const sw = el('i');
      sw.style.background = s.hex || PLAIN;
      const b = el('button', { className: 'sym', onclick: () => choose(sel === i + 1 ? 0 : i + 1) },
        el('img', { src: s.pic, alt: '' }), sw, el('span', {}, el('b', { textContent: label(s) }), ...(s.was ? [el('small', { className: 'was', textContent: t('swapFor', { c: s.was.code }) })] : []), el('small', { textContent: s.name })), el('u'));
      b.dataset.id = i + 1;
      const w = el('button', { className: 'icon' + (s.was ? ' on' : ''), title: t('swap'), ariaLabel: `${t('swap')}: ${label(s)}`, onclick: () => openSwap(i) });
      w.innerHTML = '<svg><use href="#i-swap"/></svg>';
      return el('div', { className: 'row' }, b, w);
    }),
  );
  $('list').scrollTop = at;
  refresh();
}
function refresh() {
  if (!cur) return;
  const { state, n, left } = cur;
  let all = 0;
  let open = 0;
  state.symbols.forEach((s, i) => { if (!s.fabric) { all += n[i]; open += left[i]; } });
  const p = percent({ all, done: all - open });
  $('wpct').textContent = `${p}% · ${num(all - open)} / ${num(all)}`;
  $('wbar').style.width = p + '%';
  $('undo').disabled = state.locked || !undoList.length;
  $('redo').disabled = state.locked || !redoList.length;
  for (const b of $('list').querySelectorAll('.sym')) {
    const i = b.dataset.id - 1;
    b.ariaPressed = String(sel === i + 1);
    b.classList.toggle('done', !left[i]);
    b.lastChild.replaceChildren(left[i] ? num(left[i]) : t('finished'), el('span', {}, el('br'), `/ ${num(n[i])}`));
  }
  $('active').hidden = !sel;
  if (sel) {
    const s = state.symbols[sel - 1];
    $('aPic').src = s.pic;
    $('aSw').style.background = s.hex || PLAIN;
    $('aCode').textContent = [label(s), s.was ? `(${t('swapFor', { c: s.was.code })})` : s.name].filter(Boolean).join(' ');
    $('aLeft').textContent = left[sel - 1] ? t('left', { n: num(left[sel - 1]) }) : t('finished');
    $('aNext').disabled = !left[sel - 1];
  }
}
$('sort').onchange = () => { memo.set('sort', $('sort').value); drawPalette(); };
$('hideDone').onchange = () => { memo.set('hideDone', $('hideDone').checked ? '1' : '0'); drawPalette(); };
$('palOpen').onclick = () => $('pal').classList.add('open');
$('palClose').onclick = () => $('pal').classList.remove('open');
$('aOff').onclick = () => choose(0);
$('aNext').onclick = () => nearest();
function nearest() {
  // closest unfinished stitch of this colour that is not already well inside the view
  const { state } = cur;
  const [cx, cy] = [(W / 2 - V.x) / V.s, (H / 2 - V.y) / V.s];
  let best = -1;
  let bd = Infinity;
  for (let i = 0; i < state.cells.length; i++) {
    if (state.cells[i] !== sel || state.done[i]) continue;
    const d = ((i % state.cols) + 0.5 - cx) ** 2 + (Math.floor(i / state.cols) + 0.5 - cy) ** 2;
    if (d < bd) [bd, best] = [d, i];
  }
  if (best < 0) return;
  V.s = Math.max(V.s, 20);
  V.x = W / 2 - ((best % state.cols) + 0.5) * V.s;
  V.y = H / 2 - (Math.floor(best / state.cols) + 0.5) * V.s;
  draw();
  saveSoon();
}

$('aEdit').onclick = () => {
  const { state, n } = cur;
  const s = state.symbols[sel - 1];
  $('ePic').src = s.pic;
  $('eN').textContent = t('stitchN', { n: num(n[sel - 1]) });
  $('eCode').value = s.code;
  $('eName').value = s.name;
  $('eHex').value = s.hex || PLAIN;
  $('eFabric').checked = s.fabric;
  $('eMerge').replaceChildren(
    el('option', { value: '', textContent: t('noMerge') }),
    ...state.symbols.map((q, i) => [q, i]).filter(([q, i]) => i !== sel - 1 && n[i]).map(([q, i]) => el('option', { value: i + 1, textContent: `${q.fabric ? t('fabric') : [label(q), q.name].filter(Boolean).join(' ')} (${num(n[i])})` })),
  );
  $('dSym').showModal();
};
$('eCode').oninput = () => {
  const c = $('eCode').value.trim().toUpperCase().replace(/^DMC\s*/, '');
  const d = engine.dmcByCode.get(c) || engine.dmcByCode.get('0' + c);
  if (d) { $('eName').value = d[1]; $('eHex').value = '#' + d[2].toLowerCase(); }
};
$('eSave').onclick = () => {
  const { state } = cur;
  const s = state.symbols[sel - 1];
  const raw = $('eCode').value.trim().replace(/^DMC\s*/i, '');
  const d = engine.dmcByCode.get(raw.toUpperCase()) || engine.dmcByCode.get('0' + raw);
  s.code = d ? d[0] : raw;
  s.name = $('eName').value.trim();
  s.hex = $('eHex').value;
  s.fabric = $('eFabric').checked;
  if (s.was?.code === s.code) delete s.was;
  const to = +$('eMerge').value;
  if (to) for (let i = 0; i < state.cells.length; i++) if (state.cells[i] === sel) state.cells[i] = to;
  // finished marks make no sense on bare fabric
  for (let i = 0; i < state.cells.length; i++) if (state.done[i] && !stitched(i)) state.done[i] = 0;
  undoList.length = redoList.length = 0;
  recount();
  $('dSym').close();
  choose(to && !state.symbols[to - 1].fabric ? to : s.fabric || to ? 0 : sel);
  drawPalette();
  saveSoon();
};

/* use another thread: the chart's own thread stays in s.was so it can be shown and restored */
const lab = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => ((v /= 255) > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92));
  const f = (v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
// CIE94: greys are judged strictly, vivid colours more loosely, as the eye does
function apart(p, q) {
  const c1 = Math.hypot(p[1], p[2]);
  const c2 = Math.hypot(q[1], q[2]);
  const dc = c1 - c2;
  const dh = Math.max(0, (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 - dc * dc);
  return Math.hypot(p[0] - q[0], dc / (1 + 0.045 * c1), Math.sqrt(dh) / (1 + 0.015 * c1));
}
const findDmc = (raw) => engine.dmcByCode.get(raw.toUpperCase()) || engine.dmcByCode.get('0' + raw);
let swapping = -1;
function openSwap(i) {
  swapping = i;
  const s = cur.state.symbols[i];
  const o = s.was || s;
  $('wPic').src = s.pic;
  $('wSw').style.background = o.hex || PLAIN;
  $('wOrig').textContent = [label(o), o.name].filter(Boolean).join(' ');
  $('wNow').textContent = s.was ? t('swapNow', { c: [s.code, s.name].filter(Boolean).join(' ') }) : '';
  $('wBack').hidden = !s.was;
  $('wBack').textContent = s.was ? t('swapBack', { c: s.was.code }) : '';
  $('wIn').value = '';
  listSwaps();
  $('dSwap').showModal();
  $('wList').scrollTop = 0;
}
function listSwaps() {
  const { state, n } = cur;
  const s = state.symbols[swapping];
  const o = s.was || s;
  const raw = $('wIn').value.trim().replace(/^DMC\s*/i, '');
  const q = raw.toLowerCase();
  const used = new Set(state.symbols.filter((v, i) => i !== swapping && n[i] && !v.fabric).map((v) => v.code));
  const from = lab(o.hex || PLAIN);
  let found = [...new Set(engine.dmcByCode.values())].filter((d) => d[0] !== o.code && d[0] !== s.code);
  if (q) found = found.filter((d) => d[0].toLowerCase().startsWith(q) || q.split(/\s+/).every((w) => d[1].toLowerCase().includes(w)));
  const exact = q && findDmc(raw);
  const far = new Map(found.map((d) => [d, d === exact ? -1 : apart(from, lab('#' + d[2]))]));
  if (exact && !far.has(exact) && exact[0] !== o.code && exact[0] !== s.code) { found.push(exact); far.set(exact, -1); }
  found.sort((a, b) => far.get(a) - far.get(b));
  $('wHead').textContent = t(q ? 'swapFound' : 'swapNear');
  const line = (hex, top, sub, go) => {
    const i = el('i');
    i.style.background = `linear-gradient(90deg, ${o.hex || PLAIN} 50%, ${hex} 50%)`;
    return el('button', { onclick: go }, i, el('span', {}, el('b', { textContent: top }), el('small', { textContent: sub })));
  };
  const rows = found.slice(0, q ? 30 : 8).map((d) => {
    const hex = '#' + d[2].toLowerCase();
    return line(hex, d[0], used.has(d[0]) ? `${d[1]} · ${t('swapUsed')}` : d[1], () => swapTo(d[0], d[1], hex));
  });
  if (q && !exact) rows.push(line(o.hex || PLAIN, t('swapOther', { c: raw }), '', () => swapTo(raw, '', o.hex)));
  $('wList').replaceChildren(...rows);
}
function swapTo(code, name, hex) {
  const s = cur.state.symbols[swapping];
  // a symbol that had no number is only being named, so there is nothing to go back to
  if (!s.was && s.code) s.was = { code: s.code, name: s.name, hex: s.hex };
  Object.assign(s, { code, name, hex });
  if (s.was?.code === code) delete s.was;
  $('dSwap').close();
  cur.dirty = true;
  drawPalette();
  draw();
  saveSoon();
}
$('wIn').oninput = listSwaps;
$('wIn').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); if ($('wList').children.length === 1 || findDmc($('wIn').value.trim().replace(/^DMC\s*/i, ''))) $('wList').firstChild.click(); } };
$('wBack').onclick = () => { const w = cur.state.symbols[swapping].was; swapTo(w.code, w.name, w.hex); };

/* menu */
$('more').onclick = () => {
  showStyle();
  $('dMenu').showModal();
};
function showStyle() {
  const { state } = cur;
  for (const b of $('style').children) b.ariaPressed = String(b.dataset.v === state.style);
  $('penSet').hidden = state.style !== 'marker';
  $('pens').replaceChildren(...['', ...Object.keys(PENS)].map((k) => {
    const b = el('button', { textContent: k ? '' : t('penAuto'), title: t(k ? 'pen_' + k : 'penAutoL'), ariaPressed: String((state.pen || '') === k) });
    b.ariaLabel = b.title;
    b.dataset.pen = k;
    if (k) b.style.background = PENS[k];
    return b;
  }));
}
$('pens').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const k = b.dataset.pen;
  cur.state.pen = k;
  showStyle();
  $('pens').querySelector(`[data-pen="${k}"]`).focus();
  cur.dirty = true;
  draw();
  saveSoon();
};
$('style').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  cur.state.style = b.dataset.v;
  showStyle();
  cur.dirty = true;
  draw();
  saveSoon();
};
$('mRename').onclick = async () => {
  $('dMenu').close();
  const v = await ask(t('rename'), '', { input: cur.state.name, yes: t('save') });
  if (v?.trim()) { cur.state.name = $('wname').textContent = v.trim().slice(0, 80); saveSoon(); }
};
$('mStats').onclick = () => {
  $('dMenu').close();
  const { state } = cur;
  const n = totals(state);
  const worked = Object.values(state.days).filter((v) => v > 0);
  const mean = worked.length ? Math.round(worked.reduce((a, b) => a + b, 0) / worked.length) : 0;
  const facts = [['done', `${num(n.done)} (${percent(n)}%)`], ['remaining', num(n.all - n.done)], ['today', num(Math.max(0, state.days[today()] || 0))]];
  if (mean) facts.push(['perDay', num(mean)], ['eta', t('etaDays', { n: num(Math.ceil((n.all - n.done) / mean)) })]);
  $('sFacts').replaceChildren(...facts.flatMap(([k, v]) => [el('dt', { textContent: t(k) }), el('dd', { textContent: v })]));
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 13 + i); return [d.getDate(), Math.max(0, state.days[today(d)] || 0)]; });
  const top = Math.max(1, ...days.map((d) => d[1]));
  $('days').replaceChildren(...days.map(([d, v]) => {
    const bar = el('i');
    bar.style.height = (v / top) * 96 + 'px';
    return el('div', { title: num(v) }, bar, String(d));
  }));
  $('dStats').showModal();
};
$('mBackup').onclick = async () => {
  $('dMenu').close();
  await saveNow();
  const text = await store.pack(cur.chart, cur.state);
  const name = `${cur.state.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'chart'}-${today()}.json`;
  const data = new Blob([text], { type: 'application/json' });
  if (window.claude?.use) {
    try {
      const d = await window.claude.use('downloads');
      if (!d) throw new Error('unavailable');
      await d.save({ filename: name, data });
    } catch (e) {
      if (!/declin|cancel|denied/i.test(String(e?.code || e))) ask(t('backup'), t('saveFail'), { no: false });
    }
    return;
  }
  const a = el('a', { href: URL.createObjectURL(data), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
let orig = null;
$('mPdf').onclick = async () => {
  $('dMenu').close();
  if (!cur.chart.pdf) return ask(t('original'), t('noPdf'), { no: false });
  if (orig?.id !== cur.state.id) orig = { id: cur.state.id, i: 0, src: await engine.openFile(cur.chart.pdf, () => ask(t('pw'), t('pwT'), { input: '', type: 'password' })) };
  $('dPdf').showModal();
  origPage();
};
async function origPage() {
  const p = orig.src.pages[orig.i];
  $('oNo').textContent = `${orig.i + 1} / ${orig.src.pages.length}`;
  $('oPrev').disabled = !orig.i;
  $('oNext').disabled = orig.i === orig.src.pages.length - 1;
  const s = 1800 / Math.max(p.w, p.h);
  const c = engine.newCanvas(p.w * s, p.h * s);
  await p.draw(c, s, s, 0, 0);
  if (orig.src.pages[orig.i] !== p) return;
  $('oPage').width = c.width;
  $('oPage').height = c.height;
  $('oPage').getContext('2d').drawImage(c, 0, 0);
}
$('oPrev').onclick = () => { orig.i--; origPage(); };
$('oNext').onclick = () => { orig.i++; origPage(); };

/* ---------- start ---------- */
speak();
await store.ready();
if (!(await store.all('states')).length && memo.get('nosample') !== '1') {
  await keep(sampleChart(), t('sample'), { sample: true });
  idle();
}
show('home');
await home();
if ('serviceWorker' in navigator && !window.claude && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
startAds();
