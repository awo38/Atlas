// Synchronisation mit einem privaten GitHub-Repository
//   data.json        → Orte & Reisen
//   photos/<id>.jpg  → Fotos (+ <id>_t.jpg als Vorschaubild)
//   docs/<id>        → Buchungsbestätigungen
import { blobs } from './store.js';

const API = 'https://api.github.com';
const CFG_KEY = 'atlas.sync';

export function getConfig() {
  try { return JSON.parse(localStorage.getItem(CFG_KEY)) || null; } catch { return null; }
}
export function setConfig(c) {
  try {
    if (c) localStorage.setItem(CFG_KEY, JSON.stringify(c));
    else localStorage.removeItem(CFG_KEY);
  } catch {}
}
export const isConfigured = () => {
  const c = getConfig();
  return !!(c && c.repo && c.token);
};

function headers(c, extra = {}) {
  return {
    Authorization: `Bearer ${c.token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  };
}

async function gh(c, path, opts = {}) {
  const r = await fetch(`${API}/repos/${c.repo}${path}`, {
    ...opts,
    headers: headers(c, opts.headers),
    cache: 'no-store',
  });
  return r;
}

const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

function b64FromBlob(blob) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1]);
    fr.onerror = rej;
    fr.readAsDataURL(blob);
  });
}
function b64FromText(t) {
  return btoa(unescape(encodeURIComponent(t)));
}
function textFromB64(b) {
  return decodeURIComponent(escape(atob(b.replace(/\n/g, ''))));
}

export async function testConnection(c) {
  const r = await gh(c, '');
  if (r.status === 404) throw new Error('Repository nicht gefunden – Name prüfen und ob der Token Zugriff hat.');
  if (r.status === 401) throw new Error('Token ungültig oder abgelaufen.');
  if (!r.ok) throw new Error(`GitHub antwortet mit ${r.status}.`);
  const j = await r.json();
  if (!j.private) throw new Error('Das Daten-Repository ist öffentlich. Bitte auf „Private“ stellen – deine Buchungen gehören nicht ins Netz.');
  return j;
}

async function remotePaths(c) {
  const r = await gh(c, `/git/trees/${encodeURIComponent(c.branch || 'main')}?recursive=1`);
  if (r.status === 409 || r.status === 404) return new Set(); // leeres Repo
  if (!r.ok) throw new Error(`Dateiliste: ${r.status}`);
  const j = await r.json();
  return new Set(j.tree.filter((t) => t.type === 'blob').map((t) => t.path));
}

async function readData(c) {
  const r = await gh(c, `/contents/data.json`);
  if (r.status === 404) return { data: null, sha: null };
  if (!r.ok) throw new Error(`data.json lesen: ${r.status}`);
  const j = await r.json();
  let text;
  if (j.content) text = textFromB64(j.content);
  else {
    const raw = await gh(c, `/contents/data.json`, { headers: { Accept: 'application/vnd.github.raw' } });
    text = await raw.text();
  }
  return { data: JSON.parse(text), sha: j.sha };
}

async function putFile(c, path, b64, message, sha) {
  const body = { message, content: b64 };
  if (sha) body.sha = sha;
  const r = await gh(c, `/contents/${enc(path)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const t = await r.text();
    const e = new Error(`${path} hochladen: ${r.status}`);
    e.status = r.status; e.detail = t;
    throw e;
  }
  return r.json();
}

export async function fetchBlob(path) {
  const c = getConfig();
  if (!c) return null;
  const r = await gh(c, `/contents/${enc(path)}`, { headers: { Accept: 'application/vnd.github.raw' } });
  if (!r.ok) return null;
  return r.blob();
}

// Pro Eintrag gewinnt die jüngere Änderung (updatedAt). Gelöschte bleiben als Grabstein.
function mergeList(a = [], b = []) {
  const m = new Map();
  for (const x of a) m.set(x.id, x);
  for (const y of b) {
    const x = m.get(y.id);
    if (!x || (y.updatedAt || 0) > (x.updatedAt || 0)) m.set(y.id, y);
  }
  return [...m.values()];
}
export function mergeState(local, remote) {
  if (!remote) return local;
  return {
    version: 1,
    places: mergeList(local.places, remote.places),
    trips: mergeList(local.trips, remote.trips),
  };
}

// Alle Datei-Pfade, die ein Zustand referenziert
export function referencedFiles(state) {
  const out = [];
  for (const p of state.places) {
    if (p.deleted) continue;
    for (const ph of p.photos || []) {
      out.push({ key: ph.id, path: `photos/${ph.id}.jpg`, lazy: true });
      out.push({ key: ph.id + '_t', path: `photos/${ph.id}_t.jpg` });
    }
  }
  for (const t of state.trips) {
    if (t.deleted) continue;
    for (const it of t.items || []) {
      if (it.deleted) continue;
      for (const d of it.docs || []) out.push({ key: d.id, path: `docs/${d.id}${d.ext || ''}` });
    }
  }
  return out;
}

let running = null;
export function sync(getState, setState, onProgress = () => {}) {
  if (running) return running;
  running = (async () => {
    const c = getConfig();
    if (!c) throw new Error('Sync ist nicht eingerichtet.');
    onProgress('Lade Stand von GitHub …');
    const [{ data: remote, sha }, paths] = await Promise.all([readData(c), remotePaths(c)]);
    const merged = mergeState(getState(), remote);
    await setState(merged);

    // fehlende Dateien hochladen
    const files = referencedFiles(merged);
    const localKeys = new Set(await blobs.keys());
    const up = files.filter((f) => !paths.has(f.path) && localKeys.has(f.key));
    let i = 0;
    for (const f of up) {
      onProgress(`Lade hoch ${++i}/${up.length} …`);
      const b = await blobs.get(f.key);
      if (b) await putFile(c, f.path, await b64FromBlob(b), `Datei ${f.path}`);
    }

    // fehlende Dateien herunterladen (Vorschaubilder & Bestätigungen sofort, große Fotos bei Bedarf)
    const down = files.filter((f) => !f.lazy && !localKeys.has(f.key) && paths.has(f.path));
    i = 0;
    for (const f of down) {
      onProgress(`Lade herunter ${++i}/${down.length} …`);
      const b = await fetchBlob(f.path);
      if (b) await blobs.set(f.key, b);
    }

    // data.json schreiben, falls sich etwas geändert hat
    const now = JSON.stringify(stripLocal(getState()), null, 1);
    const before = remote ? JSON.stringify(stripLocal(remote), null, 1) : null;
    if (now !== before) {
      onProgress('Speichere data.json …');
      try {
        await putFile(c, 'data.json', b64FromText(now), 'Atlas aktualisiert', sha);
      } catch (e) {
        if (e.status === 409 || e.status === 422) {
          // Jemand anderes (z. B. ein anderes Gerät) war schneller → neu zusammenführen
          const again = await readData(c);
          const m2 = mergeState(getState(), again.data);
          await setState(m2);
          await putFile(c, 'data.json', b64FromText(JSON.stringify(stripLocal(m2), null, 1)), 'Atlas aktualisiert', again.sha);
        } else throw e;
      }
    }
    const t = Date.now();
    setConfig({ ...getConfig(), lastSync: t });
    return t;
  })().finally(() => { running = null; });
  return running;
}

function stripLocal(s) {
  return { version: 1, places: s.places || [], trips: s.trips || [] };
}
