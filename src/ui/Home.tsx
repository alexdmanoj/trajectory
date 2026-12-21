import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTemplates, showMineNext } from '../store/templates';
import { applyMotor, findMotor, MOTORS } from '../engine/motors';
import { analyze, stabilityVerdict } from '../engine/analysis';
import { DEFAULT_FLIGHT, simulateAscent, simulateFlight } from '../engine/flight';
import { flightSketch, type Sketch } from './heroSketch';
import { followFlight } from './heroFollow';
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
import { startSpringy } from './springy';
import { AccountButton } from './account/AccountButton';
import { LiveDemos } from './demos/Demos';
import { StarterCardSkeleton } from './Skeleton';
import { DESKTOP, MAC_DOWNLOAD, WINDOWS_DOWNLOAD } from '../desktop';
import type { Rocket } from '../engine/model';
import { BrandMark } from './BrandMark';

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
const wait = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

/** Faint blueprint drawings in the empty margins of a wide window: an altitude ruler with the hero rocket's apogee, and its flight (height against time). Hidden on narrower screens. */
function HomeMargins({ apogee, sketch, metric, label, run, pace, height }: { apogee: number | null; sketch: Sketch | null; metric: boolean; label: string; /** goes up by one at each launch */ run: number; pace: number; height: (m: number) => string }) {
  const root = useRef<HTMLDivElement>(null);
  // while the rocket on the card flies, a dot follows the same flight on the chart and the ruler's arrow rises with it
  const latest = useRef({ pace, height });
  latest.current = { pace, height };
  const stop = useRef(() => {});
  // only a launch starts the dot; a changed rocket stops it, so the old flight is never replayed on a new drawing
  useEffect(() => {
    stop.current();
    if (run && root.current) stop.current = followFlight(root.current, latest.current.pace, latest.current.height);
  }, [run]);
  useEffect(() => () => stop.current(), [sketch]);
  const PX = 1.25, GROUND = 620; // pixels per metre, and the ground line
  const step = (metric ? 100 : 300 / 3.28084) * PX, unit = metric ? 100 : 300;
  const majors = Math.floor((GROUND - 24) / step);
  const marks = Array.from({ length: majors * 5 + 1 }, (_, i) => i);
  const top = apogee ? Math.max(30, GROUND - apogee * PX) : null;
  return (
    <div className="home-margins" aria-hidden="true" ref={root}>
      <div className="hm hm-l">
        <svg viewBox="0 0 150 640" preserveAspectRatio="xMidYMax meet">
          <path className="hm-axis" data-string={`96,20,96,${GROUND}`} d={`M96 20 L96 ${GROUND}`} />
          {marks.map((i) => {
            const y = GROUND - (i * step) / 5, major = i % 5 === 0;
            return <g key={i}><line className="hm-tick" x1={major ? 80 : 88} y1={y} x2="96" y2={y} />{major && <text className="hm-txt" x="72" y={y + 3.5} textAnchor="end">{(i / 5) * unit}</text>}</g>;
          })}
          {top !== null && <g className="hm-mark"><path d="M96 0 l12 -6 v12 z" transform={`translate(0 ${top})`} /><line x1="108" x2="150" y1={top} y2={top} /><text x="108" y={top - 7}>{label}</text></g>}
          <g className="hm-mark hm-live-mark"><path d="M96 0 l12 -6 v12 z" /><line x1="108" x2="150" y1="0" y2="0" /><text x="108" y="-7" /></g>
          <text className="hm-txt hm-cap" x="96" y="638" textAnchor="middle">{metric ? 'metres' : 'feet'}</text>
        </svg>
      </div>
      <div className="hm hm-r">
        <svg viewBox="0 0 170 640" preserveAspectRatio="xMidYMax meet">
          <path className="hm-axis" data-string={`0,${GROUND},170,${GROUND}`} d={`M0 ${GROUND} L170 ${GROUND}`} />
          {Array.from({ length: 17 }, (_, i) => <line key={i} className="hm-tick" x1={i * 10 + 4} y1={GROUND} x2={i * 10} y2={GROUND + 7} />)}
          {sketch?.kind === 'flight' && <>
            <path className="hm-up" pathLength="1" d={sketch.up} />
            <path className="hm-down" d={sketch.down} />
            <g className="hm-mark"><circle cx={sketch.apogee.x} cy={sketch.apogee.y} r="4" /><circle className="hm-ring" cx={sketch.apogee.x} cy={sketch.apogee.y} r="9" /><text x={sketch.apogee.x + 14} y={sketch.apogee.y - 6}>Apogee</text></g>
            {sketch.burnout && <g className="hm-dot"><circle cx={sketch.burnout.x} cy={sketch.burnout.y} r="2.6" /><text className="hm-txt" x={sketch.burnout.x + 11} y={sketch.burnout.y + 3}>Burnout</text></g>}
            {sketch.chute && <g className="hm-dot"><circle cx={sketch.chute.x} cy={sketch.chute.y} r="2.6" /><text className="hm-txt" x={sketch.chute.x + 12} y={sketch.chute.y + 3}>Parachute</text></g>}
            <g className="hm-dot"><path d={`M118 ${GROUND - 5} l8 -8 M126 ${GROUND - 5} l-8 -8`} /><text className="hm-txt" x="132" y={GROUND - 20}>Landing</text></g>
          </>}
          {sketch?.kind === 'tumble' && <>
            <path className="hm-tumble" d={`M24 ${GROUND} C 26 575 34 540 52 528 C 78 512 86 552 66 556 C 46 560 50 520 76 522 C 102 524 100 566 84 570 C 70 574 78 592 98 ${GROUND - 8}`} />
            <g className="hm-dot"><path d={`M94 ${GROUND - 5} l8 -8 M102 ${GROUND - 5} l-8 -8`} /></g>
            <text className="hm-warn" x="24" y="494">Unstable: tumbles</text>
            <text className="hm-txt" x="24" y="508">no height to show</text>
          </>}
          <circle className="hm-live" r="5" />
        </svg>
      </div>
    </div>
  );
}

export function Home() {
  const go = useUI((s) => s.go);
  const myCount = useTemplates((s) => s.user.length);
  /** Glide to a section without touching the address (the hash is the page router), and leave room under the sticky bar. */
  const jump = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  };
  const openLibrary = useUI((s) => s.openLibrary);
  // sections ease in as they scroll into view, and cards carry a soft light that follows the pointer
  useLayoutEffect(() => {
    const root = document.querySelector<HTMLElement>('.home');
    if (!root) return;
    const io = 'IntersectionObserver' in window
      ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io!.unobserve(e.target); } }), { threshold: 0.12, rootMargin: '0px 0px -6% 0px' })
      : null;
    const seen = new WeakSet<Element>(); // this run of the effect has handled these
    const prep = () => root.querySelectorAll<HTMLElement>('.step, .shot, .shots h2, .starter, .starters h2, .libs h2, .home-foot').forEach((el, i) => {
      if (seen.has(el)) return;
      seen.add(el);
      el.style.setProperty('--d', String(i % 3));
      el.classList.add('sr');
      if (io && !el.classList.contains('in')) io.observe(el); else el.classList.add('in');
    });
    prep();
    const mo = new MutationObserver(prep); // cards that arrive a moment later get the same treatment
    mo.observe(root, { childList: true, subtree: true });
    const move = (e: PointerEvent) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('.starter, .hero-art');
      if (!t) return;
      const r = t.getBoundingClientRect();
      t.style.setProperty('--mx', `${e.clientX - r.left}px`);
      t.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    root.addEventListener('pointermove', move);
    return () => { mo.disconnect(); io?.disconnect(); root.removeEventListener('pointermove', move); };
  }, []);
  // a small hidden touch: the margin drawings give a little when the pointer brushes them
  useEffect(() => { const root = document.querySelector<HTMLElement>('.home'); return root ? startSpringy(root) : undefined; }, []);
  const units = useSettings((s) => s.units);
  const dark = useSettings((s) => s.dark);
  const toggleDark = useSettings((s) => s.toggleDark);
  const saved = hasSaved();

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
  // a rocket that will tumble has no height worth quoting: the title block, the ruler and the chart all leave it out together
  const tumbles = verdict.level === 'unstable';
  const heroApogee = !tumbles && heroStats.flight.ok ? heroStats.flight.apogee : null;
  const sketch = useMemo(() => flightSketch(heroStats.flight, tumbles), [heroStats.flight, tumbles]);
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
  const [run, setRun] = useState(0);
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
    setRun((n) => n + 1);
    setOutcome('Flying…');
    hero.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const b = btn.getBoundingClientRect();
    const r = btn.querySelector('svg g')?.getBoundingClientRect() ?? b; // the drawn rocket, not the padded box around it
    const cx = r.left + r.width / 2 - b.left, tail = r.bottom - b.top;
    flame.style.cssText = `left:${cx}px;top:${tail - 2}px;width:${Math.max(14, r.width * 0.5)}px;height:${Math.max(40, r.width * 1.6)}px`;
    const puffs = ([...smoke.children] as HTMLElement[]).slice(0, 3);
    puffs.forEach((p, i) => { p.style.cssText = `left:${cx + (i - 1) * r.width * 0.5}px;top:${tail - 6}px;width:${r.width * 0.7}px;height:${r.width * 0.7}px`; });
    hero.classList.add('launching');
    try {
      flame.classList.add('lit');
      await btn.animate(
        [0, -1.5, 1.5, -2, 2, -1, 1, 0].map((x) => ({ transform: `translateX(${x}px)` })),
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
    <div className="home">
      <HomeMargins apogee={heroApogee} sketch={sketch} metric={units === 'metric'} label={heroApogee ? alt(heroApogee) : ''} run={run} pace={pace} height={alt} />
      <header className="home-nav">
        <div className="brand"><BrandMark /> Trajectory</div>
        <nav>
          <button className="link" onClick={() => jump('how')}>How it works</button>
          <button className="link" onClick={() => jump('starters')}>Starter rockets</button>
          <button className="link" onClick={() => go('dashboard')}>Dashboard</button>
          <button className="link" onClick={() => go('templates')}>Templates</button>
          <button className="link" onClick={() => openLibrary('motors')}>Motors</button>
          <button className="link" onClick={() => go('about')}>About</button>
          <button className="link" onClick={() => go('faq')}>Q&amp;A</button>
          <button className="link" onClick={() => go('feedback')}>Feedback</button>
          <button className="link" onClick={() => go('settings')}>Settings</button>
          <AccountButton />
          <button className="btn small" onClick={() => go('intro')} title="Watch the scrolling introduction again">▶ Intro</button>
          <button className="btn small" onClick={toggleDark}>{dark ? 'Light' : 'Dark'}</button>
        </nav>
      </header>

      <section className="hero">
        <div>
          <p className="eyebrow">Free, in your browser, reads and writes OpenRocket files</p>
          <h1>Rocket design, stability and flight simulation</h1>
          <p className="lede">Barrowman stability, a 3-DOF flight simulation with wind and parachutes, {MOTORS.length} motor thrust curves, Monte Carlo landing zones, and parts you can export for 3D printing.</p>
          <p className="vs-note">Its numbers match OpenRocket on 122 test designs. They haven&rsquo;t been checked against real flights, so follow your club&rsquo;s safety code. Not affiliated with OpenRocket. <button className="link" onClick={() => go('validation')}>How it&rsquo;s checked →</button></p>
          <div className="cta">
            <button className="btn primary big" onClick={() => document.getElementById('starters')?.scrollIntoView({ behavior: 'smooth' })}>See the starter rockets ↓</button>
            <button className="btn big" onClick={() => { useDesign.getState().replace(blankRocket()); go('editor'); }}>Start from scratch</button>
            <button className="btn big" onClick={() => { useDesign.getState().replace(buildStarter(STARTERS[1]!)); go('editor'); setTimeout(() => useTour.getState().start(), 400); }}>Take the 2-minute tour</button>
            <button className="btn big" onClick={() => go('templates')}>Browse templates</button>
            <button className="btn big" onClick={() => { showMineNext(); go('templates'); }}>My rockets{myCount ? ` (${myCount})` : ''}</button>
            <ImportButton className="btn big" label="Import from OpenRocket" />
            {!DESKTOP && <a className="btn big" href={WINDOWS_DOWNLOAD} title="A Windows program with its own window that works without internet (117 MB). Windows may say it doesn’t recognise the app: choose More info, then Run anyway.">Download for Windows</a>}
            {!DESKTOP && <a className="btn big" href={MAC_DOWNLOAD} title="A Mac app with its own window that works without internet, for Intel and Apple silicon Macs. The first time, macOS says it can’t check the app: open System Settings, Privacy & Security, and click Open Anyway.">Download for Mac</a>}
            {saved && <button className="link" onClick={() => go('editor')}>Continue my last design →</button>}
          </div>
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
            <div className="fig-cap">Fig. 1 · {heroTitle}</div>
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
          <p>Make the fins smaller or change the motor, then launch it. A badly balanced rocket won&rsquo;t fly straight.</p>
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
          <p className={`tryit-verdict ${verdict.color}`} role="status">{verdict.title}</p>
          <p className="muted small" role="status">{outcome}</p>
          <div className="tryit-actions">
            <button type="button" className="btn primary small" onClick={() => { void launch(); }} disabled={outcome === 'Flying…'}>Launch it</button>
            <button type="button" className="btn small" onClick={() => { useDesign.getState().replace(buildHero()); go('editor'); }}>Open this in the editor</button>
            {changed && <button type="button" className="link" onClick={() => { setFinPct(100); setMotorPick(''); }}>Reset</button>}
          </div>
        </div>
        </div>
      </section>

      <section id="how" className="steps">
        {[
          ['1', 'Start with one that works', 'Pick one that suits your skill and the motors you can buy. Every starter is already stable.'],
          ['2', 'Make it your own', 'Swap the fins, the nose cone, the tube or the motor. The stability and height update as you go.'],
          ['3', 'Check it, then build', 'When the stability light is green, print the parts list and follow your club’s safety code at the field.'],
        ].map(([n, t, b]) => (
          <div key={n} className="step"><div className="num">0{n}</div><h3>{t}</h3><p>{b}</p></div>
        ))}
      </section>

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
      </section>

      <section className="libs">
        <div>
          <h2>Looking for a motor?</h2>
          <p className="muted">Estes tubes, nose cones, fins and parachutes, plus {MOTORS.length} motors with thrust curves. Filter by size and see how high each motor would take your rocket.</p>
          <button className="btn" onClick={() => openLibrary('motors')}>Browse the parts</button>
        </div>
      </section>

      <footer className="home-foot">
        <p><button className="link" onClick={() => go('about')}>About Trajectory</button> · <button className="link" onClick={() => go('faq')}>Questions and answers</button> · <button className="link" onClick={() => go('feedback')}>Send feedback</button> · <button className="link" onClick={() => go('privacy')}>Privacy</button></p>
        <p className="credit"><strong>Created by Alex Daniel Manoj</strong>, a student at Cypress Woods High School. Questions, ideas or bug reports: <a href="mailto:alexdmanoj@gmail.com">alexdmanoj@gmail.com</a>.</p>
        <p><strong>Award:</strong> Houston Local Award for Best Use of Storytelling, NASA Space Apps Challenge 2026. <a href="https://github.com/alexdmanoj/trajectory" target="_blank" rel="noreferrer">Source code on GitHub</a> (GPL-3.0).{!DESKTOP && <> Download the app for <a href={WINDOWS_DOWNLOAD}>Windows</a> or <a href={MAC_DOWNLOAD}>Mac</a>.</>}</p>
        <p><strong>Safety first.</strong> Trajectory gives computational estimates only and is not a substitute for safety review. Always follow the NAR and Tripoli (TRA) safety codes, use a clear launch area, and keep spectators at the safe distance for your motor.</p>
        <p className="muted small">Motor data: ThrustCurve.org. Brand names belong to their owners and are used only to identify compatible parts. Trajectory is not affiliated with them.</p>
      </footer>
    </div>
  );
}
