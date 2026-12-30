import { useEffect, useMemo, useRef, useState } from 'react';
import { bayOf, bayParts, canSteer, STAGE_WORDS } from '../../engine/electronics';
import type { MassObject } from '../../engine/model';
import { lastHeard, sampleBay, sampleTrack } from '../../engine/playback';
import type { SimResult } from '../../engine/sim';
import { useDesign } from '../../store/design';
import { letGo, pilot, pilotKey } from '../../store/pilot';
import { clock, lastSticks, unflown, usePlayer } from '../../store/player';
import { useSettings } from '../../store/settings';
import { InfoTip } from '../fields';
import './transmitter.css';

/** Four bars for the strength of a radio signal, from 0 (lost) to 1. */
function Bars({ level }: { level: number }) {
  const on = level <= 0 ? 0 : Math.min(4, 1 + Math.floor(level * 4));
  return <span className={`bars${on ? '' : ' none'}`} aria-hidden="true">{[1, 2, 3, 4].map((i) => <i key={i} className={i <= on ? 'on' : ''} />)}</span>;
}
const strength = (level: number) => (level <= 0 ? 'Lost' : level > 0.6 ? 'Strong' : level > 0.25 ? 'Fair' : 'Weak');

/** What the electronics bay is doing at this moment of the flight, as the ground station and a look through the clear tube would show it. */
export function BayStatus({ result, bay }: { result: SimResult; bay: MassObject }) {
  const [more, setMore] = useState(() => { try { return !window.matchMedia('(max-width: 560px)').matches; } catch { return true; } });
  const t = usePlayer((s) => s.hudT), units = useSettings((s) => s.units);
  const tr = result.track!, now = sampleBay(tr, t), p = bayParts(bay);
  if (!now) return null;
  const s = sampleTrack(tr, t), far = (m: number) => (units === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`);
  const flat = now.charge <= 0, off = now.stage === 0, heard = p.radio && now.tele <= 0 ? lastHeard(tr, t) : null;
  const rows: Array<[string, React.ReactNode, string?]> = [
    ['Battery', flat ? 'Flat' : `${Math.round(now.charge * 100)}%`, 'Charge left, worked out from the size of the battery, what is switched on and how long it waited on the pad.'],
    ['Armed', off ? (flat ? 'No power' : 'No, switched off') : p.armSwitch ? 'Yes' : 'Always on'],
    ...(p.receiver ? [['Radio control', off ? 'Off' : <><Bars level={now.rc} />{now.rc > 0 ? strength(now.rc) : 'Lost, tabs centre'}</>, 'The signal from the transmitter to the rocket. When it is lost, the tabs go back to the middle after half a second.'] as [string, React.ReactNode, string]] : []),
    ...(p.radio ? [
      ['Telemetry', off ? 'Off' : <><Bars level={now.tele} />{strength(now.tele)}</>, 'The signal from the rocket to the ground.'] as [string, React.ReactNode, string],
      ['GPS distance', now.tele > 0 ? far(Math.hypot(s.x, s.y)) : heard ? `${far(heard.away)}, ${(t - heard.t).toFixed(0)} s ago` : off ? 'Off' : 'Never heard', 'How far along the ground the rocket is from the pad. When the signal is lost this is the last place that was heard.'] as [string, React.ReactNode, string],
    ] : []),
  ];
  return (
    <section className="bay-status" aria-label="Electronics bay">
      <div className="bay-state"><span><i className={`stage-${now.stage}`} />{off ? (flat ? 'Battery flat' : 'Electronics off') : STAGE_WORDS[now.stage]}</span><button className="hud-more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Less' : 'More'}</button></div>
      <dl>{(more ? rows : rows.filter(([k]) => k === 'Battery' || k === 'Radio control' || (!p.receiver && k === 'Telemetry'))).map(([k, v, tip]) => <div key={k}><dt>{k}{tip && more ? <InfoTip>{tip}</InfoTip> : null}</dt><dd>{v}</dd></div>)}</dl>
    </section>
  );
}

/** The transmitter on the screen: a stick that springs back to the middle and a switch for the parachute. When the flight is watched again it shows what the hands did. */
export function Transmitter({ result, bay }: { result: SimResult; bay: MassObject }) {
  const live = usePlayer((s) => s.live), again = usePlayer((s) => s.again), free = usePlayer(unflown), hudT = usePlayer((s) => s.hudT), refly = usePlayer((s) => s.refly);
  const hasChute = useDesign((s) => s.rocket.stages.some((st) => st.components.some((c) => c.children.some((k) => k.type === 'parachute'))));
  const base = useRef<HTMLDivElement>(null), knob = useRef<HTMLDivElement>(null);
  const [sent, setSent] = useState(false), [pad, setPad] = useState(false);
  const steer = canSteer(bay), touch = useMemo(() => { try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; } }, []);
  const s = sampleTrack(result.track!, hudT), now = sampleBay(result.track!, hudT), burning = s.thrust > 0.5, out = s.chute > 0;

  // keys: only while there is something to fly, so that afterwards the arrows step through the flight again
  useEffect(() => {
    if (!free) return;
    const typing = (e: KeyboardEvent) => { const el = e.target as HTMLElement; return el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && (e.key.startsWith('Arrow') ? el.type !== 'checkbox' : ['number', 'search', 'text'].includes(el.type))); };
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      if (pilotKey(e.code, true)) { if (e.key.startsWith('Arrow')) e.preventDefault(); }
      else if (e.code === 'KeyP' && !e.repeat) open();
    };
    const up = (e: KeyboardEvent) => { pilotKey(e.code, false); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', letGo);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', letGo); letGo(); };
  }, [free]);
  // the knob moves with every picture, without drawing the page again
  useEffect(() => {
    let id = 0;
    const draw = () => {
      id = requestAnimationFrame(draw);
      if (pilot.chute !== wasSent.current) { wasSent.current = pilot.chute; setSent(pilot.chute); }
      if (pilot.pad && !wasPad.current) { wasPad.current = true; setPad(true); }
      const st = usePlayer.getState(), el = knob.current;
      if (!el) return;
      let x = pilot.x, y = pilot.y;
      if (!unflown(st)) { x = y = 0; for (const q of lastSticks.seen) { if (q[0] > clock.t) break; x = q[1]; y = q[2]; } }
      el.style.transform = `translate(${(x * 100).toFixed(1)}%, ${(-y * 100).toFixed(1)}%)`;
    };
    draw();
    return () => cancelAnimationFrame(id);
  }, []);
  const wasSent = useRef(false), wasPad = useRef(false);

  const move = (e: React.PointerEvent) => {
    const b = base.current!.getBoundingClientRect(), reach = b.width * 0.31; // how far the knob can go from the middle
    let x = (e.clientX - b.left - b.width / 2) / reach, y = -(e.clientY - b.top - b.height / 2) / reach;
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    pilot.hand = [x, y];
  };
  const grab = (e: React.PointerEvent) => { if (!free || !steer) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); move(e); };
  const drop = () => { pilot.hand = null; };

  const lost = !!now && now.stage > 0 && now.rc <= 0, dead = !!now && now.stage === 0;
  // with the parachute out there is nothing left to do, so a moment later it makes room for the view
  const outT = useMemo(() => { if (free) return Infinity; const tr = result.track!, i = tr.chute.findIndex((c) => c > 0); return i < 0 ? tr.t[tr.t.length - 1]! - 1.7 : tr.t[i]!; }, [result, free]);
  if (hudT > outT + 2.5) return null;
  const note = again ? 'What your hands did, in time with the flight.' : out ? 'The parachute is out. There is nothing left to steer.'
    : live && dead ? 'Nothing in the rocket answers: it has no power.'
      : live && lost && !out ? 'The signal is lost. The tabs go back to the middle.'
        : !steer ? 'No servos in the bay, so the stick does nothing. The switch opens the parachute.'
          : live && s.vz < -1 && !out && !burning && hasChute ? 'Past the top and coming down. Open the parachute.'
            : pad ? 'Controller found. Move a stick to tip the nose; the first button opens the parachute.'
              : touch ? 'Push the stick the way you want the nose to tip.' : 'Drag the stick, or hold W A S D or the arrow keys, to tip the nose.';
  return (
    <section className={`transmitter${again ? ' replay' : ''}`} aria-label="Transmitter">
      <div ref={base} className={`gimbal${steer && free ? '' : ' still'}`} role="group" aria-label="Stick" onPointerDown={grab} onPointerMove={(e) => { if (pilot.hand) move(e); }} onPointerUp={drop} onPointerCancel={drop} onLostPointerCapture={drop}>
        <div ref={knob} className="knob" />
      </div>
      <div className="tx-side">
        <div className="tx-title">{again ? 'Replay' : 'Transmitter'}<InfoTip>Up on the stick tips the nose away from you, right tips it to the right, from whichever camera you look. Small tabs on the fins do the turning, so they need speed: just after launch and near the top they do little. This is a simulation, not checked against real flights. It does not fly by itself and is no plan for a real steered rocket.</InfoTip></div>
        <p>{note}</p>
        {!again && hasChute && <button className={`btn chute-btn${sent ? ' on' : ''}`} aria-pressed={sent} disabled={!live || burning || out} onClick={open} title="Open the parachute by radio (P)">{out ? 'Parachute is out' : sent ? 'Switch is on' : burning ? 'Wait for the motor to stop' : touch ? 'Open parachute' : 'Open parachute (P)'}</button>}
        {again && <button className="btn chute-btn" onClick={() => void refly()}>Fly it again</button>}
      </div>
    </section>
  );
}

/** The parachute switch. It does nothing while the motor pushes, as a parachute opened then would be torn off. */
function open(): void {
  const st = usePlayer.getState();
  if (!st.live || !st.result?.track || sampleTrack(st.result.track, clock.t).thrust > 0.5) return;
  pilot.chute = true;
}

/** Everything the flight screen shows for a rocket with an electronics bay. */
export function BayPanels({ result, over }: { result: SimResult; /** the flight has ended and its summary is on the screen */ over: boolean }) {
  const rocket = useDesign((s) => s.rocket), bay = useMemo(() => bayOf(rocket)?.bay ?? null, [rocket]);
  const watching = usePlayer((s) => s.camera === 'can' || (s.camera === 'drop' && !s.live));
  if (!bay) return null;
  return <>{!watching && !over && <BayStatus result={result} bay={bay} />}{bayParts(bay).receiver && !over && <Transmitter result={result} bay={bay} />}</>;
}
