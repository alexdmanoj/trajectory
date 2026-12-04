import { useMemo } from 'react';
import { motorTooWide } from '../../engine/doctor';
import { useDesign } from '../../store/design';
import { usePlayer } from '../../store/player';
import { useTour } from '../../store/tour';
import { useUI } from '../../store/ui';
import { Select } from '../../ui/Select';
import { setPayload, missionReadyDesign } from './designs';
import { useMissionStatus } from './hooks';
import { MISSIONS, PLANETS, type PlanetId } from './missions';
import { activePlanet, useNasa, type PlanetChoice } from './store';
import type { Check } from './scoring';
import { useTutorial } from './tutorial';

const usd = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`;

function Row({ c }: { c: Check }) {
  const tone = c.pass === null ? 'wait' : c.pass ? 'ok' : 'bad';
  return (
    <li className={`nasa-row ${tone}`}>
      <span className="nasa-ic" aria-hidden="true">{c.pass === null ? '○' : c.pass ? '✓' : '✕'}</span>
      <span className="nasa-row-main">
        <span className="nasa-row-top"><strong>{c.label}</strong><span className="nasa-have">{c.have}</span></span>
        <span className="nasa-need">needs {c.need}</span>
        {c.fix && <span className="nasa-fix">{c.fix}</span>}
        <span className="nasa-bar" aria-hidden="true"><i style={{ width: `${Math.round(c.progress * 100)}%` }} /></span>
      </span>
      <span className="sr-only">{c.pass === null ? 'not known yet' : c.pass ? 'passes' : 'fails'}</span>
    </li>
  );
}

/** The floating mission checklist: live pass or fail for each requirement while the design is edited. */
export function Panel() {
  const s = useNasa();
  const route = useUI((u) => u.route);
  const playerOpen = usePlayer((p) => p.open);
  const appTour = useTour((t) => t.active); // the app's own tour points at the parts list and properties: keep the checklist out of its way
  const { mission, cost, ev, rocket } = useMissionStatus();
  const planet = activePlanet(s);
  const best = s.best[mission.id];
  const noFit = useMemo(() => motorTooWide(rocket), [rocket]);
  if (s.mode !== 'mission' || appTour || (route !== 'editor' && !playerOpen)) return null;

  if (s.dock === 'min') {
    return <button className={`nasa-mini${playerOpen ? ' in-player' : ''}`} onClick={() => s.setDock('right')} title="Open the mission checklist">🚀 Mission {mission.id}: {ev.checks.filter((c) => c.pass === true).length}/{ev.checks.length} ✓</button>;
  }
  const passed = ev.checks.filter((c) => c.pass === true).length;
  const payload = ev.checks.find((c) => c.id === 'payload')!;
  const setPay = (g: number) => useDesign.getState().update((r) => { setPayload(r, g); }, 'nasa-payload');

  return (
    <aside className={`nasa-panel dock-${s.dock}${playerOpen ? ' in-player' : ''}`} aria-label="Mission constraints">
      <header className="nasa-panel-head">
        <span className="nasa-kicker">NASA mission · {planet.name}</span>
        <span className="nasa-dock">
          <button onClick={() => useTutorial.getState().start()} aria-label="How to play" title="How to play: a short guided tour">?</button>
          <button onClick={() => s.setDock('left')} aria-pressed={s.dock === 'left'} aria-label="Dock left" title="Dock to the left">◧</button>
          <button onClick={() => s.setDock('right')} aria-pressed={s.dock === 'right'} aria-label="Dock right" title="Dock to the right">◨</button>
          <button onClick={() => s.setDock('min')} aria-label="Minimise" title="Minimise">–</button>
        </span>
      </header>
      {!playerOpen && (
        <>
          <div data-nasa="mission"><Select value={String(mission.id)} onChange={(e) => s.setMission(Number(e.target.value))} aria-label="Mission">
            {MISSIONS.map((m) => <option key={m.id} value={m.id}>{`Mission ${m.id}: ${m.title}`}</option>)}
          </Select></div>
          <p className="nasa-brief">{mission.brief}</p>
          <p className="nasa-world"><strong>{planet.name}:</strong> gravity {planet.gravity} m/s², {planet.surfaceAirDensity > 0 ? `air ${planet.surfaceAirDensity} kg/m³` : 'no air'}. {planet.blurb}</p>
        </>
      )}
      <div className="nasa-score-line"><span><strong>{passed}</strong> of {ev.checks.length} requirements met</span>{best !== undefined && <span className="muted small">best score {best}</span>}</div>
      <ul className="nasa-rows" data-nasa="checks">{ev.checks.map((c) => <Row key={c.id} c={c} />)}</ul>
      {!playerOpen && (
        <>
          <div className="nasa-payload" data-nasa="payload">
            <label>Scientific payload
              <span><input type="number" min={0} step={10} value={Math.round(cost.payloadG)} onChange={(e) => setPay(Math.max(Number(e.target.value) || 0, 0))} aria-label="Payload mass in grams" /> g</span>
            </label>
            {!payload.pass && <button className="btn small" onClick={() => setPay(mission.payloadG)}>Fill to {mission.payloadG} g</button>}
          </div>
          <details className="nasa-cost" data-nasa="cost">
            <summary>Cost {usd(cost.total)} of {usd(mission.budget)}</summary>
            <table><tbody>{cost.lines.map((l, i) => <tr key={i}><td>{l.name}<span className="muted small"> {l.what}</span></td><td className="num">{usd(l.usd)}</td></tr>)}</tbody></table>
          </details>
          <div className="nasa-actions" data-nasa="actions">
            <button className="btn primary" disabled={noFit} onClick={() => void usePlayer.getState().openPlayer()} title={noFit ? 'The motor is wider than its tube.' : 'Fly this design on ' + planet.name}>▶ Fly mission</button>
            <button className="btn small" onClick={() => { const r = missionReadyDesign(mission); if (r) useDesign.getState().openDesign(r); }} title="Replace the design with one that meets this mission (Undo brings yours back)">Load ready-made design</button>
          </div>
          <label className="nasa-planet">Flight world
            <Select value={s.planetChoice} onChange={(e) => s.setPlanetChoice(e.target.value as PlanetChoice)} aria-label="Planetary preset">
              <option value="mission">Mission’s own ({PLANETS[mission.planet].name})</option>
              {(Object.keys(PLANETS) as PlanetId[]).map((k) => <option key={k} value={k}>{PLANETS[k].name}</option>)}
            </Select>
          </label>
        </>
      )}
    </aside>
  );
}
