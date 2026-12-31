import { useState } from 'react';
import type { SkyLook } from '../../engine/air';
import { FINE, lookOf } from '../../engine/air';
import { usePlayer } from '../../store/player';
import { useSettings } from '../../store/settings';
import { launchSky, useSkyTime } from '../../store/skytime';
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

/** Takes the clouds, fog, rain and snow out of the picture. Only the picture: it can be switched at any time, even in flight. */
export function ClearSkies() {
  const on = useSettings((s) => s.clearSkies), setPrefs = useSettings((s) => s.setPrefs);
  return <label className="check small shear"><input type="checkbox" checked={on} onChange={(e) => setPrefs({ clearSkies: e.target.checked })} /> Clear skies <InfoTip>Hides clouds, fog, rain and snow so you can see the whole flight. The wind and the flight stay the same.</InfoTip></label>;
}

/** Whether a day typed or picked is a whole one, and in the years for which the sun and the moon are worked out well. */
export const isDay = (d: string) => /^\d{4}-\d\d-\d\d$/.test(d) && d >= '1950-01-01' && d <= '2099-12-31' && Number.isFinite(Date.parse(d));

/**
 * The hour and the day the sky is shown for. They are those of the launch until they are moved, and moving them needs no new flight. The button next to the
 * time brings both back. While the flight is on they are `locked`: the wind is that of the launch, and a sky from another hour would not belong to it.
 */
export function SkyClock({ locked }: { locked: boolean }) {
  const flown = usePlayer((s) => s.flown), when = useWhen(flown), real = !!(flown?.site || flown?.forecast);
  const look = when.report ? lookOf({ ...when.report.sky, cloud: when.report.cloud, temperature: when.report.temperature }) : FINE;
  const clear = useSettings((s) => s.clearSkies);
  const [typed, setTyped] = useState<string | null>(null); // a year is typed digit by digit: it counts once it is whole
  const [back, why] = flown?.forecast ? ['Match launch', 'Show the sky at the time of the launch'] : real ? ['Now', 'Show the sky there right now'] : ['Reset', 'Back to the September afternoon'];
  return (
    <div className="sky-clock">
      <div className="slider"><span className="with-tip">Day and time <InfoTip>{real ? 'The sun, moon, stars, clouds and fog are drawn as they are at the launch site on this day at this hour, from where they stand in the sky and from the weather forecast. It follows the launch. Once the flight is done you can change it. The forecast covers the next few days; for any other day the clouds stay those of the launch.' : 'Once the flight is done, move it to see everything at sunrise, at dusk or under the stars, and play the flight again in that light. This does not change the flight.'}</InfoTip></span></div>
      <div className="sky-head"><strong>{clockWords(when.clock)}</strong><button className="btn small" disabled={locked || when.matched} title={why} onClick={() => { setTyped(null); launchSky(); }}>{back}</button></div>
      <input type="range" min={0} max={1435} step={5} disabled={locked} value={Math.min(Math.round(when.clock), 1435)} onChange={(e) => useSkyTime.setState({ own: Number(e.target.value) })} aria-label="Time of day" aria-valuetext={clockWords(when.clock)} />
      <label className="sky-day"><span>Day</span>
        <input type="date" min="1950-01-01" max="2099-12-31" disabled={locked} value={typed ?? when.day} onBlur={() => setTyped(null)}
          onChange={(e) => { const d = e.target.value; setTyped(d); if (d === '') useSkyTime.setState({ day: null }); else if (isDay(d)) useSkyTime.setState({ day: d }); }} />
      </label>
      {locked && <p className="muted small wx-note">You can change this when the flight is done, so the sky and the wind stay the same until then.</p>}
      {real && when.report && <p className="muted small wx-note" role="status">{when.matched ? `${clear ? 'The real sky there' : 'The sky there'}: ${skyWords(look)}.` : when.foreseen ? `Forecast for then: ${skyWords(look)}. The wind stays that of the launch.` : 'No forecast for then, so the clouds and the wind stay those of the launch.'}</p>}
    </div>
  );
}
