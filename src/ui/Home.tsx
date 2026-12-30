import { useEffect, useMemo, useRef, useState } from 'react';
import { useTemplates, showMineNext } from '../store/templates';
import { applyMotor, findMotor, MOTORS } from '../engine/motors';
import { analyze, stabilityVerdict } from '../engine/analysis';
import { DEFAULT_FLIGHT, simulateAscent, simulateFlight } from '../engine/flight';
import { blankRocket, buildStarter, STARTERS, type Starter } from '../engine/starters';
import { EXAMPLES } from '../engine/examples';
import { motorMounts } from '../engine/model';
import { useDesign } from '../store/design';
import { useSettings } from '../store/settings';
import { useTour } from '../store/tour';
import { useUI } from '../store/ui';
import { ImportButton } from './ImportDialog';
import { RocketSilhouette } from './Silhouette';
import { flyShow, landReset } from './flightShow';
import { AccountButton } from './account/AccountButton';
import { LiveDemos } from './demos/Demos';
import { StarterCardSkeleton } from './Skeleton';
import { DESKTOP, MAC_DOWNLOAD, WINDOWS_DOWNLOAD } from '../desktop';
import type { Rocket } from '../engine/model';
import { BrandMark } from './BrandMark';
import { Film } from './home/Film';
import { FlightStory } from './home/FlightStory';
import { MathStory } from './home/MathStory';
import { revealOnScroll } from './home/reveal';
import { smoothWheel } from './home/smoothWheel';
import './home/home.css';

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
const wait = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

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
  // cards carry a soft light that follows the pointer
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.home');
    if (!root) return;
    const move = (e: PointerEvent) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('.starter, .hero-art');
      if (!t) return;
      const r = t.getBoundingClientRect();
      t.style.setProperty('--mx', `${e.clientX - r.left}px`);
      t.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    root.addEventListener('pointermove', move);
    return () => root.removeEventListener('pointermove', move);
  }, []);
  // the page glides after the mouse wheel, and its parts draw themselves in as they arrive
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (calmMotion() || !page.current) return;
    const off = [revealOnScroll(page.current), smoothWheel()];
    return () => off.forEach((f) => f());
  }, []);
  const units = useSettings((s) => s.units);
  const dark = useSettings((s) => s.dark);
  const toggleDark = useSettings((s) => s.toggleDark);
  const saved = hasSaved();
  const [calm] = useState(calmMotion);
  const classic = useMemo(() => buildStarter(STARTERS[1]!), []); // the rocket in the scrolling flight, never the one being changed above it

  // The hero rocket is a real one you can change right here: the drawing and the numbers are worked out again on every move.
  const [finPct, setFinPct] = useState(100);
  const [motorPick, setMotorPick] = useState('');
  const motorChoices = useMemo(() => ['A8', 'B6', 'C6'].map((n) => findMotor('Estes', n)).filter((m) => m !== undefined), []);
  const buildHero = () => {
    const r = buildStarter(STARTERS[1]!);
    for (const p of r.stages[0]!.components) {
      if (p.type !== 'tube') continue;
      for (const c of p.children) if (c.type === 'fins') c.span *= finPct / 100;
    }
    const m = motorChoices.find((x) => x.id === motorPick);
    if (m) applyMotor(motorMounts(r)[0]!.mount, m);
    return r;
  };
  const heroRocket = useMemo(buildHero, [finPct, motorPick, motorChoices]);
  const heroTitle = STARTERS[1]!.title;
  const heroStats = useMemo(() => {
    const a = analyze(heroRocket);
    return { length: a.length, margin: a.margin, flight: simulateFlight(heroRocket, DEFAULT_FLIGHT) };
  }, [heroRocket]);
  const thresholds = useSettings((s) => s.thresholds);
  const verdict = stabilityVerdict(heroStats.margin, thresholds);
  // a rocket that will tumble has no height worth quoting: the title block leaves it out
  const tumbles = verdict.level === 'unstable';
  const heroApogee = !tumbles && heroStats.flight.ok ? heroStats.flight.apogee : null;
  const changed = finPct !== 100 || motorPick !== '';
  // The starters are built and flown after the first paint, so the page appears at once with placeholders in the cards.
  const [cards, setCards] = useState<Array<{ s: Starter; r: Rocket; margin: number; apogee: number | null; mass: number }> | null>(null);
  const [examples, setExamples] = useState<Array<{ id: string; title: string; blurb: string; r: Rocket; margin: number; apogee: number | null; mass: number }>>([]);
  useEffect(() => {
    let off = false;
    const started = performance.now();
    const t = setTimeout(() => {
      const c = STARTERS.map((s) => {
        const r = buildStarter(s);
        const a = analyze(r);
        const sim = simulateAscent(r, { ...DEFAULT_FLIGHT, apogeeOnly: true });
        return { s, r, margin: a.margin, apogee: sim.ok ? sim.apogee : null, mass: a.mass };
      });
      const ex = EXAMPLES.map((e) => {
        const r = e.build();
        const a = analyze(r);
        const sim = simulateAscent(r, { ...DEFAULT_FLIGHT, apogeeOnly: true });
        return { id: e.id, title: e.title, blurb: e.blurb, r, margin: a.margin, apogee: sim.ok ? sim.apogee : null, mass: a.mass };
      });
      setTimeout(() => { if (!off) { setCards(c); setExamples(ex); } }, Math.max(0, 200 - (performance.now() - started))); // keep the placeholders up just long enough not to flash
    }, 40);
    return () => { off = true; clearTimeout(t); };
  }, []);

  const pace = Math.min(1.7, Math.max(0.9, Math.sqrt(362 / Math.max(heroStats.flight.apogee || 362, 1))));
  // Click the hero rocket (or "Launch it") and it flies the way its stability says it would: straight, leaning into the wind,
  // wandering off course, or tumbling back down. The picture is an illustration; the verdict comes from the same maths as the app.
  const heroRef = useRef<HTMLElement>(null);
  const rocketRef = useRef<HTMLButtonElement>(null);
  const flameRef = useRef<HTMLElement>(null);
  const smokeRef = useRef<HTMLDivElement>(null);
  const flying = useRef(false);
  const [outcome, setOutcome] = useState('');
  useEffect(() => { if (!flying.current) setOutcome(''); }, [heroRocket]);
  const shownRocket = useRef(heroRocket); // what is on the card now, which may have changed by the time a flight ends
  shownRocket.current = heroRocket;
  const launch = async () => {
    const hero = heroRef.current, btn = rocketRef.current, flame = flameRef.current, smoke = smokeRef.current;
    if (flying.current || !hero || !btn || !flame || !smoke) return;
    const kind = verdict.level === 'unstable' ? 'tumble' : verdict.level === 'marginal' ? 'wander' : verdict.level === 'good' ? 'straight' : 'lean';
    const said = { straight: 'Straight up, and back down on its parachute.', lean: 'It turned into the wind, then came down on its parachute.', wander: 'It wobbled and veered off course.', tumble: 'It flipped over and came tumbling down.' }[kind];
    if (calmMotion()) { setOutcome(said); return; }
    flying.current = true;
    setOutcome('Flying…');
    hero.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // it tilts under the pointer and floats a little: stand it straight and still before measuring, so its flame and its
    // parachute are fixed to the rocket itself
    const drawing = btn.querySelector<SVGSVGElement>('svg.silhouette')!;
    const tilted = getComputedStyle(btn).transform, floated = getComputedStyle(drawing).transform;
    btn.style.transition = 'none'; btn.style.transform = 'none';
    hero.classList.add('launching');
    const b = btn.getBoundingClientRect();
    const r = btn.querySelector('svg g')?.getBoundingClientRect() ?? b; // the drawn rocket, not the padded box around it
    const cx = (drawing.getScreenCTM()?.e ?? r.left + r.width / 2) - b.left, tail = r.bottom - b.top; // the drawing's own middle line, whatever sticks out of its sides
    drawing.animate([{ transform: floated }, { transform: 'none' }], { duration: 400, easing: 'ease-out' });
    flame.style.cssText = `left:${cx}px;top:${tail - 2}px;width:${Math.max(14, r.width * 0.5)}px;height:${Math.max(40, r.width * 1.6)}px`;
    const puffs = ([...smoke.children] as HTMLElement[]).slice(0, 3);
    puffs.forEach((p, i) => { p.style.cssText = `left:${cx + (i - 1) * r.width * 0.5}px;top:${tail - 6}px;width:${r.width * 0.7}px;height:${r.width * 0.7}px`; });
    try {
      flame.classList.add('lit');
      await btn.animate(
        [{ transform: tilted }, ...[-1.5, 1.5, -2, 2, -1, 1, 0].map((x) => ({ transform: `translateX(${x}px)` }))],
        { duration: 520, easing: 'linear' },
      ).finished;
      puffs.forEach((p, i) => p.animate(
        [{ opacity: 0.55, transform: 'translate(-50%, -50%) scale(.3)' }, { opacity: 0, transform: `translate(${(i - 1) * 40}%, -10%) scale(2.2)` }],
        { duration: 1300, delay: i * 90, easing: 'ease-out', fill: 'backwards' },
      ));
      await flyShow({
        rocket: btn, flame, smoke, length: r.height, width: r.width, midX: cx, midY: r.top + r.height / 2 - b.top, buttonWidth: b.width,
        exit: r.bottom + r.width * 3 + 60, // far enough that the rocket and its flame are both off the top
        pace, // a weaker motor climbs more slowly
      }, kind);
      setOutcome(shownRocket.current === heroRocket ? said : ''); // never describe one rocket's flight under another
      await wait(kind === 'tumble' ? 1000 : 300);
      if (kind === 'tumble' || kind === 'wander') await btn.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }).finished;
      btn.getAnimations().forEach((x) => x.cancel());
      landReset(btn, flame);
      // a rocket that landed on its chute is already home; one that was lost gets a fresh one set on the pad
      if (kind === 'tumble' || kind === 'wander') {
        await btn.animate([{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }], { duration: 650, easing: 'cubic-bezier(.2, .8, .2, 1)' }).finished;
      }
    } catch { /* the page changed mid-flight; nothing to tidy */ } finally {
      landReset(btn, flame);
      hero.classList.remove('launching');
      flying.current = false;
    }
  };

  const open = (s: Starter, r = buildStarter(s)) => { useDesign.getState().replace(r); go('editor'); };
  const alt = (m: number) => (units === 'metric' ? `${Math.round(m)} m` : `${Math.round(m * 3.28084)} ft`);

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

      <div className="ld-top">
      <section className="ld-hero">
        <div className="ld-say">
          <h1><span>Design a rocket.</span> <span>See&nbsp;how it flies.</span></h1>
          <p className="ld-lede">Trajectory shows you whether your rocket is stable, how high it goes and where it comes down, before you build it. It&rsquo;s free{DESKTOP ? '' : ' and runs in your browser'}.</p>
          <div className="ld-act">
            <button className="btn primary big" onClick={() => jump('starters')}>Pick a rocket to start with</button>
            {saved ? <button className="ld-link" onClick={() => go('editor')}>Continue my last design</button> : <button className="ld-link" onClick={() => jump('flight')}>Watch one fly</button>}
          </div>
          <p className="ld-ork">Already use OpenRocket? <ImportButton className="ld-link" label="Open your .ork file" /></p>
        </div>
        <div className="hero-side">
        <figure className="hero-art" ref={heroRef} aria-label={`${heroTitle}: a starter rocket`}>
          <i className="corner tl" /><i className="corner tr" /><i className="corner bl" /><i className="corner br" />
          <div className="fig">
            <div className="smoke" ref={smokeRef} aria-hidden="true"><i /><i /><i /></div>
            <button type="button" className="hero-rocket" ref={rocketRef} onClick={launch} aria-label="Launch the rocket">
              <RocketSilhouette rocket={heroRocket} />
              <i className="flame" ref={flameRef} aria-hidden="true" />
            </button>
          </div>
          <div>
            <div className="fig-cap">{heroTitle}. Click it to launch.</div>
            <dl className="titleblock">
              <div><dt>Length</dt><dd>{units === 'metric' ? `${Math.round(heroStats.length * 1000)} mm` : `${(heroStats.length * 39.37).toFixed(1)} in`}</dd></div>
              <div><dt>Margin</dt><dd>{heroStats.margin.toFixed(2)} cal</dd></div>
              <div><dt>Apogee</dt><dd>{heroApogee ? alt(heroApogee) : '—'}</dd></div>
              <div><dt>Motor</dt><dd>{motorName(heroRocket)}</dd></div>
            </dl>
          </div>
        </figure>
        <div className="tryit">
          <h2>Try it on this one</h2>
          <p>Shrink the fins, then launch it. A badly balanced rocket won&rsquo;t fly straight.</p>
          <label>
            <span>Fin size</span>
            <input type="range" min={20} max={180} step={5} value={finPct} onChange={(e) => setFinPct(Number(e.target.value))} aria-valuetext={`${finPct} percent`} />
            <output>{finPct}%</output>
          </label>
          <div className="tryit-motors" role="group" aria-label="Motor">
            <span>Motor</span>
            {motorChoices.map((m) => (
              <button key={m.id} type="button" className="btn small" aria-pressed={motorName(heroRocket) === `Estes ${m.name}`} onClick={() => setMotorPick(m.id)}>{m.name}</button>
            ))}
          </div>
          <p className="tryit-said" role="status"><span className={`tryit-verdict ${verdict.color}`}>{verdict.title}.</span> {outcome}</p>
          <div className="tryit-actions">
            <button type="button" className="btn primary small" onClick={() => { void launch(); }} disabled={outcome === 'Flying…'}>Launch it</button>
            <button type="button" className="btn small" onClick={() => { useDesign.getState().replace(buildHero()); go('editor'); }}>Open in the editor</button>
            {changed && <button type="button" className="link" onClick={() => { setFinPct(100); setMotorPick(''); }}>Reset</button>}
          </div>
        </div>
        </div>
      </section>
      </div>

      {!DESKTOP && <Film />}

      <FlightStory rocket={classic} calm={calm} onOpen={() => { useDesign.getState().replace(buildStarter(STARTERS[1]!)); go('editor'); }} />

      <MathStory rocket={classic} calm={calm} />

      <LiveDemos />

      <section id="starters" className="starters">
        <h2>Some rockets to start from</h2>
        <p className="muted">All of them are stable as they are. Heights assume no wind and a 1 m launch rail.</p>
        <div className="starter-grid">
          <button className="starter blank" onClick={() => { useDesign.getState().replace(blankRocket()); go('editor'); }}>
            <div className="starter-art plus" aria-hidden="true">+</div>
            <div className="starter-info">
              <div className="starter-top"><h3>Start from scratch</h3><span className="pill">Any level</span></div>
              <p className="muted small">A bare nose cone and body tube. Add fins, a motor and a parachute yourself. The Design Doctor will tell you what is missing.</p>
            </div>
          </button>
          {!cards && Array.from({ length: STARTERS.length }, (_, i) => <StarterCardSkeleton key={i} />)}
          {cards?.map(({ s, r, margin, apogee, mass }, i) => (
            <button key={s.id} className="starter reveal" style={{ ['--i' as string]: i }} onClick={() => open(s, r)}>
              <div className="starter-art"><RocketSilhouette rocket={r} /></div>
              <div className="starter-info">
                <div className="starter-top"><h3>{s.title}</h3><span className={`pill ${s.level.toLowerCase()}`}>{s.level}</span></div>
                <p className="muted small">{s.blurb}</p>
                <dl className="mini-stats">
                  <div><dt>Motor</dt><dd>{motorName(r)}</dd></div>
                  <div><dt>Predicted height</dt><dd>{apogee ? alt(apogee) : '—'}</dd></div>
                  <div><dt>Stability</dt><dd>{margin.toFixed(1)} cal</dd></div>
                  <div><dt>Weight</dt><dd>{units === 'metric' ? `${(mass * 1000).toFixed(0)} g` : `${(mass * 35.274).toFixed(1)} oz`}</dd></div>
                </dl>
              </div>
            </button>
          ))}
          {cards && examples.map((ex, i) => (
            <button key={ex.id} className="starter reveal" style={{ ['--i' as string]: i + cards.length }} onClick={() => { useDesign.getState().replace(ex.r); go('editor'); }}>
              <div className="starter-art"><RocketSilhouette rocket={ex.r} /></div>
              <div className="starter-info">
                <div className="starter-top"><h3>{ex.title}</h3><span className="pill advanced">Advanced</span></div>
                <p className="muted small">{ex.blurb}</p>
                <dl className="mini-stats">
                  <div><dt>Motors</dt><dd>{motorName(ex.r)}</dd></div>
                  <div><dt>Predicted height</dt><dd>{ex.apogee ? alt(ex.apogee) : '—'}</dd></div>
                  <div><dt>Stability</dt><dd>{ex.margin.toFixed(1)} cal</dd></div>
                  <div><dt>Weight</dt><dd>{units === 'metric' ? `${(ex.mass * 1000).toFixed(0)} g` : `${(ex.mass * 35.274).toFixed(1)} oz`}</dd></div>
                </dl>
              </div>
            </button>
          ))}
        </div>
        <p className="ld-more">
          <button className="ld-link" onClick={() => go('templates')}>Browse all templates</button>
          <button className="ld-link" onClick={() => { showMineNext(); go('templates'); }}>My rockets{myCount ? ` (${myCount})` : ''}</button>
          <button className="ld-link" onClick={() => openLibrary('motors')}>Browse {MOTORS.length} motors</button>
        </p>
      </section>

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
          <button className="btn primary big" onClick={() => { useDesign.getState().replace(blankRocket()); go('editor'); }}>Start from scratch</button>
          <button className="ld-link" onClick={() => { useDesign.getState().replace(buildStarter(STARTERS[1]!)); go('editor'); setTimeout(() => useTour.getState().start(), 400); }}>Take the 2-minute tour</button>
        </div>
        {!DESKTOP && <p className="ld-ork">Prefer an app that works offline? Get it for{' '}
          <a className="ld-link" href={WINDOWS_DOWNLOAD} title="A Windows program with its own window that works without internet (117 MB). Windows may say it doesn’t recognise the app: choose More info, then Run anyway.">Windows</a> or{' '}
          <a className="ld-link" href={MAC_DOWNLOAD} title="A Mac app with its own window that works without internet, for Intel and Apple silicon Macs. The first time, macOS says it can’t check the app: open System Settings, Privacy & Security, and click Open Anyway.">Mac</a>.</p>}
      </section>

      <footer className="home-foot">
        <p><button className="link" onClick={() => go('about')}>About Trajectory</button> · <button className="link" onClick={() => go('faq')}>Questions and answers</button> · <button className="link" onClick={() => go('feedback')}>Send feedback</button> · <button className="link" onClick={() => go('privacy')}>Privacy</button> · <button className="link" onClick={() => go('intro')}>Watch the intro</button> · <button className="link" onClick={() => go('dashboard')}>Dashboard</button> · <button className="link" onClick={() => go('settings')}>Settings</button></p>
        <p className="credit"><strong>Created by Alex Daniel Manoj</strong>, a student at Cypress Woods High School. Questions, ideas or bug reports: <a href="mailto:alexdmanoj@gmail.com">alexdmanoj@gmail.com</a>.</p>
        <p><strong>Award:</strong> Houston Local Award for Best Use of Storytelling, NASA Space Apps Challenge 2026. <a href="https://github.com/alexdmanoj/trajectory" target="_blank" rel="noreferrer">Source code on GitHub</a> (GPL-3.0).</p>
        <p><strong>Safety first.</strong> Trajectory gives computational estimates only and is not a substitute for safety review. Always follow the NAR and Tripoli (TRA) safety codes, use a clear launch area, and keep spectators at the safe distance for your motor.</p>
        <p className="muted small">Motor data: ThrustCurve.org. Brand names belong to their owners and are used only to identify compatible parts. Trajectory is not affiliated with them, or with OpenRocket.</p>
      </footer>
    </div>
  );
}
