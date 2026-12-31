import { mapView } from './mapView';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { crashOf, duration, phaseLabel, sampleTrack, spinAt, timelineEvents } from '../../engine/playback';
import type { SimResult } from '../../engine/sim';
import { useFlightLog } from '../../store/flightlog';
import { useLaunch } from '../../store/launch';
import { clock, freeView, unflown, usePlayer, type CameraMode, type GroundView } from '../../store/player';
import { bayFaults, bayOf, type BayFault } from '../../engine/electronics';
import { useExtensions } from '../../store/extensions';
import { useSettings } from '../../store/settings';
import { useWeather } from '../../store/weather';
import { compassName, hourLabel } from '../../engine/weather';
import { heightComparison, landingWords } from '../../engine/fun';
import { FAULTS, landerOf, type LandingFault } from '../../engine/lander';
import { analyze } from '../../engine/analysis';
import { isGlider, podOf } from '../../engine/glider';
import { useDesign } from '../../store/design';
import { InfoTip } from '../fields';
import { MAX_TILT } from '../../engine/flight';
import { TiltAmount, TiltDial } from '../TiltDial';
import { useIss } from '../../store/iss';
import { PlayerSkeleton } from '../Skeleton';
import { Select } from '../Select';
import { useTerm } from '../terms';
import { useTumbles } from '../useTumbles';
import { BrandMark } from '../BrandMark';

import { useRealSite } from '../../store/realsite';
import { SiteCredits, SitePanel, WindCompass } from './SitePanel';
import { flightLanding } from './SatelliteGround';
import { useDetail } from './real/detail';
import { ClearSkies, SimpleForNow, SkyClock } from './SkyClock';
import { BayPanels } from './Transmitter';
import { launchSky } from '../../store/skytime';

const PlayerScene = lazy(() => import('./Scene'));

const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 5, 10];
const CAMERAS: Array<{ id: CameraMode; label: string; key: string; tip: string }> = [
  { id: 'chase', label: 'Chase', key: '1', tip: 'Follows the rocket from beside it' },
  { id: 'fixed', label: 'Ground', key: '2', tip: 'From the ground: zoomed in on the rocket, or the ground and the whole flight' },
  { id: 'onboard', label: 'Onboard', key: '3', tip: 'Looks back down the rocket from beside the nose' },
  { id: 'orbit', label: 'Free', key: '4', tip: 'Drag to look around, scroll to zoom' },
  { id: 'motor', label: 'Motor', key: '5', tip: 'Close up on the motor and its flame' },
];
/** The two pictures of the Ground camera. */
const GROUND_VIEWS: Array<{ id: GroundView; label: string; tip: string }> = [
  { id: 'rocket', label: 'Follow rocket', tip: 'Zoomed in on the rocket, from a fixed spot near the pad' },
  { id: 'wide', label: 'Full view', tip: 'The ground and the rocket in one picture. It backs away as the rocket climbs' },
];
/** Only there when the flight is over a real place. */
const MAP_CAMERA: (typeof CAMERAS)[number] = { id: 'map', label: 'Map', key: '6', tip: 'Straight down from above, with north at the top and the landing spot marked' };

/** Only there when the rocket lets a CanSat out. */
const CAN_CAMERA: (typeof CAMERAS)[number] = { id: 'can', label: 'CanSat', key: '7', tip: 'Follows the rocket up, then the CanSat down. Drag to look around, scroll to zoom' };
/** Only there when boosters or a stage let go. */
const DROP_CAMERA: (typeof CAMERAS)[number] = { id: 'drop', label: 'Boosters', key: '8', tip: 'Follows the rocket up, then what lets go of it down to the ground' };

/** Where a CanSat is on its own way down, and how fast it is going. */
function canState(path: Array<{ t: number; x: number; y: number; z: number }>, t: number) {
  const last = path[path.length - 1]!;
  if (t >= last.t) return { x: last.x, z: 0, vz: 0, speed: 0, landed: true };
  const i = Math.max(1, path.findIndex((p) => p.t > t)), a = path[i - 1]!, b = path[i]!, dt = Math.max(b.t - a.t, 1e-6), f = (t - a.t) / dt;
  const vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt, vz = (b.z - a.z) / dt;
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, vz, speed: Math.hypot(vx, vy, vz), landed: false };
}

function Hud({ result }: { result: SimResult }) {
  // on a phone the full list would cover the rocket, so it starts as three lines and opens with a tap
  const [more, setMore] = useState(() => { try { return !window.matchMedia('(max-width: 560px)').matches; } catch { return true; } });
  const t = usePlayer((s) => s.hudT);
  const units = useSettings((s) => s.units);
  const tr = result.track!, live = usePlayer((s) => s.live), wet = usePlayer((s) => s.wet);
  const landed = !live && t >= tr.t[tr.t.length - 1]! - 1e-6;
  const raw = sampleTrack(tr, t), crashed = useMemo(() => crashOf(result) !== null, [result]);
  // on the ground nothing is moving, whatever the last sample's neighbours say
  const s = landed ? { ...raw, speed: 0, vz: 0, accel: 0, mach: 0, thrust: 0, aoa: 0 } : raw;
  const sideways = useMemo(() => live || tr.y.some((v) => Math.abs(v) >= 1), [tr, live]);
  const tumbles = useTumbles();
  const imperial = units === 'imperial';
  const len = (m: number) => (imperial ? `${(m * 3.28084).toFixed(0)} ft` : `${m.toFixed(0)} m`);
  const sp = (v: number) => (imperial ? `${(v * 3.28084).toFixed(0)} ft/s` : `${v.toFixed(1)} m/s`);
  // with the camera on the CanSat or the boosters, the numbers are theirs
  const podOfRocket = useDesign((q) => podOf(q.rocket)?.id);
  const watching = usePlayer((q) => q.camera), drops = result.staging?.drops ?? [];
  const can = watching === 'can' ? drops.find((d) => d.canId && d.t <= t) : watching === 'drop' ? drops.find((d) => !d.canId && d.t <= t) : undefined, called = can?.canId ? 'CanSat' : can && podOfRocket && can.strapOnIds.includes(podOfRocket) ? 'Engine pod' : can?.strapOnIds.length ? 'Boosters' : 'Booster';
  const cs = can ? canState(can.path, t) : null;
  const turns = spinAt(result.track!, t);
  const rows: Array<[string, string, string?]> = cs ? [
    ['Time', `${t.toFixed(2)} s`],
    ['Altitude', len(cs.z)],
    ['Speed', sp(cs.speed)],
    ['Climb rate', sp(cs.vz)],
    [can!.canId ? 'Since it was let out' : 'Since letting go', `${(Math.min(t, can!.landingT) - can!.t).toFixed(1)} s`],
    ['Downwind', len(cs.x)],
  ] : [
    ['Time', `${t.toFixed(2)} s`],
    ['Altitude', tumbles ? '—' : len(result.landingHeight === undefined ? Math.max(s.z, 0) : s.z)],
    ['Speed', sp(s.speed)],
    ['Climb rate', tumbles ? '—' : sp(s.vz)],
    ['Acceleration', `${(s.accel / 9.80665).toFixed(1)} g`, 'How hard the rocket is being pushed. 1 g is what you feel standing still.'],
    ['Mach', s.mach.toFixed(3), 'Speed compared with the speed of sound (1.0).'],
    ['Stability', `${s.stab.toFixed(2)} cal`, 'Stability margin right now. It grows as fuel burns away and the rocket gets lighter at the back.'],
    ['Angle of attack', s.phase >= 4 && s.phase !== 6 ? '—' : `${s.aoa.toFixed(1)}°`, 'How far the rocket is turned away from the direction it is flying. Wind pushes it up.'],
    ...(turns === null ? [] : [['Spin', s.phase > 1 ? '—' : `${turns.toFixed(1)} turns/s`, 'How fast the angled fins turn the rocket about its long axis.'] as [string, string, string]]),
    ['Thrust', `${s.thrust.toFixed(1)} N`],
    ...(result.landing ? [['Propellers', `${Math.round((landed ? 0 : s.props) * 100)}%`, 'Push of the landing propellers, as a share of the most their motors can make.'] as [string, string, string]] : []),
    ['Downwind', tumbles ? '—' : len(s.x)],
    ...(sideways ? [['Sideways', tumbles ? '—' : `${len(Math.abs(s.y))}${Math.abs(s.y) >= 1 ? (s.y > 0 ? ' left' : ' right') : ''}`, 'Distance to one side of the pad: left or right as you face into the wind.'] as [string, string, string]] : []),
  ];
  return (
    <div className={`hud${more ? '' : ' compact'}`} role="region" aria-label="Flight telemetry">
      <div className="hud-status">{cs ? `${called} ${cs.landed ? 'landed' : cs.vz > 0.5 ? 'still going up' : 'coming down'}` : phaseLabel(s, landed, crashed, wet)}<button className="hud-more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Less' : 'More'}</button></div>
      <dl>
        {(more ? rows : rows.slice(0, 3)).map(([k, v, tip]) => (
          <div key={k}><dt>{k}{tip ? <InfoTip>{tip}</InfoTip> : null}</dt><dd>{v}</dd></div>
        ))}
      </dl>
    </div>
  );
}

function LiveGraph({ result }: { result: SimResult }) {
  const term = useTerm();
  const t = usePlayer((s) => s.hudT);
  const log = useFlightLog((s) => s.log);
  const units = useSettings((s) => s.units);
  const tr = result.track!, live = usePlayer((s) => s.live), plan = usePlayer((s) => (s.live ? s.plan?.track : null)) ?? tr; // a flight that is still going on is drawn on the scale of the predicted one
  const end = Math.max(plan.t[plan.t.length - 1]!, live ? t : 0);
  const W = 300, H = 90, pad = 4;
  const speeds = useMemo(() => tr.vx.map((v, i) => Math.hypot(v, tr.vz[i]!, tr.vy[i]!)), [tr, live, live ? tr.t.length : 0]);
  const top = Math.max(1, ...tr.z, ...(log ? log.alt : [])), aMax = live ? Math.max(top, ...plan.z) : top, vMax = Math.max(1, ...speeds, ...(live ? plan.vz : []));
  const x = (tt: number) => pad + (tt / end) * (W - pad * 2);
  const n = tr.t.filter((q) => q <= t).length;
  const step = Math.max(1, Math.floor(n / 300));
  const idx = Array.from({ length: Math.ceil(n / step) }, (_, i) => i * step);
  const aMin = Math.min(0, live ? 0 : tr.z[tr.z.length - 1]!), high = (v: number) => (H - pad - ((v - aMin) / (aMax - aMin)) * (H - pad * 2)).toFixed(1); // it can come down lower than the pad
  const line = (vals: number[], at: (v: number) => string) => idx.map((i) => `${x(tr.t[i]!).toFixed(1)},${at(vals[i]!)}`).join(' ');
  const real = log ? log.t.map((q, i) => `${x(q).toFixed(1)},${high(log.alt[i]!)}`).join(' ') : null;
  const peak = units === 'metric' ? `${top.toFixed(0)} m` : `${(top * 3.28084).toFixed(0)} ft`;
  return (
    <div className="live-graph" aria-label="Live graph">
      <div className="live-legend"><span><i style={{ background: 'var(--on-dark)' }} />{term('Height')}</span><span><i style={{ background: 'var(--ink-2)' }} />Speed</span>{log && <span><i style={{ background: '#0f766e' }} />Real flight</span>}<span className="muted">peak {peak}</span></div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Height and speed so far">
        {real && <polyline points={real} fill="none" stroke="#0f766e" strokeWidth="2" strokeDasharray="5 3" vectorEffect="non-scaling-stroke" />}
        <polyline points={line(speeds, (v) => (H - pad - (v / vMax) * (H - pad * 2)).toFixed(1))} fill="none" stroke="var(--ink-2)" strokeWidth="1.4" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
        <polyline points={line(tr.z, high)} fill="none" stroke="var(--on-dark)" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
        <line x1={x(t)} x2={x(t)} y1={0} y2={H} stroke="var(--muted)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}

/** When the picture ends: a crash and a splash go on after the ground is hit. */
const endOf = (r: SimResult, wet: boolean): number => (wet || crashOf(r) ? duration(r, wet) : r.track!.t[r.track!.t.length - 1]!);

function Timeline({ result }: { result: SimResult }) {
  const t = usePlayer((s) => s.hudT);
  const seek = usePlayer((s) => s.seek), free = usePlayer(unflown), live = usePlayer((s) => s.live);
  const wet = usePlayer((s) => s.wet), end = useMemo(() => endOf(result, wet), [result, wet]);
  const events = useMemo(() => timelineEvents(result, wet).filter((e) => e.t <= end), [result, end]);
  if (free) return <div className="timeline-live" role="status"><b>{live ? 'Flying live' : 'Flown by hand'}</b><span>{live ? 'You can move through the flight here once the parachute is out or it is down.' : 'You are the pilot of this rocket. Try the stick before it launches: the tabs on the fins move with it.'}</span></div>;
  return (
    <div className="timeline">
      <div className="ticks" aria-hidden="false">
        {events.map((e, i) => {
          // hide the text when it would collide with the previous label (the tick and its tooltip stay)
          const gap = i === 0 ? 1 : (e.t - events[i - 1]!.t) / end, edge = e.t / end < 0.03 ? ' first' : e.t / end > 0.97 ? ' last' : '';
          return (
            <button key={`${e.label}-${e.t}`} className={`tick${edge}${gap < 0.085 ? ' crowded' : ''}`} style={{ left: `${(e.t / end) * 100}%` }} title={`${e.label} at ${e.t.toFixed(1)} s`} aria-label={`${e.label} at ${e.t.toFixed(1)} seconds`} onClick={() => seek(e.t)}>
              <i /><span>{e.label}</span>
            </button>
          );
        })}
      </div>
      <input type="range" min={0} max={end} step={0.01} value={Math.min(t, end)} aria-label="Flight time" onChange={(e) => { clock.playing = false; usePlayer.setState({ playing: false }); seek(Number(e.target.value)); }} />
    </div>
  );
}


/** Easter egg: the caption that goes with the space station flyby once the rocket is above the clouds. */
function IssCaption({ apogee }: { apogee: number }) {
  const visible = useIss((s) => s.visible);
  const units = useSettings((s) => s.units);
  if (!visible) return null;
  const times = Math.max(Math.round(408000 / Math.max(apogee, 1)), 2);
  const where = units === 'metric' ? '408 km' : '254 miles';
  return (
    <div className="iss-caption" role="status">
      <strong>🛰 Is that the International Space Station?</strong>
      <span>It really is up there, about {where} high. That is roughly {times.toLocaleString()}× higher than your rocket got.</span>
    </div>
  );
}

/** Why a rocket broke apart, and what to change. */
function crashWords(result: SimResult, why: string, chute: boolean, wet: boolean, glider: boolean): string {
  if (why) return wet ? `${why} It hit the water hard.` : `${why} It hit the ground and broke apart.`;
  if (result.deployed) return 'Its parachute was open but could not slow it enough. Fit a larger one.';
  if (glider && !chute) return result.glide ? `It dived into the ${wet ? 'water' : 'ground'} instead of gliding. Trim it in the editor, or let the glide start higher up.` : `It hit the ${wet ? 'water' : 'ground'} before it could glide. The checks in the editor say what to change.`;
  return chute ? `It hit the ${wet ? 'water' : 'ground'} before its parachute opened. Choose a shorter ejection delay, or let the parachute open at the highest point.` : 'It fell the whole way with no parachute. Add one in the editor, then fly it again.';
}

/** Shown when the flight has finished: what happened, in plain words. */
function ResultCard({ result }: { result: SimResult }) {
  const units = useSettings((s) => s.units);
  const p = usePlayer();
  const chute = useDesign((s) => s.rocket.stages.some((st) => st.components.some((c) => c.children.some((k) => k.type === 'parachute'))));
  const glider = useDesign((s) => isGlider(s.rocket));
  const tumbles = useTumbles();
  const end = endOf(result, p.wet);
  if (p.live || p.countdown !== null || p.playing || p.hudT < end - 0.05) return null;
  const actions = (
    <div className="result-actions">
      <button className="btn primary" onClick={p.restart}>Watch again</button>
      <button className="btn" onClick={() => void p.refly()}>Fly again</button>
      <button className="btn" onClick={p.closePlayer}>Back to the editor</button>
    </div>
  );
  if (tumbles) return (
    <div className="result-card" role="status" aria-live="polite">
      <div className="result-kicker">Flight complete</div>
      <p className="result-landing">There is no height to show. This rocket is unstable, so a real one would tumble. Add nose weight or bigger fins, then fly it again.</p>
      {actions}
    </div>
  );
  const imperial = units === 'imperial';
  const h = (m: number) => (imperial ? `${(m * 3.28084).toFixed(0)} ft` : `${m.toFixed(0)} m`);
  const sp = (v: number) => (imperial ? `${(v * 2.23694).toFixed(0)} mph` : `${(v * 3.6).toFixed(0)} km/h`);
  const l = result.landing, crash = crashOf(result), gl = crash ? undefined : result.glide;
  const wet = p.wet, land = crash ? { text: '', tone: 'bad' } : l ? { text: '', tone: l.outcome === 'landed' ? 'good' : l.outcome === 'crashed' || l.outcome === 'tipped' ? 'bad' : 'ok' } : gl ? { text: '', tone: gl.outcome === 'landed' ? 'good' : 'ok' } : landingWords(result.descentSpeed);
  const spot = p.flown?.site ? flightLanding(result, p.flown) : null;
  return (
    <div className={`result-card${spot || l || crash ? ' docked' : ''}${crash ? ' crashed' : ''}`} role="status" aria-live="polite">
      <div className="result-kicker">{crash ? (wet ? 'Crashed into the water' : 'Crashed') : 'Flight complete'}</div>
      <div className="result-big">{h(result.apogee)}</div>
      <div className="result-sub">your highest point, {heightComparison(result.apogee)}</div>
      <dl className="result-grid">
        <div><dt>Top speed</dt><dd>{sp(result.maxVelocity)}</dd></div>
        <div><dt>In the air</dt><dd>{result.flightTime.toFixed(0)} s</dd></div>
        <div><dt>{crash || wet ? 'Came down' : 'Landed'}</dt><dd>{h(result.drift)} {spot && spot.distance >= 1 ? `${compassName(spot.bearing)} of` : 'from'} the pad</dd></div>
        <div><dt>{wet ? 'Hits the water at' : crash ? 'Hits the ground at' : l ? 'Touches down at' : gl ? 'Sinks at' : 'Comes down at'}</dt><dd className={land.tone}>{imperial ? `${(result.descentSpeed * 3.28084).toFixed(0)} ft/s` : `${result.descentSpeed.toFixed(1)} m/s`}</dd></div>
      </dl>
      <p className={`result-landing ${land.tone}`}>{crash ? crashWords(result, l?.why ?? result.bay?.why ?? '', !!chute, wet, glider) : wet ? 'It came down in the water. A real one could sink or drift away, and would have to dry out before it flies again.' : gl ? (gl.outcome === 'landed' ? `It glided for ${gl.time.toFixed(0)} s, ${gl.ratio.toFixed(1)} m forward for each metre down, and landed on its belly.` : 'It met the ground hard: it was not in a steady glide yet.') : l ? (l.outcome === 'landed' ? 'It landed upright on its legs.' : l.why) : `That was ${land.text}.`}</p>
      {actions}
    </div>
  );
}

/** A warning on the flight screen when the design is not stable, so nobody wonders why it wobbles. */
function StabilityBanner() {
  const rocket = useDesign((s) => s.rocket);
  const th = useSettings((s) => s.thresholds);
  const margin = useMemo(() => analyze(rocket).margin, [rocket]);
  if (margin >= th.minMargin) return null;
  return <div className="player-warn" role="alert">▲ This rocket is not stable ({margin.toFixed(2)} caliber{Math.abs(margin - 1) < 0.005 ? '' : 's'}; it needs {th.minMargin} or more). Expect it to wobble or tumble. Fix it in the editor: add nose weight or bigger fins.</div>;
}

export function Player() {
  const p = usePlayer();
  const whistles = useDesign((s) => { const c = s.rocket.stages[0]?.components[0]; return c?.type === 'nose' && !!c.whistle && !c.filled; });
  const units = useSettings((s) => s.units);
  const applied = useLaunch();
  const forecast = useWeather((w) => w.applied);
  const gettingWind = useWeather((w) => w.status === 'loading');
  const clearForecast = useWeather((w) => w.clear);
  const noAir = useExtensions((e) => e.flightPatch?.planet?.surfaceAirDensity === 0);
  const world = useExtensions((e) => e.flightPatch?.planet?.name ?? 'this world');
  const planet = useExtensions((e) => !!e.flightPatch?.planet), sky = useDetail(useExtensions((e) => !!e.scene)).real;
  const noLim = useSettings((st) => st.noLimits); // (every hook stays above the early return below)
  const tumbles = useTumbles();
  const hasKit = useDesign((s) => !!landerOf(s.rocket)), glider = useDesign((s) => isGlider(s.rocket));
  const bay = useDesign((s) => bayOf(s.rocket)?.bay ?? null);
  const flownFault = useRef<LandingFault>('none'), flownBayFault = useRef<BayFault>('none');
  useEffect(() => { flownFault.current = usePlayer.getState().fault; flownBayFault.current = usePlayer.getState().bayFault; }, [p.plan]);

  useEffect(() => {
    if (!p.open) return;
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el instanceof HTMLInputElement && ['number', 'search', 'text', 'date'].includes(el.type)) return;
      const st = usePlayer.getState();
      if (e.key === 'Escape') st.closePlayer();
      else if (e.key === ' ') { e.preventDefault(); st.toggle(); }
      else if (e.key === 'ArrowRight') st.step(1);
      else if (e.key === 'ArrowLeft') st.step(-1);
      else if (e.key.toLowerCase() === 'r') st.restart();
      else if (st.camera === 'map' && ['+', '=', '-', '_', '0'].includes(e.key)) { if (e.key === '0') mapView.fit(); else mapView.zoom(e.key === '+' || e.key === '=' ? 1.8 : 1 / 1.8); }
      else if (e.key === '7' && st.result?.staging?.drops.some((d) => d.canId)) st.setCamera('can');
      else if (e.key === '8' && (st.plan ?? st.result)?.staging?.drops.some((d) => !d.canId)) st.setCamera('drop');
      else if (e.key === '2' && st.camera === 'fixed') st.setGroundView(st.groundView === 'wide' ? 'rocket' : 'wide');
      else if (e.key >= '1' && e.key <= '5') st.setCamera(CAMERAS[Number(e.key) - 1]!.id);
      else if (e.key === '6' && st.flown?.site) st.setCamera('map');
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [p.open]);

  // Over a real place the flight ends on the map, where the landing spot is, unless the person is looking around in the Free or the CanSat view; watching again goes back to the view it was in.
  const over = useMemo(() => (p.result?.track ? endOf(p.result, p.wet) - 0.05 : Infinity), [p.result, p.live, p.wet]); // when there is nothing more to see
  const real = !!p.flown?.site, landedNow = real && !tumbles && !p.live && !!p.result?.track && !p.loading && p.countdown === null && !p.playing && p.hudT >= over;
  const cameBack = useRef<CameraMode | null>(null);
  useEffect(() => {
    const st = usePlayer.getState();
    if (landedNow && st.camera !== 'map' && !((st.camera === 'orbit' || st.camera === 'can') && freeView.theirs)) { cameBack.current = st.camera; st.setCamera('map'); }
    else if (!landedNow && cameBack.current) { if (st.camera === 'map' && !useRealSite.getState().placing) { st.setCamera(cameBack.current); freeView.theirs = false; } cameBack.current = null; }
  }, [landedNow]);
  // an hour or a day of one's own is for this look at this launch: anywhere else, for another launch hour, and the next time, the sky is that of the launch again
  const spot = `${p.flown?.site ? `${p.flown.site.lat.toFixed(3)},${p.flown.site.lon.toFixed(3)}` : ''} ${p.flown?.forecast?.hour.time ?? ''}`, wasSpot = useRef<string | null>(null);
  useEffect(() => { if (!p.flown) return; if (wasSpot.current !== null && wasSpot.current !== spot) launchSky(); wasSpot.current = spot; }, [spot, p.flown]);
  useEffect(() => { if (!p.open) { wasSpot.current = null; launchSky(); } }, [p.open]);
  const siteOn = useRealSite((s) => s.on), placing = useRealSite((s) => s.placing);
  useEffect(() => { if (placing) { cameBack.current = null; setSheet(false); } }, [placing]); // stay on the map, to see where the pad went
  const [sheet, setSheet] = useState(false); // on a phone the launch site opens over the flight

  if (!p.open) return null;
  // a rocket that landed on its legs is what there is to see at the end, so the summary goes to the side, where the readouts were
  const ended = !p.live && !!p.result?.track && !p.loading && p.countdown === null && p.waiting === null && !p.playing && p.hudT >= over;
  const kitDown = !p.live && !!p.result && (!!p.result.landing || crashOf(p.result) !== null) && !p.loading && p.countdown === null && !p.playing && p.hudT >= over;
  const dirty = (!forecast && (Math.abs(p.pendingWind - applied.windSpeed) > 1e-6 || p.pendingShear !== applied.windShear)) || Math.abs(p.pendingTilt - applied.launchAngle) > 1e-6 || (p.pendingTilt > 0 && Math.abs(p.pendingDir - applied.launchDirection) > 1e-6);
  const toward = p.flown?.site || p.flown?.forecast ? p.flown.planeBearing : null;
  // with a forecast applied, the flight uses the forecast's wind (speed and how it changes with height), not the slider
  const shownWind = forecast ? forecast.hour.windSpeed : p.pendingWind;
  const windShown = units === 'metric' ? `${shownWind.toFixed(1)} m/s` : `${(shownWind * 2.23694).toFixed(0)} mph`;

  return (
    <div className={`player${real ? ' real-site' : ''}${landedNow || kitDown ? ' landed' : ''}${placing ? ' placing' : ''}${p.radio ? ' flown-by-hand' : ''}${bay && !ended ? ' has-bay' : ''}${p.camera === 'fixed' && !tumbles ? ' at-ground' : ''}`} role="dialog" aria-modal="true" data-keys aria-label="Flight playback">
      {p.result?.track && (
        <Suspense fallback={<PlayerSkeleton />}>
          <PlayerScene result={p.result} />
        </Suspense>
      )}
      {!p.result && !p.loading && p.error && (
        <div className="player-msg"><div className="player-card"><h2>Cannot play this flight</h2><p>{p.error}</p><button className="btn primary" onClick={p.closePlayer}>Back to the editor</button></div></div>
      )}
      {p.waiting !== null && !p.loading && (
        <div className="scene-wait" role="status">
          <div className="scene-wait-card">
            <div className="scene-wait-head"><span>{real ? 'Loading your launch site' : 'Setting up the field'}</span>{p.waiting > 0 && <b>{Math.floor(p.waiting * 100)}%</b>}</div>
            <div className={`scene-wait-bar${p.waiting > 0 ? '' : ' unknown'}`} role="progressbar" aria-label="Loading" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.waiting > 0 ? Math.floor(p.waiting * 100) : undefined}><i style={p.waiting > 0 ? { transform: `translateX(${(p.waiting - 1) * 100}%)` } : undefined} /></div>
            <button className="btn small" onClick={p.skipCountdown}>Launch now (Space)</button>
          </div>
        </div>
      )}
      {p.countdown !== null && !p.loading && (
        <div className="countdown" role="timer" aria-live="assertive">
          <div className="countdown-label">{p.countdown === 0 ? 'Ignition' : 'T minus'}</div>
          <div key={p.countdown} className={`countdown-num${p.countdown === 0 ? ' go' : ''}`}>{p.countdown === 0 ? 'LIFTOFF' : p.countdown}</div>
          {p.countdown > 0 && <button className="btn small countdown-skip" onClick={p.skipCountdown}>Skip countdown (Space)</button>}
        </div>
      )}
      {p.result && !tumbles && <IssCaption apogee={p.result.apogee} />}
      {p.loading && <><PlayerSkeleton /><div className="player-msg"><div className="player-card"><div className="spinner" /> {gettingWind ? 'Getting the wind at your launch site…' : siteOn && !planet ? 'Getting the shape of the ground…' : 'Flying the rocket…'}</div></div></>}
      {real && p.camera === 'map' && !p.loading && (
        <div className="map-zoom" role="group" aria-label="Map">
          <button aria-label="Zoom in" title="Zoom in (+)" onClick={() => mapView.zoom(1.8)}>+</button>
          <button aria-label="Zoom out" title="Zoom out (−)" onClick={() => mapView.zoom(1 / 1.8)}>−</button>
          <button className="fit" title="Show the whole flight (0)" onClick={() => mapView.fit()}>Fit</button>
        </div>
      )}

      <div className="player-top">
        <div className="player-title"><BrandMark /> {p.live ? 'Flying live' : 'Flight playback'}</div>
        <div className="cams">
          <div className="seg" role="group" aria-label="Camera" ref={(el) => { const on = el?.querySelector<HTMLElement>('[aria-pressed="true"]'); if (el && on && el.scrollWidth > el.clientWidth) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2; }}>
            {[...CAMERAS, ...(real ? [MAP_CAMERA] : []), ...(p.result?.staging?.drops.some((d) => d.canId) ? [CAN_CAMERA] : []), ...((p.plan ?? p.result)?.staging?.drops.some((d) => !d.canId) ? [glider ? { ...DROP_CAMERA, label: 'Pod', tip: 'Follows the glider up, then its engine pod down to the ground' } : DROP_CAMERA] : [])].map((c) => <button key={c.id} aria-pressed={p.camera === c.id} title={`${c.tip} (${c.key})`} onClick={() => p.setCamera(c.id)}>{c.label}</button>)}
          </div>
          {p.camera === 'fixed' && !tumbles && (
            <div className="seg ground-views" role="group" aria-label="Ground view">
              {GROUND_VIEWS.map((v) => <button key={v.id} aria-pressed={p.groundView === v.id} title={`${v.tip} (2 to switch)`} onClick={() => p.setGroundView(v.id)}>{v.label}</button>)}
            </div>
          )}
        </div>
        <button className="btn sound-btn" aria-label={p.sound ? 'Sound on' : 'Sound off'} aria-pressed={p.sound} onClick={() => p.setSound(!p.sound)} title={`The motor, the rushing air${whistles ? ', the whistling nose cone' : ''} and the landing. Click to turn the sound on or off.`}><span className="sound-word">{p.sound ? 'Sound on' : 'Sound off'}</span>
          <svg className="sound-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8v4h3l4 3.5v-11L6 8z" fill="currentColor" />{p.sound ? <path d="M13 7.5a3.6 3.6 0 0 1 0 5M15.3 5.2a6.8 6.8 0 0 1 0 9.6" /> : <path d="M13.5 8l4 4M17.5 8l-4 4" />}</svg></button>
        {!planet && <button className="btn site-open" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>{siteOn ? 'Site' : 'Real place'}</button>}
        <button className="btn" onClick={p.closePlayer} title="Back to the editor (Esc)">Exit</button>
      </div>

      {p.result?.track && <Hud result={p.result} />}
      {p.result?.track && !p.loading && !placing && <BayPanels result={p.result} over={ended} />}
      {p.result?.track && <ResultCard result={p.result} />}
      <StabilityBanner />

      {placing && p.camera === 'map' && !p.loading && <div className="place-hint" role="status">Click the spot where your launch pad is</div>}
      {p.result?.track && !planet && !tumbles && !sheet && <WindCompass />}
      <SiteCredits />

      <aside className={`player-env${sheet ? ' sheet' : ''}`} aria-label="Launch conditions">
        {sky ? <SkyClock locked={!ended} /> : !planet && <SimpleForNow />}
        {!planet && <ClearSkies />}
        {!planet && <SitePanel result={p.live ? null : p.result} tumbles={tumbles} />}
        {sheet && <button className="btn sheet-close" onClick={() => setSheet(false)}>Done</button>}
        <div className="env-title">Launch conditions <InfoTip>Change the wind or tilt, then press “Re-fly” to fly the same rocket again in the new conditions.</InfoTip></div>
        {noAir && <p className="muted small wx-note" role="status">There is no air on {world}, so there is no wind and no drag. The rocket flies straight up and down; only the tilt matters.</p>}
        {!noAir && forecast && !siteOn && <p className="muted small wx-note">Using the weather forecast for {hourLabel(forecast.hour.time)}: {units === 'metric' ? `${forecast.hour.windSpeed.toFixed(1)} m/s` : `${(forecast.hour.windSpeed * 2.23694).toFixed(0)} mph`} at the ground, from the {compassName(forecast.hour.windFromDeg)}, getting stronger with height as forecast. <button className="link small" onClick={clearForecast}>Use my own wind instead</button></p>}
        {!noAir && !(siteOn && forecast) && <label className="slider"><span>Wind <strong>{windShown}</strong></span>
          <input type="range" min={0} max={noLim ? 100 : 15} step={0.5} value={Math.min(shownWind, noLim ? 100 : 15)} disabled={!!forecast} onChange={(e) => p.setPending({ wind: Number(e.target.value) })} aria-label="Wind speed" /></label>}
        <TiltAmount value={p.pendingTilt} max={noLim ? 89 : MAX_TILT} onChange={(tilt) => p.setPending({ tilt })} />
        <TiltDial value={p.pendingDir} onChange={(dir) => p.setPending({ dir })} tilt={p.pendingTilt} toward={toward} calm={noAir || shownWind < 0.05} />
        {!noAir && !(siteOn && forecast) && <label className="check small shear"><input type="checkbox" checked={forecast ? true : p.pendingShear} disabled={!!forecast} onChange={(e) => p.setPending({ shear: e.target.checked })} /> Wind gets stronger with height</label>}
        <label className="check small shear"><input type="checkbox" checked={p.countdownOn} onChange={(e) => p.setCountdownOn(e.target.checked)} /> Count down before launch</label>
        {hasKit && (
          <label className="land-fault">What goes wrong
            <Select value={p.fault} onChange={(e) => p.setPending({ fault: e.target.value as LandingFault })} aria-label="What goes wrong with the landing">
              {FAULTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </Select>
          </label>
        )}
        {bay && (
          <label className="land-fault">What goes wrong{hasKit ? ' with the electronics' : ''}
            <Select value={p.bayFault} onChange={(e) => p.setPending({ bayFault: e.target.value as BayFault })} aria-label="What goes wrong with the electronics">
              {bayFaults(bay).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </Select>
          </label>
        )}
        <button className={`btn${dirty || (hasKit && p.fault !== flownFault.current) || (bay && p.bayFault !== flownBayFault.current) ? ' primary' : ''}`} onClick={() => void p.refly()} disabled={p.loading}>Re-fly with these conditions</button>
        {!noAir && !real && <p className="muted small">Wind blows toward the right of the picture (the orange arrow). A rocket turns its nose into the wind while it climbs, so in a strong wind it first travels a little to the left (upwind) and only drifts right once {hasKit ? 'it is falling' : 'the parachute is open'}.</p>}
      </aside>

      {p.result?.track && !tumbles && <LiveGraph result={p.result} />}

      <div className="player-bar">
        {p.result?.track && <Timeline result={p.result} />}
        <div className="player-controls">
          <button className="btn" onClick={p.restart} title="Restart (R)" aria-label="Restart">⏮</button>
          <button className="btn" disabled={unflown(p)} onClick={() => p.step(-1)} title="Back one frame (←)" aria-label="Step back">◀︎|</button>
          <button className="btn primary play" onClick={p.toggle} title="Play / pause (Space)" aria-label={p.playing ? 'Pause' : 'Play'}>{p.playing ? '⏸ Pause' : '▶ Play'}</button>
          <button className="btn" disabled={unflown(p)} onClick={() => p.step(1)} title="Forward one frame (→)" aria-label="Step forward">|▶︎</button>
          <label className="speed">Speed
            <Select value={p.speed} onChange={(e) => p.setSpeed(Number(e.target.value))} aria-label="Playback speed">
              {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
            </Select>
          </label>
          <span className="spacer" />
          <span className="muted small player-safe">Estimates only. Follow NAR / TRA safety codes and keep the safe distance for your motor.</span>
        </div>
      </div>
    </div>
  );
}
