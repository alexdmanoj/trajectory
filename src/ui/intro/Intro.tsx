import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { analyze } from '../../engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight } from '../../engine/flight';
import { MOTORS } from '../../engine/motors';
import { toDisplay, unitSymbol } from '../../engine/units';
import { markIntroSeen } from '../../store/intro';
import { useSettings } from '../../store/settings';
import { useUI } from '../../store/ui';
import { RocketSilhouette } from '../Silhouette';
import { hasWebGL, isCalm, LAUNCH_SECONDS, live } from './shared';
import { startBloom } from './bloom';
import { heroRocket } from './hero';
import { CHAPTERS, chapterOpacity, frameAt, LAUNCH_AT, progressToScroll, scrollToProgress, smooth } from './timeline';

const IntroScene = lazy(() => import('./IntroScene'));

/** If the 3D scene cannot start (no graphics support, a lost context), show the drawn rocket instead and keep the page working. */
class SceneGuard extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: Error) { console.error('The intro scene could not start:', e); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

const WIND_MS = 6.7056; // 15 mph

function useNarrow(): boolean {
  const q = '(max-width: 760px), (max-aspect-ratio: 4/5)';
  const [n, setN] = useState(() => window.matchMedia(q).matches);
  useEffect(() => { const m = window.matchMedia(q); const h = () => setN(m.matches); m.addEventListener('change', h); return () => m.removeEventListener('change', h); }, []);
  return n;
}

export default function Intro() {
  const go = useUI((s) => s.go);
  const units = useSettings((s) => s.units);
  const narrow = useNarrow();
  const rocket = useMemo(heroRocket, []);

  // the figures quoted in the words are the app's own results for this rocket
  const facts = useMemo(() => {
    const an = analyze(rocket);
    const calm = simulateFlight(rocket, DEFAULT_FLIGHT);
    const windy = simulateFlight(rocket, { ...DEFAULT_FLIGHT, windSpeed: WIND_MS });
    const n = calm.t.length;
    const step = Math.max(1, Math.floor(n / 90));
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < n; i += step) pts.push([calm.t[i]!, calm.alt[i]!]);
    if (n) pts.push([calm.t[n - 1]!, calm.alt[n - 1]!]);
    const tMax = Math.max(...pts.map((p) => p[0]), 1), aMax = Math.max(...pts.map((p) => p[1]), 1);
    const sx = (t: number) => 14 + (t / tMax) * 292, sy = (a: number) => 132 - (a / aMax) * 112;
    const d = pts.map(([t, a], i) => `${i ? 'L' : 'M'}${sx(t).toFixed(1)} ${sy(a).toFixed(1)}`).join(' ');
    return {
      margin: an.margin, ok: calm.ok, apogee: calm.apogee, maxV: calm.maxVelocity, flightTime: calm.flightTime, drift: windy.ok ? windy.drift : 0,
      path: d, peak: { x: sx(calm.apogeeTime), y: sy(calm.apogee) },
    };
  }, [rocket]);

  const len = (m: number) => (units === 'metric' ? `${Math.round(m).toLocaleString()} m` : `${Math.round(m * 3.28084).toLocaleString()} ft`);
  const spd = (v: number) => `${Math.round(toDisplay(v, 'velocity', units)).toLocaleString()} ${unitSymbol('velocity', units)}`;
  const windLabel = units === 'metric' ? `${Math.round(WIND_MS)} m/s` : '15 mph';

  const page = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const els = useRef<Record<string, HTMLElement | null>>({});
  const curve = useRef<SVGPathElement>(null);
  const peak = useRef<SVGGElement>(null);
  const cue = useRef<HTMLDivElement>(null);
  const word = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [sceneUp, setSceneUp] = useState(false);
  const [launched, setLaunched] = useState(false);
  const [fading, setFading] = useState(false);
  const started = useRef(false);
  const timers = useRef<number[]>([]);

  const finish = useCallback(() => {
    markIntroSeen();
    document.documentElement.classList.remove('intro-lock');
    window.scrollTo(0, 0);
    startBloom();
    go('home');
  }, [go]);

  const launch = useCallback(() => {
    if (started.current) return;
    started.current = true;
    live.launchedAt = performance.now();
    document.documentElement.classList.add('intro-lock');
    setLaunched(true);
    const total = (live.calm ? 0.8 : LAUNCH_SECONDS) * 1000;
    timers.current.push(window.setTimeout(() => setFading(true), total - 650), window.setTimeout(finish, total));
  }, [finish]);

  // no graphics support: skip the introduction rather than show a page with nothing in it
  useEffect(() => { if (!hasWebGL()) finish(); }, [finish]);

  useEffect(() => {
    window.scrollTo(0, 0);
    live.target = 0; live.eased = 0; live.launchedAt = 0; live.px = 0; live.py = 0;
    live.calm = isCalm();

    const update = () => {
      const el = page.current;
      if (!el || started.current) return; // once launched the story is over: locking the page scroll must not wind it back
      const r = el.getBoundingClientRect();
      const max = r.height - window.innerHeight;
      live.target = max > 0 ? scrollToProgress(-r.top / max) : 0;
    };
    const point = (e: PointerEvent) => { live.px = (e.clientX / window.innerWidth) * 2 - 1; live.py = (e.clientY / window.innerHeight) * 2 - 1; };
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    window.addEventListener('pointermove', point, { passive: true });
    update();

    let raf = 0, last = performance.now(), shown = -1;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      live.calm = isCalm();
      if (started.current) { /* launched: hold the final frame */ }
      else if (live.calm) live.eased = live.target;
      else {
        // ease toward the scroll position, but never faster than the story can be followed (slower still near the end)
        const step = (live.target - live.eased) * (1 - Math.exp(-dt * 5.5));
        const cap = (live.eased > 0.9 ? 0.05 : 0.22) * dt;
        live.eased += Math.max(-cap, Math.min(cap, step));
      }
      if (Math.abs(live.target - live.eased) < 1e-4) live.eased = live.target;
      const p = live.eased;

      for (const c of CHAPTERS) {
        const el = els.current[c.id];
        if (!el) continue;
        const o = chapterOpacity(c, p);
        const dir = p < (c.from + c.to) / 2 ? 1 : -1; // arrives from below, leaves upward
        el.style.opacity = o.toFixed(3);
        el.style.transform = live.calm ? 'none' : `translateY(${(dir * (1 - o) * 26).toFixed(1)}px)`;
        el.style.visibility = o < 0.01 ? 'hidden' : 'visible';
      }
      let idx = 0;
      CHAPTERS.forEach((c, i) => { if (p >= c.from - 0.012) idx = i; });
      if (idx !== shown) { shown = idx; setActive(idx); }

      const f = frameAt(p);
      if (curve.current) curve.current.style.strokeDashoffset = String(1 - f.draw);
      if (peak.current) peak.current.style.opacity = String(smooth(0.9, 1, f.draw));
      if (cue.current) cue.current.style.opacity = String(1 - smooth(0, 0.03, p));
      if (word.current) word.current.style.opacity = String(1 - smooth(0, 0.1, p));
      if (stage.current) stage.current.style.setProperty('--pad', f.pad.toFixed(3));

      if (live.target >= LAUNCH_AT && p >= LAUNCH_AT - 0.002) launch();
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('pointermove', point);
      timers.current.forEach(clearTimeout);
      timers.current = [];
      document.documentElement.classList.remove('intro-lock');
      live.launchedAt = 0;
    };
  }, [launch]);

  const toChapter = (i: number) => {
    const c = CHAPTERS[i]!;
    const el = page.current;
    if (!el) return;
    const max = el.offsetHeight - window.innerHeight;
    const mid = c.id === 'ready' ? 0.97 : c.id === 'hero' ? 0 : (c.from + c.to) / 2;
    window.scrollTo({ top: el.offsetTop + max * progressToScroll(mid), behavior: live.calm ? 'auto' : 'smooth' });
  };

  const ch = (id: string) => (el: HTMLElement | null) => { els.current[id] = el; };

  return (
    <div className={`scrollintro${launched ? ' launched' : ''}${fading ? ' fading' : ''}${sceneUp ? ' up' : ''}`} ref={page}>
      <div className="intro-stage" ref={stage}>
        <div className="intro-sky" aria-hidden="true" />
        <div className="intro-word" ref={word} aria-hidden="true">TRAJECTORY</div>

        <SceneGuard fallback={<div className="intro-fallback" aria-hidden="true"><RocketSilhouette rocket={rocket} /></div>}>
          <Suspense fallback={null}>
            <IntroScene rocket={rocket} narrow={narrow} onReady={() => setSceneUp(true)} />
          </Suspense>
        </SceneGuard>

        <header className="intro-top">
          <div className="brand"><span className="mark" aria-hidden="true">▲</span> Trajectory</div>
          <button className="intro-skip" onClick={finish}>Skip intro <span aria-hidden="true">→</span></button>
        </header>

        <section className="intro-ch bottom hero" ref={ch('hero')} aria-label="Welcome">
          <div className="intro-in">
            <p className="intro-eyebrow">A free rocket designer, in your browser</p>
            <h1>Design your rocket.<br />See if it flies before you build it.</h1>
          </div>
        </section>

        <section className="intro-ch left" ref={ch('design')} aria-label="Design">
          <div className="intro-in">
            <p className="intro-eyebrow">01 · Design</p>
            <h2>Every part is yours to change</h2>
            <p>Nose cone, tube, fins, motor. Swap any of them and the height and the stability update as you type.</p>
            <ul className="intro-chips"><li>{MOTORS.length} real motors</li><li>Estes, AeroTech, Cesaroni and more</li></ul>
          </div>
        </section>

        <section className="intro-ch right" ref={ch('stable')} aria-label="Stability">
          <div className="intro-in">
            <p className="intro-eyebrow">02 · Stability</p>
            <h2>Two dots decide if it flies straight</h2>
            <p>The white dot is where it balances. The orange dot is where the air pushes on it. Keep the orange one behind the white one and it flies true.</p>
            <dl className="intro-read"><div><dt>Margin</dt><dd>{facts.margin.toFixed(1)} calibers</dd></div><div><dt>Verdict</dt><dd>{facts.margin >= 1 ? 'Stable' : 'Needs work'}</dd></div></dl>
          </div>
        </section>

        <section className="intro-ch left" ref={ch('flight')} aria-label="Flight">
          <div className="intro-in">
            <p className="intro-eyebrow">03 · Flight</p>
            <h2>See how high it goes</h2>
            <p>Thrust, drag, weight and the parachute, worked out second by second.</p>
            <svg className="intro-chart" viewBox="0 0 320 150" role="img" aria-label="Height against time for the rocket">
              <line x1="14" y1="132" x2="306" y2="132" className="ax" />
              <line x1="14" y1="16" x2="14" y2="132" className="ax" />
              <path d={facts.path} pathLength={1} className="line" ref={curve} style={{ strokeDasharray: 1, strokeDashoffset: 1 }} />
              <g ref={peak} style={{ opacity: 0 }}><circle cx={facts.peak.x} cy={facts.peak.y} r="3.5" className="dot" /><text x={facts.peak.x + 8} y={facts.peak.y - 6} className="cap">{len(facts.apogee)}</text></g>
              <text x="306" y="146" textAnchor="end" className="cap">time</text>
            </svg>
            <dl className="intro-read"><div><dt>Height</dt><dd>{facts.ok ? len(facts.apogee) : '—'}</dd></div><div><dt>Top speed</dt><dd>{facts.ok ? spd(facts.maxV) : '—'}</dd></div><div><dt>In the air</dt><dd>{facts.ok ? `${Math.round(facts.flightTime)} s` : '—'}</dd></div></dl>
          </div>
        </section>

        <section className="intro-ch right" ref={ch('wind')} aria-label="Wind">
          <div className="intro-in">
            <p className="intro-eyebrow">04 · Wind</p>
            <h2>Add wind and watch it drift</h2>
            <p>In a {windLabel} wind this one leans into the breeze and lands about {len(facts.drift)} from the pad. Set your own wind, field height and temperature.</p>
          </div>
        </section>

        <section className="intro-ch bottom" ref={ch('print')} aria-label="Build">
          <div className="intro-in">
            <p className="intro-eyebrow">05 · Build</p>
            <h2>Then build it</h2>
            <p>Get the parts list, full-size fin templates and a print-ready file for your 3D printer.</p>
          </div>
        </section>

        <section className="intro-ch left" ref={ch('kit')} aria-label="3D-print kit">
          <div className="intro-in">
            <p className="intro-eyebrow">06 · 3D-print kit</p>
            <h2>Or print the whole rocket</h2>
            <p>One click makes a ready-to-print kit: every part standing on the plate, the way it prints. No supports, no couplers to glue.</p>
            <svg className="intro-kit" viewBox="0 0 320 130" role="img" aria-label="The print kit on the plate: nose cone, body tube, fin can, launch lug and motor cap, all standing up">
              <path d="M8 118 L312 118" className="ax" />
              <path d="M34 116 L34 104 L56 104 L56 116 Z M30 104 C30 70 38 40 45 22 C52 40 60 70 60 104 Z" className="kit-part" />
              <rect x="80" y="40" width="30" height="76" rx="2" className="kit-part" /><ellipse cx="95" cy="40" rx="15" ry="4" className="kit-hole" />
              <path d="M150 116 L150 28 L180 28 L180 116 Z M150 116 L150 82 L128 112 L128 118 Z M180 116 L180 82 L202 112 L202 118 Z" className="kit-part" />
              <rect x="153" y="18" width="24" height="10" rx="1.5" className="kit-part" /><rect x="162" y="20" width="6" height="6" className="kit-hole" />
              <rect x="222" y="92" width="8" height="24" rx="1.5" className="kit-part" />
              <rect x="248" y="96" width="44" height="20" rx="3" className="kit-part" /><path d="M250 102 H290 M250 108 H290" className="kit-thread" />
            </svg>
            <ul className="intro-chips"><li>One STL file</li><li>Twist-lock joints</li><li>Screw-on motor cap</li><li>Launch lug built in</li><li>Your name in raised letters</li></ul>
          </div>
        </section>

        <section className="intro-ch left ready" ref={ch('ready')} aria-label="Launch">
          <div className="intro-in">
            <p className="intro-eyebrow">Ready when you are</p>
            <h2>Keep scrolling to launch</h2>
            <button className="btn primary big intro-go" onClick={() => { const el = page.current; if (el) window.scrollTo({ top: el.offsetTop + el.offsetHeight, behavior: live.calm ? 'auto' : 'smooth' }); }}>Launch ▲</button>
            <p className="intro-fine">Estimates only. Follow your club&rsquo;s safety code at the field.</p>
          </div>
        </section>

        <div className="intro-cue" ref={cue} aria-hidden="true"><span>Scroll</span><i /></div>

        <nav className="intro-rail" aria-label="Sections">
          {CHAPTERS.map((c, i) => <button key={c.id} className={i === active ? 'on' : ''} onClick={() => toChapter(i)} aria-label={c.label} aria-current={i === active ? 'step' : undefined}><span>{c.label}</span></button>)}
        </nav>

        <div className="intro-fade" aria-hidden="true" />
      </div>
    </div>
  );
}
