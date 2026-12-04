import { useEffect, useState } from 'react';
import '../mc.css';
import { getMission } from '../data/missions';
import { careerTitle } from '../sim/score';
import { totalStars, useMC, type Tab } from '../state';
import { MISSIONS } from '../data/missions';
import { useNasa } from '../../store';
import { Builder } from './Builder';
import { Campaign } from './Campaign';
import { Codex } from './Codex';
import { Launch } from './Launch';
import { Satellite } from './Satellite';

const TIPS = [
  'Every kilogram on the last stage matters most: a kilogram saved there is worth about a hundred on the first.',
  'Hydrogen engines (RL10, RS-25, Vulcain) have the best efficiency, but hydrogen is bulky and needs big tanks.',
  'Launching east uses the Earth’s spin: 408 m/s of free speed at Cape Canaveral.',
  'A rocket that cannot reach 1.2 times its weight in thrust never leaves the pad.',
  'Apollo’s Saturn V used three stages and 2,970 tonnes of propellant to send 48 tonnes to the Moon.',
  'Explorer 1 weighed 14 kg and found the Van Allen belts in 1958.',
  'MarCO, two CubeSats the size of a briefcase, relayed InSight’s landing on Mars in 2018.',
  'The Moon has no air: no wind, no drag, and no parachutes. Landers need engines all the way down.',
  'Max-Q: engines throttle down around 60 to 90 seconds so the air does not crumple the rocket.',
  'Hit your budget and save money: every dollar kept counts for score.',
];

const TABS: Array<[Tab, string]> = [['campaign', 'Missions'], ['satellite', 'Satellite'], ['rocket', 'Rocket'], ['launch', 'Launch'], ['codex', 'Codex']];

/** The full-screen NASA Space Apps game: pick a mission, design the rocket (and CubeSat), fly it, learn from the result. */
export default function MissionControl() {
  const st = useMC();
  const setMode = useNasa((s) => s.setMode);
  const m = getMission(st.missionId);
  const stars = totalStars(st.done);
  const [tip, setTip] = useState(0);
  useEffect(() => { const id = setInterval(() => setTip((t) => (t + 1) % TIPS.length), 9000); return () => clearInterval(id); }, []);
  const cube = m.payload.kind === 'cubesat';
  // every screen starts at its top
  useEffect(() => { document.getElementById('msn-main')?.scrollTo(0, 0); }, [st.tab, st.missionId]);
  // a satellite tab only means something on missions that ask you to build one
  useEffect(() => { if (!cube && st.tab === 'satellite') st.setTab('rocket'); }, [cube, st.tab, st]);

  return (
    <div className="msn" role="application" aria-label="NASA Space Apps Mission Control game">
      <div className="msn-stars" aria-hidden="true" />
      <header className="msn-top">
        <div className="msn-brand"><span className="msn-meatball" aria-hidden="true" /><div><b>Mission Control</b><span>NASA Space Apps 2026</span></div></div>
        <div className="msn-tabs" role="tablist" aria-label="Game sections">
          {TABS.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={st.tab === id} disabled={id === 'satellite' && !cube} title={id === 'satellite' && !cube ? 'This mission carries a fixed payload. CubeSat missions: 3, 12' : undefined} onClick={() => st.setTab(id)}>{label}</button>
          ))}
        </div>
        <div className="msn-career">
          <div><div className="t">Mission {m.id} of {MISSIONS.length}</div><div className="v">{careerTitle(stars)} · <span className="msn-star">★</span> {stars}</div></div>
          <button className="msn-ghost" onClick={() => setMode('standard')} title="Back to the plain rocket designer">Exit</button>
        </div>
      </header>

      <main className="msn-body" id="msn-main">
        {st.tab === 'campaign' && <Campaign />}
        {st.tab === 'rocket' && <Builder />}
        {st.tab === 'satellite' && cube && <Satellite />}
        {st.tab === 'launch' && <Launch />}
        {st.tab === 'codex' && <Codex />}
      </main>

      <footer className="msn-foot">
        <div className="tip"><b>Did you know</b>{TIPS[tip]}</div>
        <button className="msn-ghost" onClick={() => setMode('mission')} title="The earlier game: hobby-rocket missions in the 3D designer">Model-rocket missions</button>
      </footer>

      {!st.seenIntro && <Intro onClose={st.markIntro} />}
    </div>
  );
}

function Intro({ onClose }: { onClose: () => void }) {
  return (
    <div className="msn-intro-back">
      <div className="msn-intro" role="dialog" aria-modal="true" aria-label="Welcome to Mission Control">
        <div className="msn-pill" style={{ justifySelf: 'start' }}>NASA Space Apps Challenge 2026</div>
        <h2>You run the launch programme</h2>
        <p style={{ color: 'var(--ink2)', margin: 0 }}>Twelve missions, from a sounding rocket to a CubeSat headed for Mars. Each is modelled on a real NASA flight. Nothing is ready-made: you design all of it.</p>
        <ol>
          <li><b>Pick a mission</b> and read the real story behind it.</li>
          <li><b>Build your rocket</b> from real engines (Merlin, RL10, RS-25, Raptor and more): stages, boosters, tanks, fairing.</li>
          <li><b>Design a CubeSat</b> when the mission asks: power, radio, pointing, science instruments, within the mass and volume of a cube.</li>
          <li><b>Launch.</b> The flight is simulated for real (gravity, air, the planet’s spin). Watch it, read the debrief, improve, and earn up to three stars.</li>
          <li><b>Win parts.</b> Each finished mission unlocks bigger engines and better satellite parts.</li>
        </ol>
        <p className="small mute" style={{ margin: 0 }}>It is a simplified model, and the game prices are invented. The Codex lists the NASA sources and what is simplified.</p>
        <button className="msn-btn primary" onClick={onClose} autoFocus>Start the programme →</button>
      </div>
    </div>
  );
}
