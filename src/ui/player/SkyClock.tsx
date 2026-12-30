import type { SkyLook } from '../../engine/air';
import { FINE, lookOf } from '../../engine/air';
import { usePlayer } from '../../store/player';
import { useSettings } from '../../store/settings';
import { useSkyTime } from '../../store/skytime';
import { InfoTip } from '../fields';
import { canBeReal, NEW, usePace } from './real/detail';
import { useWhen } from './real/now';

/** Minutes since midnight as people read them. */
export const clockWords = (m: number) => { const t = ((Math.round(m) % 1440) + 1440) % 1440, h = Math.floor(t / 60); return `${h % 12 || 12}:${String(t % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
/** The weather in the sky, in a word or two. */
export function skyWords(l: SkyLook): string {
  if (l.snow > 0) return 'snow';
  if (l.rain > 0) return 'rain';
  if (l.fog > 0.0015) return l.fog > 0.006 ? 'thick fog' : 'fog';
  if (l.cover > 0.85) return 'overcast';
  if (l.cover > 0.55) return 'cloudy';
  if (l.cover > 0.12) return 'some clouds';
  return l.haze > 6e-5 ? 'hazy' : 'clear';
}

/** Says so when the automatic setting has gone over to the simple view, and offers the way back. */
export function SimpleForNow() {
  const slow = usePace((s) => s.slow), auto = useSettings((s) => s.realism === 'auto' && s.quality !== 'low');
  if (!slow || !auto || !canBeReal()) return null;
  return <p className="muted small wx-note" role="status">Simple graphics for now, because this computer was too busy for the realistic ones. <button className="link small" onClick={() => { usePace.setState(NEW); void usePlayer.getState().refly(); }}>Switch back</button></p>;
}

/** The hour the sky is shown for. It is that of the launch until it is moved, and moving it needs no new flight. The button next to the time brings it back. */
export function SkyClock() {
  const flown = usePlayer((s) => s.flown), when = useWhen(flown), real = !!(flown?.site || flown?.forecast);
  const look = when.report ? lookOf({ ...when.report.sky, cloud: when.report.cloud, temperature: when.report.temperature }) : FINE;
  const set = (own: number | null) => useSkyTime.setState({ own });
  const [back, why] = flown?.forecast ? ['Match launch', 'Show the sky at the time of the launch'] : real ? ['Now', 'Show the sky there right now'] : ['Reset', 'Back to the afternoon'];
  return (
    <div className="sky-clock">
      <div className="slider"><span className="with-tip">Time of day <InfoTip>{real ? 'The sun, moon, stars, clouds and fog are drawn as they are at the launch site at this hour, from where they stand in the sky and from the weather forecast. It follows the launch time until you move it.' : 'Move it to see the flight at sunrise, at dusk or under the stars. This does not change the flight.'}</InfoTip></span></div>
      <div className="sky-head"><strong>{clockWords(when.clock)}</strong><button className="btn small" disabled={when.matched} title={why} onClick={() => set(null)}>{back}</button></div>
      <input type="range" min={0} max={1435} step={5} value={Math.min(Math.round(when.clock), 1435)} onChange={(e) => set(Number(e.target.value))} aria-label="Time of day" aria-valuetext={clockWords(when.clock)} />
      {real && when.report && <p className="muted small wx-note" role="status">{when.matched ? `The sky there: ${skyWords(look)}.` : 'Only the sky changes. The wind stays that of the launch.'}</p>}
    </div>
  );
}
