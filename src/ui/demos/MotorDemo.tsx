import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_FLIGHT, simulateAscent } from '../../engine/flight';
import { applyMotor, findMotor, type Motor } from '../../engine/motors';
import { motorMounts } from '../../engine/model';
import { classic, useFormat, useLive, useTick } from './live';

const GROUPS: Array<{ name: string; motors: Array<[string, string]> }> = [
  { name: 'All makers', motors: [['Estes', 'A8'], ['Estes', 'B6'], ['Quest', 'B6'], ['Estes', 'C6'], ['AeroTech', 'D13'], ['AeroTech', 'D21']] },
  { name: 'Estes', motors: [['Estes', '1/2A6'], ['Estes', 'A8'], ['Estes', 'B4'], ['Estes', 'B6'], ['Estes', 'C5'], ['Estes', 'C6']] },
  { name: 'AeroTech', motors: [['AeroTech', 'C3'], ['AeroTech', 'D2'], ['AeroTech', 'D10'], ['AeroTech', 'D13'], ['AeroTech', 'D21'], ['AeroTech', 'D24']] },
];
const DWELL = 2.1; // seconds on each motor
const W = 200, H = 96;

const reach = new Map<string, number | null>();
/** How high the Classic would go on this motor, flown once and remembered. */
function heightWith(m: Motor): number | null {
  if (!reach.has(m.id)) {
    const r = structuredClone(classic());
    applyMotor(motorMounts(r)[0]!.mount, m);
    const sim = simulateAscent(r, { ...DEFAULT_FLIGHT, apogeeOnly: true });
    reach.set(m.id, sim.ok ? sim.apogee : null);
  }
  return reach.get(m.id)!;
}

export function MotorDemo() {
  const box = useRef<HTMLDivElement>(null);
  const live = useLive(box);
  const fmt = useFormat();
  const [group, setGroup] = useState(0);
  const [index, setIndex] = useState(3); // starts on the C6 the rocket flies with
  const [ready, setReady] = useState(false);
  const wait = useRef(0);

  const groups = useMemo(() => GROUPS.map((g) => ({ name: g.name, motors: g.motors.map(([maker, name]) => findMotor(maker, name)).filter((m): m is Motor => !!m) })), []);
  const motors = groups[group]!.motors;
  const motor = motors[Math.min(index, motors.length - 1)]!;
  // heights are flown only once the demo has been seen, so the page itself stays quick to appear
  useEffect(() => { if (live.seen) setReady(true); }, [live.seen]);

  useTick(live.playing, (dt) => {
    wait.current += dt;
    if (wait.current < DWELL) return;
    wait.current = 0;
    if (index + 1 < motors.length) setIndex(index + 1);
    else { setGroup((group + 1) % groups.length); setIndex(0); }
  });

  const curve = useMemo(() => {
    const end = motor.curve[motor.curve.length - 1]![0] || 1;
    const peak = Math.max(...motor.curve.map((p) => p[1])) || 1;
    const pts = [[0, 0] as [number, number], ...motor.curve].map(([t, f]) => `${((t / end) * W).toFixed(1)},${(H - (f / peak) * (H - 6)).toFixed(1)}`);
    return { line: `M${pts.join('L')}`, end, peak };
  }, [motor]);
  const apogee = ready ? heightWith(motor) : null;
  const choose = (i: number) => { live.use(); wait.current = 0; setIndex(i); };

  return (
    <div className="demo demo-motors" ref={box} data-playing={live.playing}>
      <div className="demo-pick">
        <div className="demo-chips" role="group" aria-label="Maker">
          {groups.map((g, i) => <button key={g.name} type="button" className="demo-chip" aria-pressed={group === i} onClick={() => { live.use(); wait.current = 0; setGroup(i); setIndex(0); }}>{g.name}</button>)}
        </div>
        <p className="demo-note">Fits your 18 mm mount</p>
        <ul>
          {motors.map((m, i) => (
            <li key={m.id}>
              <button type="button" className="demo-row" aria-pressed={m.id === motor.id} onClick={() => choose(i)}>
                <strong>{m.name}</strong><span>{m.maker}</span><em>{ready ? (heightWith(m) === null ? '—' : fmt.height(heightWith(m)!)) : ''}</em>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="demo-detail">
        <h4>{motor.maker} {motor.name}</h4>
        <svg className="demo-curve" viewBox={`0 0 ${W} ${H + 4}`} preserveAspectRatio="none" role="img" aria-label={`Thrust curve of the ${motor.maker} ${motor.name}`}>
          <line x1="0" y1={H} x2={W} y2={H} />
          <path key={`f${motor.id}`} className="fill" d={`${curve.line}L${W},${H}L0,${H}Z`} />
          <path key={motor.id} className="line" d={curve.line} pathLength="1" />
        </svg>
        <p className="demo-axis-note"><span>{Math.round(curve.peak)} N peak</span><span>{curve.end.toFixed(1)} s</span></p>
        <dl>
          <div><dt>Total impulse</dt><dd>{motor.impNs.toFixed(1)} N·s</dd></div>
          <div><dt>Average thrust</dt><dd>{motor.avgN.toFixed(1)} N</dd></div>
          <div><dt>Would reach</dt><dd className="big">{apogee === null ? '—' : fmt.height(apogee)}</dd></div>
        </dl>
      </div>
      {!live.allowed && <button type="button" className="demo-play" onClick={live.play}>▶ Play</button>}
    </div>
  );
}
