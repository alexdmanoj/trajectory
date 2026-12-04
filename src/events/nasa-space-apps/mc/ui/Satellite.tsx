import { useMemo, useState } from 'react';
import { getMission, type McMission } from '../data/missions';
import { MODULES, SIZES, type Kind } from '../data/modules';
import { evaluateSat, emptySat, type SatEval, type SatDesign } from '../sim/satellite';
import { isModuleOpen, useMC } from '../state';
import { Meter, fmt, money } from './common';

const KINDS: Array<[Kind | 'all', string]> = [['all', 'All'], ['brain', 'Brain & power board'], ['power', 'Solar'], ['battery', 'Batteries'], ['radio', 'Radios'], ['pointing', 'Pointing'], ['payload', 'Instruments'], ['propulsion', 'Drag & thrust'], ['extra', 'Other']];
const MAXN: Record<string, number> = { obc: 1, eps: 1, 'solar-body': 3, 'batt-20': 4, 'batt-40': 3, 'batt-80': 2 };

/** A picture of the satellite as built: the box, its panels, antennas and lenses. */
export function SatSvg({ design, ev }: { design: SatDesign; ev: SatEval }) {
  const size = SIZES.find((s) => s.id === design.size) ?? SIZES[2]!;
  const has = (id: string) => (design.parts[id] ?? 0) > 0;
  const [a, b, c] = size.shape;
  const u = 44;
  const dx = a * u, dz = b * u * 0.55, hh = c * u * 1.15;
  const x0 = 190 - dx / 2, y0 = 70 + (3 - c) * 10;
  const front = `${x0},${y0 + dz} ${x0 + dx},${y0 + dz} ${x0 + dx},${y0 + dz + hh} ${x0},${y0 + dz + hh}`;
  const topF = `${x0},${y0 + dz} ${x0 + dx},${y0 + dz} ${x0 + dx + dz * 0.8},${y0} ${x0 + dz * 0.8},${y0}`;
  const side = `${x0 + dx},${y0 + dz} ${x0 + dx + dz * 0.8},${y0} ${x0 + dx + dz * 0.8},${y0 + hh} ${x0 + dx},${y0 + dz + hh}`;
  const cells = (px: number, py: number, w: number, h: number, nx: number, ny: number, key: string) => {
    const out = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) out.push(<rect key={`${key}${i}-${j}`} x={px + (i * w) / nx + 1} y={py + (j * h) / ny + 1} width={w / nx - 2} height={h / ny - 2} fill="#1d3f8f" stroke="#5b8fe0" strokeWidth=".5" />);
    return out;
  };
  const wings = has('solar-wings') || has('solar-wings-big');
  const big = has('solar-wings-big');
  const wl = big ? 120 : 84;
  return (
    <svg viewBox="0 0 380 280" role="img" aria-label={`A ${size.label} CubeSat with ${Object.keys(design.parts).length} kinds of part`}>
      <defs>
        <linearGradient id="sat-f" x1="0" x2="1"><stop offset="0" stopColor="#c6ccd8" /><stop offset="1" stopColor="#8f98ad" /></linearGradient>
        <linearGradient id="sat-t" x1="0" x2="1"><stop offset="0" stopColor="#e7ebf3" /><stop offset="1" stopColor="#b8c0d2" /></linearGradient>
        <linearGradient id="sat-s" x1="0" x2="1"><stop offset="0" stopColor="#7d86a0" /><stop offset="1" stopColor="#5d6683" /></linearGradient>
      </defs>
      {has('drag-sail') && <polygon points={`${x0 - 40},${y0 + dz + hh + 34} ${x0 + dx + 80},${y0 + dz + hh + 34} ${x0 + dx + 112},${y0 + hh + 70} ${x0 - 10},${y0 + hh + 70}`} fill="#ffb02e" opacity=".22" stroke="#ffb02e" strokeDasharray="4 3" />}
      {wings && <g>
        <polygon points={`${x0 - 6},${y0 + dz + 8} ${x0 - wl},${y0 + dz - 18} ${x0 - wl},${y0 + dz + hh - 10} ${x0 - 6},${y0 + dz + hh - 6}`} fill="#122a62" stroke="#7fa4ff" strokeWidth=".8" />
        <polygon points={`${x0 + dx + dz * 0.8 + 6},${y0 + 8} ${x0 + dx + dz * 0.8 + wl},${y0 - 18} ${x0 + dx + dz * 0.8 + wl},${y0 + hh - 10} ${x0 + dx + dz * 0.8 + 6},${y0 + hh - 6}`} fill="#122a62" stroke="#7fa4ff" strokeWidth=".8" />
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={x0 - 6 - (wl - 6) * f} y1={y0 + dz + 8 - 26 * f} x2={x0 - 6 - (wl - 6) * f} y2={y0 + dz + hh - 6 - 4 * f} stroke="#5b8fe0" strokeWidth=".5" />)}
      </g>}
      <polygon points={side} fill="url(#sat-s)" stroke="#4c5675" />
      <polygon points={topF} fill="url(#sat-t)" stroke="#4c5675" />
      <polygon points={front} fill="url(#sat-f)" stroke="#4c5675" />
      {has('solar-body') && <g>{cells(x0 + 6, y0 + dz + 6, dx - 12, hh - 12, a * 2, c * 3, 'f')}</g>}
      {(has('p-camera') || has('p-polarimeter') || has('p-spectro') || has('p-radiometer')) && <g><circle cx={x0 + dx / 2} cy={y0 + dz + hh - 22} r="13" fill="#0a0f1f" stroke="#8fb4ff" strokeWidth="2" /><circle cx={x0 + dx / 2 - 3} cy={y0 + dz + hh - 25} r="3" fill="#8fb4ff" opacity=".7" /></g>}
      {has('p-optical') && <circle cx={x0 + dx / 2} cy={y0 + dz + 22} r="7" fill="#ff5a3d" stroke="#fff" strokeWidth="1" />}
      {has('deep-radio') && <g><ellipse cx={x0 + dx + dz * 0.8 - 10} cy={y0 - 22} rx="34" ry="9" fill="#d9d3c4" stroke="#8f98ad" transform={`rotate(-14 ${x0 + dx / 2} ${y0 - 22})`} /><line x1={x0 + dx / 2 + 12} y1={y0 + 2} x2={x0 + dx / 2 + 22} y2={y0 - 18} stroke="#8f98ad" strokeWidth="2" /></g>}
      {(has('uhf') || has('sband')) && <line x1={x0 + dx * 0.3} y1={y0 + 4} x2={x0 + dx * 0.1} y2={y0 - 34} stroke="#cfd6e8" strokeWidth="1.6" />}
      {has('p-magnetometer') && <g><line x1={x0 + dx} y1={y0 + dz + hh * 0.5} x2={x0 + dx + 80} y2={y0 + dz + hh * 0.5 + 14} stroke="#cfd6e8" strokeWidth="2" /><rect x={x0 + dx + 76} y={y0 + dz + hh * 0.5 + 8} width="10" height="12" fill="#8fb4ff" /></g>}
      {has('p-xray') && <rect x={x0 + dx * 0.55} y={y0 + dz + 8} width="20" height="12" rx="2" fill="#ffb02e" />}
      <text x="190" y="268" textAnchor="middle" fill="#7184ad" fontSize="11" letterSpacing="1.5">{`${size.label}  ·  ${ev.mass.sat.toFixed(2)} kg  ·  ${ev.vol.used.toFixed(1)} / ${ev.vol.cap} U`}</text>
    </svg>
  );
}

function Gauge({ label, value, max, tone, text, mark }: { label: string; value: number; max: number; tone?: 'ok' | 'bad' | 'warn'; text: string; mark?: number }) {
  return <div style={{ display: 'grid', gap: 3, margin: '6px 0' }}><div className="msn-kv" style={{ padding: 0 }}><span>{label}</span><b>{text}</b></div><Meter value={value} max={max} tone={tone} mark={mark} /></div>;
}

/** The CubeSat workshop: pick a size, add parts, and see at once whether it fits, makes enough power, can talk, and answers the mission's science questions. */
export function Satellite() {
  const st = useMC();
  const id = st.missionId;
  const m: McMission = getMission(id);
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const pl = m.payload;
  const design: SatDesign = st.sats[id] ?? emptySat(pl.kind === 'cubesat' ? pl.sizes[0] : '3U');
  const ev = useMemo(() => evaluateSat(design, m), [design, m]);
  if (pl.kind !== 'cubesat') {
    return <div className="msn-card" style={{ maxWidth: 640, margin: '40px auto' }}><h3>No satellite this time</h3><p>Mission {id} carries a fixed payload ({pl.label}). Satellites are part of missions 3, 4 and 12.</p><button className="msn-btn primary" onClick={() => st.setTab('rocket')}>Go to the rocket →</button></div>;
  }
  const set = (d: SatDesign) => st.setSat(id, d);
  const setN = (pid: string, n: number) => { const parts = { ...design.parts }; if (n <= 0) delete parts[pid]; else parts[pid] = n; set({ ...design, parts }); };
  const list = MODULES.filter((x) => kind === 'all' || x.kind === kind || (kind === 'brain' && x.kind === 'brain'));
  const totalBudget = m.budget;
  const lifeTxt = ev.lifetimeYears === null ? 'n/a (deep space)' : ev.lifetimeYears < 2 ? `${fmt(ev.lifetimeYears * 12)} months` : `${fmt(ev.lifetimeYears, ev.lifetimeYears < 10 ? 1 : 0)} years`;
  const open = (pid: string) => isModuleOpen(pid, st.done, st.sandbox);

  const verdict = ev.invalid ? { tone: 'bad', title: '✕ It cannot fly yet', text: ev.problems[0] ?? '' } : ev.science <= 0 ? { tone: 'warn', title: 'It would fly, but it answers no science question', text: 'Add an instrument below (the mission list shows which one each question needs).' } : ev.problems.length ? { tone: 'warn', title: `It flies. Science return ${Math.round(ev.science * 100)}%`, text: ev.problems[0] ?? '' } : { tone: 'ok', title: `✓ Ready: science return ${Math.round(ev.science * 100)}%`, text: 'Everything fits and works. Now build a rocket to carry it.' };
  return (
    <div>
    <div className="msn-topbar" role="region" aria-label="Satellite check">
      <div className="who"><div className="k">Mission {id} · step 1 of 2</div><div className="t">Design your CubeSat</div><div className="small mute">Then you build the rocket that carries it</div></div>
      <div className={`verdict ${verdict.tone}`} aria-live="polite"><div className="v">{verdict.title}</div><div className="s">{verdict.text}</div></div>
      <div className="spend"><div className="k">Satellite cost</div><div className="v mono">{money(ev.cost)}</div><div className="small mute">budget {money(totalBudget)} with the rocket</div></div>
      <button className="msn-btn go" onClick={() => st.setTab('rocket')} disabled={ev.invalid} title={ev.invalid ? 'Fix the problem first' : 'Go on to the rocket'}>Next: the rocket ▶</button>
    </div>
    <div className="msn-sat">
      <div>
        <div className="msn-card" style={{ marginBottom: 12 }}>
          <h3>Your CubeSat · mission {id}</h3>
          <p style={{ margin: '0 0 8px', color: 'var(--ink2)' }}>{m.title}. It has to answer these science questions for {pl.months} months{pl.altitude ? ` at ${fmt(pl.altitude / 1000)} km` : ' on its way to Mars'}:</p>
          {ev.objectives.map((o) => (
            <div className="msn-obj" key={o.objective.id}>
              <div className="msn-kv" style={{ padding: 0 }}><span><b style={{ fontFamily: 'inherit' }}>{o.objective.label}</b> <span className="mute small">weight {o.objective.weight}</span></span><b className={o.met ? '' : 'mute'}>{o.met ? `${Math.round(o.fraction * 100)}%` : 'not yet'}</b></div>
              <Meter value={o.fraction} max={1} tone={o.fraction > 0.75 ? 'ok' : o.fraction > 0 ? 'warn' : 'bad'} />
              <div className="small mute">{o.objective.why}{o.blockers.length ? ` ${o.blockers[0]}` : ''}</div>
              {!o.met && (() => { const inst = MODULES.find((x) => x.payload?.measures === o.objective.measures && open(x.id)); return inst ? <button className="msn-btn sm" style={{ marginTop: 4, justifySelf: 'start', width: 'auto' }} onClick={() => setN(inst.id, (design.parts[inst.id] ?? 0) + 1)} disabled={(design.parts[inst.id] ?? 0) >= (MAXN[inst.id] ?? 1)}>+ Add {inst.name}</button> : <span className="small mute">The instrument for this unlocks later.</span>; })()}
            </div>
          ))}
        </div>
        <div className="msn-card" style={{ marginBottom: 12 }}>
          <h3>Parts</h3>
          <div className="msn-seg" role="group" aria-label="Part type" style={{ flexWrap: 'wrap', marginBottom: 10 }}>{KINDS.map(([k, l]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div>
          <div className="msn-parts">
            {list.map((p) => {
              const n = design.parts[p.id] ?? 0, ok = open(p.id), maxN = MAXN[p.id] ?? (p.kind === 'radio' ? 2 : 1);
              return (
                <div className="msn-part" key={p.id} data-on={n > 0} data-lock={!ok}>
                  <div className="nm">{p.name}</div>
                  <div className="ct">{ok ? <span className="msn-stepper"><button onClick={() => setN(p.id, n - 1)} disabled={n <= 0} aria-label={`remove ${p.name}`}>−</button><span>{n}</span><button onClick={() => setN(p.id, n + 1)} disabled={n >= maxN} aria-label={`add ${p.name}`}>+</button></span> : <span className="msn-pill">🔒 after mission {p.unlock}</span>}</div>
                  <div className="ds">{p.blurb}</div>
                  <div className="sp"><span className="msn-pill mono">{p.vol} U</span><span className="msn-pill mono">{p.mass} kg</span>{p.draw > 0 && <span className="msn-pill mono">{p.draw} W</span>}{p.solar && <span className="msn-pill ok mono">+{p.solar.peak} W</span>}{p.wh && <span className="msn-pill ok mono">{p.wh} Wh</span>}{p.radio && <span className="msn-pill mono">{p.radio.bps >= 1e6 ? `${p.radio.bps / 1e6} Mbit/s` : `${p.radio.bps / 1000} kbit/s`}</span>}{p.pointing && <span className="msn-pill mono">±{p.pointing.deg}°</span>}{p.payload && <span className="msn-pill mono">aim ±{p.payload.needDeg}°</span>}<span className="msn-pill mono">${p.cost}k</span></div>
                  {p.flown && <div className="fl">Flown on: {p.flown}</div>}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <aside className="msn-col" style={{ position: 'sticky', top: 100 }}>
        <div className="msn-card">
          <h3>Size
            <span className="msn-seg" role="group" aria-label="CubeSat size">{pl.sizes.map((s) => <button key={s} aria-pressed={design.size === s} onClick={() => set({ ...design, size: s })}>{s}</button>)}</span>
          </h3>
          <div className="msn-rocket-wrap" style={{ minHeight: 250, borderRadius: 12 }}><SatSvg design={design} ev={ev} /></div>
        </div>
        <div className="msn-card">
          <h3>Does it work?</h3>
          <Gauge label="Room (units)" value={ev.vol.used} max={ev.vol.cap} tone={ev.vol.used > ev.vol.cap ? 'bad' : 'ok'} text={`${ev.vol.used.toFixed(2)} / ${ev.vol.cap} U`} />
          <Gauge label="Weight" value={ev.mass.sat} max={ev.mass.max} tone={ev.mass.sat > ev.mass.max ? 'bad' : 'ok'} text={`${ev.mass.sat.toFixed(2)} / ${ev.mass.max} kg`} />
          <Gauge label="Power made vs used" value={ev.power.gen} max={Math.max(ev.power.draw * 1.5, ev.power.gen, 1)} mark={ev.power.draw} tone={ev.power.gen >= ev.power.draw ? 'ok' : 'bad'} text={`${ev.power.gen.toFixed(1)} W / ${ev.power.draw.toFixed(1)} W`} />
          <Gauge label="Battery for the dark" value={ev.power.battWh} max={Math.max(ev.power.battNeedWh * 1.5, ev.power.battWh, 1)} mark={ev.power.battNeedWh} tone={ev.power.battWh >= ev.power.battNeedWh ? 'ok' : 'bad'} text={`${ev.power.battWh} Wh / ${ev.power.battNeedWh.toFixed(1)} Wh`} />
          <Gauge label="Data sent vs made, per day" value={ev.data.capacityMb} max={Math.max(ev.data.producedMb * 1.5, ev.data.capacityMb, 1)} mark={ev.data.producedMb} tone={ev.data.capacityMb >= ev.data.producedMb ? 'ok' : 'bad'} text={`${fmt(ev.data.capacityMb, 1)} / ${fmt(ev.data.producedMb, 1)} MB`} />
          <div className="msn-kv"><span>Pointing</span><b>±{ev.pointing}°</b></div>
          <div className="msn-kv"><span>Stays in orbit</span><b>{lifeTxt}</b></div>
          <div className="msn-kv"><span>Satellite cost</span><b>{money(ev.cost)}</b></div>
          <div className="msn-kv"><span>Mass on the rocket</span><b>{ev.mass.launch.toFixed(1)} kg</b></div>
          {ev.problems.map((p, i) => {
            const solar = p.startsWith('The satellite uses') && open('solar-body') && (design.parts['solar-body'] ?? 0) < (MAXN['solar-body'] ?? 3);
            const radio = p.includes('radio can send') && open('sband') && !design.parts['sband'];
            return (
              <div className={`msn-note ${ev.invalid ? 'bad' : 'warn'}`} key={i}>{p}
                {solar && <div><button className="msn-btn sm" style={{ marginTop: 4 }} onClick={() => setN('solar-body', (design.parts['solar-body'] ?? 0) + 1)}>+ Add a body solar panel</button></div>}
                {radio && <div><button className="msn-btn sm" style={{ marginTop: 4 }} onClick={() => { const parts = { ...design.parts }; delete parts['uhf']; parts['sband'] = 1; set({ ...design, parts }); }}>Swap the UHF radio for S-band</button></div>}
              </div>
            );
          })}
          {!ev.problems.length && <div className="msn-note ok">All good. Science return {Math.round(ev.science * 100)}%.</div>}
          <div className="small mute" style={{ marginTop: 6 }}>Mission budget {money(totalBudget)} for satellite and rocket together.</div>
        </div>
      </aside>
    </div>
    </div>
  );
}
