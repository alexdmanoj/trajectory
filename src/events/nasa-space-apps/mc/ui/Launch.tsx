import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BODIES, getSite, spinBoost } from '../data/bodies';
import { MISSIONS, getMission } from '../data/missions';
import type { FlightEvent, FlightResult } from '../sim/flight';
import { FIXES } from '../sim/advice';
import { prepare } from '../sim/run';
import { emptySat } from '../sim/satellite';
import type { Grade } from '../sim/score';
import { defaultAz, starterRocket, isEngineOpen, useMC } from '../state';
import { Stars, fmt, km, money } from './common';

/** What mission control would say at each moment (plain language, with the real call-out terms). */
function callouts(r: FlightResult, body: string): FlightEvent[] {
  const ev: FlightEvent[] = r.events.map((e) => ({ ...e, label: e.label }));
  if (r.maxQ.q > 2000) ev.push({ t: r.maxQ.t, label: `Max-Q: the air is pushing hardest, ${fmt(r.maxQ.q / 1000, 0)} kPa`, kind: 'info' });
  const i = r.speed.findIndex((v, k) => v > 340 && (r.alt[k] ?? 0) < 25_000);
  if (i > 0 && body !== 'the Moon') ev.push({ t: r.t[i]!, label: 'Faster than sound', kind: 'info' });
  const j = r.alt.findIndex((a) => a >= 100_000);
  if (j > 0 && body === 'Earth') ev.push({ t: r.t[j]!, label: 'Above 100 km: in space', kind: 'info' });
  return ev.sort((a, b) => a.t - b.t);
}

const lerp = (a: number, b: number, f: number) => a + (b - a) * f;

/** The flight, drawn: follow the rocket up from the pad, then pull back to see the orbit it ended in. */
export function Launch() {
  const st = useMC();
  const flight = st.flight;
  const m = getMission(flight?.missionId ?? st.missionId);
  const r = flight?.result ?? null;
  const body = BODIES[m.body];
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const tRef = useRef(0);
  const zoomRef = useRef(0);
  const [t, setT] = useState(0);
  const [speed, setSpeed] = useState(4);
  const [playing, setPlaying] = useState(true);
  const [count, setCount] = useState<number | null>(3);
  const end = r?.duration ?? 0;
  const evs = useMemo(() => (r ? callouts(r, body.name) : []), [r, body.name]);

  // restart from the pad for every new flight
  // every flight starts from the pad, at a speed that shows it in about 40 seconds
  useEffect(() => { tRef.current = 0; zoomRef.current = 0; setT(0); setPlaying(true); setCount(3); setSpeed([1, 4, 10, 30].find((v) => v >= end / 40) ?? 30); }, [flight?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (count === null) return;
    if (count <= 0) { const id = setTimeout(() => setCount(null), 700); return () => clearTimeout(id); }
    const id = setTimeout(() => setCount((c) => (c === null ? null : c - 1)), 750);
    return () => clearTimeout(id);
  }, [count]);

  const at = useCallback((time: number) => {
    if (!r) return { x: 0, y: body.radius, i: 0 };
    const pt = r.pathT;
    let i = 0; while (i < pt.length - 2 && time > pt[i + 1]!) i++;
    const t0 = pt[i] ?? 0, t1 = pt[i + 1] ?? t0 + 1;
    const f = t1 > t0 ? Math.min(Math.max((time - t0) / (t1 - t0), 0), 1) : 0;
    const a = r.path[i] ?? [0, body.radius], b = r.path[i + 1] ?? a;
    return { x: lerp(a[0], b[0], f), y: lerp(a[1], b[1], f), i };
  }, [r, body.radius]);

  // the animation loop
  useEffect(() => {
    if (!r) return;
    let raf = 0, last = performance.now(), hudAt = 0;
    const draw = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1); last = now;
      if (playing && count === null && tRef.current < end) tRef.current = Math.min(tRef.current + dt * speed, end);
      const finished = tRef.current >= end;
      zoomRef.current = lerp(zoomRef.current, finished ? 1 : 0, 0.05);
      paint(tRef.current);
      if (now - hudAt > 80) { hudAt = now; setT(tRef.current); }
      raf = requestAnimationFrame(draw);
    };
    const paint = (time: number) => {
      const cv = canvas.current, box = wrap.current; if (!cv || !box) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = box.clientWidth, H = box.clientHeight;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const g = cv.getContext('2d'); if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const R = body.radius;
      const p0 = at(time);
      const rr = Math.hypot(p0.x, p0.y), alt = Math.max(rr - R, 0);
      // The planet turns under the rocket. Close up we draw everything from the ground’s point of view (the pad stays put, the rocket climbs
      // straight up); when the camera pulls back at the end we return to the fixed-stars view, where an orbit is a plain ellipse.
      const spinK = ((r.speed[0] ?? 0) / R) * (1 - zoomRef.current);
      const tr = (x: number, y: number, T: number): [number, number] => { const a = spinK * T, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };
      const [px0, py0] = tr(p0.x, p0.y, time);
      const p = { x: px0, y: py0, i: p0.i };
      // camera: close on the rocket at first, wide at the end
      const reach = r.orbit ? (isFinite(r.orbit.ra) ? R + Math.max(r.orbit.ra, 0) : 12 * R) : R + Math.max(...r.alt);
      const orbitSpan = Math.max(2.5 * reach, 2.9 * R) * (W / Math.max(Math.min(W, H), 1));
      const follow = Math.max(900, alt * 3.6 + 700);
      const span = Math.exp(lerp(Math.log(Math.min(follow, orbitSpan)), Math.log(orbitSpan), zoomRef.current));
      const k = W / span;
      const ctr = { x: lerp(p.x, 0, zoomRef.current), y: lerp(p.y, 0, zoomRef.current) };
      const sx = (x: number) => W / 2 + (x - ctr.x) * k, sy = (y: number) => H / 2 - (y - ctr.y) * k;
      // we keep "up" fixed on the screen, rotating the world so the rocket's local up is up while following
      const ang = Math.atan2(p.x, p.y) * (1 - zoomRef.current);
      g.save();
      g.translate(W / 2, H / 2); g.rotate(-ang); g.translate(-W / 2, -H / 2);
      // sky
      const sky = g.createLinearGradient(0, 0, 0, H);
      const space = Math.min(alt / Math.max(body.airTop, 1), 1);
      sky.addColorStop(0, '#01030b'); sky.addColorStop(1, body.airTop > 0 ? mix(body.sky, '#02040c', space) : '#02040c');
      g.fillStyle = sky; g.fillRect(-W, -H, W * 3, H * 3);
      stars(g, W, H, ang);
      // planet
      const cx = sx(0), cy = sy(0), pr = R * k;
      if (body.airTop > 0) { const halo = g.createRadialGradient(cx, cy, pr, cx, cy, pr + Math.max(body.airTop * k, 6)); halo.addColorStop(0, body.id === 'earth' ? 'rgba(90,150,255,.65)' : 'rgba(255,170,120,.5)'); halo.addColorStop(1, 'rgba(60,110,255,0)'); g.fillStyle = halo; g.beginPath(); g.arc(cx, cy, pr + Math.max(body.airTop * k, 6), 0, Math.PI * 2); g.fill(); }
      const surf = g.createRadialGradient(cx - pr * 0.3, cy - pr * 0.35, pr * 0.1, cx, cy, pr);
      surf.addColorStop(0, shade(body.color, 1.35)); surf.addColorStop(1, shade(body.color, 0.55));
      g.fillStyle = surf; g.beginPath(); g.arc(cx, cy, pr, 0, Math.PI * 2); g.fill();
      // height rules: faint rings every so often, so you can see how fast it climbs
      if (zoomRef.current < 0.6) {
        const steps = [100, 200, 500, 1e3, 2e3, 5e3, 1e4, 2e4, 5e4, 1e5, 2e5, 5e5, 1e6];
        const step = steps.find((v) => v * k >= 80) ?? 1e6;
        const ux = p0.x / (rr || 1), uy = p0.y / (rr || 1);
        const [rux, ruy] = tr(ux, uy, time);
        g.save(); g.strokeStyle = 'rgba(255,255,255,.16)'; g.fillStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1; g.font = '11px ui-monospace, Menlo, monospace';
        for (let n = 1; n < 80; n++) {
          const h = n * step, screenDy = (h - alt) * k;
          if (screenDy > H) break;
          if (screenDy < -H) continue;
          g.beginPath(); g.arc(cx, cy, (R + h) * k, 0, Math.PI * 2); g.stroke();
          g.fillText(h >= 1000 ? `${h / 1000} km` : `${h} m`, sx(rux * (R + h)) + 54, sy(ruy * (R + h)) - 4);
        }
        g.restore();
      }
      // orbit (once we have pulled back)
      if (zoomRef.current > 0.05 && r.orbit && r.success && isFinite(r.orbit.ra)) orbitDraw(g, r, body.mu, sx, sy, time, zoomRef.current);
      // trail
      g.lineWidth = Math.max(1.5, Math.min(3, W / 400)); g.lineJoin = 'round';
      g.beginPath();
      for (let i = 0; i <= p.i && i < r.path.length; i++) { const q = r.path[i]!; const [qx, qy] = tr(q[0], q[1], r.pathT[i] ?? 0); if (i === 0) g.moveTo(sx(qx), sy(qy)); else g.lineTo(sx(qx), sy(qy)); }
      g.lineTo(sx(p.x), sy(p.y));
      const q0 = tr(r.path[0]![0], r.path[0]![1], 0);
      const tg = g.createLinearGradient(sx(q0[0]), sy(q0[1]), sx(p.x), sy(p.y)); tg.addColorStop(0, 'rgba(255,255,255,.1)'); tg.addColorStop(1, 'rgba(255,210,140,.95)');
      g.strokeStyle = tg; g.stroke();
      // events on the path
      for (const e of evs) { if (e.t > time || e.kind === 'info') continue; const q = at(e.t); const [ex, ey] = tr(q.x, q.y, e.t); g.fillStyle = e.kind === 'warn' ? '#ff6a4f' : e.kind === 'goal' ? '#35d489' : '#8fb4ff'; g.beginPath(); g.arc(sx(ex), sy(ey), 3.2, 0, Math.PI * 2); g.fill(); }
      // launch pad
      if (follow < 12_000) { g.fillStyle = '#d9d9d9'; g.fillRect(sx(0) - 7, sy(R) - 3, 14, 3); }
      // rocket
      // the nose points along the motion in the view we are drawing
      const j1 = Math.min(p.i + 1, r.path.length - 1);
      const [ax, ay] = tr(r.path[p.i]![0], r.path[p.i]![1], r.pathT[p.i] ?? 0), [bx, by] = tr(r.path[j1]![0], r.path[j1]![1], r.pathT[j1] ?? 0);
      const hd = Math.hypot(bx - ax, by - ay) > 1e-6 ? Math.atan2(bx - ax, by - ay) : 0;
      const sIdx = Math.min(Math.floor(time), (r.thrust.length || 1) - 1);
      const burning = (r.thrust[sIdx] ?? 0) > 0 && time < end;
      g.save(); g.translate(sx(p.x), sy(p.y)); g.rotate(hd);
      const s = Math.max(8, Math.min(22, W / 40));
      if (burning) { const fl = g.createLinearGradient(0, 0, 0, s * 3.2); fl.addColorStop(0, '#fff6c8'); fl.addColorStop(0.4, '#ffb02e'); fl.addColorStop(1, 'rgba(252,61,33,0)'); g.fillStyle = fl; g.beginPath(); g.moveTo(-s * 0.35, 0); g.lineTo(0, s * (2.4 + Math.random() * 1.2)); g.lineTo(s * 0.35, 0); g.fill(); }
      g.fillStyle = '#f4f7ff'; g.strokeStyle = '#7e8db5'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, -s * 1.5); g.lineTo(s * 0.42, -s * 0.5); g.lineTo(s * 0.42, s * 0.8); g.lineTo(-s * 0.42, s * 0.8); g.lineTo(-s * 0.42, -s * 0.5); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#fc3d21'; g.beginPath(); g.moveTo(-s * 0.42, s * 0.5); g.lineTo(-s * 0.8, s * 1.05); g.lineTo(-s * 0.42, s * 0.8); g.fill(); g.beginPath(); g.moveTo(s * 0.42, s * 0.5); g.lineTo(s * 0.8, s * 1.05); g.lineTo(s * 0.42, s * 0.8); g.fill();
      g.restore();
      g.restore();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [r, playing, speed, count, end, at, body, evs]);

  const finished = !!r && end > 0 && t >= end - 0.01;
  useEffect(() => {
    if (!finished) return;
    const id = setTimeout(() => document.querySelector('.msn-debrief')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 1400);
    return () => clearTimeout(id);
  }, [finished, flight?.at]);

  const recorded = useRef(0);
  useEffect(() => {
    if (flight && r && t >= end - 0.01 && end > 0 && recorded.current !== flight.at) { recorded.current = flight.at; st.record(m.id, flight.grade.stars, flight.grade.score); }
  }, [t, end, flight, r, m.id, st]);

  if (!flight || !r) {
    return <div className="msn-card" style={{ maxWidth: 640, margin: '40px auto' }}><h3>No flight yet</h3><p>Build a rocket, then press Launch. The flight is simulated for real: gravity, air, thrust and the planet’s spin.</p><button className="msn-btn primary" onClick={() => st.setTab(m.payload.kind === 'cubesat' ? 'satellite' : 'rocket')}>Go to the workshop →</button></div>;
  }

  const fin = t >= end - 0.01;
  const idx = Math.min(Math.max(r.t.findIndex((x) => x >= t), 0), r.t.length - 1);
  const recent = [...evs].reverse().find((e) => e.t <= t && t - e.t < 5);
  const gr = flight.grade;
  const spec = st.rockets[m.id] ?? starterRocket(m, (id) => isEngineOpen(id, st.done, st.sandbox));
  const prep = prepare(m, spec, m.payload.kind === 'cubesat' ? (st.sats[m.id] ?? emptySat()) : null);
  const stageNow = (r.stage[idx] ?? 0) + 1;

  return (
    <div className="msn-launch">
      <div>
        <div className="msn-canvas-wrap" ref={wrap}>
          <canvas ref={canvas} aria-label="Animation of the flight" />
          <div className="msn-hud" aria-live="off">
            <div><div className="k">T+</div><div className="v">{fmtT(t)}</div></div>
            <div><div className="k">Altitude</div><div className="v">{km(r.alt[idx] ?? 0)}</div></div>
            <div><div className="k">Speed</div><div className="v">{fmt(r.speed[idx] ?? 0)} m/s</div></div>
            <div><div className="k">Acceleration</div><div className="v">{(r.g[idx] ?? 0).toFixed(1)} g</div></div>
            <div><div className="k">Air pressure</div><div className="v">{fmt((r.q[idx] ?? 0) / 1000, 1)} kPa</div></div>
            <div><div className="k">Stage</div><div className="v">{stageNow}</div></div>
          </div>
          {count !== null && <div className="msn-count" aria-live="assertive">{count > 0 ? count : 'LIFTOFF'}</div>}
          {count === null && recent && <div key={recent.label} className={`msn-callout ${recent.kind}`}>{recent.label}</div>}
        </div>
        <div className="msn-ctl">
          <button className="msn-btn sm" onClick={() => { if (fin) { tRef.current = 0; setT(0); zoomRef.current = 0; setPlaying(true); } else setPlaying((p) => !p); }}>{fin ? '↻ Watch again' : playing ? '❚❚ Pause' : '▶ Play'}</button>
          {[1, 4, 10, 30].map((s) => <button key={s} className="msn-btn sm" style={speed === s ? { background: '#2250c8' } : undefined} onClick={() => setSpeed(s)}>{s}×</button>)}
          <input type="range" min={0} max={Math.max(end, 1)} step={0.5} value={t} onChange={(e) => { tRef.current = Number(e.target.value); setT(tRef.current); setCount(null); }} aria-label="Flight time" />
          <button className="msn-btn sm" onClick={() => { tRef.current = end; setT(end); setCount(null); }}>Skip to the end</button>
        </div>
      </div>

      <aside className="msn-col">
        <div className="msn-card">
          <h3>Flight log</h3>
          <div className="msn-log">{evs.filter((e) => e.t <= t + 0.01).map((e, i) => <div key={i} className={e.kind === 'stage' ? 'stg' : e.kind}><b>T+{fmtT(e.t)}</b><span>{e.label}</span></div>)}</div>
        </div>
        <div className="msn-card">
          <h3>Mission {m.id}</h3>
          <div style={{ fontWeight: 700 }}>{m.title}</div>
          <div className="small mute" style={{ marginTop: 4 }}>{m.inspired}</div>
          <div className="msn-kv" style={{ marginTop: 8 }}><span>Launched from</span><b>{getSite(st.sites[m.id] ?? m.sites[0]!).name.split(' / ')[0]}</b></div>
          <div className="msn-kv"><span>Spin boost</span><b>{fmt(spinBoost(body, getSite(st.sites[m.id] ?? m.sites[0]!).lat, st.azimuths[m.id] ?? defaultAz(m, m.sites[0]!)))} m/s</b></div>
        </div>
      </aside>

      {fin && <Debrief gr={gr} r={r} planDv={prep.plan.dvTotal} m={m} />}
    </div>
  );
}

function Debrief({ gr, r, planDv, m }: { gr: Grade; r: FlightResult; planDv: number; m: ReturnType<typeof getMission> }) {
  const st = useMC();
  const ok = gr.success;
  const next = MISSIONS.find((x) => x.id === m.id + 1);
  const spin = Math.abs(spinBoost(BODIES[m.body], getSite(st.sites[m.id] ?? m.sites[0]!).lat, st.azimuths[m.id] ?? 90));
  const gained = Math.max(r.finalSpeed - spin, 0);
  const rest = Math.max(planDv - gained - r.lossGravity - r.lossDrag - r.leftoverDv, 0);
  const bars: Array<[string, number, string]> = [['Speed you gained', gained, ''], ['Fighting gravity', r.lossGravity, 'warn'], ['Fighting air drag', r.lossDrag, 'warn'], ['Engines less efficient in air', rest, 'warn'], ['Still in the tank', r.leftoverDv, 'ok']];

  return (
    <div className="msn-debrief" style={{ gridColumn: '1 / -1' }}>
      <div className={`msn-result ${ok ? 'ok' : 'bad'}`}>
        <Stars n={gr.stars} big />
        <div>
          <h2 style={{ fontSize: 24 }}>{ok ? 'Mission accomplished' : 'Mission failed'}</h2>
          <div style={{ color: 'var(--ink2)', marginTop: 4 }}>{r.reason}</div>
          {!ok && <div className="msn-note bad">{FIXES[r.outcome] ?? ''}</div>}
          {ok && gr.stars < 3 && <div className="msn-note">Next star: {m.stars[gr.stars as 0 | 1 | 2]}.</div>}
        </div>
        <div className="msn-score"><div className="n">{gr.score}</div><div className="r">{gr.rank}</div><div className="small mute">of 1000 · spent {money(gr.spend)}</div></div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
        <div className="msn-card">
          <h3>Requirements</h3>
          <div className="msn-checks">{gr.checks.map((c) => <div key={c.id} className={`msn-check ${c.pass === true ? 'ok' : c.pass === false ? 'bad' : ''}`}><span className="ic">{c.pass === true ? '✓' : c.pass === false ? '✕' : '•'}</span><span><b>{c.label}</b><div className="small mute">needs {c.need}</div></span><span className="mono small">{c.have}</span></div>)}</div>
        </div>
        <div className="msn-card">
          <h3>Where the speed went</h3>
          <div className="msn-ledger-bars">{bars.map(([l, v, tone]) => <div className="r" key={l}><span>{l}</span><div className={`msn-bar ${tone}`}><i style={{ width: `${Math.min(v / Math.max(planDv, 1), 1) * 100}%` }} /></div><b>{fmt(v)}</b></div>)}</div>
          <div className="small mute" style={{ marginTop: 8 }}>Your rocket had {fmt(planDv)} m/s in a vacuum. Real rockets lose 1.3 to 1.8 km/s to gravity and air on the way to Earth orbit. Peak air pressure {fmt(r.maxQ.q / 1000, 0)} kPa, peak {r.maxG.toFixed(1)} g.</div>
        </div>
        <div className="msn-card">
          <h3>Score</h3>
          <div className="msn-kv"><span>Reaching the target</span><b>{gr.parts.orbit}</b></div>
          <div className="msn-kv"><span>Inside the budget</span><b>{gr.parts.budget}</b></div>
          <div className="msn-kv"><span>Money saved</span><b>{gr.parts.saving}</b></div>
          <div className="msn-kv"><span>{m.payload.kind === 'cubesat' ? 'Science returned' : 'Spare speed'}</span><b>{gr.parts.performance}</b></div>
          <div className="msn-kv"><span>Stretch goal</span><b>{gr.parts.stretch}</b></div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button className="msn-btn" onClick={() => st.setTab('rocket')}>← Improve the design</button>
            {ok && next && <button className="msn-btn primary" onClick={() => { st.selectMission(next.id); st.setTab('campaign'); }}>Next mission →</button>}
            {ok && !next && <button className="msn-btn primary" onClick={() => st.setTab('campaign')}>All missions complete. Back to the map</button>}
            <button className="msn-btn" onClick={() => st.setTab('campaign')}>Mission map</button>
          </div>
        </div>
      </div>
    </div>
  );
}

const fmtT = (s: number) => { const m = Math.floor(s / 60), x = Math.floor(s % 60); return `${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`; };
function shade(hex: string, f: number) { const n = parseInt(hex.slice(1), 16); const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f))); return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`; }
function mix(a: string, b: string, f: number) { const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16); const ch = (s: number) => Math.round(lerp((pa >> s) & 255, (pb >> s) & 255, f)); return `rgb(${ch(16)},${ch(8)},${ch(0)})`; }
let starCache: Array<[number, number, number]> | null = null;
function stars(g: CanvasRenderingContext2D, W: number, H: number, ang: number) {
  if (!starCache) { starCache = []; let s = 11; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; for (let i = 0; i < 160; i++) starCache.push([rnd(), rnd(), 0.4 + rnd() * 1.1]); }
  g.fillStyle = 'rgba(255,255,255,.75)';
  for (const [x, y, r] of starCache) { g.beginPath(); g.arc(-W * 0.5 + x * W * 2 + Math.sin(ang) * 0, -H * 0.5 + y * H * 2, r, 0, Math.PI * 2); g.fill(); }
}

/** The ellipse of the final orbit, with a dot going round it. */
function orbitDraw(g: CanvasRenderingContext2D, r: FlightResult, mu: number, sx: (x: number) => number, sy: (y: number) => number, time: number, alpha: number) {
  const { x, y, vx, vy } = r.final;
  const rr = Math.hypot(x, y), v2 = vx * vx + vy * vy, rv = x * vx + y * vy;
  const ex = ((v2 - mu / rr) * x - rv * vx) / mu, ey = ((v2 - mu / rr) * y - rv * vy) / mu;
  const e = Math.hypot(ex, ey);
  const energy = v2 / 2 - mu / rr;
  if (energy >= 0 || e >= 1) return;
  const a = -mu / (2 * energy);
  const w = Math.atan2(ey, ex);
  const b = a * Math.sqrt(1 - e * e);
  g.save(); g.globalAlpha = alpha; g.strokeStyle = '#8fb4ff'; g.lineWidth = 1.6; g.setLineDash([6, 4]);
  g.beginPath();
  for (let i = 0; i <= 120; i++) {
    const E = (i / 120) * Math.PI * 2;
    const px = a * (Math.cos(E) - e), py = b * Math.sin(E);
    const X = px * Math.cos(w) - py * Math.sin(w), Y = px * Math.sin(w) + py * Math.cos(w);
    if (i === 0) g.moveTo(sx(X), sy(Y)); else g.lineTo(sx(X), sy(Y));
  }
  g.stroke(); g.setLineDash([]);
  // satellite going round
  const n = Math.sqrt(mu / (a * a * a));
  const M = n * (time % (Math.PI * 2 / n)) + Math.atan2(y * Math.cos(w) - x * Math.sin(w), x * Math.cos(w) + y * Math.sin(w));
  let E = M; for (let i = 0; i < 8; i++) E = M + e * Math.sin(E);
  const px = a * (Math.cos(E) - e), py = b * Math.sin(E);
  const X = px * Math.cos(w) - py * Math.sin(w), Y = px * Math.sin(w) + py * Math.cos(w);
  g.fillStyle = '#35d489'; g.beginPath(); g.arc(sx(X), sy(Y), 5, 0, Math.PI * 2); g.fill();
  g.restore();
}
