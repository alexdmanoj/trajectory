import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useTemplates, showMineNext } from '../store/templates';
import { MOTORS } from '../engine/motors';
import { analyze } from '../engine/analysis';
import { DEFAULT_FLIGHT, simulateAscent } from '../engine/flight';
import { blankRocket, buildStarter, STARTERS, type Starter } from '../engine/starters';
import { EXAMPLES } from '../engine/examples';
import { motorMounts } from '../engine/model';
import { useDesign } from '../store/design';
import { useSettings } from '../store/settings';
import { useTour } from '../store/tour';
import { useUI } from '../store/ui';
import { ImportButton } from './ImportDialog';
import { RocketSilhouette } from './Silhouette';
import { StarterCardSkeleton } from './Skeleton';
import type { Rocket } from '../engine/model';

const KEY = 'liftoff.design.v1';
const motorName = (r: import('../engine/model').Rocket) => {
  const names = [...new Set(motorMounts(r).map((m) => m.mount.designation))];
  return names.length ? names.join(' + ') : '—';
};
const hasSaved = () => { try { return !!localStorage.getItem(KEY); } catch { return false; } };

const SHOTS: Array<[string, string, string]> = [
  ['editor', 'Edit any part', 'Click a part and change its size, material or position. The numbers along the top update as you type.'],
  ['3d', 'Look at it in 3D', 'Drag to turn it around and check the shape from every side.'],
  ['library', 'Pick a real motor', 'Filter the motor list to the ones that fit your tube, then see the thrust curve before you choose.'],
  ['flight', 'Watch the flight', 'Play back the predicted launch with live speed, height and stability.'],
];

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
  const units = useSettings((s) => s.units);
  const dark = useSettings((s) => s.dark);
  const toggleDark = useSettings((s) => s.toggleDark);
  const saved = hasSaved();

  const heroRocket = useMemo(() => buildStarter(STARTERS[1]!), []);
  const heroTitle = STARTERS[1]!.title;
  const heroStats = useMemo(() => {
    const a = analyze(heroRocket);
    const sim = simulateAscent(heroRocket, { ...DEFAULT_FLIGHT, apogeeOnly: true });
    return { length: a.length, margin: a.margin, apogee: sim.ok ? sim.apogee : null };
  }, [heroRocket]);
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

  const open = (s: Starter, r = buildStarter(s)) => { useDesign.getState().replace(r); go('editor'); };
  const alt = (m: number) => (units === 'metric' ? `${Math.round(m)} m` : `${Math.round(m * 3.28084)} ft`);

  return (
    <div className="home">
      <header className="home-nav">
        <div className="brand"><span className="mark" aria-hidden="true">▲</span> Trajectory</div>
        <nav>
          <button className="link" onClick={() => jump('how')}>How it works</button>
          <button className="link" onClick={() => jump('starters')}>Starter rockets</button>
          <button className="link" onClick={() => go('templates')}>Templates</button>
          <button className="link" onClick={() => openLibrary('motors')}>Motors</button>
          <button className="link" onClick={() => go('settings')}>Settings</button>
          <button className="btn small" onClick={toggleDark}>{dark ? 'Light' : 'Dark'}</button>
        </nav>
      </header>

      <section className="hero">
        <div>
          <p className="eyebrow">A free OpenRocket alternative that runs in your browser</p>
          <h1>Design your rocket.<br />See if it <em>flies</em><br />before you build it.</h1>
          <p className="lede">Change the fins, the nose cone or the motor and see straight away whether it&rsquo;s stable and about how high it goes. Comes with {MOTORS.length} real motors from Estes, AeroTech, Cesaroni and others. Nothing to install.</p>
          <p className="vs-note">Its numbers match OpenRocket on 122 test designs. They haven&rsquo;t been checked against real flights, so follow your club&rsquo;s safety code. Not affiliated with OpenRocket.</p>
          <div className="cta">
            <button className="btn primary big" onClick={() => document.getElementById('starters')?.scrollIntoView({ behavior: 'smooth' })}>Pick a starter rocket ↓</button>
            <button className="btn big" onClick={() => { useDesign.getState().replace(blankRocket()); go('editor'); }}>Start from scratch</button>
            <button className="btn big" onClick={() => { useDesign.getState().replace(buildStarter(STARTERS[1]!)); go('editor'); setTimeout(() => useTour.getState().start(), 400); }}>Take the 2-minute tour</button>
            <button className="btn big" onClick={() => go('templates')}>Browse templates</button>
            <button className="btn big" onClick={() => { showMineNext(); go('templates'); }}>My rockets{myCount ? ` (${myCount})` : ''}</button>
            <ImportButton className="btn big" label="Import from OpenRocket" />
            {saved && <button className="link" onClick={() => go('editor')}>Continue my last design →</button>}
          </div>
        </div>
        <figure className="hero-art" aria-label={`${heroTitle}: a starter rocket`}>
          <i className="corner tl" /><i className="corner tr" /><i className="corner bl" /><i className="corner br" />
          <div className="fig" aria-hidden="true"><RocketSilhouette rocket={heroRocket} /></div>
          <div>
            <div className="fig-cap">Fig. 1 · {heroTitle}</div>
            <dl className="titleblock">
              <div><dt>Length</dt><dd>{units === 'metric' ? `${Math.round(heroStats.length * 1000)} mm` : `${(heroStats.length * 39.37).toFixed(1)} in`}</dd></div>
              <div><dt>Margin</dt><dd>{heroStats.margin.toFixed(2)} cal</dd></div>
              <div><dt>Apogee</dt><dd>{heroStats.apogee ? alt(heroStats.apogee) : '—'}</dd></div>
              <div><dt>Motor</dt><dd>{motorName(heroRocket)}</dd></div>
            </dl>
          </div>
        </figure>
      </section>

      <section id="how" className="steps">
        {[
          ['1', 'Start from a rocket', 'Pick one that suits your skill and the motors you can buy. Every starter is already stable.'],
          ['2', 'Change what you like', 'Swap the fins, the nose cone, the tube or the motor. The stability and height update as you go.'],
          ['3', 'Check it, then build it', 'When the stability light is green, print the parts list and follow your club’s safety code at the field.'],
        ].map(([n, t, b]) => (
          <div key={n} className="step"><div className="num">0{n}</div><h3>{t}</h3><p>{b}</p></div>
        ))}
      </section>

      <section id="inside" className="shots">
        <h2>Here&rsquo;s what building one looks like</h2>
        <p className="muted">Real screenshots from the app, using the Classic sport rocket.</p>
        <div className="shot-grid">
          {SHOTS.map(([file, title, text]) => (
            <figure key={file} className="shot">
              <div className="shot-frame"><div className="shot-bar" aria-hidden="true"><i /><i /><i /></div><img src={`${import.meta.env.BASE_URL}shots/${file}.webp`} alt={`${title}: a screenshot of Trajectory`} width={1600} height={1000} loading="lazy" decoding="async" /></div>
              <figcaption><strong>{title}</strong><span>{text}</span></figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section id="starters" className="starters">
        <h2>Start from a rocket that works</h2>
        <p className="muted">Open any of these and change it. Heights assume no wind and a 1 m launch rail.</p>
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
          <h2>Real parts and real motors</h2>
          <p className="muted">Estes tubes, nose cones, fins and parachutes, plus {MOTORS.length} motors with thrust curves. Filter by size and see how high each motor would take your rocket.</p>
          <button className="btn" onClick={() => openLibrary('motors')}>Browse the parts</button>
        </div>
      </section>

      <footer className="home-foot">
        <p><strong>Safety first.</strong> Trajectory gives computational estimates only and is not a substitute for safety review. Always follow the NAR and Tripoli (TRA) safety codes, use a clear launch area, and keep spectators at the safe distance for your motor.</p>
        <p className="muted small">Motor data: ThrustCurve.org. Brand names belong to their owners and are used only to identify compatible parts. Trajectory is not affiliated with them.</p>
      </footer>
    </div>
  );
}
