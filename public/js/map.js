import { html, useEffect, useRef, useState } from './lib.js';
import { toast } from './store.js';

let leafletPromise;
export function loadLeaflet() {
  if (!leafletPromise) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/vendor/leaflet/leaflet.css';
    document.head.appendChild(link);
    leafletPromise = import('/vendor/leaflet/leaflet-src.esm.js');
  }
  return leafletPromise;
}

function addTiles(L, map) {
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
}

function popupFor(stop) {
  const div = document.createElement('div');
  const title = document.createElement('div');
  title.style.fontWeight = '800';
  title.textContent = `${stop.number}. ${stop.name}`;
  const link = document.createElement('a');
  link.href = `#/stop/${stop.id}`;
  link.textContent = 'Open stop →';
  div.append(title, link);
  return div;
}

// Map of every stop, numbered in route order, with a "where am I" button.
export function StopsMap({ stops, nextId }) {
  const el = useRef(null);
  const ref = useRef(null);
  const fitted = useRef(false);

  const draw = () => {
    const m = ref.current;
    if (!m) return;
    const { L, map, layer } = m;
    layer.clearLayers();
    const pts = stops.filter((s) => s.lat != null && s.lng != null);
    const route = [];
    for (const s of pts) {
      const icon = L.divIcon({
        className: '',
        html: `<div class="map-pin ${s.status} ${s.id === nextId ? 'next' : ''}"><span>${Number(s.number)}</span></div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 32],
        popupAnchor: [0, -30],
      });
      L.marker([s.lat, s.lng], { icon, title: s.name }).bindPopup(popupFor(s)).addTo(layer);
      route.push([s.lat, s.lng]);
    }
    if (route.length > 1) L.polyline(route, { color: '#ffd166', weight: 3, opacity: 0.6, dashArray: '6 8' }).addTo(layer);
    if (!fitted.current && route.length) {
      map.fitBounds(L.latLngBounds(route).pad(0.15), { maxZoom: 16 });
      fitted.current = true;
    }
  };

  useEffect(() => {
    let cancelled = false;
    loadLeaflet().then((L) => {
      if (cancelled || !el.current) return;
      const map = L.map(el.current, { zoomControl: true });
      map.setView([20, 0], 2);
      addTiles(L, map);
      const layer = L.layerGroup().addTo(map);
      let me = null;
      map.on('locationfound', (e) => {
        if (me) me.remove();
        me = L.marker(e.latlng, { icon: L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [18, 18] }) }).addTo(map);
      });
      map.on('locationerror', () => toast("Couldn't find where you are", 'error'));
      ref.current = { L, map, layer };
      draw();
    });
    return () => {
      cancelled = true;
      ref.current?.map.remove();
      ref.current = null;
    };
  }, []);

  useEffect(draw, [stops, nextId]);

  return html`<div class="map" ref=${el}>
    <button class="btn small map-locate" onClick=${() => ref.current?.map.locate({ setView: true, maxZoom: 16 })}>📍 Me</button>
  </div>`;
}

// Small map for admins to place or nudge a pin by tapping.
export function PinPicker({ lat, lng, onChange }) {
  const el = useRef(null);
  const ref = useRef(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadLeaflet().then((L) => {
      if (cancelled || !el.current) return;
      const map = L.map(el.current);
      addTiles(L, map);
      const marker = L.marker([0, 0], { draggable: true });
      marker.on('dragend', () => {
        const p = marker.getLatLng();
        onChangeRef.current(+p.lat.toFixed(6), +p.lng.toFixed(6));
      });
      map.on('click', (e) => onChangeRef.current(+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6)));
      ref.current = { L, map, marker };
      setReady(true);
    });
    return () => {
      cancelled = true;
      ref.current?.map.remove();
    };
  }, []);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    if (lat != null && lng != null && !Number.isNaN(lat) && !Number.isNaN(lng)) {
      m.marker.setLatLng([lat, lng]).addTo(m.map);
      m.map.setView([lat, lng], Math.max(m.map.getZoom() || 0, 16));
    } else {
      m.marker.remove();
      m.map.setView([20, 0], 2);
    }
  }, [lat, lng, ready]);

  return html`<div class="map small" ref=${el}></div>`;
}
