import type { SkyLook } from '../../engine/air';
import { FINE, lookOf } from '../../engine/air';
import { usePlayer } from '../../store/player';
import { useSkyTime } from '../../store/skytime';
import { InfoTip } from '../fields';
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

const lookIn = (r: ReturnType<typeof useWhen>['report']) => (r ? lookOf({ ...r.sky, cloud: r.cloud, temperature: r.temperature }) : FINE);
/** For a flight in a forecast, where the hour picked for the launch is the hour of the sky as well: what that sky is like. */
export function SkyThen() {
  const when = useWhen(usePlayer((s) => s.flown));
  return <p className="muted small wx-note" role="status">The sky matches the launch time: {skyWords(lookIn(when.report))}.</p>;
}

/** The hour the sky is shown for, where nothing else sets one. Moving it needs no new flight. */
export function SkyClock() {
  const flown = usePlayer((s) => s.flown), when = useWhen(flown), real = !!flown?.site, look = lookIn(when.report);
  if (flown?.forecast) return flown.site ? null : <div className="sky-clock"><SkyThen /></div>; // at a real place it stands under "Launch at"
  const set = (own: number | null) => useSkyTime.setState({ own });
  return (
    <div className="sky-clock">
      <label className="slider"><span><span className="with-tip">Time of day <InfoTip>{real ? 'The sun, moon, stars, clouds and fog are drawn as they are at the launch site at this hour, from where they stand in the sky and from the weather forecast.' : 'Move it to see the flight at sunrise, at dusk or under the stars. This does not change the flight.'}</InfoTip></span> <strong>{clockWords(when.clock)}</strong></span>
        <input type="range" min={0} max={1435} step={5} value={Math.min(Math.round(when.clock), 1435)} onChange={(e) => set(Number(e.target.value))} aria-label="Time of day" aria-valuetext={clockWords(when.clock)} /></label>
      {real && <p className="muted small wx-note" role="status">{when.matched ? `Showing the sky there${when.report ? `: ${skyWords(look)}` : ''}.` : <button className="link small" onClick={() => set(null)}>Match the sky there now</button>}</p>}
      {!real && !when.matched && <p className="muted small wx-note"><button className="link small" onClick={() => set(null)}>Back to the afternoon</button></p>}
    </div>
  );
}
