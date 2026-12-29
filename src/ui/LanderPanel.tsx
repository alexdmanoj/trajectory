import { useMemo } from 'react';
import { fitLander, kitChecks, type KitCheck, type LandingOutcome } from '../engine/lander';
import type { Trial } from '../engine/landingTrials';
import { makeFmt } from '../engine/fmt';
import type { MassObject } from '../engine/model';
import { useDesign } from '../store/design';
import { useFlight } from '../store/flight';
import { useLanding } from '../store/landing';
import { useSettings } from '../store/settings';
import { InfoTip } from './fields';

const WORD: Record<KitCheck['level'], string> = { ok: 'Good', warn: 'Check', fail: 'Fix' };
const TONE: Record<KitCheck['level'], string> = { ok: 'good', warn: 'marginal', fail: 'poor' };
const MISS: Array<[LandingOutcome, string]> = [['hard', 'landed hard'], ['tipped', 'tipped over'], ['crashed', 'crashed'], ['parachute', 'needed the parachute']];

/** What happened to the flights that did not stand up, the most common first. */
const misses = (t: Trial): string => MISS.filter(([k]) => t.counts[k] > 0).sort((a, b) => t.counts[b[0]] - t.counts[a[0]]).map(([k, w]) => `${t.counts[k]} ${w}`).join(', ');

/** Under a landing kit's fields: whether it can do the job, and how often it does over many flights. */
export function LanderPanel({ kit }: { kit: MassObject }) {
  const rocket = useDesign((s) => s.rocket);
  const flight = useFlight((s) => s.result);
  const units = useSettings((s) => s.units);
  const test = useLanding();
  const land = flight?.ok ? flight.landing : undefined;
  const checks = useMemo(() => { const f = makeFmt(units); return kitChecks(rocket, kit, land, { speed: f.speed, len: f.small, far: (v) => (units === 'metric' ? `${v.toFixed(1)} m` : `${(v * 3.28084).toFixed(0)} ft`) }); }, [rocket, kit, land, units]);
  const stale = !!test.trials && test.rocket !== rocket;
  return (
    <section className="can-panel" aria-label="Propeller landing checks">
      <h3 className="sub">Will it work?</h3>
      <ul className="can-checks">
        {checks.map((c) => <li key={c.id}><span className={`wx-verdict ${TONE[c.level]}`}>{WORD[c.level]}</span><span><b>{c.label}</b> {c.text}.</span></li>)}
      </ul>
      <button className="btn small" onClick={() => useDesign.getState().update((r) => fitLander(r))}>Size it for this rocket</button>

      <h3 className="sub">How often does it land?</h3>
      {test.trials && (
        <table className="land-table">
          <thead><tr><th>30 flights with</th><th>Stood up</th></tr></thead>
          <tbody>
            {test.trials.map((t) => (
              <tr key={t.id}>
                <td>{t.label} <InfoTip>{t.tip}</InfoTip>{misses(t) && <span className="muted small">{misses(t)}</span>}</td>
                <td className={t.landed >= 0.9 ? 'good' : t.landed >= 0.5 ? 'ok' : 'bad'}>{t.counts.landed} of {t.flights}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {stale && <p className="muted small" role="status">The design has changed since this test.</p>}
      {test.error && <p className="small" role="alert">{test.error}</p>}
      {test.running
        ? <button className="btn small" onClick={test.stop}>Stop ({Math.round(test.done * 100)}%)</button>
        : <button className={`btn small${test.trials && !stale ? '' : ' primary'}`} onClick={test.run}>{test.trials ? 'Test it again' : 'Test it 180 times'}</button>}

      <p className="muted small">Experimental. This is a simulation that has been checked against no real landing, and it gives you no software to fly one. A real rocket like this needs a motor with no ejection charge. The idea comes from Jonathan Huettmann’s open-source <a href="https://hoplab.space" target="_blank" rel="noreferrer">HopLab</a>; the calculations here are our own.</p>
    </section>
  );
}
