import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import { ellipsePoints, type MCResult, type MCSummary } from '../../engine/montecarlo';

export type BaseLayer = 'streets' | 'satellite';
const COLORS = { p50: '#1f7a4d', p90: '#d98a00', p99: '#c4281c' };

interface Props {
  site: { lat: number; lon: number };
  result: MCResult;
  summary: MCSummary;
  layer: BaseLayer;
  onPick: (lat: number, lon: number) => void;
}

/** Metres east/north of the pad → latitude/longitude. */
const toLatLng = (site: { lat: number; lon: number }, east: number, north: number): L.LatLngTuple => [
  site.lat + north / 111320,
  site.lon + east / (111320 * Math.cos((site.lat * Math.PI) / 180)),
];

export function MapView({ site, result, summary, layer, onPick }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const overlay = useRef<L.LayerGroup | null>(null);
  const [tileError, setTileError] = useState(false);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { preferCanvas: true, zoomControl: true, attributionControl: true });
    m.setView([site.lat, site.lon], 15);
    m.on('click', (e: L.LeafletMouseEvent) => pick.current(e.latlng.lat, e.latlng.lng));
    overlay.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => { m.remove(); map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // base layer
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    tiles.current?.remove();
    setTileError(false);
    const t = layer === 'streets'
      ? L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' })
      : L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles © Esri, Maxar, Earthstar Geographics' });
    t.on('tileerror', () => setTileError(true));
    t.addTo(m);
    tiles.current = t;
  }, [layer]);

  // results
  useEffect(() => {
    const m = map.current, g = overlay.current;
    if (!m || !g) return;
    g.clearLayers();
    const ll = (east: number, north: number) => toLatLng(site, east, north);
    L.circle([site.lat, site.lon], { radius: summary.fieldRadius, color: '#333', weight: 1.5, dashArray: '6 6', fill: false }).bindTooltip(`Suggested clear area: ${Math.round(summary.fieldRadius)} m radius`).addTo(g);
    for (const r of result.runs) L.circleMarker(ll(r.east, r.north), { radius: 2.5, weight: 0, fillColor: '#0b5fd6', fillOpacity: 0.55 }).addTo(g);
    (['p99', 'p90', 'p50'] as const).forEach((k) => {
      const e = summary.ellipses[k];
      L.polygon(ellipsePoints(e).map(([x, y]) => ll(x, y)), { color: COLORS[k], weight: 2, fillColor: COLORS[k], fillOpacity: 0.08 })
        .bindTooltip(`${Math.round(e.p * 100)}% of flights land inside this ellipse`).addTo(g);
    });
    L.circleMarker([site.lat, site.lon], { radius: 7, color: '#fff', weight: 2, fillColor: '#e8590c', fillOpacity: 1 }).bindTooltip('Launch pad').addTo(g);
    const bounds = L.latLngBounds([[site.lat, site.lon]]);
    bounds.extend(ll(-summary.fieldRadius, -summary.fieldRadius)).extend(ll(summary.fieldRadius, summary.fieldRadius));
    for (const r of result.runs) bounds.extend(ll(r.east, r.north));
    m.fitBounds(bounds.pad(0.1), { maxZoom: 17 });
  }, [site, result, summary]);

  return (
    <div className="map-wrap">
      <div ref={el} className="map" role="application" aria-label="Map of predicted landing positions" />
      {tileError && <div className="map-note">The map pictures could not be loaded (no internet?). The landing zone is still drawn: see the Plot tab.</div>}
    </div>
  );
}
