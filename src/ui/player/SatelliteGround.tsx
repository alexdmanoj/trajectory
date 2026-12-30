import { Html, Line } from '@react-three/drei';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { facing } from './facing';
import { bearingOf, landingAt, offsetToLatLon, parentPart, placeTile, planeToGround, sharperFor, sourcesFor, tileAt, tilesFor, type ImagerySource, type Landing, type LatLon, type PlacedTile } from '../../engine/geo';
import { sampleTrack } from '../../engine/playback';
import type { SimResult } from '../../engine/sim';
import { compassName } from '../../engine/weather';
import type { Flown } from '../../store/player';
import { analyze } from '../../engine/analysis';
import { useDesign } from '../../store/design';
import { useSettings } from '../../store/settings';
import { inTurn, startJob } from './loading';
import { drawnGround, flat, Forest, Grass, groundGeometry, keepClear, mayStand, photoMaterial, roofGeometry, reliefOf, spectator, useTown, Walls, type Building, type Relief } from './Land';
import { ESRI } from '../../engine/geo';
import { groundOf, type LevelSpot, type Terrain } from '../../engine/ground';
import { useImagery } from './imagery';
import { mapView } from './mapView';
import { useSceneClock } from './sceneInput';
import type { Detail } from './real/detail';
import { bareGround, FarLand, faceUp, groundMaterial, realRoofs, RealWalls, useWater } from './real/ground';
import { shadowsAt, useCaster } from './real/shadows';
import { network } from '../../engine/roads';
import { Cars } from './Cars';
import { drawnWater } from './water';
import { inside } from '../../engine/land';

/**
 * The scene's own axes are the simulation's: +x is the direction the climb was simulated in, +z is to its right. Everything
 * in here is laid out with x = east and z = south, and this turn puts it the right way round under the flight.
 */
export const groundTurn = (planeBearing: number) => ((planeBearing - 90) * Math.PI) / 180;

export function flightLanding(result: SimResult, flown: Pick<Flown, 'site' | 'planeBearing'>): Landing | null {
  const tr = result.track;
  if (!flown.site || !tr) return null;
  const i = tr.t.length - 1;
  return landingAt(flown.site, tr.x[i]!, tr.y[i]!, flown.planeBearing);
}

type Loaded = { tex: THREE.Texture; source: ImagerySource } | null;
const cache = new Map<string, Promise<Loaded>>();
const loader = new THREE.TextureLoader();
loader.setCrossOrigin('anonymous');
/** Gives up on a picture after `patience` ms: a server now and then never answers, and a coarser picture can stand in. */
const loadUrl = (url: string, patience = 9000) => new Promise<THREE.Texture | null>((done) => {
  let late = false;
  const timer = setTimeout(() => { late = true; done(null); }, patience);
  loader.load(url, (t) => { clearTimeout(timer); if (late) { t.dispose(); return; } t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; done(t); }, undefined, () => { clearTimeout(timer); done(null); });
});

function loadTile(sources: ImagerySource[], t: { z: number; x: number; y: number }, rank: number): Promise<Loaded> {
  const key = `${sources.map((s) => s.id).join()}/${t.z}/${t.x}/${t.y}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      for (const source of sources) if (t.z <= source.maxZoom) { const tex = await inTurn(rank, () => loadUrl(source.url(t), 15000)); if (tex) return { tex, source }; }
      return null;
    })();
    cache.set(key, p);
  }
  if (cache.size > 900) prune();
  return p;
}
/** Moving about on the map loads picture after picture: the oldest leave the graphics card. One still on show is put back by itself. */
function prune() { let n = cache.size - 700; for (const [key, p] of cache) { if (n-- <= 0) break; cache.delete(key); void p.then((l) => l?.tex.dispose()); } }
/** Lets go of the pictures when the player closes. One that failed (no internet, say) is tried again next time. */
function forget() { useImagery.getState().clear(); for (const p of cache.values()) void p.then((l) => l?.tex.dispose()); cache.clear(); }

/** The sharp photographs are cut to order by a public server, so only a few are asked for at a time, the nearest first. */
const waiting: Array<{ rank: number; go: () => void }> = [];
let busy = 0;
const next = () => { while (busy < 5 && waiting.length) { waiting.sort((a, b) => a.rank - b.rank); busy++; waiting.shift()!.go(); } };
function loadSharp(source: ImagerySource, t: PlacedTile, rank: number, wanted: () => boolean): Promise<Loaded> {
  const key = `${source.id}/${t.z}/${t.x}/${t.y}`;
  let p = cache.get(key);
  if (!p) {
    p = new Promise<Loaded>((done) => {
      waiting.push({ rank, go: () => void (async () => {
        let tex: THREE.Texture | null = null;
        for (let i = 0; i < 3 && !tex && wanted(); i++) tex = await loadUrl(source.url(t), 25000);
        busy--; next();
        if (!tex) cache.delete(key);
        done(tex && { tex, source });
      })() });
      next();
    });
    cache.set(key, p);
  }
  return p;
}
const imageOf = (l: Loaded) => (l?.tex.image as HTMLImageElement | undefined) ?? null;
const WHOLE = { u: 0, v: 0, size: 1 };

function TileMesh({ tile, sources, sharper, rank, relief, roofs, order = -3, bare = false, real = false }: { tile: PlacedTile; /** lit by the sun and sky of the realistic view */ real?: boolean; order?: number; /** nothing is drawn until the picture is here: a coarser one lies below */ bare?: boolean; sources: ImagerySource[]; sharper: ImagerySource | null; /** how soon the sharp photograph is wanted */ rank: number; relief: Relief; roofs: Building[] | null }) {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  const gl = useThree((s) => s.gl);
  const [part, setPart] = useState({ u: 0, v: 0, size: 1 });
  useEffect(() => {
    let live = true;
    const key = `${tile.z}/${tile.x}/${tile.y}`, { put, drop } = useImagery.getState();
    put(key, 'loading');
    const first = startJob(), second = sharper && rank <= 45 ? startJob(rank > 11) : null;
    const show = (t: THREE.Texture) => { gl.initTexture(t); setTex(t); }; // on the graphics card at once, not when it first comes into view
    void (async () => {
      // a place with no sharp picture is covered with a piece of the coarser one round it
      let quick = false;
      for (let up = sharper ? Math.max(tile.z - sources[0]!.maxZoom, 0) : 0; tile.z - up >= 2; up++) {
        const p = parentPart(tile, up), got = await loadTile(sources, p.tile, rank);
        if (!live) return;
        if (got) { setPart(p); show(got.tex); put(key, got.source); quick = true; break; }
      }
      if (!quick) put(key, 'missing');
      first.done();
      if (!sharper || !second) return;
      const got = await loadSharp(sharper, tile, rank, () => live);
      if (live && got) { setPart(WHOLE); show(got.tex); put(key, got.source); }
      second.done();
    })();
    return () => { live = false; drop(key); first.drop(); second?.drop(); };
  }, [tile, sources, sharper, rank, gl]);
  const geo = useMemo(() => { const g = groundGeometry(tile, part, relief); return real ? faceUp(g, relief === flat ? null : relief) : g; }, [tile, part, relief, real]);
  useEffect(() => () => geo.dispose(), [geo]);
  const roof = useMemo(() => (roofs && tex ? (real ? realRoofs : roofGeometry)(tile, part, roofs, relief) : null), [tile, part, roofs, relief, tex, real]);
  useEffect(() => () => roof?.dispose(), [roof]);
  const mats = useMemo(() => (tex ? (real ? { ground: groundMaterial(tex, { zoom: tile.z }), roof: groundMaterial(tex, { clip: part }) } : { ground: photoMaterial(tex), roof: photoMaterial(tex, part) }) : null), [tex, part, real, tile]);
  useEffect(() => () => { mats?.ground.dispose(); mats?.roof.dispose(); }, [mats]);
  if (real) return <><Casting geometry={geo} material={mats?.ground ?? bareGround()} order={order} />{roof && mats && <Casting geometry={roof} material={mats.roof} order={0} />}</>;
  return (
    <>
      {mats ? <mesh geometry={geo} material={mats.ground} renderOrder={order} /> : bare ? null : <mesh geometry={geo} renderOrder={order}><meshBasicMaterial color="#8b9a7c" toneMapped={false} /></mesh>}
      {roof && mats && <mesh geometry={roof} material={mats.roof} />}
    </>
  );
}

/** Ground or roofs that throw shadows as well. */
function Casting({ geometry, material, order }: { geometry: THREE.BufferGeometry; material: THREE.Material; order: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useCaster(ref, geometry);
  return <mesh ref={ref} geometry={geometry} material={material} renderOrder={order} />;
}

/** Flat rings on the ground that keep about the same size on the screen from any distance. */
function Target({ at, colour, min, y = 0, map }: { at: [number, number]; colour: string; min: number; /** the ground there */ y?: number; map: boolean }) {
  const g = useRef<THREE.Group>(null);
  const here = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    if (!g.current) return;
    g.current.getWorldPosition(here);
    const seen = (map ? camera.position.y : camera.position.distanceTo(here)) * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360);
    g.current.scale.setScalar(Math.max(seen * 0.032, min));
  });
  return (
    <group ref={g} position={[at[0], y + 0.05, at[1]]} rotation={[-Math.PI / 2, 0, 0]}>
      {/* no depth test: drawn straight after the ground, before anything that stands on it */}
      <mesh renderOrder={-1.2}><circleGeometry args={[1, 48]} /><meshBasicMaterial color="#ffffff" depthTest={false} depthWrite={false} toneMapped={false} /></mesh>
      <mesh renderOrder={-1.1}><circleGeometry args={[0.8, 48]} /><meshBasicMaterial color={colour} depthTest={false} depthWrite={false} toneMapped={false} /></mesh>
      <mesh renderOrder={-1}><circleGeometry args={[0.28, 32]} /><meshBasicMaterial color="#ffffff" depthTest={false} depthWrite={false} toneMapped={false} /></mesh>
    </group>
  );
}

/** Where the rocket is now, as a dot that can be seen from map height. */
function RocketDot({ result }: { result: SimResult }) {
  const m = useRef<THREE.Mesh>(null);
  const clock = useSceneClock();
  useFrame(({ camera }) => {
    if (!m.current) return;
    const s = sampleTrack(result.track!, clock.t);
    m.current.position.set(s.x, 1, s.y);
    m.current.scale.setScalar(camera.position.y * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360) * 0.014);
  });
  return <mesh ref={m} renderOrder={5}><sphereGeometry args={[1, 20, 16]} /><meshBasicMaterial color="#ffb224" depthTest={false} transparent toneMapped={false} /></mesh>;
}

/** Tells the page which way the camera looks, so that the compass on the screen turns with the view. */
export function Heading({ planeBearing }: { planeBearing: number }) {
  const v = useMemo(() => new THREE.Vector3(), []);
  const last = useRef(NaN);
  useFrame(({ camera, gl }) => {
    camera.getWorldDirection(v);
    if (Math.hypot(v.x, v.z) < 0.15) v.set(0, v.y > 0 ? -1 : 1, 0).applyQuaternion(camera.quaternion); // straight down: "up" on the screen; straight up: "down" on it
    const g = planeToGround(v.x, v.z, planeBearing), h = bearingOf(g.east, g.north);
    if (Math.abs(h - last.current) < 0.2) return;
    last.current = facing.deg = h; facing.tell?.(h);
    (gl.domElement.closest('.player') as HTMLElement | null)?.style.setProperty('--heading', h.toFixed(1));
  });
  return null;
}

interface Props { detail: Detail; terrain: Terrain | null; /** the predicted flight, which the ground is laid out for */ result: SimResult; /** the flight that is shown */ now: SimResult; /** it is known where it comes down */ landed: boolean; flown: Flown & { site: LatLon }; map: boolean; steady: boolean; far: (m: number) => string; onPlace: ((p: LatLon) => void) | null }

/** Zooming and moving the map: the wheel or two fingers, dragging, and a double click. */
function MapHands({ placing }: { placing: boolean }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const el = gl.domElement, held = new Map<number, { x: number; y: number }>(), touch = el.style.touchAction;
    const idle = placing ? 'crosshair' : 'grab';
    el.style.touchAction = 'none'; el.style.cursor = idle;
    const unit = () => 2 / el.clientHeight;
    const spot = (x: number, y: number): [number, number] => { const b = el.getBoundingClientRect(); return [(x - b.left - b.width / 2) * unit(), (b.top + b.height / 2 - y) * unit()]; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); const by = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1); mapView.zoom(Math.exp(-Math.min(Math.max(by, -300), 300) * (e.ctrlKey ? 0.008 : 0.0022)), ...spot(e.clientX, e.clientY)); };
    const down = (e: PointerEvent) => { if (e.button === 0) held.set(e.pointerId, { x: e.clientX, y: e.clientY }); };
    const move = (e: PointerEvent) => {
      const was = held.get(e.pointerId);
      if (!was) return;
      const all = [...held.values()], n = all.length, other = n === 2 ? all.find((p) => p !== was)! : null;
      if (n === 1 && Math.hypot(e.clientX - was.x, e.clientY - was.y) < 3 && !el.dataset.dragging) return; // a click, not a drag
      el.dataset.dragging = '1'; el.style.cursor = 'grabbing';
      mapView.pan(((e.clientX - was.x) / n) * unit(), ((was.y - e.clientY) / n) * unit());
      if (other) mapView.zoom(Math.hypot(e.clientX - other.x, e.clientY - other.y) / Math.max(Math.hypot(was.x - other.x, was.y - other.y), 1), ...spot((e.clientX + other.x) / 2, (e.clientY + other.y) / 2));
      was.x = e.clientX; was.y = e.clientY;
    };
    const up = (e: PointerEvent) => { held.delete(e.pointerId); if (!held.size) { delete el.dataset.dragging; el.style.cursor = idle; } };
    const twice = (e: MouseEvent) => { if (!placing) mapView.zoom(2, ...spot(e.clientX, e.clientY)); };
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('pointerdown', down); el.addEventListener('dblclick', twice);
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    return () => {
      el.style.touchAction = touch; el.style.cursor = ''; delete el.dataset.dragging;
      el.removeEventListener('wheel', wheel); el.removeEventListener('pointerdown', down); el.removeEventListener('dblclick', twice);
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    };
  }, [gl, placing]);
  return null;
}

const WORLD = [ESRI];
interface Laid { tile: PlacedTile; rank: number; key: string }
/** The flat map: photographs for whatever part of the world is on the screen, each as sharp as the screen can show, over coarser ones. */
function MapGround({ site, sources, sharper }: { site: LatLon; sources: ImagerySource[]; sharper: ImagerySource | null }) {
  const [laid, setLaid] = useState<Laid[]>([]);
  const seen = useRef(''), known = useRef(new Map<string, Laid>());
  useEffect(() => { known.current.clear(); seen.current = ''; }, [site]);
  const most = (sharper ?? sources[0]!).maxZoom, round = 40075016 * Math.cos((site.lat * Math.PI) / 180);
  useFrame(({ size }) => {
    if (Math.abs(site.lat) > 84) return;
    const v = mapView.goal.half < mapView.now.half ? mapView.goal : mapView.now, wide = (v.half * size.width) / size.height;
    const z = Math.min(Math.max(Math.ceil(Math.log2(round / (((2 * v.half) / size.height) * 380))), 2), most);
    const boxes = [z, ...[2, 4, 7].map((d) => (z - d) - ((z - d) % 2)).filter((q, i, a) => q >= 2 && q < z && a.indexOf(q) === i)].map((q) => {
      const a = tileAt(offsetToLatLon(site, v.east - wide * 1.08, v.north + v.half * 1.08), q), b = tileAt(offsetToLatLon(site, v.east + wide * 1.08, v.north - v.half * 1.08), q);
      return { q, a, b };
    });
    const key = boxes.map(({ q, a, b }) => [q, a.x, a.y, b.x, b.y].join()).join(';');
    if (key === seen.current) return;
    seen.current = key;
    const out: Laid[] = [];
    for (const { q, a, b } of boxes) {
      const n = 2 ** q, cols = Math.min(((b.x - a.x + n) % n) + 1, 24);
      for (let y = Math.max(a.y, 0); y <= Math.min(b.y, n - 1, a.y + 24); y++) for (let i = 0; i < cols; i++) {
        const t = { z: q, x: (a.x + i) % n, y }, k = `${q}/${t.x}/${y}`;
        let l = known.current.get(k);
        if (!l) { const tile = placeTile(site, t); l = { tile, key: k, rank: Math.round((Math.hypot((tile.west + tile.east) / 2 - v.east, (tile.north + tile.south) / 2 - v.north) / v.half) * 8) + (q === z ? 6 : 0) }; known.current.set(k, l); }
        out.push(l);
      }
    }
    if (known.current.size > 3000) known.current = new Map(out.map((l) => [l.key, l]));
    setLaid(out);
  });
  const top = laid.reduce((m, l) => Math.max(m, l.tile.z), 0);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -30, 0]} renderOrder={-20}><planeGeometry args={[4e6, 4e6]} /><meshBasicMaterial color="#2c3a33" toneMapped={false} /></mesh>
      {laid.map((l) => (
        <group key={l.key} position={[0, l.tile.z - top, 0]}>
          <TileMesh tile={l.tile} sources={l.tile.z < 10 ? WORLD : sources} sharper={sharper && l.tile.z > sources[0]!.maxZoom ? sharper : null} rank={l.rank} relief={flat} roofs={null} order={-4 - (top - l.tile.z) * 0.1} bare />
        </group>
      ))}
    </>
  );
}

export function SatelliteGround({ detail, terrain, result, now, landed, flown, map, steady, far, onPlace }: Props) {
  const { site, planeBearing } = flown;
  // tied to the flight itself and not to `flown`, which is a new object at every redraw: everything on the ground is worked out from this
  const land = useMemo(() => flightLanding(result, { site, planeBearing })!, [result, site, planeBearing]);
  const sources = useMemo(() => sourcesFor(site), [site]);
  const sharper = useMemo(() => sharperFor(site), [site]);
  const tiles = useMemo(() => tilesFor(site, land, { maxZoom: (sharper ?? sources[0]!).maxZoom, near: 0.85, limit: 190 }), [site, land, sources, sharper]);
  // the sharp photographs come in order of how close they are to the flight for their size
  const ranks = useMemo(() => {
    const line = [0, 0.25, 0.5, 0.75, 1].map((f) => [land.east * f, land.north * f] as const);
    const by = tiles.map((t, i) => ({ i, d: Math.min(...line.map(([e, n]) => Math.hypot(Math.max(t.west - e, 0, e - t.east), Math.max(t.south - n, 0, n - t.north)))) })).sort((a, b) => a.d - b.d);
    const out: number[] = []; by.forEach((b, k) => { out[b.i] = k; }); return out;
  }, [tiles, land]);
  const quality = useSettings((s) => s.quality), low = quality === 'low';
  const drops = useMemo(() => (result.staging?.drops ?? []).map((d) => { const end = d.path[d.path.length - 1]!; return { ...planeToGround(end.x, end.y, planeBearing), height: end.z, can: !!d.canId }; }), [result, planeBearing]);
  const relief = useMemo(() => {
    const spots: LevelSpot[] = [...drops, { east: land.east, north: land.north, height: result.landingHeight ?? 0 }];
    return reliefOf(terrain, spots);
  }, [terrain, drops, land, result]);
  useEffect(() => { if (terrain) useImagery.getState().credit('heights'); }, [terrain]);
  const town = useTown(site, land, low ? 500 : 2500);
  const rocket = useDesign((s) => s.rocket);
  const turn = groundTurn(planeBearing);
  const { clear, spots } = useMemo(() => {
    const [along, right] = spectator(analyze(rocket).length, result.apogee), eye = planeToGround(along, right, planeBearing);
    const spots: Array<[number, number]> = [[0, 0], [land.east, land.north], [eye.east, eye.north]];
    return { clear: keepClear({ land: spots[1]!, eye: spots[2]! }), spots };
  }, [rocket, result, planeBearing, land]);
  const buildings = useMemo(() => town?.buildings.filter((b) => mayStand(b, clear, spots)) ?? null, [town, clear, spots]);
  // no car comes near the pad, the people who watch, or what has landed
  const roads = useMemo(() => (town?.roads.length ? network(town.roads, [[0, 0, 26], ...spots.slice(1).map(([e, n]): [number, number, number] => [e, n, 9]), ...drops.map((d): [number, number, number] => [d.east, d.north, 7])]) : null), [town, spots, drops]);
  const cars = useSettings((s) => s.sceneryExtras);
  const standing = useMemo(() => (town ? { buildings: buildings!, water: town.water } : null), [town, buildings]);
  // where it really comes down: the same spot, except for a rocket that was steered by hand
  const end = useMemo(() => (now === result ? land : flightLanding(now, { site, planeBearing })!), [now, result, land, landed, site, planeBearing]);
  const home = useMemo(() => placeTile(site, tileAt(site, 16)), [site]);
  const load = useMemo(() => async (t: { z: number; x: number; y: number }) => imageOf(await loadTile(sources, t, 200)), [sources]);
  useEffect(() => {
    drawnGround.at = (x, z) => { const g = planeToGround(x, z, planeBearing); return relief(g.east, g.north); };
    return () => { drawnGround.at = () => 0; };
  }, [relief, planeBearing]);
  // the water of the map: seas, lakes, rivers and ponds
  const pools = useMemo(() => town?.water.map((rings) => { const xs = rings[0]!.map((p) => p[0]), ys = rings[0]!.map((p) => p[1]); return { rings, west: Math.min(...xs), east: Math.max(...xs), south: Math.min(...ys), north: Math.max(...ys) }; }) ?? null, [town]);
  const onWater = useMemo(() => (e: number, n: number) => !!pools?.some((p) => e > p.west && e < p.east && n > p.south && n < p.north && inside([e, n], p.rings)), [pools]);
  useEffect(() => {
    if (!pools?.length) return;
    drawnWater.set((x, z) => { const { east: e, north: n } = planeToGround(x, z, planeBearing); return onWater(e, n) ? relief(e, n) : null; });
    return () => drawnWater.set(null);
  }, [pools, onWater, relief, planeBearing]);
  useEffect(() => forget, []);
  const group = useRef<THREE.Group>(null);
  const pick = (e: ThreeEvent<MouseEvent>) => {
    if (!onPlace || !group.current || e.delta > 6) return; // the end of a drag is not a click
    e.stopPropagation();
    const p = group.current.worldToLocal(e.point.clone());
    onPlace(offsetToLatLon(site, p.x, -p.z));
  };
  useWater(town?.water ?? null, land, detail.real);
  useEffect(() => {
    if (!detail.real) return;
    const c = Math.cos(turn), s = Math.sin(turn), y = relief(land.east, land.north);
    shadowsAt(new THREE.Vector3(0, 0, 0), new THREE.Vector3(land.east * c - land.north * s, y, -land.east * s - land.north * c));
  }, [detail, land, turn, relief]);
  // the grass takes its colour from the same photograph as the ground it stands on
  const lawn = useMemo(() => async (t: { z: number; x: number; y: number }) => (sharper && detail.real ? imageOf(await loadSharp(sharper, placeTile(site, t), 0, () => true)) : null) ?? load(t), [sharper, load, site, detail]);
  const beyond = useMemo(() => async (t: { z: number; x: number; y: number }) => (await loadTile(t.z < 10 ? WORLD : sources, t, 120))?.tex ?? null, [sources]);
  const dash = Math.max(end.distance / 45, 0.5);
  // on the map everything is flat; in the other views it lies on the ground
  const landY = map ? 0 : now.landingHeight ?? 0;
  const way = useMemo(() => {
    const k = map || relief === flat ? 1 : Math.min(Math.max(Math.ceil(end.distance / 25), 1), 600);
    return Array.from({ length: k + 1 }, (_, i): [number, number, number] => { const e = (end.east * i) / k, n = (end.north * i) / k; return [e, map ? 0.3 : relief(e, n) + (k > 1 && i && i < k ? 1 : 0.3), -n]; });
  }, [map, relief, end]);
  return (
    <>
      <group ref={group} rotation={[0, turn, 0]} position={[0, -0.02, 0]}>
        {onPlace && <mesh rotation={[-Math.PI / 2, 0, 0]} onClick={pick}><planeGeometry args={[4e6, 4e6]} /><meshBasicMaterial visible={false} /></mesh>}
        {map && <MapHands placing={!!onPlace} />}
        {map && <MapGround site={site} sources={sources} sharper={sharper} />}
        <group visible={!map}>{tiles.map((t, i) => <TileMesh key={`${t.z}/${t.x}/${t.y}/${site.lat}/${site.lon}`} tile={t} sources={sources} sharper={sharper} rank={ranks[i]!} relief={relief} roofs={t.z < 14 ? null : buildings} real={detail.real} />)}</group>
        {!tiles.length && <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={-3}><circleGeometry args={[14000, 64]} /><meshBasicMaterial color="#dfe8ee" toneMapped={false} /></mesh>}
        {steady && landed && (
          <>
            {end.distance > 3 && (map || !onWater(end.east, end.north)) && <Line points={way} color="#ffffff" lineWidth={2} dashed dashSize={dash} gapSize={dash * 0.7} />}
            {drops.map((d, i) => (map || !onWater(d.east, d.north)) && <group key={i}><Target at={[d.east, -d.north]} y={map ? 0 : d.height} map={map} colour="#6b7280" min={0.5} />{map && <Html position={[d.east, 0, -d.north]} center className="scene-label map-label above" zIndexRange={[3, 0]}>{d.can ? 'CanSat' : 'Dropped stage'}</Html>}</group>)}
            {/* no target floats on the water, where the splash is */ (map || !onWater(end.east, end.north)) && <><Target at={[end.east, -end.north]} y={landY} map={map} colour="#e8590c" min={0.6} />
            <Html position={[end.east, landY, -end.north]} center className={`scene-label map-label${map ? ` ${end.north < 0 ? 'below' : 'above'}` : ' above'}`} zIndexRange={[3, 0]}>
              Lands here{end.distance >= 1 ? `, ${far(end.distance)} ${compassName(end.bearing)}` : ''}
            </Html></>}
          </>
        )}
        {map && <><Target at={[0, 0]} map={map} colour="#1d4a86" min={0.6} /><Html position={[0, 0, 0]} center className={`scene-label map-label ${steady && landed && end.north < 0 ? 'above' : 'below'}`} zIndexRange={[3, 0]}>Launch pad</Html></>}
      </group>
      {!map && (
        <group rotation={[0, turn, 0]} position={[0, -0.02, 0]}>
          {buildings && buildings.length > 0 && (detail.real ? <RealWalls buildings={buildings} relief={relief} /> : <Walls buildings={buildings} relief={relief} turn={turn} />)}
          {detail.real && tiles.length > 0 && <FarLand site={site} land={land} pad={terrain ? groundOf(terrain).pad : 0} load={beyond} />}
          <Forest site={site} land={land} town={standing} roads={roads} relief={relief} clear={clear} turn={turn} most={detail.real ? detail.trees : low ? 900 : quality === 'high' ? 8000 : 5200} load={load} detail={detail} />
          {cars && roads && <Cars net={roads} site={site} land={land} tiles={tiles} relief={relief} turn={turn} detail={detail} />}
          {(detail.real || !low) && <Grass roads={roads} detail={detail} relief={relief} tile={home} eye={spots[2]!} load={lawn} />}
        </group>
      )}
      {map && <RocketDot result={now} />}
    </>
  );
}

/** What the map camera must fit in: the pad, the landing spot and the ground under the whole flight, in metres east and north. */
export function mapFrame(result: SimResult, planeBearing: number, wide: boolean): { east: number; north: number; halfE: number; halfN: number } {
  const tr = result.track!, step = Math.max(1, Math.floor(tr.t.length / 120));
  let w = 0, e = 0, s = 0, n = 0;
  for (let i = 0; i < tr.t.length; i += step) { const g = planeToGround(tr.x[i]!, tr.y[i]!, planeBearing); w = Math.min(w, g.east); e = Math.max(e, g.east); s = Math.min(s, g.north); n = Math.max(n, g.north); }
  const last = tr.t.length - 1, g = planeToGround(tr.x[last]!, tr.y[last]!, planeBearing);
  w = Math.min(w, g.east); e = Math.max(e, g.east); s = Math.min(s, g.north); n = Math.max(n, g.north);
  const least = wide ? 900 : 110; // half of the smallest area shown
  return { east: (w + e) / 2, north: (s + n) / 2, halfE: Math.max((e - w) / 2, least), halfN: Math.max((n - s) / 2, least) };
}
