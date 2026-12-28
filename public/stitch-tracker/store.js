// Saves charts (big, written once) and progress (small, written often) in IndexedDB.
// Falls back to memory where the browser blocks storage.
let db = null;
const memory = { charts: new Map(), states: new Map() };
export let lasting = true;

export async function ready() {
  try {
    db = await new Promise((ok, no) => {
      const q = indexedDB.open('stitch-tracker', 1);
      q.onupgradeneeded = () => {
        q.result.createObjectStore('charts', { keyPath: 'id' });
        q.result.createObjectStore('states', { keyPath: 'id' });
      };
      q.onsuccess = () => ok(q.result);
      q.onerror = () => no(q.error);
      q.onblocked = () => no(new Error('blocked'));
    });
  } catch {
    lasting = false;
  }
}
function run(name, mode, fn) {
  return new Promise((ok, no) => {
    const t = db.transaction(name, mode);
    const q = fn(t.objectStore(name));
    t.oncomplete = () => ok(q.result);
    t.onerror = t.onabort = () => no(t.error || q.error);
  });
}
export const put = (name, v) => (db ? run(name, 'readwrite', (s) => s.put(v)) : Promise.resolve(memory[name].set(v.id, v)));
export const get = (name, id) => (db ? run(name, 'readonly', (s) => s.get(id)) : Promise.resolve(memory[name].get(id)));
export const all = (name) => (db ? run(name, 'readonly', (s) => s.getAll()) : Promise.resolve([...memory[name].values()]));
export const remove = (name, id) => (db ? run(name, 'readwrite', (s) => s.delete(id)) : Promise.resolve(memory[name].delete(id)));

/* backup file: one JSON with the binary parts as base64 */
const b64 = (blob) =>
  new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });
const unb64 = (url) => {
  const [head, body] = url.split(',');
  const bin = atob(body);
  const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return new Blob([a], { type: head.slice(5).split(';')[0] });
};
export async function pack(chart, state) {
  return JSON.stringify({
    app: 'stitch-tracker',
    v: 1,
    chart: { ...chart, over: await b64(chart.over), pdf: chart.pdf ? await b64(chart.pdf) : null, pictures: await Promise.all(chart.pictures.map(async (p) => ({ ...p, blob: await b64(p.blob) }))) },
    state: { ...state, cells: [...state.cells], done: [...state.done] },
  });
}
export function unpack(text) {
  const d = JSON.parse(text);
  if (d.app !== 'stitch-tracker' || !d.chart || !d.state) throw new Error('not a backup');
  const c = d.chart;
  const s = d.state;
  const n = s.cols * s.rows;
  if (!(n > 0) || s.cells.length !== n || s.done.length !== n) throw new Error('damaged backup');
  return {
    chart: { ...c, over: unb64(c.over), pdf: c.pdf ? unb64(c.pdf) : null, pictures: c.pictures.map((p) => ({ ...p, blob: unb64(p.blob) })) },
    state: { ...s, cells: Uint16Array.from(s.cells), done: Uint8Array.from(s.done) },
  };
}
