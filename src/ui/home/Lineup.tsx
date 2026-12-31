import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { analyze } from '../../engine/analysis';
import { DEFAULT_FLIGHT, simulateAscent } from '../../engine/flight';
import type { Rocket } from '../../engine/model';
import { useSettings } from '../../store/settings';
import { silhouetteShapes } from '../Silhouette';

export interface LineupRocket { id: string; title: string; blurb: string; level: string; r: Rocket; motor: string }

const FT = 3.28084;

const known = new Map<string, { mass: number; apogee: number | null }>();
/** Weight and height of a starter rocket, worked out the first time someone picks it. */
function factsOf(x: LineupRocket) {
  let f = known.get(x.id);
  if (!f) { const sim = simulateAscent(x.r, { ...DEFAULT_FLIGHT, apogeeOnly: true }); known.set(x.id, (f = { mass: analyze(x.r).mass, apogee: sim.ok ? sim.apogee : null })); }
  return f;
}

/** One rocket standing up, drawn at the row's own scale: `--mm` is the size of a millimetre. */
function Standing({ rocket }: { rocket: Rocket }) {
  const { shapes, half, long } = useMemo(() => {
    const d = silhouetteShapes(rocket), [, , w, h] = d.vb.split(' ').map(Number) as [number, number, number, number];
    const out = h / 2.8; // the drawing keeps a margin of 0.4 times its half-width on every side
    return { shapes: d.shapes, half: out, long: w - out * 0.8 };
  }, [rocket]);
  return (
    <svg viewBox={`${-half - 1} -2 ${half * 2 + 2} ${long + 2}`} style={{ '--w': half * 2 + 2, '--h': long + 2 } as CSSProperties} aria-hidden="true">
      <g transform="rotate(90)">{shapes.map((s, i) => <path key={i} d={s.d} className={s.kind} />)}</g>
    </svg>
  );
}

/**
 * The starter rockets side by side on one piece of ground, all at the same scale. Choosing one paints it and tells you about it
 * in the ground below; the button there opens it.
 */
export function Lineup({ rockets, onOpen, onBlank, children }: { rockets: LineupRocket[] | null; onOpen: (r: LineupRocket) => void; onBlank: () => void; children: ReactNode }) {
  const metric = useSettings((s) => s.units) === 'metric';
  const [id, setId] = useState('classic');
  const it = rockets?.find((x) => x.id === id) ?? rockets?.[0], facts = it && factsOf(it);
  const marks: Array<[number, string]> = metric ? [[250, '25 cm'], [500, '50 cm'], [750, '75 cm']] : [[304.8, '1 ft'], [609.6, '2 ft'], [914.4, '3 ft']];
  return (
    <section id="starters" className="lineup">
      <div className="lineup-sky">
        <header>
          <h2>Pick one to start from</h2>
          <p>All drawn to the same scale, and every one is stable as it is. Heights are for a straight-up launch with no wind.</p>
        </header>
        <div className="lineup-scroll">
          <div className="lineup-row" role="group" aria-label="Starter rockets">
            {marks.map(([mm, name]) => <i key={mm} className="lineup-mark" style={{ '--at': mm } as CSSProperties}><span>{name}</span></i>)}
            {rockets?.map((x) => (
              <button key={x.id} type="button" aria-pressed={x.id === it?.id} onClick={() => setId(x.id)}>
                <Standing rocket={x.r} />
                <span>{x.title}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="lineup-ground">
        <div className="lineup-about" role="status">
          {it && <><h3>{it.title}</h3><p>{it.blurb}</p></>}
        </div>
        {it && facts && <dl>
          <div><dt>Level</dt><dd>{it.level}</dd></div>
          <div><dt>Goes up to</dt><dd>{facts.apogee ? (metric ? `${Math.round(facts.apogee)} m` : `${Math.round(facts.apogee * FT)} ft`) : 'Not known'}</dd></div>
          <div><dt>Weighs</dt><dd>{metric ? `${(facts.mass * 1000).toFixed(0)} g` : `${(facts.mass * 35.274).toFixed(1)} oz`}</dd></div>
          <div><dt>Motor</dt><dd>{it.motor}</dd></div>
        </dl>}
        <div className="lineup-go">
          <button type="button" className="sky-launch" disabled={!it} onClick={() => { if (it) onOpen(it); }}>Open this rocket</button>
          <button type="button" className="sky-open" onClick={onBlank}>Start from scratch</button>
        </div>
        <div className="lineup-more">{children}</div>
      </div>
    </section>
  );
}
