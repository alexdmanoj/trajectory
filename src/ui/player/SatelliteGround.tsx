import { Html, Line } from '@react-three/drei';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { bearingOf, landingAt, offsetToLatLon, parentPart, placeTile, planeToGround, sharperFor, sourcesFor, tileAt, tilesFor, type ImagerySource, type Landing, type LatLon, type PlacedTile } from '../../engine/geo';
import { sampleTrack } from '../../engine/playback';
import type { SimResult } from '../../engine/sim';
import { compassName } from '../../engine/weather';
import type { Flown } from '../../store/player';
import { analyze } from '../../engine/analysis';
import { useDesign } from '../../store/design';
import { useSettings } from '../../store/settings';
import { drawnGround, Forest, Grass, groundGeometry, keepClear, mayStand, photoMaterial, roofGeometry, spectator, useRelief, useTown, Walls, type Building, type Relief } from './Land';
import { useImagery } from './imagery';
import { useSceneClock } from './sceneInput';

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

function loadTile(sources: ImagerySource[], t: { z: number; x: number; y: number }): Promise<Loaded> {
  const key = `${sources.map((s) => s.id).join()}/${t.z}/${t.x}/${t.y}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      for (const source of sources) if (t.z <= source.maxZoom) { const tex = await loadUrl(source.url(t)); if (tex) return { tex, source }; }
      return null;
    })();
    cache.set(key, p);
  }
  return p;
}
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

function TileMesh({ tile, sources, sharper, rank, relief, roofs }: { tile: PlacedTile; sources: ImagerySource[]; sharper: ImagerySource | null; /** how soon the sharp photograph is wanted */ rank: number; relief: Relief; roofs: Building[] | null }) {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  const [part, setPart] = useState({ u: 0, v: 0, size: 1 });
  useEffect(() => {
    let live = true;
    const key = `${tile.z}/${tile.x}/${tile.y}`, { put, drop } = useImagery.getState();
    put(key, 'loading');
    void (async () => {
      // a place with no sharp picture is covered with a piece of the coarser one round it
      let quick = false;
      for (let up = sharper ? Math.max(tile.z - sources[0]!.maxZoom, 0) : 0; tile.z - up >= 2; up++) {
        const p = parentPart(tile, up), got = await loadTile(sources, p.tile);
        if (!live) return;
        if (got) { setPart(p); setTex(got.tex); put(key, got.source); quick = true; break; }
      }
      if (!quick) put(key, 'missing');
      if (!sharper || rank > 45) return;
      const got = await loadSharp(sharper, tile, rank, () => live);
      if (live && got) { setPart(WHOLE); setTex(got.tex); put(key, got.source); }
    })();
    return () => { live = false; drop(key); };
  }, [tile, sources, sharper, rank]);
  const geo = useMemo(() => groundGeometry(tile, part, relief), [tile, part, relief]);
  useEffect(() => () => geo.dispose(), [geo]);
  const roof = useMemo(() => (roofs && tex ? roofGeometry(tile, part, roofs, relief) : null), [tile, part, roofs, relief, tex]);
  useEffect(() => () => roof?.dispose(), [roof]);
  const mats = useMemo(() => (tex ? { ground: photoMaterial(tex), roof: photoMaterial(tex, part) } : null), [tex, part]);
  useEffect(() => () => { mats?.ground.dispose(); mats?.roof.dispose(); }, [mats]);
  return (
    <>
      {mats ? <mesh geometry={geo} material={mats.ground} renderOrder={-3} /> : <mesh geometry={geo} renderOrder={-3}><meshBasicMaterial color="#8b9a7c" toneMapped={false} /></mesh>}
      {roof && mats && <mesh geometry={roof} material={mats.roof} />}
    </>
  );
}

/** Flat rings on the ground that keep about the same size on the screen from any distance. */
function Target({ at, colour, min }: { at: [number, number]; colour: string; min: number }) {
  const g = useRef<THREE.Group>(null);
  const here = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    if (!g.current) return;
    g.current.getWorldPosition(here);
    const seen = camera.position.distanceTo(here) * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360);
    g.current.scale.setScalar(Math.max(seen * 0.032, min));
  });
  return (
    <group ref={g} position={[at[0], 0.05, at[1]]} rotation={[-Math.PI / 2, 0, 0]}>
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
    m.current.position.set(s.x, s.z, s.y);
    m.current.scale.setScalar(camera.position.distanceTo(m.current.position) * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360) * 0.014);
  });
  return <mesh ref={m} renderOrder={5}><sphereGeometry args={[1, 20, 16]} /><meshBasicMaterial color="#ffb224" depthTest={false} transparent toneMapped={false} /></mesh>;
}

/** Tells the page which way the camera looks, so that the compass on the screen turns with the view. */
export function Heading({ planeBearing }: { planeBearing: number }) {
  const v = useMemo(() => new THREE.Vector3(), []);
  const last = useRef(NaN);
  useFrame(({ camera, gl }) => {
    camera.getWorldDirection(v);
    if (Math.hypot(v.x, v.z) < 0.15) v.set(0, 1, 0).applyQuaternion(camera.quaternion); // looking straight down: "up" on the screen
    const g = planeToGround(v.x, v.z, planeBearing), h = bearingOf(g.east, g.north);
    if (Math.abs(h - last.current) < 0.2) return;
    last.current = h;
    (gl.domElement.closest('.player') as HTMLElement | null)?.style.setProperty('--heading', h.toFixed(1));
  });
  return null;
}

interface Props { result: SimResult; flown: Flown & { site: LatLon }; map: boolean; steady: boolean; far: (m: number) => string; onPlace: ((p: LatLon) => void) | null }

export function SatelliteGround({ result, flown, map, steady, far, onPlace }: Props) {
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
  const relief = useRelief(site, land), town = useTown(site, land, low ? 500 : 2500);
  const rocket = useDesign((s) => s.rocket);
  const turn = groundTurn(planeBearing);
  const { clear, spots } = useMemo(() => {
    const [along, right] = spectator(analyze(rocket).length, result.apogee), eye = planeToGround(along, right, planeBearing);
    const spots: Array<[number, number]> = [[0, 0], [land.east, land.north], [eye.east, eye.north]];
    return { clear: keepClear({ land: spots[1]!, eye: spots[2]! }), spots };
  }, [rocket, result, planeBearing, land]);
  const buildings = useMemo(() => town?.buildings.filter((b) => mayStand(b, clear, spots)) ?? null, [town, clear, spots]);
  const standing = useMemo(() => (town ? { buildings: buildings!, water: town.water } : null), [town, buildings]);
  const home = useMemo(() => placeTile(site, tileAt(site, 16)), [site]);
  const load = useMemo(() => async (t: { z: number; x: number; y: number }) => imageOf(await loadTile(sources, t)), [sources]);
  useEffect(() => {
    drawnGround.at = (x, z) => { const g = planeToGround(x, z, planeBearing); return relief(g.east, g.north); };
    return () => { drawnGround.at = () => 0; };
  }, [relief, planeBearing]);
  useEffect(() => forget, []);
  const { gl } = useThree();
  useEffect(() => { gl.domElement.style.cursor = onPlace ? 'crosshair' : ''; return () => { gl.domElement.style.cursor = ''; }; }, [gl, onPlace]);
  const group = useRef<THREE.Group>(null);
  const pick = (e: ThreeEvent<MouseEvent>) => {
    if (!onPlace || !group.current) return;
    e.stopPropagation();
    const p = group.current.worldToLocal(e.point.clone());
    onPlace(offsetToLatLon(site, p.x, -p.z));
  };
  const drops = useMemo(() => (result.staging?.drops ?? []).map((d) => { const end = d.path[d.path.length - 1]!; return { ...planeToGround(end.x, end.y, planeBearing), can: !!d.canId }; }), [result, planeBearing]);
  const dash = Math.max(land.distance / 45, 0.5);
  return (
    <>
      <group ref={group} rotation={[0, turn, 0]} position={[0, -0.02, 0]} onClick={pick}>
        {tiles.map((t, i) => <TileMesh key={`${t.z}/${t.x}/${t.y}/${site.lat}/${site.lon}`} tile={t} sources={sources} sharper={sharper} rank={ranks[i]!} relief={relief} roofs={map || t.z < 14 ? null : buildings} />)}
        {!tiles.length && <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={-3}><circleGeometry args={[14000, 64]} /><meshBasicMaterial color="#dfe8ee" toneMapped={false} /></mesh>}
        {steady && (
          <>
            {land.distance > 3 && <Line points={[[0, 0.3, 0], [land.east, 0.3, -land.north]]} color="#ffffff" lineWidth={2} dashed dashSize={dash} gapSize={dash * 0.7} />}
            {drops.map((d, i) => <group key={i}><Target at={[d.east, -d.north]} colour="#6b7280" min={0.5} />{map && <Html position={[d.east, 0, -d.north]} center className="scene-label map-label above" zIndexRange={[3, 0]}>{d.can ? 'CanSat' : 'Dropped stage'}</Html>}</group>)}
            <Target at={[land.east, -land.north]} colour="#e8590c" min={0.6} />
            <Html position={[land.east, 0, -land.north]} center className={`scene-label map-label${map ? ` ${land.north < 0 ? 'below' : 'above'}` : ' above'}`} zIndexRange={[3, 0]}>
              Lands here{land.distance >= 1 ? `, ${far(land.distance)} ${compassName(land.bearing)}` : ''}
            </Html>
          </>
        )}
        {map && <><Target at={[0, 0]} colour="#1d4a86" min={0.6} /><Html position={[0, 0, 0]} center className={`scene-label map-label ${steady && land.north < 0 ? 'above' : 'below'}`} zIndexRange={[3, 0]}>Launch pad</Html></>}
      </group>
      {!map && (
        <group rotation={[0, turn, 0]} position={[0, -0.02, 0]}>
          {buildings && buildings.length > 0 && <Walls buildings={buildings} relief={relief} turn={turn} />}
          <Forest site={site} land={land} town={standing} relief={relief} clear={clear} turn={turn} most={low ? 700 : quality === 'high' ? 6500 : 4000} load={load} />
          {!low && <Grass tile={home} eye={spots[2]!} load={load} />}
        </group>
      )}
      {map && <RocketDot result={result} />}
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
