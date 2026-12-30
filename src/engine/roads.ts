import type { LatLon, PlacedTile } from './geo';
import { seeded, toSegment, type Feature, type Pt } from './land';

/**
 * Roads round a launch site, from OpenStreetMap, and the traffic on them. Only for the picture: where the roads are, how they join and which way they
 * go is real, the cars are made up. All places are metres east and north of the pad.
 */
export interface RoadLine { pts: Pt[]; kind: string; /** 1 along the line only, -1 against it only, 0 both ways */ oneway: number; /** in a tunnel */ hidden: boolean; layer: number }

/** `busy`: cars on each kilometre by day; `speed`: m/s; `lanes`: each way; `side`: how far the lanes lie apart, m */
const KINDS: Record<string, { busy: number; speed: number; lanes: number; side: number }> = {
  motorway: { busy: 30, speed: 30, lanes: 3, side: 3.6 }, trunk: { busy: 24, speed: 22, lanes: 2, side: 3.5 }, primary: { busy: 22, speed: 16.5, lanes: 2, side: 3.3 }, secondary: { busy: 15, speed: 14.5, lanes: 1, side: 3.5 },
  tertiary: { busy: 8, speed: 12.5, lanes: 1, side: 3.3 }, minor: { busy: 1.5, speed: 9.5, lanes: 1, side: 3.2 }, service: { busy: 0.3, speed: 5, lanes: 1, side: 2.8 }, ramp: { busy: 8, speed: 14, lanes: 1, side: 3.5 },
};

/** The roads in one map tile, cut off where the next tile takes over. */
export function roadsIn(features: Feature[], t: PlacedTile): RoadLine[] {
  const out: RoadLine[] = [], w = t.east - t.west, h = t.north - t.south;
  for (const f of features) {
    const kind = String(f.props.class ?? ''), ramp = !!f.props.ramp;
    if (!f.lines || !KINDS[kind] || f.props.service === 'driveway') continue;
    for (const line of f.lines) for (const part of within(line)) out.push({ pts: part.map(([x, y]): Pt => [t.west + x * w, t.north - y * h]), kind: ramp ? 'ramp' : kind, oneway: Math.sign(Number(f.props.oneway) || 0), hidden: f.props.brunnel === 'tunnel', layer: Number(f.props.layer) || 0 });
  }
  return out;
}
/** The pieces of a line inside the square from 0 to 1. */
function within(line: Pt[]): Pt[][] {
  const out: Pt[][] = []; let run: Pt[] = [];
  const end = () => { if (run.length > 1) out.push(run); run = []; };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, d: Pt = [b[0] - a[0], b[1] - a[1]]; let t0 = 0, t1 = 1;
    for (const k of [0, 1] as const) {
      if (Math.abs(d[k]) < 1e-12) { if (a[k] < 0 || a[k] > 1) t1 = -1; continue; }
      const p = -a[k] / d[k], q = (1 - a[k]) / d[k]; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q));
    }
    if (t1 - t0 < 1e-9) { end(); continue; }
    if (t0 > 0 || !run.length) { end(); run.push([a[0] + d[0] * t0, a[1] + d[1] * t0]); }
    run.push([a[0] + d[0] * t1, a[1] + d[1] * t1]);
    if (t1 < 1) end();
  }
  end();
  return out;
}

export interface Link { /** how far along this road, m */ s: number; /** the other road, and how far along that */ to: number; at: number }
export interface Road { pts: Pt[]; /** how far along the road each point is, m */ along: number[]; length: number; kind: string; busy: number; speed: number; lanes: number; side: number; oneway: number; hidden: boolean; layer: number; /** how fast each bend can be taken, m/s */ bend: number[]; links: Link[] }
export interface Network { roads: Road[]; /** whether a place is on a road, also a closed one, or closer to its edge than `room` */ on(p: Pt, room: number): boolean }

const turnSpeed = (angle: number) => (angle < 0.2 ? 60 : Math.max(8.95 / angle, 3.6)); // 5.7 m/s round a corner
const angleOf = (a: Pt, b: Pt) => Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]));

/** From the middle of a road to its edge, m. */
const halfWidth = (r: { side: number; lanes: number; oneway: number }) => r.side * (r.oneway ? r.lanes / 2 : r.lanes);
/** Joins roads where they meet. `closed` holds places, as east, north and radius, that no car may pass: their roads are left out. */
export function network(lines: RoadLine[], closed: Array<[number, number, number]> = []): Network {
  const roads: Road[] = [], /** closed to cars, but still roads */ shut: Array<{ pts: Pt[]; half: number }> = [], CELL = 48, key = (i: number, j: number) => (i + 40000) * 80021 + j + 40000;
  for (const l of lines) {
    const pts = l.pts.filter((p, i) => i === 0 || Math.hypot(p[0] - l.pts[i - 1]![0], p[1] - l.pts[i - 1]![1]) > 0.05), k = KINDS[l.kind]!;
    if (pts.length < 2) continue;
    if (closed.some(([e, n, r]) => pts.some((p, i) => i > 0 && toSegment([e, n], pts[i - 1]!, p) < r + 2))) { if (!l.hidden) shut.push({ pts, half: halfWidth({ ...k, oneway: l.oneway }) }); continue; }
    const along = [0]; for (let i = 1; i < pts.length; i++) along.push(along[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
    const bend = pts.map((p, i) => {
      if (i === 0 || i === pts.length - 1) return 60;
      const a: Pt = [p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1]], b: Pt = [pts[i + 1]![0] - p[0], pts[i + 1]![1] - p[1]], turn = angleOf(a, b);
      return turn < 0.03 ? 60 : Math.max(Math.min(Math.sqrt((3.2 * Math.min(Math.hypot(...a), Math.hypot(...b))) / turn), turn > 0.35 ? turnSpeed(turn) : 60), 3.6);
    });
    roads.push({ pts, along, length: along[along.length - 1]!, kind: l.kind, ...k, oneway: l.oneway, hidden: l.hidden, layer: l.layer, bend, links: [] });
  }
  // every piece of road, by the squares it goes through
  const cells = new Map<number, Array<[number, number]>>();
  roads.forEach((r, k) => { for (let i = 1; i < r.pts.length; i++) {
    const a = r.pts[i - 1]!, b = r.pts[i]!, i0 = Math.floor((Math.min(a[0], b[0]) - 9) / CELL), i1 = Math.floor((Math.max(a[0], b[0]) + 9) / CELL), j0 = Math.floor((Math.min(a[1], b[1]) - 9) / CELL), j1 = Math.floor((Math.max(a[1], b[1]) + 9) / CELL);
    for (let x = i0; x <= i1; x++) for (let y = j0; y <= j1; y++) { if ((i1 > i0 + 1 || j1 > j0 + 1) && toSegment([(x + 0.5) * CELL, (y + 0.5) * CELL], a, b) > CELL * 0.71 + 9) continue; const c = key(x, y), l = cells.get(c); if (l) l.push([k, i]); else cells.set(c, [[k, i]]); }
  } });
  const nearby = (p: Pt) => cells.get(key(Math.floor(p[0] / CELL), Math.floor(p[1] / CELL))) ?? [];
  // a road joins another where it ends on it; two that only cross join where both have a point, which bridges do not have
  roads.forEach((r, k) => r.pts.forEach((p, i) => {
    const end = i === 0 || i === r.pts.length - 1;
    for (const [m, j] of nearby(p)) {
      if (m === k) continue;
      const o = roads[m]!, a = o.pts[j - 1]!, b = o.pts[j]!, len = o.along[j]! - o.along[j - 1]!;
      const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len), u = Math.min(Math.max(t, 0), 1), d = Math.hypot(a[0] + (b[0] - a[0]) * u - p[0], a[1] + (b[1] - a[1]) * u - p[1]);
      const corner = Math.min(u, 1 - u) * len < 1.2;
      if (d > (end ? 2.5 : 1.2) || (!end && !corner)) continue;
      const at = o.along[j - 1]! + u * len;
      if (!r.links.some((q) => q.to === m && Math.abs(q.at - at) < 3)) r.links.push({ s: r.along[i]!, to: m, at });
      if (!o.links.some((q) => q.to === k && Math.abs(q.at - r.along[i]!) < 3)) o.links.push({ s: at, to: k, at: r.along[i]! });
    }
  }));
  for (const r of roads) r.links.sort((a, b) => a.s - b.s);
  const on = (p: Pt, room: number) => nearby(p).some(([k, i]) => { const r = roads[k]!; return !r.hidden && toSegment(p, r.pts[i - 1]!, r.pts[i]!) < halfWidth(r) + room; })
    || shut.some((r) => r.pts.some((q, i) => i > 0 && toSegment(p, r.pts[i - 1]!, q) < r.half + room));
  return { roads, on };
}

/** Countries where people drive on the left, as rough boxes of south, north, west and east. */
const LEFT: Array<[number, number, number, number]> = [[49.9, 61, -10.7, 1.8], [24, 45.6, 129.6, 146], [30.9, 34.5, 129, 132], [-48, -9.2, 112, 180], [5.8, 26.4, 68, 90], [24, 36, 61, 77.8], [5.6, 20.4, 97.6, 104.5], [-11, 5.5, 95, 141], [4, 7.5, 109.5, 119.3], [-35, -8.5, 11.8, 40.8], [-11.7, 5, 29.6, 41.9], [22.1, 22.6, 113.8, 114.4], [34.5, 35.7, 32.2, 34.6], [35.8, 36.1, 14.1, 14.6], [17.6, 18.6, -78.4, -76.2], [20.9, 27.3, -79.3, -72.7], [1.8, 8.6, -61.4, -54]];
export const drivesLeft = (p: LatLon) => LEFT.some(([s, n, w, e]) => p.lat >= s && p.lat <= n && p.lon >= w && p.lon <= e);

/** Kinds of vehicle: how long, how far the axles are apart, how wide and high, m. A trailer hangs on the lorry before it. */
export const FLEET = [
  { name: 'saloon', long: 4.7, base: 2.8, wide: 1.84, high: 1.45 }, { name: 'suv', long: 4.75, base: 2.75, wide: 1.92, high: 1.72 }, { name: 'pickup', long: 5.8, base: 3.65, wide: 2, high: 1.9 },
  { name: 'van', long: 5.9, base: 3.6, wide: 2, high: 2.55 }, { name: 'truck', long: 8.4, base: 4.8, wide: 2.4, high: 3.5 }, { name: 'tractor', long: 6.6, base: 4.4, wide: 2.5, high: 3.7 }, { name: 'trailer', long: 14.2, base: 10.4, wide: 2.55, high: 4 },
] as const;
const TRACTOR = 5, TRAILER = 6;
/** What cars are painted in, and how many of a hundred. */
const PAINTS: Array<[string, number]> = [['#eceded', 25], ['#0d0e10', 20], ['#565b61', 17], ['#a9adb1', 12], ['#1d3e74', 9], ['#8e1d1d', 8], ['#2b4236', 3], ['#5d4a3a', 2], ['#c2b69a', 2], ['#b9551c', 1], ['#d8b02a', 1]];

type Turn = { /** where on this road */ s: number; /** nowhere to go on to: it is gone */ out: boolean; road: number; dir: 1 | -1; at: number; speed: number };
export interface Car {
  kind: number; paint: string; road: number; dir: 1 | -1; lane: number; s: number; v: number; /** likes to go this much faster or slower than others */ wish: number;
  /** middle of the front axle and of the back axle; for a lorry also the axles of its trailer */ fx: number; fy: number; rx: number; ry: number; tx: number; ty: number;
  /** 0 to 1: grows when it comes in, shrinks when it goes */ size: number; brake: boolean; hidden: boolean;
  /** which way it points */ hx: number; hy: number; seg: number; turn: Turn | null; going: boolean; room: number; lead: number; wait: number;
}
export interface TrafficOptions { most: number; /** where the flight comes down */ end: Pt; left: boolean; /** share of pickups */ pickups: number; seed?: number }

/** How often a car looks before it stops giving way, so that nobody waits for ever: about four seconds. */
const PATIENCE = 80;
export class Traffic {
  readonly cars: Car[] = []; private tick = 0; private spots: Array<{ road: number; s: number; d: number }> = []; /** how far from the flight there are cars, m */ readonly reach: number = 0;
  private r: () => number;
  constructor(readonly net: Network, private o: TrafficOptions) {
    const r = (this.r = seeded(o.seed ?? 11)), wanted: Array<{ road: number; s: number; d: number; k: number }> = [], STEP = 20;
    net.roads.forEach((q, road) => { for (let s = STEP * r(); s < q.length; s += STEP) {
      const p = this.place(q, s), d = toSegment(p, [0, 0], o.end); if (d > 2600 || q.hidden) continue;
      const share = (q.busy * STEP * (q.oneway ? 0.6 : 1)) / 1000; this.spots.push({ road, s, d });
      if (r() < share) wanted.push({ road, s, d, k: d / (0.22 + 1.5 * r()) });
    } });
    // the closest first, but loosely, so that the traffic thins out instead of ending at a line
    const kept: typeof wanted = [];
    for (const k of wanted.sort((a, b) => a.k - b.k)) { if (kept.length >= o.most) break; const c = {} as Car; this.put(c, k.road, k.s); c.size = 1; if (this.crowded(c)) continue; this.cars.push(c); kept.push(k); }
    const far = kept.map((k) => k.d).sort((a, b) => a - b);
    this.reach = kept.length < wanted.length ? Math.max(far[Math.floor(far.length * 0.92)] ?? 0, 500) : 2600;
    this.spots = this.spots.filter((s) => s.d < this.reach && r() < Math.min(net.roads[s.road]!.busy / 12, 1));
  }
  private place(q: Road, s: number): Pt { let i = 1; while (i < q.pts.length - 1 && q.along[i]! < s) i++; const a = q.pts[i - 1]!, b = q.pts[i]!, t = (s - q.along[i - 1]!) / (q.along[i]! - q.along[i - 1]!); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
  private way(q: Road, s: number, dir: number): Pt { let i = 1; while (i < q.pts.length - 1 && q.along[i]! < s + dir * 0.01) i++; const a = q.pts[i - 1]!, b = q.pts[i]!, l = (q.along[i]! - q.along[i - 1]!) * dir; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }
  private offset(q: Road, lane: number) { return (q.oneway ? (lane - (q.lanes - 1) / 2) * q.side : (lane + 0.5) * q.side) * (this.o.left ? -1 : 1); }

  private put(c: Car, road: number, s: number) {
    const r = this.r, q = this.net.roads[road]!, big = q.kind === 'motorway' || q.kind === 'trunk' || q.kind === 'primary', k = r();
    c.road = road; c.s = s; c.dir = q.oneway ? (q.oneway as 1 | -1) : r() < 0.5 ? 1 : -1; c.lane = Math.floor(r() * q.lanes);
    c.kind = k < (big ? 0.08 : 0) ? TRACTOR : k < 0.12 ? 4 : k < 0.2 ? 3 : k < 0.2 + this.o.pickups ? 2 : k < 0.58 + this.o.pickups * 0.5 ? 1 : 0;
    if (q.lanes > 1 && c.kind >= 4) c.lane = this.slow(q); // lorries keep to the slow lane
    let p = r() * 100; c.paint = (PAINTS.find((x) => (p -= x[1]) < 0) ?? PAINTS[0]!)[0]; if ((c.kind === 3 || c.kind === 4) && r() < 0.75) c.paint = PAINTS[0]![0];
    c.wish = (c.kind >= 4 ? 0.8 : 0.9) + r() * 0.22 + (q.oneway && q.lanes > 1 ? 0.08 * (this.slow(q) - c.lane) * (this.slow(q) ? 1 : -1) : 0);
    c.v = q.speed * c.wish * 0.85; c.size = 0; c.brake = false; c.seg = 1; c.going = false; c.room = 1e3; c.lead = 0; c.wait = 0; c.hidden = q.hidden;
    const u = this.way(q, s, c.dir), p0 = this.place(q, s), off = this.offset(q, c.lane), b = FLEET[TRAILER]!.base; c.hx = u[0]; c.hy = u[1]; c.rx = p0[0] + u[1] * off; c.ry = p0[1] - u[0] * off; c.tx = c.rx - u[0] * b; c.ty = c.ry - u[1] * b; this.front(c);
    this.plan(c);
  }
  /** Somebody who goes the same way is already here. */
  private crowded(c: Car) { return this.cars.some((o) => { const x = o.rx - c.rx, y = o.ry - c.ry; return o !== c && x * x + y * y < (o.kind >= 4 || c.kind >= 4 ? 700 : 260) && o.hx * c.hx + o.hy * c.hy > 0.2; }); }
  /** The lane next to the edge of the road. */
  private slow(q: Road) { return q.lanes - 1; }
  private front(c: Car) { const b = FLEET[c.kind]!.base; c.fx = c.rx + c.hx * b; c.fy = c.ry + c.hy * b; }
  /** The place in its lane this far ahead, also past the next turn. */
  private ahead(c: Car, d: number): Pt {
    const t = c.turn!; let q = this.net.roads[c.road]!, s = c.s + c.dir * d, dir = c.dir, lane = c.lane, k = c.seg; const over = (s - t.s) * dir;
    if (over > 0 && !t.out) { q = this.net.roads[t.road]!; dir = t.dir; s = t.at + dir * over; lane = Math.min(lane, q.lanes - 1); k = dir > 0 ? 1 : q.pts.length - 1; }
    while (k < q.pts.length - 1 && q.along[k]! < s) k++; while (k > 1 && q.along[k - 1]! > s) k--;
    const a = q.pts[k - 1]!, b = q.pts[k]!, l = q.along[k]! - q.along[k - 1]!, ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, m = s - q.along[k - 1]!, off = this.offset(q, lane) * dir;
    return [a[0] + ux * m + uy * off, a[1] + uy * m - ux * off];
  }
  /** Makes up its mind about the next junction where it leaves this road. */
  private plan(c: Car) {
    const roads = this.net.roads, q = roads[c.road]!, big = c.kind >= 4, list = c.dir > 0 ? q.links : [...q.links].reverse(), ends: Array<{ l: Link; dir: 1 | -1; k: number; turn: number }> = [];
    const ways = (l: Link) => {
      const o = roads[l.to]!, from = this.way(q, Math.min(Math.max(l.s - c.dir * 0.5, 0), q.length), c.dir), out: typeof ends = [];
      for (const dir of [1, -1] as const) { if (o.oneway === -dir || (dir > 0 ? o.length - l.at : l.at) < 1.5) continue; const turn = angleOf(from, this.way(o, Math.min(Math.max(l.at + dir * 0.5, 0), o.length), dir)); if (turn > 2.55) continue;
        const late = c.v ** 2 - turnSpeed(turn) ** 2 > 5 * Math.max((l.s - c.s) * c.dir - FLEET[c.kind]!.base, 0); // too late to slow down for it
        out.push({ l, dir, turn, k: (o.busy + 0.03) * (1 + 2.5 * Math.max(Math.cos(turn), 0)) * (big && o.busy < 10 ? 0.01 : 1) * (late ? 1e-4 : 1) }); }
      return out;
    };
    const go = (e: (typeof ends)[number]): Turn => ({ s: e.l.s, out: false, road: e.l.to, dir: e.dir, at: e.l.at, speed: turnSpeed(e.turn) });
    for (const l of list) {
      if ((l.s - c.s) * c.dir < 2) continue;
      if ((c.dir > 0 ? q.length - l.s : l.s) < 1) { ends.push(...ways(l)); continue; }
      const w = ways(l); if (!w.length) continue;
      const sum = w.reduce((m, e) => m + e.k, 0); if (this.r() < (0.55 * sum) / (sum + q.busy * 3.5) - 1e-3) { c.turn = go(this.pick(w, sum)); return; }
    }
    const end = c.dir > 0 ? q.length : 0;
    c.turn = ends.length ? go(this.pick(ends, ends.reduce((m, e) => m + e.k, 0))) : { s: end, out: !!q.oneway || big, road: c.road, dir: -c.dir as 1 | -1, at: end, speed: q.oneway || big ? 60 : 3.2 };
  }
  private pick<T extends { k: number }>(list: T[], sum: number): T { let p = this.r() * sum; return list.find((e) => (p -= e.k) < 0) ?? list[list.length - 1]!; }

  /** Moves everybody on by `dt` seconds. Cars that have gone far away come back somewhere else, but not where `eye` could see it well. */
  step(time: number, eye: Pt = [0, 0], high = 0) {
    const roads = this.net.roads, cars = this.cars; this.tick++;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i]!, q = roads[c.road]!, off = Math.max(Math.abs(c.fx - eye[0]), Math.abs(c.fy - eye[1]), high), every = off > 1300 ? 4 : off > 500 ? 2 : 1;
      if ((i + this.tick) % every) continue; // far away, some of the pictures will do
      const dt = time * every;
      if (((i >> 1) + (this.tick >> 1)) % 3 === 0) this.look(c, i);
      if (c.going) { c.size -= dt / 0.7; if (c.size <= 0) { this.again(c, eye, high); continue; } } else c.size = Math.min(c.size + dt / 0.7, 1);
      // as fast as the road, its bends and the next turn allow
      let most = q.speed * c.wish; const far = (c.v * c.v) / 4.4 + 12, t = c.turn!;
      const slow = (v: number, d: number) => { if (v < most) most = Math.min(most, Math.sqrt(v * v + 4.4 * Math.max(d - 1, 0))); };
      for (let k = c.dir > 0 ? c.seg : c.seg - 1; k >= 0 && k < q.pts.length; k += c.dir) { const d = (q.along[k]! - c.s) * c.dir; if (d > far) break; if (d >= 0) slow(q.bend[k]!, d); }
      const heavy = c.kind >= 4, base = FLEET[c.kind]!.base; slow(t.speed, (t.s - c.s) * c.dir - base);
      const A = heavy ? 0.8 : 1.7, want = 2.4 + 1.25 * c.v + Math.max((c.v * (c.v - c.lead)) / (2 * Math.sqrt(A * 2.6)), 0);
      let acc = A * (1 - (c.v / Math.max(most, 0.5)) ** 4); if (c.room < 90) acc = c.room < 0.6 ? -7 : Math.min(acc, A * (1 - (c.v / Math.max(most, 0.5)) ** 4 - (want / c.room) ** 2)); acc = Math.max(acc, -7);
      c.v = Math.max(c.v + acc * dt, 0); c.brake = acc < -0.7 || c.v < 0.3; c.room -= (c.v - c.lead) * dt;
      // it steers towards a place in its lane a little ahead, as drivers do, but no tighter than its wheels turn
      const reach = 3.6 + base * 0.35 + 0.32 * c.v, [x, y] = this.ahead(c, reach), ex = x - c.rx, ey = y - c.ry, away = Math.hypot(ex, ey) || 1, side = (c.hx * ey - c.hy * ex) / away, on = (c.hx * ex + c.hy * ey) / away, tight = Math.min(heavy ? 1 / 8.5 : 1 / 5, 6 / (c.v * c.v + 0.1));
      const curve = on < 0 ? Math.sign(side || 1) * tight : Math.min(Math.max((2 * side) / away, -tight), tight), ds = c.v * dt, a = curve * ds, co = Math.cos(a), si = Math.sin(a), hx = c.hx;
      c.hx = hx * co - c.hy * si; c.hy = hx * si + c.hy * co; const n = Math.hypot(c.hx, c.hy); c.hx /= n; c.hy /= n; c.rx += c.hx * ds; c.ry += c.hy * ds; this.front(c);
      // its place along the road keeps up with it, also when it cuts a corner
      c.s += c.dir * ds * Math.min(Math.max(1 + (1.6 * (reach - away)) / reach, 0.1), 2.2); while (c.seg < q.pts.length - 1 && q.along[c.seg]! < c.s) c.seg++; while (c.seg > 1 && q.along[c.seg - 1]! > c.s) c.seg--;
      if ((c.s - t.s) * c.dir >= 0) {
        if (t.out) { c.going = true; c.s = t.s; }
        else { const o = roads[t.road]!, over = (c.s - t.s) * c.dir; c.road = t.road; c.dir = t.dir; c.s = Math.min(Math.max(t.at + t.dir * over, 0), o.length); c.seg = 1; while (c.seg < o.pts.length - 1 && o.along[c.seg]! < c.s) c.seg++; c.lane = heavy ? this.slow(o) : Math.min(c.lane, o.lanes - 1); c.hidden = o.hidden; this.plan(c); }
      }
      if (toSegment([c.fx, c.fy], [0, 0], this.o.end) > this.reach + 250 && Math.hypot(c.fx - eye[0], c.fy - eye[1], high) > 900) c.going = true;
      if (c.kind === TRACTOR) { const b = FLEET[TRAILER]!.base, ex = c.tx - c.rx, ey = c.ty - c.ry, m = Math.hypot(ex, ey) || 1; c.tx = c.rx + (ex / m) * b; c.ty = c.ry + (ey / m) * b; }
    }
  }
  /** Who is in the way: the next one in the same lane, or somebody who crosses. */
  private look(c: Car, i: number) {
    const cars = this.cars, base = FLEET[c.kind]!.base; c.room = 1e3; c.lead = 0; let yields = false;
    const hx = c.hx, hy = c.hy, busy = this.net.roads[c.road]!.busy, layer = this.net.roads[c.road]!.layer;
    // the road it is about to turn on to: it joins behind who is there already, or waits for a gap where it has to turn slowly
    const t = c.turn!, into = (t.s - c.s) * c.dir - base, quick = t.speed > 10, next = !t.out && t.road !== c.road && into > 1 && into < (quick ? 45 : 15) ? this.net.roads[t.road]!.busy : -1;
    for (let j = 0; j < cars.length; j++) {
      if (j === i) continue;
      const o = cars[j]!, ex = o.fx - c.fx, ey = o.fy - c.fy; if (ex > 100 || ex < -100 || ey > 100 || ey < -100 || o.going) continue;
      const tail = o.kind === TRACTOR ? 13 : 0.95; // from its back axle to its end
      if (o.road === c.road && o.dir === c.dir && o.lane === c.lane) { const d = (o.s - c.s) * c.dir; if (d > 0 || (d === 0 && j < i)) { const room = d - tail - base - 0.95; if (room < c.room) { c.room = room; c.lead = o.v; yields = false; } } continue; }
      if (next >= 0 && o.road === t.road && o.dir === t.dir) {
        if (quick) { const d = (o.s - t.at) * t.dir + into + base, room = Math.max(d - tail - base - 0.95, 1); if (d > -5 && room < c.room) { c.room = room; c.lead = o.v; yields = false; } }
        else if (next > busy || (next === busy && j < i)) { const g = (t.at - o.s) * t.dir - FLEET[o.kind]!.base, room = Math.max(into - 2, 0.3); if (g > -7 - tail && g < 3 + 2.2 * o.v && room < c.room && c.wait < PATIENCE) { c.room = room; c.lead = 0; yields = true; } }
        continue;
      }
      const f = ex * hx + ey * hy, side = Math.abs(ex * hy - ey * hx); if (f < 0.5 || f > 16 || side > 1.9 + (o.road === c.road ? 0 : 0.4)) continue;
      const other = this.net.roads[o.road]!; if (other.layer !== layer || (other.busy !== busy ? other.busy < busy : j > i)) continue;
      const room = f - 3; if (room < c.room && c.wait < PATIENCE) { c.room = Math.max(room, 0.3); c.lead = 0; yields = true; }
    }
    c.wait = yields && c.v < 0.5 ? c.wait + 1 : c.wait >= PATIENCE ? (c.wait + 1) % (PATIENCE + 30) : Math.max(c.wait - 1, 0); // nobody waits for ever
  }
  private again(c: Car, eye: Pt, high: number) {
    for (let k = 0; k < 14 && this.spots.length; k++) {
      const s = this.spots[Math.floor(this.r() * this.spots.length)]!, p = this.place(this.net.roads[s.road]!, s.s);
      if (k < 13 && (Math.hypot(p[0] - eye[0], p[1] - eye[1], high) < 700 || s.d < this.reach * 0.4)) continue;
      this.put(c, s.road, s.s); if (this.crowded(c)) continue; return;
    }
    c.size = 0.001; c.going = true;
  }
}
