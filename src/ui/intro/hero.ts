import { buildStarter, STARTERS } from '../../engine/starters';
import type { Rocket } from '../../engine/model';

/** The rocket the introduction and the standby screen show: the classic sport rocket, with an orange nose so it reads well against the dark. */
export function heroRocket(): Rocket {
  const r = buildStarter(STARTERS[1]!);
  for (const s of r.stages) for (const p of s.components) if (p.type === 'nose') p.color = '#e8470b';
  return r;
}
