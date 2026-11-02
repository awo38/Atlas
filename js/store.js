// Lokale Datenhaltung: IndexedDB (offline, auf dem Gerät)
// state  → ein JSON-Dokument mit Orten und Reisen
// blobs  → Fotos und Buchungsbestätigungen (Binärdateien)

const DB_NAME = 'atlas';
let dbp;

function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('kv');
        d.createObjectStore('blobs');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}

async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => res(out && 'result' in out ? out.result : out);
    t.onerror = () => rej(t.error);
  });
}

export const kv = {
  get: (k) => tx('kv', 'readonly', (s) => s.get(k)),
  set: (k, v) => tx('kv', 'readwrite', (s) => s.put(v, k)),
};

export const blobs = {
  get: (k) => tx('blobs', 'readonly', (s) => s.get(k)),
  set: (k, v) => tx('blobs', 'readwrite', (s) => s.put(v, k)),
  del: (k) => tx('blobs', 'readwrite', (s) => s.delete(k)),
  keys: () => tx('blobs', 'readonly', (s) => s.getAllKeys()),
  clear: () => tx('blobs', 'readwrite', (s) => s.clear()),
};

export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function emptyState() {
  return { version: 1, places: [], trips: [] };
}

export async function loadState() {
  const s = await kv.get('state');
  return s || emptyState();
}

export async function saveState(s) {
  await kv.set('state', s);
}

// Nur nicht gelöschte Einträge
export const live = (arr) => arr.filter((x) => !x.deleted);

// Bild verkleinern → { full, thumb } als JPEG
export async function compressImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const make = (max, q) => {
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * s);
      c.height = Math.round(img.naturalHeight * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return new Promise((r) => c.toBlob(r, 'image/jpeg', q));
    };
    const full = await make(1800, 0.82);
    const thumb = await make(480, 0.74);
    return { full, thumb, ratio: img.naturalWidth / img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}
