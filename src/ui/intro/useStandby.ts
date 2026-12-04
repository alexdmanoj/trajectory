import { useEffect, useState } from 'react';
import { useSettings } from '../../store/settings';

export const STANDBY_MS = 5 * 60 * 1000;

/**
 * True once nobody has touched the page for five minutes (and the setting is on).
 * `paused` holds it off, e.g. while the introduction itself is on screen.
 */
export function useStandby(paused: boolean): [boolean, () => void] {
  const enabled = useSettings((s) => s.standby);
  const [on, setOn] = useState(false);
  const [round, setRound] = useState(0); // bumped on waking, so the countdown starts again

  useEffect(() => {
    if (!enabled || paused) { setOn(false); return; }
    let timer = 0;
    const arm = () => { window.clearTimeout(timer); timer = window.setTimeout(() => setOn(true), STANDBY_MS); };
    const touch = () => { if (!document.querySelector('.standby')) arm(); };
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
    for (const e of events) window.addEventListener(e, touch, { passive: true, capture: true });
    arm();
    return () => { window.clearTimeout(timer); for (const e of events) window.removeEventListener(e, touch, true); };
  }, [enabled, paused, round]);

  return [on, () => { setOn(false); setRound((n) => n + 1); }];
}
