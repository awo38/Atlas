import { loadState, saveState, blobs, uid, live, compressImage, emptyState } from './store.js';
import * as Sync from './sync.js';
import { AtlasMap, km, esc } from './map.js';
import { demoState } from './demo.js';

/* ─────────────────────────── Grundlagen ─────────────────────────── */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const MAX_PHOTOS = 10;

let S = emptyState();
let map;
let view = 'atlas';
let currentTripId = null;
let AIRPORTS = null;
const urlCache = new Map();

const regionName = (() => {
  try { const d = new Intl.DisplayNames(['de'], { type: 'region' }); return (c) => (c ? d.of(c.toUpperCase()) : ''); }
  catch { return (c) => c || ''; }
})();

const MONTHS = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const MONTHS_L = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const parseD = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d || 1); };
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysBetween = (a, b) => Math.round((parseD(b) - parseD(a)) / 864e5);
const fmtMonth = (ym) => { if (!ym) return ''; const [y, m] = ym.split('-'); return m ? `${MONTHS_L[+m - 1]} ${y}` : y; };
const year = (ym) => (ym || '').slice(0, 4);
const fmtDay = (iso) => { const d = parseD(iso); return `${WD[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`; };
const fmtShort = (iso) => { const d = parseD(iso); return `${d.getDate()}. ${MONTHS[d.getMonth()]}`; };
const nf = new Intl.NumberFormat('de-DE');

function fmtRange(a, b) {
  if (!a) return '';
  const A = parseD(a), B = b ? parseD(b) : null;
  if (!B) return `${A.getDate()}. ${MONTHS_L[A.getMonth()]} ${A.getFullYear()}`;
  if (A.getFullYear() === B.getFullYear() && A.getMonth() === B.getMonth())
    return `${A.getDate()}.–${B.getDate()}. ${MONTHS_L[B.getMonth()]} ${B.getFullYear()}`;
  if (A.getFullYear() === B.getFullYear())
    return `${A.getDate()}. ${MONTHS[A.getMonth()]} – ${B.getDate()}. ${MONTHS[B.getMonth()]} ${B.getFullYear()}`;
  return `${A.getDate()}. ${MONTHS[A.getMonth()]} ${A.getFullYear()} – ${B.getDate()}. ${MONTHS[B.getMonth()]} ${B.getFullYear()}`;
}

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

async function blobURL(key, remotePath) {
  if (urlCache.has(key)) return urlCache.get(key);
  let b = await blobs.get(key);
  if (!b && remotePath && Sync.isConfigured() && navigator.onLine) {
    try { b = await Sync.fetchBlob(remotePath); if (b) await blobs.set(key, b); } catch {}
  }
  if (!b) return null;
  const u = URL.createObjectURL(b);
  urlCache.set(key, u);
  return u;
}
const thumbURL = (ph) => blobURL(ph.id + '_t', `photos/${ph.id}_t.jpg`);
const fullURL = async (ph) => (await blobURL(ph.id, `photos/${ph.id}.jpg`)) || thumbURL(ph);

async function commit() {
  await saveState(S);
  render();
  scheduleSync();
}

/* ─────────────────────────── Flughäfen ─────────────────────────── */
async function airports() {
  if (AIRPORTS) return AIRPORTS;
  const r = await fetch('data/airports.json');
  const list = (await r.json()).map(([code, name, city, cc, lat, lon]) => ({ code, name, city, cc, lat, lon }));
  AIRPORTS = { list, byCode: new Map(list.map((a) => [a.code, a])) };
  return AIRPORTS;
}
function searchAirports(q) {
  if (!AIRPORTS || !q) return [];
  const Q = q.trim().toUpperCase();
  const ql = q.trim().toLowerCase();
  const exact = AIRPORTS.byCode.get(Q);
  const out = exact ? [exact] : [];
  for (const a of AIRPORTS.list) {
    if (out.length >= 8) break;
    if (a === exact) continue;
    if ((a.city || '').toLowerCase().startsWith(ql) || a.name.toLowerCase().includes(ql)) out.push(a);
  }
  return out;
}
const airportValue = (a) => ({ code: a.code, label: a.city || a.name, name: a.name, lat: a.lat, lon: a.lon });

/* ─────────────────────────── Ortssuche (Photon / OSM, kostenlos) ─────────────────────────── */
async function searchPlaces(q) {
  const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lang=de`);
  if (!r.ok) throw new Error('Suche nicht erreichbar');
  const j = await r.json();
  return j.features.map((f) => {
    const p = f.properties;
    const sub = [p.street && `${p.street} ${p.housenumber || ''}`.trim(), p.city !== p.name ? p.city : null, p.state, p.country]
      .filter(Boolean).join(' · ');
    return { name: p.name || p.city || p.country, sub, country: p.country, cc: p.countrycode, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
  });
}

/* ─────────────────────────── Ansicht ─────────────────────────── */
function setView(v, { fit = true } = {}) {
  view = v;
  document.body.dataset.view = v;
  $$('.switch button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.go === v)));
  $('meta[name="theme-color"]').setAttribute('content', v === 'atlas' ? '#f4f4ed' : '#282c20');
  map.setTheme(v === 'atlas' ? 'light' : 'dark');
  try { localStorage.setItem('atlas.view', v); } catch {}
  render({ fit });
}

function render({ fit = false } = {}) {
  if (view === 'atlas') renderAtlas(fit);
  else renderTrips(fit);
}

/* ─────────────────────────── ATLAS ─────────────────────────── */
function placesSorted() {
  return live(S.places).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

function renderAtlas(fit) {
  const places = placesSorted();
  const chrono = [...places].reverse();
  let dist = 0;
  for (let i = 1; i < chrono.length; i++) dist += km([chrono[i - 1].lon, chrono[i - 1].lat], [chrono[i].lon, chrono[i].lat]);
  const countries = new Set(places.map((p) => p.cc || p.country).filter(Boolean));
  const since = chrono[0] ? year(chrono[0].date) : '';
  $('#atlas-eyebrow').textContent = since ? `Mein Atlas · seit ${since}` : 'Mein Atlas';
  $('#atlas-stats').innerHTML = places.length
    ? `<div><dt>Orte</dt><dd>${places.length}</dd></div><div><dt>Länder</dt><dd>${countries.size}</dd></div><div><dt>Kilometer</dt><dd>${nf.format(Math.round(dist / 100) * 100)}</dd></div>`
    : '';

  const strip = $('#place-strip');
  if (!places.length) {
    strip.innerHTML = `<div class="empty-card"><p class="eyebrow">Noch leer</p>
      <p>Füge deinen ersten Ort hinzu – mit bis zu zehn Lieblingsbildern. Oder schau dir zuerst ein Beispiel an.</p>
      <div class="row"><button class="btn small" data-act="add-place">Ort hinzufügen</button><button class="btn small ghost" data-act="demo">Beispiel laden</button></div></div>`;
  } else {
    strip.innerHTML = places.map((p) => `
      <button class="pcard" data-id="${p.id}">
        <span class="cap">${esc(p.name)}, ${esc(year(p.date))}</span>
        <span class="ph">${p.photos?.length ? `<img alt="" data-thumb="${p.photos[0].id}">` : `<span class="placeholder">${esc((p.name || '?')[0])}</span>`}
        ${p.photos?.length ? `<span class="count">${p.photos.length}</span>` : ''}</span>
      </button>`).join('');
    $$('img[data-thumb]', strip).forEach(async (img) => { const u = await thumbURL({ id: img.dataset.thumb }); if (u) img.src = u; });
  }
  map.showAtlas(places, (p) => openPlace(p.id));
  if (fit && places.length) map.globe(places.map((p) => [p.lon, p.lat]));
}

/* Ort-Detail */
function openPlace(id) {
  const places = placesSorted();
  const idx = places.findIndex((p) => p.id === id);
  const p = places[idx];
  if (!p) return;
  map.highlight(id);
  $$('.pcard').forEach((c) => c.classList.toggle('is-active', c.dataset.id === id));
  const next = places[(idx + 1) % places.length];
  const lat = `${Math.abs(p.lat).toFixed(2)}° ${p.lat >= 0 ? 'N' : 'S'}`;
  const lon = `${Math.abs(p.lon).toFixed(2)}° ${p.lon >= 0 ? 'O' : 'W'}`;

  closeDetail(true);
  const el = document.createElement('article');
  el.className = 'detail';
  el.id = 'detail';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', p.name);
  const y = year(p.date);
  el.innerHTML = `
    <div class="detail-top">
      <button class="icon-btn" data-act="close" aria-label="Zurück"><svg width="18" height="18" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
      <span class="eyebrow" style="color:var(--sage-2)">Ort ${String(places.length - idx).padStart(2, '0')} / ${String(places.length).padStart(2, '0')}</span>
      <button class="icon-btn" data-act="edit" aria-label="Bearbeiten"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></button>
    </div>
    <header class="detail-head">
      <p class="eyebrow">${esc(fmtMonth(p.date))} · ${lat}, ${lon}</p>
      <h1>${esc(p.name)}</h1>
      ${p.country ? `<div class="country">${esc(p.country)}</div>` : ''}
    </header>
    ${p.note ? `<p class="detail-note">${esc(p.note)}</p>` : ''}
    ${p.photos?.length
      ? `<div class="collage">${p.photos.map((ph, i) => `
          <figure class="reveal" data-i="${i}"><figcaption>${esc(p.name)}, ${esc(y)} — ${String(i + 1).padStart(2, '0')}</figcaption><img alt="Foto ${i + 1} aus ${esc(p.name)}" data-ph="${ph.id}"></figure>`).join('')}</div>`
      : `<div class="detail-empty"><p>Noch keine Bilder.</p><button class="btn" data-act="edit">Bilder hinzufügen</button></div>`}
    <div class="marquee" aria-hidden="true"><span>${(esc(p.name) + ' — ').repeat(14)}</span></div>
    ${places.length > 1 ? `<button class="detail-head" data-act="next" style="display:block;width:100%;padding:48px var(--gut) calc(var(--safe-b) + 60px)">
      <span class="eyebrow">Nächster Ort</span><h1 style="font-size:clamp(36px,9vw,90px)">${esc(next.name)} →</h1></button>` : ''}
  `;
  document.body.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('open')));

  // Bilder laden: erst Vorschau, dann volle Größe
  const io = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { root: el, threshold: 0.12 });
  $$('figure', el).forEach((f) => io.observe(f));
  $$('img[data-ph]', el).forEach(async (img) => {
    const ph = { id: img.dataset.ph };
    const t = await thumbURL(ph); if (t) img.src = t;
    const f = await fullURL(ph); if (f && f !== t) img.src = f;
  });

  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    const fig = e.target.closest('figure');
    if (a === 'close') closeDetail();
    else if (a === 'edit') placeForm(p);
    else if (a === 'next') { openPlace(next.id); map.flyTo([next.lon, next.lat]); }
    else if (fig) lightbox(p.photos.map((ph) => ({ ph })), +fig.dataset.i, `${p.name}, ${y}`);
  });
  map.flyTo([p.lon, p.lat]);
}

function closeDetail(instant) {
  const el = $('#detail');
  if (!el) return;
  if (instant) { el.remove(); return; }
  el.classList.remove('open');
  setTimeout(() => el.remove(), 900);
  map.highlight(null);
  $$('.pcard').forEach((c) => c.classList.remove('is-active'));
  const ps = live(S.places);
  if (view === 'atlas' && ps.length) map.globe(ps.map((p) => [p.lon, p.lat]));
}

/* Lightbox (Fotos & Dokumente) */
function lightbox(items, start = 0, caption = '') {
  const lb = $('#lightbox');
  let i = start;
  const show = async () => {
    const it = items[i];
    lb.innerHTML = `<button class="icon-btn lb-close" aria-label="Schließen">✕</button>
      <img alt=""><button class="lb-nav lb-prev" aria-label="Zurück"></button><button class="lb-nav lb-next" aria-label="Weiter"></button>
      <div class="lb-cap">${esc(caption)} — ${String(i + 1).padStart(2, '0')} / ${String(items.length).padStart(2, '0')}</div>`;
    const img = $('img', lb);
    const t = await thumbURL(it.ph); if (t) img.src = t;
    const f = await fullURL(it.ph); if (f) img.src = f;
  };
  const go = (d) => { i = (i + d + items.length) % items.length; show(); };
  const close = () => { lb.hidden = true; lb.innerHTML = ''; document.removeEventListener('keydown', key); };
  const key = (e) => { if (e.key === 'Escape') close(); if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); };
  lb.onclick = (e) => {
    if (e.target.closest('.lb-close')) close();
    else if (e.target.closest('.lb-prev')) go(-1);
    else if (e.target.closest('.lb-next')) go(1);
  };
  let x0 = null;
  lb.ontouchstart = (e) => { x0 = e.touches[0].clientX; };
  lb.ontouchend = (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); x0 = null; };
  document.addEventListener('keydown', key);
  lb.hidden = false;
  show();
}

/* ─────────────────────────── Sheets (Formulare) ─────────────────────────── */
function sheet(html, onMount) {
  const root = $('#sheet-root');
  root.innerHTML = `<div class="scrim"></div><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  root.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('open')));
  const close = () => {
    root.classList.remove('open');
    document.removeEventListener('keydown', esc_);
    setTimeout(() => { root.hidden = true; root.innerHTML = ''; }, 500);
  };
  const esc_ = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc_);
  $('.scrim', root).onclick = close;
  onMount?.($('.sheet', root), close);
  return close;
}

// Autovervollständigung an einem Eingabefeld
function autocomplete(input, search, renderItem, onPick) {
  const box = document.createElement('div');
  box.className = 'suggest';
  box.hidden = true;
  input.parentElement.appendChild(box);
  let t, seq = 0;
  input.setAttribute('autocomplete', 'off');
  input.addEventListener('input', () => {
    clearTimeout(t);
    const q = input.value.trim();
    if (q.length < 2) { box.hidden = true; return; }
    t = setTimeout(async () => {
      const my = ++seq;
      try {
        const res = await search(q);
        if (my !== seq) return;
        box.innerHTML = res.length ? res.map((r, i) => `<button type="button" data-i="${i}">${renderItem(r)}</button>`).join('') : `<button type="button" disabled><small>Nichts gefunden</small></button>`;
        box.hidden = false;
        box.onclick = (e) => { const b = e.target.closest('[data-i]'); if (!b) return; onPick(res[+b.dataset.i]); box.hidden = true; };
      } catch {
        box.innerHTML = `<button type="button" disabled><small>Suche gerade nicht erreichbar (offline?)</small></button>`;
        box.hidden = false;
      }
    }, 260);
  });
  input.addEventListener('blur', () => setTimeout(() => { box.hidden = true; }, 200));
}

/* Ort anlegen / bearbeiten */
function placeForm(existing) {
  const p = existing ? structuredClone(existing) : { id: uid(), name: '', country: '', cc: '', lat: null, lon: null, date: todayISO().slice(0, 7), note: '', photos: [] };
  const added = []; // neu hochgeladene Foto-IDs (für Abbruch)
  sheet(`
    <p class="eyebrow">${existing ? 'Ort bearbeiten' : 'Neuer Ort'}</p>
    <h2>${existing ? esc(p.name) : 'Wo warst <em>du?</em>'}</h2>
    <div class="field"><label for="f-q">Ort suchen</label><input id="f-q" placeholder="z. B. Lissabon" value=""></div>
    <div class="grid2">
      <div class="field"><label for="f-name">Name</label><input id="f-name" value="${esc(p.name)}"></div>
      <div class="field"><label for="f-country">Land</label><input id="f-country" value="${esc(p.country)}"></div>
    </div>
    <div class="grid2">
      <div class="field"><label for="f-date">Wann</label><input id="f-date" type="month" value="${esc(p.date)}"></div>
      <div class="field"><label>Koordinaten</label><input id="f-coords" placeholder="Breite, Länge" value="${p.lat != null ? `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}` : ''}"></div>
    </div>
    <div class="field"><label for="f-note">Notiz</label><textarea id="f-note" placeholder="Was diesen Ort besonders gemacht hat …">${esc(p.note)}</textarea></div>
    <h3>Lieblingsbilder <span id="f-count"></span></h3>
    <p class="hint">Bis zu zehn. Das erste ist das Titelbild – tippe ein Bild an, um es nach vorne zu holen.</p>
    <div class="photo-grid" id="f-photos"></div>
    <input type="file" id="f-file" accept="image/*" multiple hidden>
    <div class="actions">
      ${existing ? '<button class="btn danger" data-act="del">Löschen</button>' : '<span></span>'}
      <div class="row"><button class="btn ghost" data-act="cancel">Abbrechen</button><button class="btn dark" data-act="save">Speichern</button></div>
    </div>`, (el, close) => {
    const grid = $('#f-photos', el);
    const drawPhotos = async () => {
      $('#f-count', el).textContent = `· ${p.photos.length}/${MAX_PHOTOS}`;
      grid.innerHTML = p.photos.map((ph, i) => `<div class="slot" data-i="${i}"><img alt=""><button class="x" data-rm="${i}" aria-label="Entfernen">×</button>${i === 0 ? '<span class="lead">Titel</span>' : ''}</div>`).join('')
        + (p.photos.length < MAX_PHOTOS ? `<button class="slot add" data-act="pick" aria-label="Bilder hinzufügen">+</button>` : '');
      $$('.slot[data-i] img', grid).forEach(async (img, i) => { const u = await thumbURL(p.photos[i]); if (u) img.src = u; });
    };
    drawPhotos();
    autocomplete($('#f-q', el), searchPlaces, (r) => `<b>${esc(r.name)}</b><small>${esc(r.sub)}</small>`, (r) => {
      $('#f-name', el).value = r.name; $('#f-country', el).value = r.country || '';
      $('#f-coords', el).value = `${r.lat.toFixed(4)}, ${r.lon.toFixed(4)}`; p.cc = r.cc || '';
      $('#f-q', el).value = '';
    });
    $('#f-file', el).onchange = async (e) => {
      const files = [...e.target.files].slice(0, MAX_PHOTOS - p.photos.length);
      e.target.value = '';
      for (const f of files) {
        toast(`Bereite Bild vor …`);
        try {
          const { full, thumb, ratio } = await compressImage(f);
          const id = uid();
          await blobs.set(id, full); await blobs.set(id + '_t', thumb);
          p.photos.push({ id, ratio: +ratio.toFixed(3) });
          added.push(id);
          drawPhotos();
        } catch { toast('Dieses Bild konnte nicht gelesen werden.'); }
      }
    };
    grid.onclick = (e) => {
      const rm = e.target.closest('[data-rm]');
      if (rm) { p.photos.splice(+rm.dataset.rm, 1); drawPhotos(); return; }
      if (e.target.closest('[data-act="pick"]')) { $('#f-file', el).click(); return; }
      const s = e.target.closest('.slot[data-i]');
      if (s && +s.dataset.i > 0) { const [ph] = p.photos.splice(+s.dataset.i, 1); p.photos.unshift(ph); drawPhotos(); }
    };
    el.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a === 'cancel') { for (const id of added) { await blobs.del(id); await blobs.del(id + '_t'); } close(); }
      if (a === 'del') {
        if (!confirm(`„${p.name}“ wirklich löschen?`)) return;
        Object.assign(existing, { deleted: true, updatedAt: Date.now() });
        close(); closeDetail(); await commit(); toast('Ort gelöscht');
      }
      if (a === 'save') {
        const [la, lo] = $('#f-coords', el).value.split(',').map((x) => parseFloat(x));
        p.name = $('#f-name', el).value.trim();
        p.country = $('#f-country', el).value.trim();
        p.date = $('#f-date', el).value;
        p.note = $('#f-note', el).value.trim();
        if (!p.name) return toast('Bitte einen Namen eingeben.');
        if (!Number.isFinite(la) || !Number.isFinite(lo)) return toast('Bitte einen Ort suchen oder Koordinaten eingeben.');
        p.lat = la; p.lon = lo; p.updatedAt = Date.now();
        const i = S.places.findIndex((x) => x.id === p.id);
        if (i >= 0) S.places[i] = p; else S.places.push(p);
        close();
        await commit();
        if (existing) openPlace(p.id);
        else { map.flyTo([p.lon, p.lat]); toast(`${p.name} ist jetzt in deinem Atlas.`); }
      }
    });
  });
}

/* ─────────────────────────── REISEN ─────────────────────────── */
const TYPES = {
  flight: { label: 'Flug', icon: '✈' },
  hotel: { label: 'Unterkunft', icon: '⌂' },
  train: { label: 'Zug', icon: '═' },
  car: { label: 'Mietwagen', icon: '◎' },
  activity: { label: 'Aktivität', icon: '✦' },
};

function tripsSorted() { return live(S.trips).sort((a, b) => (a.start || '').localeCompare(b.start || '')); }
function pickTrip() {
  const trips = tripsSorted();
  if (currentTripId && trips.some((t) => t.id === currentTripId)) return trips.find((t) => t.id === currentTripId);
  const t0 = todayISO();
  return trips.find((t) => (t.end || t.start) >= t0) || trips[trips.length - 1] || null;
}
const itemSortKey = (it) => `${it.date || ''}T${it.time || '00:00'}`;

function countdown(t) {
  const t0 = todayISO();
  if (!t.start) return '';
  if (t.start > t0) { const d = daysBetween(t0, t.start); return d === 1 ? 'morgen' : `in ${d} Tagen`; }
  if ((t.end || t.start) >= t0) return `Tag ${daysBetween(t.start, t0) + 1}`;
  return 'vorbei';
}

function titleHTML(title) {
  const w = esc(title).split(' ');
  if (w.length < 2) return w.join(' ');
  return `${w.slice(0, -1).join(' ')} <em>${w[w.length - 1]}</em>`;
}

function renderTrips(fit) {
  const t = pickTrip();
  currentTripId = t?.id || null;
  const tl = $('#timeline');
  if (!t) {
    $('#trip-eyebrow').textContent = 'Reisen';
    $('#trip-title').innerHTML = 'Nächste <em>Reise</em>';
    $('#trip-dates').textContent = '';
    tl.innerHTML = `<div class="empty-trip"><p class="eyebrow">Noch nichts geplant</p>
      <p>Lege eine Reise an und trage Flüge, Unterkünfte und Bestätigungen ein – alles auch offline griffbereit.</p>
      <div class="row"><button class="btn" data-act="new-trip">Reise anlegen</button><button class="btn ghost" data-act="demo">Beispiel laden</button></div></div>`;
    map.showTrip([], []);
    return;
  }
  const trips = tripsSorted();
  $('#trip-eyebrow').textContent = trips.length > 1 ? `Reise ${trips.indexOf(t) + 1} von ${trips.length}` : (t.demo ? 'Beispielreise' : 'Nächste Reise');
  $('#trip-title').innerHTML = titleHTML(t.title || 'Ohne Titel');
  $('#trip-dates').innerHTML = `${esc(fmtRange(t.start, t.end))}${t.start ? ` · <b>${esc(countdown(t))}</b>` : ''}`;

  const items = live(t.items || []).sort((a, b) => itemSortKey(a).localeCompare(itemSortKey(b)));
  const days = new Map();
  for (const it of items) { const k = it.date || 'ohne'; if (!days.has(k)) days.set(k, []); days.get(k).push(it); }
  tl.innerHTML = [...days.entries()].map(([d, list]) => `
    <section class="day">
      <div class="day-head"><span class="d">${d === 'ohne' ? 'Ohne Datum' : fmtDay(d)}</span>${d !== 'ohne' && t.start ? `<span class="w">Tag ${daysBetween(t.start, d) + 1}</span>` : ''}<span class="rule"></span></div>
      ${list.map(cardHTML).join('')}
    </section>`).join('')
    + (items.length ? '' : `<div class="empty-trip"><p>Noch keine Buchungen. Tippe auf <b>+</b>, um einen Flug oder eine Unterkunft einzutragen.</p></div>`)
    + `<div class="row" style="margin-top:10px"><button class="btn small ghost" data-act="edit-trip">Reise bearbeiten</button><button class="btn small ghost" data-act="pick-trip">Alle Reisen</button></div>`;

  // Karte: Route & Stopps
  const segs = [], stops = [], pts = [], seen = new Set();
  const addStop = (v, kind, label) => {
    if (!v || v.lat == null) return;
    const k = `${v.lat.toFixed(3)},${v.lon.toFixed(3)}`;
    pts.push([v.lon, v.lat]);
    if (seen.has(k)) return; seen.add(k);
    stops.push({ at: [v.lon, v.lat], kind, label });
  };
  for (const it of items) {
    if (it.type === 'flight' || it.type === 'train') {
      if (it.from?.lat != null && it.to?.lat != null) segs.push({ a: [it.from.lon, it.from.lat], b: [it.to.lon, it.to.lat], mode: it.type === 'flight' ? 'air' : 'ground' });
      addStop(it.from, it.type === 'flight' ? 'airport' : 'place', it.type === 'flight' ? it.from?.code : '');
      addStop(it.to, it.type === 'flight' ? 'airport' : 'place', it.type === 'flight' ? it.to?.code : '');
    } else addStop(it.place, 'place', '');
  }
  map.showTrip(segs, stops);
  if (fit && pts.length) {
    const mobile = innerWidth < 900;
    map.fit(pts, { padding: mobile ? { top: 230, bottom: Math.min(innerHeight * 0.56, 560) + 10, left: 40, right: 40 } : { top: 200, bottom: 80, left: 80, right: 520 }, maxZoom: 7, single: 9 });
  }
}

function cardHTML(it) {
  const T = TYPES[it.type] || TYPES.activity;
  const docs = (it.docs || []).map((d) => `<button class="doc-chip" data-doc="${d.id}" data-item="${it.id}">↗ ${esc(d.name.length > 26 ? d.name.slice(0, 24) + '…' : d.name)}</button>`).join(' ');
  const meta = (pairs) => {
    const p = pairs.filter(([, v]) => v);
    return p.length ? `<div class="meta">${p.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>` : '';
  };
  if (it.type === 'flight') {
    const dist = it.from?.lat != null && it.to?.lat != null ? `${nf.format(Math.round(km([it.from.lon, it.from.lat], [it.to.lon, it.to.lat])))} km` : '';
    return `<article class="card" data-item="${it.id}">
      <div class="kind"><span>${T.icon} ${esc([it.airline, it.number].filter(Boolean).join(' · ') || 'Flug')}</span>${it.booking ? `<span class="tag">${esc(it.booking)}</span>` : ''}</div>
      <div class="pass">
        <div class="ap"><span class="time">${esc(it.time || '––:––')}</span><span class="code">${esc(it.from?.code || '···')}</span><span class="city">${esc(it.from?.label || '')}</span></div>
        <div class="mid"><span>${dist}</span><span class="ln"><svg width="14" height="14" viewBox="0 0 24 24"><path fill="currentColor" d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" transform="rotate(90 12 12)"/></svg></span></div>
        <div class="ap"><span class="time">${esc(it.endTime || '––:––')}${it.endDate && it.endDate !== it.date ? '<sup>+1</sup>' : ''}</span><span class="code">${esc(it.to?.code || '···')}</span><span class="city">${esc(it.to?.label || '')}</span></div>
      </div>
      ${meta([['Sitz', it.seat], ['Terminal', it.terminal], ['Gepäck', it.baggage]])}
      ${docs}</article>`;
  }
  if (it.type === 'train') {
    return `<article class="card" data-item="${it.id}">
      <div class="kind"><span>${T.icon} ${esc(it.number || 'Zug')}</span>${it.booking ? `<span class="tag">${esc(it.booking)}</span>` : ''}</div>
      <div class="title">${esc(it.from?.label || '?')} → ${esc(it.to?.label || '?')}</div>
      ${meta([['Ab', it.time], ['An', it.endTime], ['Platz', it.seat]])}${docs}</article>`;
  }
  const nights = it.type === 'hotel' && it.date && it.endDate ? daysBetween(it.date, it.endDate) : 0;
  return `<article class="card" data-item="${it.id}">
    <div class="kind"><span>${T.icon} ${T.label}${nights ? ` · ${nights} ${nights === 1 ? 'Nacht' : 'Nächte'}` : ''}</span>${it.booking ? `<span class="tag">${esc(it.booking)}</span>` : ''}</div>
    <div class="title">${esc(it.title || T.label)}</div>
    ${it.place?.label ? `<div class="sub">${esc(it.place.label)}</div>` : ''}
    ${meta(it.type === 'hotel' ? [['Check-in', it.time], ['Check-out', it.endDate ? fmtShort(it.endDate) + (it.endTime ? ' · ' + it.endTime : '') : '']]
      : it.type === 'car' ? [['Abholung', it.time], ['Rückgabe', it.endDate ? fmtShort(it.endDate) : '']] : [['Uhrzeit', it.time]])}
    ${it.notes ? `<div class="sub" style="margin-top:10px">${esc(it.notes)}</div>` : ''}
    ${docs}</article>`;
}

/* Buchungsdokument anzeigen (offline aus dem Gerätespeicher) */
async function openDoc(doc) {
  const b = (await blobs.get(doc.id)) || (Sync.isConfigured() ? await Sync.fetchBlob(`docs/${doc.id}${doc.ext || ''}`) : null);
  if (!b) return toast('Datei nicht auf diesem Gerät – einmal synchronisieren.');
  await blobs.set(doc.id, b);
  const u = URL.createObjectURL(b);
  const lb = $('#lightbox');
  const isImg = (b.type || doc.type || '').startsWith('image/');
  lb.innerHTML = `<button class="icon-btn lb-close" aria-label="Schließen">✕</button>
    ${isImg ? `<img src="${u}" alt="">` : `<iframe src="${u}" title="${esc(doc.name)}" style="width:94vw;height:80vh;border:0;background:#fff;border-radius:6px"></iframe>`}
    <div class="lb-cap row" style="justify-content:center"><span>${esc(doc.name)}</span>
      <button class="btn small" data-act="share">Teilen / Sichern</button><a class="btn small ghost" style="color:var(--cream)" href="${u}" target="_blank" rel="noopener" download="${esc(doc.name)}">Öffnen</a></div>`;
  lb.hidden = false;
  lb.onclick = async (e) => {
    if (e.target.closest('.lb-close')) { lb.hidden = true; lb.innerHTML = ''; URL.revokeObjectURL(u); }
    if (e.target.closest('[data-act="share"]')) {
      const file = new File([b], doc.name, { type: b.type || doc.type });
      if (navigator.canShare?.({ files: [file] })) navigator.share({ files: [file], title: doc.name }).catch(() => {});
      else toast('Teilen wird hier nicht unterstützt – nutze „Öffnen“.');
    }
  };
}

/* Reise anlegen / bearbeiten */
function tripForm(existing) {
  const t = existing ? structuredClone(existing) : { id: uid(), title: '', start: '', end: '', items: [] };
  sheet(`
    <p class="eyebrow">${existing ? 'Reise bearbeiten' : 'Neue Reise'}</p>
    <h2>${existing ? esc(t.title) : 'Wohin <em>geht’s?</em>'}</h2>
    <div class="field"><label for="t-title">Titel</label><input id="t-title" placeholder="z. B. Lissabon & Porto" value="${esc(t.title)}"></div>
    <div class="grid2">
      <div class="field"><label for="t-start">Von</label><input id="t-start" type="date" value="${esc(t.start)}"></div>
      <div class="field"><label for="t-end">Bis</label><input id="t-end" type="date" value="${esc(t.end)}"></div>
    </div>
    <div class="actions">
      ${existing ? '<button class="btn danger" data-act="del">Löschen</button>' : '<span></span>'}
      <div class="row"><button class="btn ghost" data-act="cancel">Abbrechen</button><button class="btn dark" data-act="save">Speichern</button></div>
    </div>`, (el, close) => {
    el.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a === 'cancel') close();
      if (a === 'del') {
        if (!confirm(`Reise „${t.title}“ mit allen Buchungen löschen?`)) return;
        Object.assign(existing, { deleted: true, updatedAt: Date.now() });
        currentTripId = null; close(); await commit(); render({ fit: true });
      }
      if (a === 'save') {
        t.title = $('#t-title', el).value.trim();
        t.start = $('#t-start', el).value; t.end = $('#t-end', el).value;
        if (!t.title) return toast('Bitte einen Titel eingeben.');
        if (t.start && t.end && t.end < t.start) return toast('Das Ende liegt vor dem Start.');
        t.updatedAt = Date.now();
        const i = S.trips.findIndex((x) => x.id === t.id);
        if (i >= 0) S.trips[i] = t; else S.trips.push(t);
        currentTripId = t.id; close(); await commit(); render({ fit: true });
      }
    });
  });
}

function tripPicker() {
  const trips = tripsSorted();
  const cur = pickTrip();
  sheet(`<p class="eyebrow">Reisen</p><h2>Alle <em>Reisen</em></h2>
    ${trips.map((t) => `<button class="list-item ${t === cur ? 'on' : ''}" data-id="${t.id}"><span><b>${esc(t.title)}</b><small>${esc(fmtRange(t.start, t.end))} · ${esc(countdown(t))}</small></span><span class="arrow">→</span></button>`).join('')}
    <div class="actions"><span></span><button class="btn dark" data-act="new">Neue Reise</button></div>`, (el, close) => {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-id]');
      if (b) { currentTripId = b.dataset.id; close(); render({ fit: true }); }
      if (e.target.closest('[data-act="new"]')) { close(); setTimeout(() => tripForm(), 300); }
    });
  });
}

/* Buchung anlegen / bearbeiten */
const FIELDS = {
  flight: [[['from', 'Von (Flughafen)', 'airport'], ['to', 'Nach (Flughafen)', 'airport']],
    [['date', 'Datum', 'date'], ['time', 'Abflug', 'time'], ['endTime', 'Ankunft', 'time']],
    [['airline', 'Airline', 'text'], ['number', 'Flugnummer', 'text']],
    [['seat', 'Sitz', 'text'], ['terminal', 'Terminal', 'text'], ['baggage', 'Gepäck', 'text']],
    [['endDate', 'Ankunftsdatum (falls anders)', 'date'], ['booking', 'Buchungscode', 'text']]],
  hotel: [[['title', 'Name der Unterkunft', 'text']], [['place', 'Adresse', 'place']],
    [['date', 'Check-in', 'date'], ['time', 'ab', 'time']], [['endDate', 'Check-out', 'date'], ['endTime', 'bis', 'time']],
    [['booking', 'Buchungsnummer', 'text']]],
  train: [[['from', 'Von', 'place'], ['to', 'Nach', 'place']],
    [['date', 'Datum', 'date'], ['time', 'Abfahrt', 'time'], ['endTime', 'Ankunft', 'time']],
    [['number', 'Zug', 'text'], ['seat', 'Wagen / Platz', 'text']], [['booking', 'Buchungsnummer', 'text']]],
  car: [[['title', 'Anbieter', 'text']], [['place', 'Abholort', 'place']],
    [['date', 'Abholung', 'date'], ['time', 'Uhrzeit', 'time']], [['endDate', 'Rückgabe', 'date'], ['endTime', 'Uhrzeit', 'time']],
    [['booking', 'Buchungsnummer', 'text']]],
  activity: [[['title', 'Was', 'text']], [['place', 'Wo', 'place']], [['date', 'Datum', 'date'], ['time', 'Uhrzeit', 'time']],
    [['booking', 'Buchungsnummer', 'text']]],
};

function itemForm(trip, existing) {
  const it = existing ? structuredClone(existing) : { id: uid(), type: 'flight', date: trip.start || '', docs: [] };
  const addedDocs = [];
  const fieldHTML = ([k, label, kind]) => {
    const v = it[k];
    if (kind === 'airport' || kind === 'place') {
      const txt = v ? (kind === 'airport' ? `${v.code} · ${v.label}` : v.label) : '';
      return `<div class="field"><label>${label}</label><input data-k="${k}" data-kind="${kind}" value="${esc(txt)}" placeholder="${kind === 'airport' ? 'Code oder Stadt' : 'Suchen …'}"></div>`;
    }
    return `<div class="field"><label>${label}</label><input data-k="${k}" type="${kind}" value="${esc(v || '')}"></div>`;
  };
  const formBody = () => FIELDS[it.type].map((row) => `<div class="${row.length === 3 ? 'grid3' : row.length === 2 ? 'grid2' : ''}">${row.map(fieldHTML).join('')}</div>`).join('')
    + `<div class="field"><label>Notizen</label><textarea data-k="notes">${esc(it.notes || '')}</textarea></div>`;

  sheet(`
    <p class="eyebrow">${esc(trip.title)}</p>
    <h2>${existing ? 'Buchung <em>bearbeiten</em>' : 'Neue <em>Buchung</em>'}</h2>
    <div class="seg" role="group" aria-label="Art">${Object.entries(TYPES).map(([k, v]) => `<button type="button" data-type="${k}" aria-pressed="${k === it.type}">${v.label}</button>`).join('')}</div>
    <div id="i-body"></div>
    <h3>Bestätigungen & Tickets</h3>
    <div id="i-docs"></div>
    <button class="btn small ghost" data-act="pick">+ PDF oder Bild anhängen</button>
    <input type="file" id="i-file" accept="application/pdf,image/*" multiple hidden>
    <div class="actions">
      ${existing ? '<button class="btn danger" data-act="del">Löschen</button>' : '<span></span>'}
      <div class="row"><button class="btn ghost" data-act="cancel">Abbrechen</button><button class="btn dark" data-act="save">Speichern</button></div>
    </div>`, async (el, close) => {
    await airports();
    const readInputs = () => $$('[data-k]', el).forEach((inp) => {
      if (inp.dataset.kind) { if (!inp.value.trim()) it[inp.dataset.k] = null; return; }
      it[inp.dataset.k] = inp.value.trim();
    });
    const drawBody = () => {
      $('#i-body', el).innerHTML = formBody();
      $$('[data-kind]', el).forEach((inp) => {
        const k = inp.dataset.k;
        if (inp.dataset.kind === 'airport') {
          autocomplete(inp, async (q) => searchAirports(q), (a) => `<b>${a.code}</b> ${esc(a.city || '')}<small>${esc(a.name)} · ${esc(regionName(a.cc))}</small>`,
            (a) => { it[k] = airportValue(a); inp.value = `${a.code} · ${a.city || a.name}`; });
        } else {
          autocomplete(inp, searchPlaces, (r) => `<b>${esc(r.name)}</b><small>${esc(r.sub)}</small>`,
            (r) => { it[k] = { label: [r.name, r.sub.split(' · ')[0]].filter((x, i, a) => x && a.indexOf(x) === i).join(', '), lat: r.lat, lon: r.lon }; inp.value = it[k].label; });
        }
        inp.addEventListener('change', () => { // freier Text ohne Auswahl
          if (inp.dataset.kind === 'airport') { const a = AIRPORTS.byCode.get(inp.value.trim().toUpperCase()); if (a) { it[k] = airportValue(a); inp.value = `${a.code} · ${a.city || a.name}`; } }
          else if (!it[k] || it[k].label !== inp.value.trim()) it[k] = inp.value.trim() ? { label: inp.value.trim(), lat: null, lon: null } : null;
        });
      });
    };
    const drawDocs = () => {
      $('#i-docs', el).innerHTML = (it.docs || []).map((d, i) => `<div class="file-row"><span>📄 ${esc(d.name)}</span><button class="btn small ghost" data-open="${i}">Ansehen</button><button class="btn small ghost" data-rmdoc="${i}">×</button></div>`).join('');
    };
    drawBody(); drawDocs();

    $('.seg', el).onclick = (e) => {
      const b = e.target.closest('[data-type]'); if (!b) return;
      readInputs(); it.type = b.dataset.type;
      $$('.seg button', el).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      drawBody();
    };
    $('#i-file', el).onchange = async (e) => {
      for (const f of e.target.files) {
        const id = uid();
        let blob = f;
        if (f.type.startsWith('image/') && f.size > 2.5e6) blob = (await compressImage(f)).full;
        await blobs.set(id, blob);
        const ext = (f.name.match(/\.[a-z0-9]{2,5}$/i) || [''])[0].toLowerCase();
        it.docs = [...(it.docs || []), { id, name: f.name, ext, type: blob.type }];
        addedDocs.push(id);
      }
      e.target.value = '';
      drawDocs();
    };
    el.addEventListener('click', async (e) => {
      const t = e.target;
      if (t.closest('[data-open]')) return openDoc(it.docs[+t.closest('[data-open]').dataset.open]);
      if (t.closest('[data-rmdoc]')) { it.docs.splice(+t.closest('[data-rmdoc]').dataset.rmdoc, 1); drawDocs(); return; }
      const a = t.closest('[data-act]')?.dataset.act;
      if (a === 'pick') $('#i-file', el).click();
      if (a === 'cancel') { for (const id of addedDocs) await blobs.del(id); close(); }
      if (a === 'del') {
        if (!confirm('Diese Buchung löschen?')) return;
        trip.items = trip.items.map((x) => (x.id === it.id ? { ...x, deleted: true, updatedAt: Date.now() } : x));
        trip.updatedAt = Date.now(); close(); await commit(); render({ fit: true });
      }
      if (a === 'save') {
        readInputs();
        if (!it.date) return toast('Bitte ein Datum angeben.');
        it.updatedAt = Date.now();
        // Keys anderer Typen entfernen
        const keep = new Set(['id', 'type', 'notes', 'docs', 'updatedAt', ...FIELDS[it.type].flat().map((f) => f[0])]);
        Object.keys(it).forEach((k) => { if (!keep.has(k)) delete it[k]; });
        trip.items = trip.items || [];
        const i = trip.items.findIndex((x) => x.id === it.id);
        if (i >= 0) trip.items[i] = it; else trip.items.push(it);
        if (!trip.start || it.date < trip.start) trip.start = it.date;
        const last = it.endDate || it.date;
        if (!trip.end || last > trip.end) trip.end = last;
        trip.updatedAt = Date.now();
        close(); await commit(); render({ fit: true });
      }
    });
  });
}

/* ─────────────────────────── Einstellungen, Sync & Import ─────────────────────────── */
let syncTimer;
function scheduleSync() {
  if (!Sync.isConfigured()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => runSync(true), 4000);
}
async function runSync(quiet) {
  if (!Sync.isConfigured() || !navigator.onLine) return;
  const btn = $('#btn-settings');
  btn.classList.add('sync-dot');
  try {
    await Sync.sync(() => S, async (s) => { S = s; await saveState(S); }, (m) => { const l = $('#sync-status'); if (l) { l.textContent = m; l.className = 'status-line'; } });
    render();
    if (!quiet) toast('Synchronisiert');
    const l = $('#sync-status'); if (l) { l.textContent = `Synchronisiert · ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`; l.className = 'status-line ok'; }
  } catch (e) {
    console.warn(e);
    const l = $('#sync-status'); if (l) { l.textContent = e.message; l.className = 'status-line err'; }
    if (!quiet) toast(`Sync fehlgeschlagen: ${e.message}`, 4200);
  } finally { btn.classList.remove('sync-dot'); }
}

function settings() {
  const c = Sync.getConfig() || {};
  const last = c.lastSync ? new Date(c.lastSync).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : null;
  sheet(`
    <p class="eyebrow">Einstellungen</p>
    <h2>Daten & <em>Sync</em></h2>
    <h3>Mit GitHub synchronisieren</h3>
    <p class="hint">Deine Orte, Fotos und Bestätigungen landen in deinem <b>privaten</b> Repository – so sind sie auf iPhone und Mac gleich und gesichert.</p>
    <div class="field"><label for="s-repo">Repository</label><input id="s-repo" placeholder="benutzername/atlas-data" value="${esc(c.repo || '')}" autocapitalize="off" spellcheck="false"></div>
    <div class="field"><label for="s-token">Zugangs-Token</label><input id="s-token" type="password" placeholder="github_pat_…" value="${esc(c.token || '')}" autocomplete="off"></div>
    <div class="row">
      <button class="btn dark" data-act="connect">${c.repo ? 'Speichern & synchronisieren' : 'Verbinden'}</button>
      ${c.repo ? '<button class="btn ghost" data-act="disconnect">Trennen</button>' : ''}
    </div>
    <p class="status-line ${last ? 'ok' : ''}" id="sync-status">${last ? `Zuletzt synchronisiert: ${last}` : 'Nicht verbunden – Daten liegen nur auf diesem Gerät.'}</p>

    <h3>Buchungen importieren</h3>
    <p class="hint">Claude kann deine Buchungsmails auslesen und dir den Import-Text erzeugen. Hier einfügen – fertig.</p>
    <div class="field"><textarea id="s-import" class="mono" placeholder='{ "trips": [ … ] }' style="min-height:90px"></textarea></div>
    <button class="btn small" data-act="import">Importieren</button>

    <h3>Daten</h3>
    <div class="row">
      <button class="btn small ghost" data-act="export">Backup exportieren</button>
      <button class="btn small ghost" data-act="demo">Beispieldaten laden</button>
      <button class="btn small danger" data-act="wipe">Gerät leeren</button>
    </div>
    <p class="status-line" style="margin-top:28px">Atlas · Karte © OpenFreeMap, OpenStreetMap, Natural Earth</p>
  `, (el, close) => {
    el.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a === 'connect') {
        const repo = $('#s-repo', el).value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '');
        const token = $('#s-token', el).value.trim();
        const st = $('#sync-status', el);
        if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !token) { st.textContent = 'Bitte Repository (benutzer/name) und Token eingeben.'; st.className = 'status-line err'; return; }
        st.textContent = 'Prüfe Verbindung …'; st.className = 'status-line';
        try {
          const info = await Sync.testConnection({ repo, token });
          Sync.setConfig({ repo, token, branch: info.default_branch || 'main' });
          await runSync(false);
        } catch (err) { st.textContent = err.message; st.className = 'status-line err'; }
      }
      if (a === 'disconnect') { Sync.setConfig(null); close(); toast('Sync getrennt – Daten bleiben auf dem Gerät.'); }
      if (a === 'import') {
        try { const n = await importJSON($('#s-import', el).value); close(); toast(n); }
        catch (err) { toast(`Import fehlgeschlagen: ${err.message}`, 4200); }
      }
      if (a === 'export') {
        const b = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
        const u = URL.createObjectURL(b);
        const l = document.createElement('a'); l.href = u; l.download = `atlas-backup-${todayISO()}.json`; l.click();
        setTimeout(() => URL.revokeObjectURL(u), 2000);
      }
      if (a === 'demo') { close(); loadDemo(); }
      if (a === 'wipe') {
        if (!confirm('Alle Daten auf DIESEM Gerät löschen? (Was bereits auf GitHub liegt, bleibt dort.)')) return;
        S = emptyState(); await blobs.clear(); await saveState(S); Sync.setConfig(null); close(); render({ fit: true });
      }
    });
  });
}

// Import: { trips:[{title,start,end,items:[…]}], places:[…] }
async function importJSON(text) {
  let j;
  try { j = JSON.parse(text.trim().replace(/^```(json)?|```$/g, '')); } catch { throw new Error('Kein gültiges JSON.'); }
  if (Array.isArray(j)) j = { trips: j };
  await airports();
  const now = Date.now();
  const norm = (v) => {
    if (!v) return null;
    if (typeof v === 'string') {
      const a = AIRPORTS.byCode.get(v.trim().toUpperCase());
      return a ? airportValue(a) : { label: v, lat: null, lon: null };
    }
    if (v.code && v.lat == null) { const a = AIRPORTS.byCode.get(String(v.code).toUpperCase()); if (a) return { ...airportValue(a), ...v, lat: a.lat, lon: a.lon }; }
    return v;
  };
  let nT = 0, nI = 0, nP = 0;
  for (const t of j.trips || []) {
    let target = S.trips.find((x) => !x.deleted && (x.id === t.id || (x.title || '').toLowerCase() === (t.title || '').toLowerCase()));
    if (!target) { target = { id: t.id || uid(), title: t.title || 'Neue Reise', start: t.start || '', end: t.end || '', items: [] }; S.trips.push(target); nT++; }
    for (const raw of t.items || []) {
      const it = { ...raw, id: raw.id || uid(), type: TYPES[raw.type] ? raw.type : 'activity', updatedAt: now, docs: raw.docs || [] };
      ['from', 'to', 'place'].forEach((k) => { if (k in it) it[k] = norm(it[k]); });
      const key = (x) => [x.type, x.date, x.number || x.title || '', x.booking || ''].join('|').toLowerCase();
      const dup = (target.items || []).findIndex((x) => !x.deleted && (x.id === it.id || key(x) === key(it)));
      if (dup >= 0) target.items[dup] = { ...target.items[dup], ...it, id: target.items[dup].id, docs: target.items[dup].docs };
      else { target.items.push(it); nI++; }
      if (it.date && (!target.start || it.date < target.start)) target.start = it.date;
      const last = it.endDate || it.date;
      if (last && (!target.end || last > target.end)) target.end = last;
    }
    target.updatedAt = now;
    currentTripId = target.id;
  }
  for (const p of j.places || []) {
    if (p.lat == null || p.lon == null) continue;
    S.places.push({ id: p.id || uid(), name: p.name, country: p.country || '', cc: p.cc || '', lat: +p.lat, lon: +p.lon, date: p.date || '', note: p.note || '', photos: [], updatedAt: now });
    nP++;
  }
  await commit();
  if (j.trips?.length && view !== 'trips') setView('trips');
  else render({ fit: true });
  const parts = [nT && `${nT} Reise(n)`, nI && `${nI} Buchung(en)`, nP && `${nP} Ort(e)`].filter(Boolean);
  return parts.length ? `${parts.join(', ')} importiert` : 'Alles war schon vorhanden – aktualisiert';
}

async function loadDemo() {
  await airports();
  const d = demoState(AIRPORTS.byCode);
  const ids = new Set([...S.places, ...S.trips].map((x) => x.id));
  S.places.push(...d.places.filter((p) => !ids.has(p.id)));
  S.trips.push(...d.trips.filter((t) => !ids.has(t.id)));
  await commit();
  render({ fit: true });
  toast('Beispiel geladen – du kannst es jederzeit löschen.');
}

/* ─────────────────────────── Start ─────────────────────────── */
async function init() {
  S = await loadState();
  map = new AtlasMap('map');
  window.atlasMap = map;
  let v = 'atlas';
  try { v = localStorage.getItem('atlas.view') || 'atlas'; } catch {}
  if (location.hash === '#reisen') v = 'trips';
  if (location.hash === '#atlas') v = 'atlas';
  setView(v);

  $('.switch').onclick = (e) => { const b = e.target.closest('[data-go]'); if (b && b.dataset.go !== view) { closeDetail(); setView(b.dataset.go); } };
  $('#btn-settings').onclick = settings;
  $('#btn-add-place').onclick = () => placeForm();
  $('#btn-add-item').onclick = () => { const t = pickTrip(); t ? itemForm(t) : tripForm(); };
  $('#trip-picker').onclick = () => (tripsSorted().length ? tripPicker() : tripForm());
  $('#place-strip').onclick = (e) => {
    const c = e.target.closest('.pcard'); if (c) return openPlace(c.dataset.id);
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'add-place') placeForm();
    if (a === 'demo') loadDemo();
  };
  $('#timeline').onclick = (e) => {
    const t = pickTrip();
    const chip = e.target.closest('[data-doc]');
    if (chip) {
      const it = t.items.find((x) => x.id === chip.dataset.item);
      return openDoc(it.docs.find((d) => d.id === chip.dataset.doc));
    }
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'new-trip') return tripForm();
    if (a === 'demo') return loadDemo();
    if (a === 'edit-trip') return tripForm(t);
    if (a === 'pick-trip') return tripPicker();
    const card = e.target.closest('[data-item]');
    if (card) itemForm(t, t.items.find((x) => x.id === card.dataset.item));
  };
  addEventListener('online', () => runSync(true));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') runSync(true); });

  if (Sync.isConfigured()) runSync(true);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

init();
