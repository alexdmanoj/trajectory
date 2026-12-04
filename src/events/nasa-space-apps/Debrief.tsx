import { useEffect, useState } from 'react';
import type { SimResult } from '../../engine/sim';
import { usePlayer } from '../../store/player';
import { useExplore } from '../../store/explore';
import { useMissionStatus } from './hooks';
import { MISSIONS, PLANETS } from './missions';
import { SCORE_MAX } from './scoring';
import { activePlanet, useNasa } from './store';

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');

/** The report after a flight in NASA Mission Mode: each requirement, the telemetry highlights, a score out of 1000 and a rank. */
export function Debrief() {
  const s = useNasa();
  const p = usePlayer();
  const res: SimResult | null = p.result;
  const end = res?.track ? res.track.t[res.track.t.length - 1]! : 0;
  const finished = s.mode === 'mission' && p.open && !p.loading && !!res?.track && p.countdown === null && !p.playing && p.hudT >= end - 0.05;
  const [seen, setSeen] = useState<SimResult | null>(null);
  const { mission, ev } = useMissionStatus(res);

  useEffect(() => { if (!finished && seen) setSeen(null); }, [finished, seen]); // watching again re-opens the report at the end
  const show = finished && seen !== res;
  useEffect(() => { if (show && ev.known) s.recordScore(mission.id, ev.score); }, [show, ev.known, ev.score, mission.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!show || !res) return null;

  const planet = activePlanet(s);
  const next = MISSIONS.find((m) => m.id === mission.id + 1);
  const close = () => setSeen(res);
  const best = s.best[mission.id];
  const maxScore = 1000;
  return (
    <div className="nasa-debrief-back" role="presentation">
      <div className="nasa-debrief" role="dialog" aria-modal="true" aria-label="NASA Mission Debrief">
        <header>
          <div>
            <div className="nasa-kicker">NASA Mission Debrief · {planet.name}</div>
            <h2>Mission {mission.id}: {mission.title}</h2>
          </div>
          <span className={`nasa-stamp ${ev.success ? 'ok' : 'bad'}`}>{ev.success ? 'Mission success' : 'Not yet'}</span>
        </header>

        <div className="nasa-debrief-grid">
          <section>
            <h3>Requirements</h3>
            <ul className="nasa-rows">
              {ev.checks.map((c) => (
                <li key={c.id} className={`nasa-row ${c.pass ? 'ok' : 'bad'}`}>
                  <span className="nasa-ic" aria-hidden="true">{c.pass ? '✓' : '✕'}</span>
                  <span className="nasa-row-main">
                    <span className="nasa-row-top"><strong>{c.label}</strong><span className="nasa-have">{c.have}</span></span>
                    <span className="nasa-need">needs {c.need} · {Math.round(c.points)} / {c.max} pts</span>
                    {c.fix && <span className="nasa-fix">{c.fix}</span>}
                  </span>
                  <span className="sr-only">{c.pass ? 'passed' : 'failed'}</span>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3>Telemetry</h3>
            <dl className="nasa-telemetry">
              <div><dt>Max altitude</dt><dd>{n0(res.apogee)} m</dd></div>
              <div><dt>Max velocity</dt><dd>{n0(res.maxVelocity)} m/s</dd></div>
              <div><dt>Max acceleration</dt><dd>{(res.maxAccel / 9.80665).toFixed(1)} g</dd></div>
              <div><dt>Flight time</dt><dd>{res.flightTime.toFixed(0)} s</dd></div>
            </dl>
            <div className="nasa-score">
              <div className="nasa-score-num">{ev.score}<span> / {maxScore}</span></div>
              <div className="nasa-rank">{ev.rank}</div>
              <div className="nasa-bar big" aria-hidden="true"><i style={{ width: `${(ev.score / maxScore) * 100}%` }} /></div>
              <p className="muted small">{ev.bonus > 0 ? `Includes a ${ev.bonus}-point bonus for money left in the budget (up to ${SCORE_MAX.bonus}). ` : ev.success ? '' : `Meet every requirement to unlock up to ${SCORE_MAX.bonus} bonus points for money saved. `}{best !== undefined ? `Your best on this mission: ${best}.` : ''}</p>
            </div>
          </section>
        </div>

        <div className="nasa-debrief-actions">
          <button className="btn primary" onClick={() => { usePlayer.getState().closePlayer(); useExplore.getState().openDialog('sweep'); }} title="Back to the editor with the design explorer open, to find a better combination">Optimize Design</button>
          <button className="btn" disabled={!next} onClick={() => { if (next) { useNasa.getState().setMission(next.id); usePlayer.getState().closePlayer(); } }}>{next ? `Next Mission: ${next.short}` : 'Last mission done'}</button>
          <button className="btn" onClick={() => { usePlayer.getState().closePlayer(); }}>Back to the editor</button>
          <button className="btn" onClick={close}>Watch the flight</button>
        </div>
        <p className="muted small nasa-fine">{PLANETS[mission.planet].name === planet.name ? '' : `Flown on ${planet.name}, not the mission’s own world. `}Scores come from this app’s flight model and a game price list, not from NASA.</p>
      </div>
    </div>
  );
}
