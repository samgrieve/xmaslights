// Address lookup (OpenStreetMap Nominatim, called from the browser), route
// ordering, and parsing a pasted list of houses.

export async function geocode(query) {
  const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: query, format: 'jsonv2', limit: '5' })}`;
  let res;
  try {
    res = await fetch(url);
  } catch {
    throw new Error("Couldn't reach the address lookup");
  }
  if (!res.ok) throw new Error(`Address lookup failed (${res.status})`);
  const rows = await res.json();
  return rows.map((r) => ({ lat: +Number(r.lat).toFixed(6), lng: +Number(r.lon).toFixed(6), label: r.display_name }));
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function km(a, b) {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function routeLength(points) {
  let d = 0;
  for (let i = 1; i < points.length; i++) d += km(points[i - 1], points[i]);
  return d;
}

// Shortest-ish path that starts at points[0]: nearest neighbour, then 2-opt.
// Straight-line distance, so it's a good guess rather than a sat-nav route.
export function optimiseRoute(points) {
  if (points.length < 3) return [...points];
  const rest = points.slice(1);
  const path = [points[0]];
  while (rest.length) {
    const last = path[path.length - 1];
    let best = 0;
    for (let i = 1; i < rest.length; i++) if (km(last, rest[i]) < km(last, rest[best])) best = i;
    path.push(rest.splice(best, 1)[0]);
  }
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 200) {
    improved = false;
    for (let i = 1; i < path.length - 1; i++) {
      for (let j = i + 1; j < path.length; j++) {
        const a = path[i - 1];
        const b = path[i];
        const c = path[j];
        const d = path[j + 1];
        const before = km(a, b) + (d ? km(c, d) : 0);
        const after = km(a, c) + (d ? km(b, d) : 0);
        if (after + 1e-9 < before) {
          path.splice(i, j - i + 1, ...path.slice(i, j + 1).reverse());
          improved = true;
        }
      }
    }
  }
  return path;
}

// Turns pasted text into rows. Each line is one stop. Supported:
//   Name | Address | Description      (pipes)
//   Name<TAB>Address<TAB>Description  (copied from a spreadsheet)
//   12 Holly St – 50,000 lights!      (address, a dash, then a description)
//   12 Holly St                       (just an address)
export function parseList(text) {
  const rows = [];
  const lines = String(text)
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);
  for (const line of lines) {
    let parts;
    if (line.includes('\t')) parts = line.split('\t');
    else if (line.includes('|')) parts = line.split('|');
    else {
      const m = line.match(/^(.*?)\s+[–—-]\s+(.*)$/);
      parts = m ? [m[1], m[1], m[2]] : [line];
    }
    parts = parts.map((p) => p.trim());
    if (rows.length === 0 && /^name$/i.test(parts[0])) continue; // header row
    if (parts.length === 1) rows.push({ name: parts[0], address: parts[0], blurb: '' });
    else if (parts.length === 2) rows.push({ name: parts[0], address: parts[1], blurb: '' });
    else rows.push({ name: parts[0], address: parts[1], blurb: parts.slice(2).filter(Boolean).join(' — ') });
  }
  return rows.filter((r) => r.name || r.address);
}
