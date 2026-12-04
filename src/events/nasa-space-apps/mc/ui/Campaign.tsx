import { BODIES, getSite } from '../data/bodies';
import { MISSIONS, type McMission } from '../data/missions';
import { goalText } from '../sim/score';
import { isMissionOpen, totalStars, useMC } from '../state';
import { careerTitle } from '../sim/score';
import { Stars, World, money, mass } from './common';

function Target({ k, v }: { k: string; v: string }) { return <div className="msn-target"><div className="k">{k}</div><div className="v">{v}</div></div>; }

function payloadText(m: McMission) { return m.payload.kind === 'fixed' ? `${m.payload.label}` : `${m.payload.label}${m.payload.carrier ? ` + ${m.payload.carrierLabel ?? 'carrier'}` : ''}`; }

/** The mission map: pick the next job, read the real story behind it, and see what it asks. */
export function Campaign() {
  const { missionId, selectMission, done, sandbox, setSandbox, setTab } = useMC();
  const m = MISSIONS.find((x) => x.id === missionId) ?? MISSIONS[0]!;
  const stars = totalStars(done);
  const nextUp = MISSIONS.find((x) => isMissionOpen(x.id, done, sandbox) && !(done[x.id]?.stars));
  const site = getSite(m.sites[0]!);
  const go = () => setTab(m.payload.kind === 'cubesat' ? 'satellite' : 'rocket');

  return (
    <div>
      <div className="msn-hero">
        <div>
          <h1>Road to <em>Mars</em></h1>
          <p>Twelve missions, each modelled on a real NASA flight. You design the rocket (and sometimes the satellite), then fly it.</p>
          <ol className="msn-steps" style={{ marginTop: 10 }}>
            <li><b>1.</b> Pick a mission</li>
            <li><b>2.</b> Build your rocket</li>
            <li><b>3.</b> Launch and learn</li>
          </ol>
        </div>
        <div className="msn-card" style={{ minWidth: 230 }}>
          <div className="msn-kv"><span>Career</span><b>{careerTitle(stars)}</b></div>
          <div className="msn-kv"><span>Stars</span><b><span className="msn-star">★</span> {stars} / {MISSIONS.length * 3}</b></div>
          <div className="msn-kv"><span>Missions done</span><b>{Object.values(done).filter((d) => d.stars > 0).length} / {MISSIONS.length}</b></div>
          <label className="small mute" style={{ display: 'flex', gap: 6, marginTop: 6, alignItems: 'center' }} title="Every engine and satellite part, every mission open. Stars still count.">
            <input type="checkbox" checked={sandbox} onChange={(e) => setSandbox(e.target.checked)} /> Sandbox: unlock everything
          </label>
        </div>
      </div>

      <div className="msn-road">
        <div className="msn-missions" role="list">
          {MISSIONS.map((x) => {
            const open = isMissionOpen(x.id, done, sandbox);
            const d = done[x.id];
            return (
              <button key={x.id} role="listitem" className="msn-m" aria-pressed={x.id === missionId} disabled={!open} onClick={() => { selectMission(x.id); if (window.innerWidth < 1250) setTimeout(() => document.querySelector('.msn-brief')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }} title={open ? x.inspired : `Finish mission ${x.id - 1} first`}>
                <World id={x.body} />
                <span className="n">MISSION {String(x.id).padStart(2, '0')}{nextUp?.id === x.id ? <span className="msn-pill ok" style={{ marginLeft: 8 }}>next up</span> : null}</span>
                <span className="t" style={{ paddingRight: 40 }}>{x.title}</span>
                <span className="h">{open ? x.hook : `Locked: finish mission ${x.id - 1}`}</span>
                <span className="row"><Stars n={d?.stars ?? 0} />{d ? <span className="msn-pill ok mono">{d.score}</span> : open ? <span className="msn-pill">{money(x.budget)} budget</span> : <span aria-hidden="true">🔒</span>}</span>
              </button>
            );
          })}
        </div>

        <aside className="msn-card msn-brief" aria-label="Mission briefing" style={{ position: 'sticky', top: 0 }}>
          <div className="msn-pill" style={{ marginBottom: 4 }}>Based on: {m.inspired}</div>
          <h2>{m.title}</h2>
          <button className="msn-btn primary" style={{ width: '100%', margin: '8px 0' }} onClick={go}>{m.payload.kind === 'cubesat' ? 'Start: design the satellite →' : 'Start: build the rocket →'}</button>
          <p>{m.brief}</p>
          <div className="msn-targets">
            <Target k="Launch from" v={`${site.name.split(' / ')[0]}`} />
            <Target k="Target" v={goalText(m).replace('an orbit with its low point above', 'orbit ≥').replace(' and high point above', ' × ')} />
            <Target k="Payload" v={payloadText(m)} />
            <Target k="Budget" v={money(m.budget)} />
            {m.incl && <Target k="Orbit tilt" v={`${m.incl.deg}° ± ${m.incl.tol}°`} />}
            <Target k="Max acceleration" v={`${m.gLimit} g`} />
          </div>
          <h3 style={{ margin: '12px 0 4px', fontSize: 12, letterSpacing: '.12em', color: 'var(--blue2)', textTransform: 'uppercase' }}>Real-world facts</h3>
          <ul>{m.facts.map((f, i) => <li key={i}>{f}</li>)}</ul>
          <h3 style={{ margin: '12px 0 4px', fontSize: 12, letterSpacing: '.12em', color: 'var(--blue2)', textTransform: 'uppercase' }}>Stars</h3>
          <ul style={{ listStyle: 'none', paddingLeft: 0 }}>{m.stars.map((s, i) => <li key={i}><span className="msn-star">{'★'.repeat(i + 1)}</span> {s}</li>)}</ul>
          <p className="small mute">World: {BODIES[m.body].name === 'the Moon' ? 'the Moon' : BODIES[m.body].name}. {BODIES[m.body].fact}</p>
          {m.payload.kind === 'cubesat' && <p className="small mute" style={{ marginTop: 6 }}>This mission needs a satellite you build yourself: {mass(m.payload.carrier + 5)} carried. Then you build the rocket.</p>}
        </aside>
      </div>
    </div>
  );
}
