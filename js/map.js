// Karte: MapLibre (Globus), eigene minimalistische Gestaltung.
// Grundkarte = lokale Länderumrisse (offline), Details ab Zoom 4 von OpenFreeMap (kostenlos, ohne Schlüssel).
/* global maplibregl */

const THEMES = {
  // Atlas: der Globus leuchtet lime, beim Hineinzoomen wird die Karte dunkel
  light: {
    ocean: '#d2ff00', land: '#a6cb00', landHi: '#191b14', border: 'rgba(17,17,17,.4)', grat: 'rgba(17,17,17,.1)',
    road: '#3a3e30', label: '#c3c8b4', halo: '#0f100d', water: '#0b0c09',
  },
  // Reisen: dunkler Globus, die Route leuchtet
  dark: {
    ocean: '#1c1f17', land: '#343929', landHi: '#191b14', border: 'rgba(243,245,234,.2)', grat: 'rgba(243,245,234,.06)',
    road: '#3a3e30', label: '#c3c8b4', halo: '#0f100d', water: '#0b0c09',
  },
};

const NAME = ['coalesce', ['get', 'name:de'], ['get', 'name_de'], ['get', 'name']];

function graticule() {
  const f = [];
  for (let lon = -180; lon <= 180; lon += 15) {
    const c = [];
    for (let lat = -85; lat <= 85; lat += 5) c.push([lon, lat]);
    f.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: c } });
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const c = [];
    for (let lon = -180; lon <= 180; lon += 5) c.push([lon, lat]);
    f.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: c } });
  }
  return { type: 'FeatureCollection', features: f };
}

const fade = (from, to, a, b) => ['interpolate', ['linear'], ['zoom'], from, a, to, b];

function style(t) {
  return {
    version: 8,
    projection: { type: 'globe' },
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      land: { type: 'geojson', data: 'data/land.geojson' },
      lines: { type: 'geojson', data: 'data/lines.geojson' },
      grat: { type: 'geojson', data: graticule() },
      omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      atlas: { type: 'geojson', data: empty() },
      route: { type: 'geojson', data: empty() },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': fade(4, 5.5, t.ocean, t.landHi) } },
      { id: 'grat', type: 'line', source: 'grat', paint: { 'line-color': t.grat, 'line-width': 1, 'line-opacity': fade(3, 5, 1, 0) } },
      { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': t.land, 'fill-opacity': fade(4, 5.5, 1, 0) } },
      { id: 'omt-water', type: 'fill', source: 'omt', 'source-layer': 'water', minzoom: 4,
        paint: { 'fill-color': t.water, 'fill-opacity': fade(4, 5.5, 0, 1) } },
      { id: 'omt-road', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 6,
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'rail']]],
        paint: { 'line-color': t.road, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 6, .4, 12, 1.6, 16, 6] } },
      { id: 'border', type: 'line', source: 'lines', maxzoom: 6, paint: { 'line-color': t.border, 'line-width': ['match', ['get', 'k'], 'c', .7, .45] } },
      { id: 'omt-place', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 4.5,
        filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'suburb', 'village']]],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 5, 10, 12, 13],
          'text-max-width': 8 },
        paint: { 'text-color': t.label, 'text-halo-color': t.halo, 'text-halo-width': 1.2 } },
      { id: 'atlas-arc', type: 'line', source: 'atlas', layout: { 'line-cap': 'round' },
        paint: { 'line-color': fade(4, 5.5, '#111111', '#d2ff00'), 'line-width': 1.8, 'line-dasharray': [0.5, 2.2] } },
      { id: 'route-air', type: 'line', source: 'route', filter: ['==', ['get', 'mode'], 'air'], layout: { 'line-cap': 'round' },
        paint: { 'line-color': '#d2ff00', 'line-width': 3 } },
      { id: 'route-ground', type: 'line', source: 'route', filter: ['!=', ['get', 'mode'], 'air'], layout: { 'line-cap': 'round' },
        paint: { 'line-color': '#d2ff00', 'line-width': 2.4, 'line-dasharray': [1, 2] } },
    ],
  };
}

function empty() { return { type: 'FeatureCollection', features: [] }; }

// Großkreis-Bogen zwischen zwei Punkten
export function arc(a, b, n = 64) {
  const r = Math.PI / 180;
  const [l1, p1] = [a[0] * r, a[1] * r];
  const [l2, p2] = [b[0] * r, b[1] * r];
  const d = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2));
  if (d < 1e-6) return [a, b];
  const pts = [];
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
    const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
    const z = A * Math.sin(p1) + B * Math.sin(p2);
    let lon = Math.atan2(y, x) / r;
    const lat = Math.atan2(z, Math.sqrt(x * x + y * y)) / r;
    if (prev !== null) { while (lon - prev > 180) lon -= 360; while (lon - prev < -180) lon += 360; }
    prev = lon;
    pts.push([lon, lat]);
  }
  return pts;
}

export function km(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin((b[1] - a[1]) * r / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin((b[0] - a[0]) * r / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

export class AtlasMap {
  constructor(el) {
    this.theme = 'light';
    this.markers = [];
    this.map = new maplibregl.Map({
      container: el,
      style: style(THEMES.light),
      center: [12, 30],
      zoom: window.innerWidth < 700 ? 0.9 : 1.6,
      attributionControl: { compact: true, customAttribution: '© OpenFreeMap · © OpenStreetMap · Natural Earth' },
      maxPitch: 0,
      dragRotate: false,
      pitchWithRotate: false,
      fadeDuration: 150,
    });
    this.map.touchZoomRotate.disableRotation();
    this.ready = new Promise((r) => this.map.once('load', r));
    // Quellenhinweis eingeklappt starten, er liegt sonst über dem Titel
    this.ready.then(() => document.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'));
    this.map.on('error', (e) => { if (!/openfreemap/.test(String(e?.error?.message || e?.sourceId || ''))) console.warn(e.error || e); });
  }

  async setTheme(name) {
    await this.ready;
    if (this.theme === name) return;
    this.theme = name;
    const t = THEMES[name];
    const m = this.map;
    m.setPaintProperty('bg', 'background-color', fade(4, 5.5, t.ocean, t.landHi));
    m.setPaintProperty('grat', 'line-color', t.grat);
    m.setPaintProperty('land', 'fill-color', t.land);
    m.setPaintProperty('omt-water', 'fill-color', t.water);
    m.setPaintProperty('omt-road', 'line-color', t.road);
    m.setPaintProperty('border', 'line-color', t.border);
    m.setPaintProperty('omt-place', 'text-color', t.label);
    m.setPaintProperty('omt-place', 'text-halo-color', t.halo);
  }

  clearMarkers() { this.markers.forEach((mk) => mk.remove()); this.markers = []; }

  async showAtlas(places, onClick) {
    await this.ready;
    this.clearMarkers();
    this.map.getSource('route').setData(empty());
    const sorted = [...places].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const feats = [];
    for (let i = 1; i < sorted.length; i++) {
      feats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: arc([sorted[i - 1].lon, sorted[i - 1].lat], [sorted[i].lon, sorted[i].lat]) } });
    }
    this.map.getSource('atlas').setData({ type: 'FeatureCollection', features: feats });
    for (const p of sorted) {
      const wrap = document.createElement('div');
      wrap.className = 'pin-wrap';
      wrap.innerHTML = `<div class="pin" role="button" tabindex="0" aria-label="${esc(p.name)}"></div><span class="pin-label">${esc(p.name)}</span>`;
      wrap.dataset.id = p.id;
      wrap.addEventListener('click', (e) => { e.stopPropagation(); onClick(p); });
      wrap.addEventListener('keydown', (e) => { if (e.key === 'Enter') onClick(p); });
      const mk = new maplibregl.Marker({ element: wrap, anchor: 'center' }).setLngLat([p.lon, p.lat]).addTo(this.map);
      this.markers.push(mk);
    }
  }

  highlight(id) {
    this.markers.forEach((mk) => {
      const el = mk.getElement();
      const on = el.dataset.id === id;
      el.querySelector('.pin')?.classList.toggle('is-active', on);
      el.classList.toggle('show-label', on);
    });
  }

  async showTrip(segments, stops) {
    await this.ready;
    this.clearMarkers();
    this.map.getSource('atlas').setData(empty());
    this.map.getSource('route').setData({
      type: 'FeatureCollection',
      features: segments.map((s) => ({ type: 'Feature', properties: { mode: s.mode }, geometry: { type: 'LineString', coordinates: arc(s.a, s.b) } })),
    });
    for (const s of stops) {
      const el = document.createElement('div');
      el.className = 'pin-wrap';
      el.innerHTML = `<div class="stop ${s.kind === 'airport' ? '' : 'hotel'}"></div><span class="stop-label">${esc(s.label)}</span>`;
      this.markers.push(new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(s.at).addTo(this.map));
    }
  }

  async fit(points, opts = {}) {
    await this.ready;
    if (!points.length) return;
    if (points.length === 1) {
      this.map.flyTo({ center: points[0], zoom: opts.single ?? 5, duration: 1800, essential: true });
      return;
    }
    // Längengrade so ausrichten, dass Bounds über die Datumsgrenze funktionieren
    const base = points[0][0];
    const pts = points.map(([lo, la]) => { let l = lo; while (l - base > 180) l -= 360; while (l - base < -180) l += 360; return [l, la]; });
    const b = pts.reduce((bb, p) => bb.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
    this.map.fitBounds(b, { padding: opts.padding || 60, maxZoom: opts.maxZoom ?? 6, duration: 1800, essential: true });
  }

  // Ganzer Globus, gedreht zum Schwerpunkt der Orte
  async globe(points) {
    await this.ready;
    const r = Math.PI / 180;
    let x = 0, y = 0, z = 0;
    for (const [lo, la] of points) { x += Math.cos(la * r) * Math.cos(lo * r); y += Math.cos(la * r) * Math.sin(lo * r); z += Math.sin(la * r); }
    const lon = Math.atan2(y, x) / r;
    const lat = Math.max(-30, Math.min(35, Math.atan2(z, Math.hypot(x, y)) / r));
    const w = innerWidth, h = innerHeight;
    const mobile = w < 900;
    const diameter = mobile ? Math.min(w * 1.02, h * 0.5) : Math.min(w * 0.5, h * 0.8);
    // Globus-Zoom hängt in MapLibre vom Breitengrad ab → ausgleichen
    const zoom = Math.log2((diameter * Math.PI) / 512) - Math.log2(1 / Math.cos(lat * r));
    this.map.flyTo({ center: [lon, lat], zoom, offset: mobile ? [0, 18] : [w * 0.14, 0], duration: 1800, essential: true });
  }

  flyTo(lonlat, zoom = 4.2) {
    this.map.flyTo({ center: lonlat, zoom, duration: 1600, essential: true, offset: [0, -60] });
  }

  resize() { this.map.resize(); }
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
