import { useEffect, useRef, useState } from 'react';
import { STEPS, useTour } from '../store/tour';
import { useUI } from '../store/ui';

interface Box { top: number; left: number; width: number; height: number }

export function Tour() {
  const { active, step, snap, next, back, stop } = useTour();
  const [box, setBox] = useState<Box | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(260);
  const s = STEPS[step];
  const route = useUI((u) => u.route);
  const expected = s?.route ?? 'editor';
  // A step can live on another page (Settings): the tour goes there by itself when the step starts...
  useEffect(() => { if (active && useUI.getState().route !== expected) useUI.getState().go(expected); }, [active, step, expected]);
  // ...but if the person leaves the page of the current step (Home, Templates...) the tour ends, instead of its card floating over another page.
  const lastRoute = useRef(route);
  useEffect(() => { if (active && lastRoute.current === expected && route !== expected) stop(); lastRoute.current = route; }, [route]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!active || !s?.target) { setBox(null); return; }
    let found = 0;
    const measure = () => {
      const el = document.querySelector(s.target!);
      if (!el) { setBox(null); return; }
      let r = el.getBoundingClientRect();
      // bring the highlighted thing into view, for pages that scroll. Only for a moment after it first appears: long enough to win against a
      // page that jumps back to its top as it opens, short enough never to fight the person's own scrolling.
      found ||= performance.now();
      if (performance.now() - found < 500) {
        if (r.top < 60 || r.bottom > window.innerHeight - 20) { el.scrollIntoView({ block: 'center' }); r = el.getBoundingClientRect(); } // jumps at once, so the highlight and the card are measured where the thing really is
      }
      setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    measure();
    const id = setInterval(measure, 100);
    window.addEventListener('resize', measure);
    return () => { clearInterval(id); window.removeEventListener('resize', measure); };
  }, [active, s]);

  useEffect(() => {
    if (!active) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && stop();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [active, stop]);

  useEffect(() => { const h = cardRef.current?.offsetHeight; if (h && Math.abs(h - cardH) > 1) setCardH(h); });

  if (!active || !s) return null;
  void snap;

  const vw = window.innerWidth, vh = window.innerHeight;
  const cardW = Math.min(340, vw - 24);
  let style: React.CSSProperties;
  if (!box) style = { left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: cardW };
  else if (s.place === 'corner' || box.width > vw * 0.7 && box.height > vh * 0.5) style = { right: 24, bottom: 24, width: cardW };
  else if (s.place === 'below' || box.width > vw * 0.55) {
    // under the highlighted thing if the card fits there, otherwise above it, otherwise squeezed in on screen
    const under = box.top + box.height + 14, above = box.top - cardH - 14;
    const top = under + cardH <= vh - 12 ? under : above >= 12 ? above : Math.max(12, vh - cardH - 12);
    style = { left: Math.min(Math.max(box.left + 16, 12), vw - cardW - 12), top, width: cardW };
  } else {
    const right = box.left + box.width + 16 + cardW < vw;
    style = { left: right ? box.left + box.width + 16 : Math.max(box.left - cardW - 16, 12), top: Math.max(12, Math.min(box.top + 8, vh - cardH - 12)), width: cardW };
  }

  const waiting = !!s.action;
  return (
    <div className="tour" role="dialog" aria-label="Interactive tutorial">
      {box && <div className="spot" style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }} />}
      {!box && <div className="tour-dim" />}
      <div className="tour-card" style={style} ref={cardRef}>
        <div className="tour-step">Step {step + 1} of {STEPS.length}</div>
        <h3>{s.title}</h3>
        <p>{s.body}</p>
        {s.joke && <p className="tour-joke">{s.joke}</p>}
        {s.action && <p className="tour-action"><span className="pulse" /> {s.action}</p>}
        <div className="tour-nav">
          <button className="link" onClick={() => stop()}>Skip tour</button>
          <span className="spacer" />
          {step > 0 && <button className="btn small" onClick={back}>Back</button>}
          <button className="btn small primary" onClick={next}>{step === STEPS.length - 1 ? 'Finish' : waiting ? 'Skip step' : 'Next'}</button>
        </div>
        <div className="dots" aria-hidden="true">{STEPS.map((_, i) => <i key={i} className={i === step ? 'on' : i < step ? 'past' : ''} />)}</div>
      </div>
    </div>
  );
}
