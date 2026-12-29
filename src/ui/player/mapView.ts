/** Which part of the ground the Map view shows: the whole flight, until the person moves or zooms the map. */
import { latLonToOffset, offsetToLatLon, type LatLon } from '../../engine/geo';

export interface View { /** the middle of the picture, m from the pad */ east: number; north: number; /** half the height of the picture on the ground, m */ half: number }
export const CLOSEST = 40, FURTHEST = 400000;
/** When the pad moves less than this, the map stays where the person put it, m. */
const NEARBY = 30000;

class MapView {
  now: View = { east: 0, north: 0, half: 1000 };
  goal: View = { ...this.now };
  /** Moved by the person, so it no longer follows the flight. */
  own = false;
  private fitTo: View = { ...this.now };
  private site: LatLon | null = null;
  private flight: unknown = null;
  /** Called before each picture with the view that takes in the whole flight. */
  frame(dt: number, fit: View, site: LatLon, flight: unknown, fresh: boolean): View {
    this.fitTo = fit;
    if (!this.site || this.site.lat !== site.lat || this.site.lon !== site.lon) {
      const old = this.site, away = old ? latLonToOffset(site, old) : null;
      if (this.own && old && away && Math.hypot(away.east, away.north) < NEARBY) { const move = (v: View) => ({ ...latLonToOffset(site, offsetToLatLon(old, v.east, v.north)), half: v.half }); this.goal = move(this.goal); this.now = move(this.now); }
      else { this.own = false; fresh = true; }
      this.site = { lat: site.lat, lon: site.lon };
    } else if (flight !== this.flight) this.own = false;
    if (flight !== this.flight) { this.flight = flight; if (!this.own) fresh = true; }
    if (!this.own) this.goal = { ...fit };
    // all three move by the same share, so the spot under the pointer stays under it while the map zooms
    const k = fresh ? 1 : 1 - Math.exp(-dt * 14), n = this.now, g = this.goal;
    this.now = { east: n.east + (g.east - n.east) * k, north: n.north + (g.north - n.north) * k, half: n.half + (g.half - n.half) * k };
    return this.now;
  }
  /** Zoom in (more than 1) or out, keeping the spot at `x`, `y` where it is: from the middle of the picture, right and up, in half picture heights. */
  zoom(by: number, x = 0, y = 0) {
    const g = this.goal, half = Math.min(Math.max(g.half / by, CLOSEST), FURTHEST);
    this.goal = { east: g.east + x * (g.half - half), north: g.north + y * (g.half - half), half };
    this.own = true;
  }
  /** Drag the ground along by that much, in half picture heights to the right and up. */
  pan(x: number, y: number) {
    const s = this.now.half, move = (v: View) => ({ ...v, east: v.east - x * s, north: v.north - y * s });
    this.goal = move(this.goal); this.now = move(this.now); this.own = true;
  }
  /** Back to the whole flight. */
  fit() { this.own = false; this.goal = { ...this.fitTo }; }
}
export const mapView = new MapView();
export const newMapView = () => new MapView();
