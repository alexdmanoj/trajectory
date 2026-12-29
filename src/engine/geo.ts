import { withPatience } from './patience';

/**
 * Where things are on the real ground: metres from the pad to latitude and longitude, compass bearings, and which map
 * pictures ("tiles") cover the area round a launch site. The ground is treated as flat, which is good to well under a
 * metre over the few kilometres a rocket drifts.
 */
export interface LatLon { lat: number; lon: number }

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
export const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const EARTH = 6378137 / Math.sqrt(1 - 0.00669437999014) /* radius of curvature at the poles */, POLAR = 85;
/** Map pictures are drawn in a projection that stops here; nearer the poles there is only plain ground. */
export const IMAGERY_LIMIT = 85;
export const wrap360 = (d: number) => ((d % 360) + 360) % 360;

/** Metres in one degree of latitude and of longitude at this latitude (the WGS84 ellipsoid GPS uses). */
export function metresPerDegree(lat: number): { lat: number; lon: number } {
  const a = 6378137, e2 = 0.00669437999014, s = Math.sin(rad(lat)), w = 1 - e2 * s * s;
  return { lat: rad(1) * (a * (1 - e2)) / Math.pow(w, 1.5), lon: rad(1) * (a / Math.sqrt(w)) * Math.cos(rad(lat)) };
}
export function offsetToLatLon(site: LatLon, east: number, north: number): LatLon {
  if (Math.abs(site.lat) > POLAR) {
    // close to a pole the lines of longitude run together, so go the distance along a great circle instead
    const d = Math.hypot(east, north) / EARTH, b = Math.atan2(east, north), p = rad(site.lat);
    const sin = Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(b);
    const dl = Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p), Math.cos(d) - Math.sin(p) * sin);
    return { lat: deg(Math.asin(Math.min(Math.max(sin, -1), 1))), lon: wrap180(site.lon + deg(dl)) };
  }
  const m = metresPerDegree(site.lat);
  return { lat: site.lat + north / m.lat, lon: wrap180(site.lon + east / m.lon) };
}
export function latLonToOffset(site: LatLon, p: LatLon): { east: number; north: number } {
  const m = metresPerDegree(site.lat);
  return { east: wrap180(p.lon - site.lon) * m.lon, north: (p.lat - site.lat) * m.lat };
}

/** The simulation's frame (`along` the direction the climb is flown in, `right` of it) to metres east and north. */
export function planeToGround(along: number, right: number, planeBearing: number): { east: number; north: number } {
  const b = rad(planeBearing);
  return { east: along * Math.sin(b) + right * Math.cos(b), north: along * Math.cos(b) - right * Math.sin(b) };
}
export function groundToPlane(east: number, north: number, planeBearing: number): { along: number; right: number } {
  const b = rad(planeBearing);
  return { along: east * Math.sin(b) + north * Math.cos(b), right: east * Math.cos(b) - north * Math.sin(b) };
}
/** Compass bearing (0 = north, 90 = east) of a point this far east and north. */
export const bearingOf = (east: number, north: number) => wrap360(deg(Math.atan2(east, north)));

export interface Landing extends LatLon { east: number; north: number; distance: number; bearing: number }
export function landingAt(site: LatLon, along: number, right: number, planeBearing: number): Landing {
  const g = planeToGround(along, right, planeBearing);
  return { ...g, ...offsetToLatLon(site, g.east, g.north), distance: Math.hypot(g.east, g.north), bearing: bearingOf(g.east, g.north) };
}

/** "30.87850, -96.59300": five decimals is about a metre. */
export const coordText = (p: LatLon) => `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;

// ---- map pictures (web-mercator tiles) ----
export interface Tile { z: number; x: number; y: number }
/** A tile and its edges, in metres east and north of the pad. */
export interface PlacedTile extends Tile { west: number; east: number; south: number; north: number }

const tileLon = (x: number, n: number) => (x / n) * 360 - 180;
const tileLat = (y: number, n: number) => deg(Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))));
export function tileAt(p: LatLon, z: number): Tile {
  const n = 2 ** z, r = rad(p.lat);
  return { z, x: Math.floor(((wrap180(p.lon) + 180) / 360) * n) % n, y: Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n) };
}
export function placeTile(site: LatLon, t: Tile): PlacedTile {
  const n = 2 ** t.z, x = ((t.x % n) + n) % n;
  const c = latLonToOffset(site, { lat: site.lat, lon: tileLon(x + 0.5, n) }).east, half = ((180 / n) * metresPerDegree(site.lat).lon);
  return { z: t.z, x, y: t.y, west: c - half, east: c + half, north: latLonToOffset(site, { lat: tileLat(t.y, n), lon: site.lon }).north, south: latLonToOffset(site, { lat: tileLat(t.y + 1, n), lon: site.lon }).north };
}

/** Shortest distance from a tile to a point. */
const gap = (t: PlacedTile, e: number, n: number) => Math.hypot(Math.max(t.west - e, 0, e - t.east), Math.max(t.south - n, 0, n - t.north));

/**
 * The tiles to draw: sharp ones along the line from the pad to the landing spot, coarser ones further out, out to `radius` metres.
 * They never overlap and leave no gaps. When the rocket drifts very far the sharpest level is dropped until the number is reasonable.
 */
export function tilesFor(site: LatLon, landing: { east: number; north: number }, o: { maxZoom: number; minZoom?: number; radius?: number; limit?: number; /** how far from the line the sharp tiles reach, in tile widths */ near?: number }): PlacedTile[] {
  if (Math.abs(site.lat) > IMAGERY_LIMIT) return [];
  // tiles get narrower away from the equator, so start from a coarser level there: about 25 to 50 km a side everywhere
  const minZoom = o.minZoom ?? Math.max(3, Math.floor(Math.log2((40075016 * Math.cos(rad(site.lat))) / 25000))), radius = o.radius ?? 14000, limit = o.limit ?? 150;
  const len = Math.hypot(landing.east, landing.north), k = Math.min(Math.ceil(len / 200), 60);
  const line = Array.from({ length: k + 1 }, (_, i) => { const f = k ? i / k : 0; return [landing.east * f, landing.north * f] as const; });
  const dist = (t: PlacedTile) => Math.min(...line.map(([e, n]) => gap(t, e, n)));
  const root = tileAt(site, minZoom), size = placeTile(site, root), reach = Math.ceil((radius + len) / (size.east - size.west));
  for (let maxZoom = o.maxZoom; ; maxZoom--) {
    const out: PlacedTile[] = [];
    const visit = (t: Tile) => {
      const p = placeTile(site, t), d = dist(p);
      if (d > radius) return;
      if (t.z < maxZoom && d < (p.east - p.west) * (o.near ?? 0.6)) { for (const dy of [0, 1]) for (const dx of [0, 1]) visit({ z: t.z + 1, x: p.x * 2 + dx, y: t.y * 2 + dy }); return; }
      out.push(p);
    };
    const n = 2 ** minZoom;
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) if (root.y + dy >= 0 && root.y + dy < n) visit({ z: minZoom, x: root.x + dx, y: root.y + dy });
    if (out.length <= limit || maxZoom <= minZoom + 2) return out;
  }
}

/** Rough boxes round the places the USGS covers with aerial photographs. A miss only means the other picture source is tried. */
const US: Array<[number, number, number, number]> = [[24.4, 49.4, -125, -66.9], [51, 71.5, -170, -130], [18.8, 22.3, -160.4, -154.7], [17.6, 18.6, -67.4, -64.5]];
export const inUS = (p: LatLon) => US.some(([s, n, w, e]) => p.lat >= s && p.lat <= n && p.lon >= w && p.lon <= e);

export interface ImagerySource { id: 'usgs' | 'esri' | 'naip'; maxZoom: number; credit: string; link: string; url: (t: Tile) => string }
/** Credits are the ones each service asks for. `blankTile=false` makes Esri answer "not found" instead of sending a grey picture. */
export const USGS: ImagerySource = { id: 'usgs', maxZoom: 16, credit: 'USDA, USGS The National Map: Orthoimagery', link: 'https://www.usgs.gov/programs/national-geospatial-program/national-map', url: (t) => `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${t.z}/${t.y}/${t.x}` };
export const ESRI: ImagerySource = { id: 'esri', maxZoom: 19, credit: 'Esri, Vantor, Earthstar Geographics, and the GIS User Community', link: 'https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9', url: (t) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${t.z}/${t.y}/${t.x}?blankTile=false` };
/** The same free aerial photographs as the USGS map at up to four times the detail. Each piece is cut to order and takes a second or more, so it follows the quick one. */
export const NAIP: ImagerySource = { id: 'naip', maxZoom: 17, credit: 'USDA NAIP, USGS', link: 'https://www.usgs.gov/centers/eros/science/usgs-eros-archive-aerial-photography-national-agriculture-imagery-program-naip', url: (t) => {
  const r = 20037508.342789244, s = (2 * r) / 2 ** t.z, x = -r + t.x * s, y = r - t.y * s;
  return `https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox=${[x, y - s, x + s, y].map((v) => v.toFixed(3)).join()}&bboxSR=3857&imageSR=3857&size=512,512&format=jpg&f=image`;
} };
/** The photographs above cover the lower 48 states. */
export const sharperFor = (p: LatLon): ImagerySource | null => (p.lat >= 24.4 && p.lat <= 49.4 && p.lon >= -125 && p.lon <= -66.9 ? NAIP : null);
export const sourcesFor = (p: LatLon): ImagerySource[] => (inUS(p) ? [USGS, ESRI] : [ESRI]);

/** Where a tile sits inside its parent `up` levels above: used to stretch a coarser picture over a place that has no sharp one. */
export function parentPart(t: Tile, up: number): { tile: Tile; u: number; v: number; size: number } {
  const n = 2 ** up, x = Math.floor(t.x / n), y = Math.floor(t.y / n);
  return { tile: { z: t.z - up, x, y }, u: (t.x - x * n) / n, v: 1 - (t.y - y * n + 1) / n, size: 1 / n };
}

/**
 * Reads coordinates the way people paste them: "30.87, -96.62", "30.87N 96.62W", "N30 52.2 W96 37.2", "30°52'11"N 96°37'11"W".
 * Latitude comes first unless the letters say otherwise. Null when it is not a pair of coordinates, or is off the globe.
 */
export function parseCoords(text: string): LatLon | null {
  const s = text.trim().toUpperCase().replace(/[−–]/g, '-').replace(/\b(LATITUDE|LONGITUDE|LAT|LONG?|LNG)\b[:=]?/g, ' ').replace(/(NORTH|SOUTH|EAST|WEST)\b/g, (w) => w[0]!).trim();
  if (/[A-Z]/.test(s.replace(/[NSEW]/g, '')) || !/\d/.test(s)) return null;
  const num = String.raw`([+-]?\d+(?:\.\d+)?)(?:\s*[°º:\s]\s*(\d+(?:\.\d+)?)(?:\s*['′’:\s]\s*(\d+(?:\.\d+)?))?)?\s*[°º'′’"″”]*`;
  const value = (d: string, m?: string, sec?: string, h?: string) => { const v = Math.abs(+d) + (m ? +m / 60 : 0) + (sec ? +sec / 3600 : 0); return (d.startsWith('-') !== (h === 'S' || h === 'W') ? -1 : 1) * v; };
  const make = (a: number, b: number, ha?: string, hb?: string): LatLon | null => {
    const swap = /[EW]/.test(ha ?? '') || /[NS]/.test(hb ?? '');
    if (swap && (/[NS]/.test(ha ?? '') || /[EW]/.test(hb ?? ''))) return null; // two latitudes, or two longitudes
    const lat = swap ? b : a, lon = swap ? a : b;
    return Math.abs(lat) <= 90 && Math.abs(lon) <= 360 ? { lat, lon: lon === 180 ? 180 : wrap180(lon) } : null;
  };
  let m = new RegExp(`^${num}\\s*([NSEW])[\\s,;/]*${num}\\s*([NSEW])$`).exec(s); // letters after the numbers
  if (m) return make(value(m[1]!, m[2], m[3], m[4]), value(m[5]!, m[6], m[7], m[8]), m[4], m[8]);
  m = new RegExp(`^([NSEW])\\s*${num}[\\s,;/]*([NSEW])\\s*${num}$`).exec(s); // letters before
  if (m) return make(value(m[2]!, m[3], m[4], m[1]), value(m[6]!, m[7], m[8], m[5]), m[1], m[5]);
  m = /^([+-]?\d+(?:\.\d+)?)\s*°?\s*[,;/\s]\s*([+-]?\d+(?:\.\d+)?)\s*°?$/.exec(s); // two plain numbers
  if (m) return make(+m[1]!, +m[2]!);
  m = new RegExp(`^${num}\\s*[,;]\\s*${num}$`).exec(s); // degrees and minutes with a comma between
  return m ? make(value(m[1]!, m[2], m[3]), value(m[4]!, m[5], m[6])) : null;
}

// ---- finding a place by name (Open-Meteo's place search, data from GeoNames) ----
export interface Place extends LatLon { id: number; name: string; area: string }
export async function searchPlaces(name: string, fetchFn: typeof fetch = fetch, signal?: AbortSignal): Promise<Place[]> {
  const q = new URLSearchParams({ name: name.trim(), count: '6', language: 'en', format: 'json' });
  const d = await withPatience(8000, async (s) => {
    const res = await fetchFn(`https://geocoding-api.open-meteo.com/v1/search?${q}`, { signal: s });
    if (!res.ok) throw new Error('The place search is not working right now. Enter coordinates instead.');
    return res.json() as Promise<unknown>;
  }, 'The place search is not answering right now. Enter coordinates instead.', signal) as { results?: Array<{ id: number; name: string; latitude: number; longitude: number; admin1?: string; country?: string }> };
  return (d.results ?? []).map((r) => ({ id: r.id, name: r.name, lat: r.latitude, lon: r.longitude, area: [r.admin1, r.country].filter(Boolean).join(', ') }));
}
