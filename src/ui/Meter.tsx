import type { Meter as M } from '../engine/health';

const trim = (v: number) => String(Number(v.toFixed(v < 10 ? 1 : 0)));

/** A ruler from `min` to `max` with the wanted band marked and a pointer where this design sits. */
export function Meter({ value, min, max, good, ticks = true }: M & { ticks?: boolean }) {
  const at = (v: number) => `${Math.min(Math.max((v - min) / (max - min), 0), 1) * 100}%`;
  const off = value < min ? ' under' : value > max ? ' over' : '';
  const marks = [good[0], good[1]].filter((v) => v > min && v < max);
  return (
    <span className="meter" role="img" aria-label={`${trim(value)}, wanted ${trim(good[0])} to ${trim(good[1])}`}>
      <span className="meter-track">
        <i className="meter-good" style={{ left: at(good[0]), width: `calc(${at(good[1])} - ${at(good[0])})` }} />
        <b className={`meter-mark${off}`} style={{ left: at(value) }} />
      </span>
      {ticks && <span className="meter-ticks" aria-hidden="true">{marks.map((v) => <span key={v} style={{ left: at(v) }}>{trim(v)}</span>)}</span>}
    </span>
  );
}
