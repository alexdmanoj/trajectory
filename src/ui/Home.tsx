import { useEffect, useMemo, useRef, useState } from 'react';
import { useTemplates, showMineNext } from '../store/templates';
import { MOTORS } from '../engine/motors';
import { analyze } from '../engine/analysis';
import { DEFAULT_FLIGHT, simulateAscent } from '../engine/flight';
import { blankRocket, buildStarter, STARTERS } from '../engine/starters';
import { EXAMPLES } from '../engine/examples';
import { motorMounts } from '../engine/model';
import { useDesign } from '../store/design';
import { useSettings } from '../store/settings';
import { useTour } from '../store/tour';
import { useUI } from '../store/ui';
import { ImportButton } from './ImportDialog';
import { AccountButton } from './account/AccountButton';
import { LiveDemos } from './demos/Demos';
import { DESKTOP, MAC_DOWNLOAD, WINDOWS_DOWNLOAD } from '../desktop';
import { BrandMark } from './BrandMark';
import { Film } from './home/Film';
import { FlightStory } from './home/FlightStory';
import { Lineup, type LineupRocket } from './home/Lineup';
import { MathStory } from './home/MathStory';
import { revealOnScroll } from './home/reveal';
import { SkyHero } from './home/SkyHero';
import { smoothWheel } from './home/smoothWheel';
import './home/home.css';
import './home/sky.css';

const KEY = 'liftoff.design.v1';
const motorName = (r: import('../engine/model').Rocket) => {
  const names = [...new Set(motorMounts(r).map((m) => m.mount.designation))];
  return names.length ? names.join(' + ') : '—';
};
const hasSaved = () => { try { return !!localStorage.getItem(KEY); } catch { return false; } };
const calmMotion = () => {
  const m = document.documentElement.dataset.motion;
  return m === 'reduce' || (m !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
};
/** Where each program is ahead, both ways round. OpenRocket's side is from its own feature list and documentation. */
const VERSUS: Array<[string, string, string]> = [
  ['Runs on', 'A program you install on Windows, Mac or Linux', 'Any modern browser, or an app for Windows and Mac'],
  ['Checked against real flights', 'Yes, and used by rocketeers for years', 'Not yet, so treat its heights as estimates'],
  ['Flight simulation', 'Six degrees of freedom, including spin, with scripts and extensions', 'Six while it climbs, including spin. Under the parachute it drifts as one point'],
  ['Parachutes', 'Several, with dual deployment', 'One per flight'],
  ['Finding a better design', 'An optimizer for almost any number in the design', 'An optimizer for fins, nose, weight, body and finish that keeps to your safety limits'],
  ['Files', 'Opens .ork, RockSim and RASAero II. Saves those, plus .obj, .svg and PDF', 'Opens .ork. Saves .ork, RockSim, RASAero II, .obj, .stl, .dxf, .svg and .csv'],
  ['When something is wrong', 'Lists warnings', 'Explains the problem and offers fixes you can apply'],
];
/** What the simulator does, and the published work each part comes from (the full account is on the "How it's checked" page). */
const METHODS: Array<[string, string, string]> = [
  ['Stability', 'Center of pressure from the extended Barrowman equations, plus the lift the body itself makes at an angle of attack.', 'Barrowman 1966, Galejs'],
  ['Drag', 'Built up part by part: skin friction with surface roughness, nose pressure, base and fin-edge drag, each changing with Mach number.', 'Hoerner, NASA TR R-100, Niskanen'],
  ['Flight', 'Position, tilt both ways and spin, solved together with 4th-order Runge–Kutta. Mass and balance shift as the propellant burns.', 'Six degrees of freedom'],
  ['Thrust', 'Each motor flies on its own measured thrust curve, not an average.', 'ThrustCurve.org'],
  ['Air', 'Density, temperature and the speed of sound change with height, and the wind grows stronger as you climb.', 'International Standard Atmosphere'],
  ['Fin flutter', 'The speed at which the fins would start to shake themselves apart, from their shape and material.', 'NACA TN 4197'],
];

export function Home() {
  const go = useUI((s) => s.go);
  const myCount = useTemplates((s) => s.user.length);
  /** Glide to a section without touching the address (the hash is the page router), and leave room under the sticky bar. */
  const jump = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: calmMotion() ? 'auto' : 'smooth', block: 'start' });
  };
  const openLibrary = useUI((s) => s.openLibrary);
  // the page glides after the mouse wheel, and its parts draw themselves in as they arrive
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (calmMotion() || !page.current) return;
    const off = [revealOnScroll(page.current), smoothWheel()];
    return () => off.forEach((f) => f());
  }, []);
  const dark = useSettings((s) => s.dark);
  const toggleDark = useSettings((s) => s.toggleDark);
  const saved = hasSaved();
  const [calm] = useState(calmMotion);
  const classic = useMemo(() => buildStarter(STARTERS[1]!), []); // the rocket in the scrolling flight, never the one being changed above it

  // The starters are built and flown after the first paint, so the first screen appears at once.
  const [lineup, setLineup] = useState<LineupRocket[] | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      const all = [...STARTERS.map((s) => ({ ...s, r: buildStarter(s) })), ...EXAMPLES.map((e) => ({ id: e.id, title: e.title, blurb: e.blurb, level: 'Advanced', r: e.build() }))];
      setLineup(all.map(({ id, title, blurb, level, r }) => {
        const a = analyze(r), sim = simulateAscent(r, { ...DEFAULT_FLIGHT, apogeeOnly: true });
        return { id, title, blurb, level, r, margin: a.margin, apogee: sim.ok ? sim.apogee : null, mass: a.mass, motor: motorName(r) };
      }));
    }, 500);
    return () => clearTimeout(t);
  }, []);

  const openRocket = (r: import('../engine/model').Rocket) => { useDesign.getState().replace(r); go('editor'); };

  return (
    <div className="home landing" ref={page}>
      <header className="home-nav">
        <div className="brand"><BrandMark /> Trajectory</div>
        <nav>
          <button className="link" onClick={() => jump('starters')}>Starter rockets</button>
          <button className="link" onClick={() => go('templates')}>Templates</button>
          <button className="link" onClick={() => openLibrary('motors')}>Motors</button>
          <button className="link" onClick={() => go('dashboard')}>Dashboard</button>
          <button className="link" onClick={() => go('about')}>About</button>
          <button className="link" onClick={() => go('settings')}>Settings</button>
          <AccountButton />
          <button className="btn small" onClick={toggleDark}>{dark ? 'Light' : 'Dark'}</button>
        </nav>
      </header>

      <SkyHero calm={calm} onOpen={openRocket}>
        <h1>Design a&nbsp;rocket. See&nbsp;how it&nbsp;flies.</h1>
        <p className="ld-lede">Trajectory shows you whether your rocket is stable, how high it goes and where it comes down, before you build it. It&rsquo;s free{DESKTOP ? '' : ' and runs in your browser'}.</p>
        <div className="ld-act">
          <button className="ld-btn" onClick={() => jump('starters')}>Pick a rocket to start with</button>
          {saved && <button className="ld-link" onClick={() => go('editor')}>Continue my last design</button>}
        </div>
        <p className="ld-ork">Already use OpenRocket? <ImportButton className="ld-link" label="Open your .ork file" /></p>
      </SkyHero>

      {!DESKTOP && <Film />}

      <FlightStory rocket={classic} calm={calm} onOpen={() => { useDesign.getState().replace(buildStarter(STARTERS[1]!)); go('editor'); }} />

      <MathStory rocket={classic} calm={calm} />

      <LiveDemos />

      <Lineup rockets={lineup} onOpen={(x) => openRocket(x.r)} onBlank={() => openRocket(blankRocket())}>
        <button className="ld-link" onClick={() => go('templates')}>Browse all templates</button>
        <button className="ld-link" onClick={() => { showMineNext(); go('templates'); }}>My rockets{myCount ? ` (${myCount})` : ''}</button>
        <button className="ld-link" onClick={() => openLibrary('motors')}>Browse {MOTORS.length} motors</button>
      </Lineup>

      <section className="ld-vs" aria-labelledby="vs-title">
        <h2 id="vs-title">How it compares with OpenRocket</h2>
        <p className="ld-lede">OpenRocket is the bigger program, and the one Trajectory is measured against. On 122 test designs the two predicted heights were typically 0.3% apart, and never more than 3.5%.</p>
        <table>
          <thead><tr><td /><th scope="col">OpenRocket</th><th scope="col">Trajectory</th></tr></thead>
          <tbody>
            {VERSUS.map(([what, theirs, ours]) => <tr key={what}><th scope="row">{what}</th><td data-who="OpenRocket">{theirs}</td><td data-who="Trajectory">{ours}</td></tr>)}
          </tbody>
        </table>
        <p className="ld-ork"><button className="ld-link" onClick={() => go('validation')}>How the numbers are checked</button></p>
      </section>

      <section className="ld-vs ld-method" aria-labelledby="how-title">
        <h2 id="how-title">What the simulator solves</h2>
        <p className="ld-lede">The same published methods rocketeers have trusted for decades, each worked out for your exact rocket.</p>
        <ul>
          {METHODS.map(([what, how, source]) => <li key={what}><h3>{what}</h3><p>{how}</p><p className="ld-source">{source}</p></li>)}
        </ul>
        <p className="ld-ork"><button className="ld-link" onClick={() => go('validation')}>Read the full method and its limits</button></p>
      </section>

      <section className="ld-end">
        <h2>What will you fly first?</h2>
        <div className="ld-act">
          <button className="ld-btn" onClick={() => openRocket(blankRocket())}>Start from scratch</button>
          <button className="ld-link" onClick={() => { useDesign.getState().replace(buildStarter(STARTERS[1]!)); go('editor'); setTimeout(() => useTour.getState().start(), 400); }}>Take the 2-minute tour</button>
        </div>
        {!DESKTOP && <p className="ld-ork">Prefer an app that works offline? Get it for{' '}
          <a className="ld-link" href={WINDOWS_DOWNLOAD} title="A Windows program with its own window that works without internet (117 MB). Windows may say it doesn’t recognise the app: choose More info, then Run anyway.">Windows</a> or{' '}
          <a className="ld-link" href={MAC_DOWNLOAD} title="A Mac app with its own window that works without internet, for Intel and Apple silicon Macs. The first time, macOS says it can’t check the app: open System Settings, Privacy & Security, and click Open Anyway.">Mac</a>.</p>}
      </section>

      <footer className="home-foot">
        <p className="ld-foot"><button className="link" onClick={() => go('about')}>About Trajectory</button> <button className="link" onClick={() => go('faq')}>Questions and answers</button> <button className="link" onClick={() => go('feedback')}>Send feedback</button> <button className="link" onClick={() => go('privacy')}>Privacy</button> <button className="link" onClick={() => go('intro')}>Watch the intro</button> <button className="link" onClick={() => go('dashboard')}>Dashboard</button> <button className="link" onClick={() => go('settings')}>Settings</button></p>
        <p className="credit"><strong>Created by Alex Daniel Manoj</strong>, a student at Cypress Woods High School. Questions, ideas or bug reports: <a href="mailto:alexdmanoj@gmail.com">alexdmanoj@gmail.com</a>.</p>
        <p><strong>Award:</strong> Houston Local Award for Best Use of Storytelling, NASA Space Apps Challenge 2026. <a href="https://github.com/alexdmanoj/trajectory" target="_blank" rel="noreferrer">Source code on GitHub</a> (GPL-3.0).</p>
        <p><strong>Safety first.</strong> Trajectory gives computational estimates only and is not a substitute for safety review. Always follow the NAR and Tripoli (TRA) safety codes, use a clear launch area, and keep spectators at the safe distance for your motor.</p>
        <p className="muted small">Motor data: ThrustCurve.org. Brand names belong to their owners and are used only to identify compatible parts. Trajectory is not affiliated with them, or with OpenRocket.</p>
      </footer>
    </div>
  );
}
