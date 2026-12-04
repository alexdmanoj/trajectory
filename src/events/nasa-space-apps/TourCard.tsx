import { useEffect, useRef, useState } from 'react';
import { useTour } from '../../store/tour';
import { useUI } from '../../store/ui';
import { useNasa } from './store';
import { STEPS, useTutorial } from './tutorial';

interface Box { top: number; left: number; width: number; height: number }

/** A guided tour of NASA Mission Mode: it points at each part of the screen and says in plain words what it is for. */
export function Tutorial() {
  const { active, step, next, back, stop } = useTutorial();
  const mode = useNasa((s) => s.mode);
  const route = useUI((u) => u.route);
  const appTour = useTour((t) => t.active);
  const [box, setBox] = useState<Box | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(240);
  const s = STEPS[step];

  // starting the app's own tour ends this one, so there are never two cards on screen
  useEffect(() => { if (active && appTour) stop(); }, [active, appTour, stop]);

  // The tour lives in the editor, in NASA Mission Mode: leaving either ends it.
  useEffect(() => { if (active && (mode !== 'mission' || (route !== 'editor' && route !== 'intro'))) stop(); }, [active, mode, route, stop]);

  useEffect(() => {
    if (!active || !s?.target) { setBox(null); return; }
    const measure = () => {
      const el = document.querySelector(s.target!);
      if (!el) { setBox(null); return; }
      const r = el.getBoundingClientRect();
      setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    measure();
    const id = setInterval(measure, 120);
    window.addEventListener('resize', measure);
    return () => { clearInterval(id); window.removeEventListener('resize', measure); };
  }, [active, s]);

  useEffect(() => {
    if (!active) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') stop(); else if (e.key === 'ArrowRight') next(); else if (e.key === 'ArrowLeft') back(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [active, stop, next, back]);

  useEffect(() => { const h = cardRef.current?.offsetHeight; if (h && Math.abs(h - cardH) > 1) setCardH(h); });

  if (!active || !s) return null;
  const vw = window.innerWidth, vh = window.innerHeight;
  const cardW = Math.min(350, vw - 24);
  let style: React.CSSProperties;
  if (!box) style = { left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: cardW };
  else {
    const right = box.left + box.width + 16 + cardW < vw;
    const left = right ? box.left + box.width + 16 : Math.max(box.left - cardW - 16, 12);
    // a target as wide as the screen leaves no room beside it: sit under it, or in a corner
    style = box.width > vw * 0.6 ? { right: 24, bottom: 24, width: cardW } : { left, top: Math.max(12, Math.min(box.top, vh - cardH - 12)), width: cardW };
  }

  return (
    <div className="tour nasa-tour" role="dialog" aria-label="NASA Mission Mode tutorial">
      {box && <div className="spot" style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }} />}
      {!box && <div className="tour-dim" />}
      <div className="tour-card" style={style} ref={cardRef}>
        <div className="tour-step">How to play · {step + 1} of {STEPS.length}</div>
        <h3>{s.title}</h3>
        <p>{s.body}</p>
        {s.tip && <p className="tour-joke">{s.tip}</p>}
        {s.tryIt && <p><button className="btn small primary" onClick={s.tryIt.run}>{s.tryIt.label}</button></p>}
        <div className="tour-nav">
          <button className="link" onClick={stop}>Skip</button>
          <span className="spacer" />
          {step > 0 && <button className="btn small" onClick={back}>Back</button>}
          <button className="btn small primary" onClick={next}>{step === STEPS.length - 1 ? 'Got it' : 'Next'}</button>
        </div>
        <div className="dots" aria-hidden="true">{STEPS.map((_, i) => <i key={i} className={i === step ? 'on' : i < step ? 'past' : ''} />)}</div>
      </div>
    </div>
  );
}
