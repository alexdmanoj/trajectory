/**
 * The ways to put stability right. Stability comes from two places: the fins (how far back the air pushes) and the weight (how far forward the
 * rocket balances), so the Design Doctor offers both. Each option is the smallest change of its kind that reaches the target, and they are
 * listed with the one that changes the rocket least first. That order is a rule of thumb; the screen shows what each one really does.
 */
import { analyze } from './analysis';
import { flutterCheck } from './checks';
import type { Fix } from './doctor';
import { makeFmt } from './fmt';
import { finSpan, scaleFin, setFinSpan } from './geometry';
import type { BodyTube, FinSet, MassObject, Rocket } from './model';
import type { SimResult } from './sim';
import { tuneStability } from './starters';
import type { UnitSystem } from './units';

interface Option { cost: number; fix: Fix; /** options of a kind worth always showing, so there is a real choice */ keep?: 'weight' | 'length' }

const children = (r: Rocket) => r.stages.flatMap((s) => s.components.flatMap((p) => p.children));
const finOf = (r: Rocket, id: string) => children(r).find((c): c is FinSet => c.type === 'fins' && c.id === id);
const hostOf = (r: Rocket, id: string) => r.stages.flatMap((s) => s.components).find((p): p is BodyTube => p.type === 'tube' && p.children.some((c) => c.id === id));
const noseWeight = (r: Rocket) => r.stages[0]!.components[0]!.children.find((c): c is MassObject => c.type === 'mass');
const marginAfter = (r: Rocket, change: (d: Rocket) => void) => { const d = structuredClone(r); change(d); return analyze(d).margin; };

/** The value nearest `from` (going toward `to`) at which `reached` is true, to a fine step; null when even `to` is not enough. */
function nearest(from: number, to: number, reached: (v: number) => boolean): number | null {
  if (!reached(to)) return null;
  let no = from, yes = to;
  for (let i = 0; i < 14; i++) { const mid = (no + yes) / 2; if (reached(mid)) yes = mid; else no = mid; }
  return yes;
}

/** Round a length to a whole millimetre in the direction of the change, so the label and the part agree. */
const whole = (m: number, up: boolean) => (up ? Math.ceil(m * 1000 - 1e-6) : Math.floor(m * 1000 + 1e-6)) / 1000;

/**
 * At most four, cheapest first. The nose weight and longer-fin choices are never crowded out by several ways of saying "bigger fins":
 * some people would rather not touch the fins, and some cannot make them stick out any further.
 */
function best(options: Option[], most = 4): Fix[] {
  const sorted = options.sort((a, b) => a.cost - b.cost);
  const kept = sorted.slice(0, most);
  for (const kind of ['weight', 'length'] as const) {
    const o = sorted.find((x) => x.keep === kind);
    if (!o || kept.includes(o)) continue;
    for (let i = kept.length - 1; i > 0; i--) if (!kept[i]!.keep) { kept[i] = o; break; }
  }
  return kept.sort((a, b) => a.cost - b.cost).map((o) => o.fix);
}

/**
 * Options for a rocket whose margin is below the minimum: move the push of the air back (fins) or the balance point forward (weight).
 * With a flight to hand, an option whose fins would flutter on it (below `minFlutter`) goes to the bottom of the list.
 */
export function moreStable(r: Rocket, finId: string, units: UnitSystem, target = 1.5, minimum = 1, flight: SimResult | null = null, minFlutter = 1.5): Fix[] {
  const f = makeFmt(units);
  const fin = finOf(r, finId);
  if (!fin) return [];
  const a = analyze(r);
  const host = hostOf(r, finId);
  const dia = a.refDiameter;
  const span = finSpan(fin), root = fin.rootChord;
  const room = (host?.length ?? root * 3) * 0.7; // a root longer than this no longer looks or builds like a fin
  const edit = (change: (x: FinSet) => void) => (d: Rocket) => { const x = finOf(d, finId); if (x) change(x); };
  const options: Option[] = [];

  // further back, when there is room behind them
  const toBack = (x: FinSet) => { x.offset = x.anchor === 'top' && host ? Math.max(host.length - x.rootChord, 0) : 0; };
  const gap = fin.anchor === 'bottom' ? fin.offset : fin.anchor === 'top' && host ? host.length - root - fin.offset : 0;
  if (gap > 0.003 && marginAfter(r, edit(toBack)) >= minimum + 0.1) options.push({ cost: 0.05, fix: { label: `Move the fins ${f.small(gap)} back, to the end of the body`, apply: edit(toBack) } });

  // wider: further out from the body
  const spanMax = span * Math.min(3, Math.max(1.35, (2.5 * dia) / span));
  const s = nearest(span, spanMax, (v) => marginAfter(r, edit((x) => setFinSpan(x, v))) >= target);
  if (s !== null) {
    const to = whole(s, true);
    options.push({ cost: (to / span - 1) * 0.5, fix: { label: `Widen fins: span ${f.small(span)} → ${f.small(to)}`, apply: edit((x) => setFinSpan(x, to)) } });
  }

  // longer: a longer outer edge, swept back. (Lengthening the root toward the nose would not do: the new area is too far forward.)
  if (!fin.shape || fin.shape === 'trapezoid') {
    const tip = fin.tipChord, sweep = fin.sweep;
    const tipMax = Math.max(tip, root * 0.9), sweepMax = Math.max(sweep, root * 1.2 - tipMax); // the back may reach a little past the root
    const at = (t: number) => (x: FinSet) => { x.tipChord = whole(tip + (tipMax - tip) * t, true); x.sweep = whole(sweep + (sweepMax - sweep) * t, true); };
    // it moves stability much less than span does, so it is also offered when it only clears the minimum
    const full = nearest(0, 1, (v) => marginAfter(r, edit(at(v))) >= target);
    const t = full ?? (marginAfter(r, edit(at(1))) >= minimum + 0.05 ? 1 : null);
    if (t !== null && t > 0) {
      const after = structuredClone(fin);
      at(t)(after);
      options.push({ cost: full === null ? 0.6 : t * 0.35, keep: 'length', fix: { label: `Longer fin tips${after.sweep > sweep + 0.001 ? ', swept back' : ''}: ${f.small(tip)} → ${f.small(after.tipChord)}`, apply: edit(at(t)) } });
    }
  }

  // both: the same shape, bigger
  const kMax = Math.min(2.2, Math.max(1.35, (2.5 * dia) / span), Math.max(room / root, 1));
  const k = kMax > 1 ? nearest(1, kMax, (v) => marginAfter(r, edit((x) => scaleFin(x, v))) >= target) : null;
  if (k !== null) {
    const pct = Math.ceil((k - 1) * 100);
    options.push({ cost: (pct / 100) * 0.65, fix: { label: `Wider and longer fins: span ${f.small(span * (1 + pct / 100))}, root ${f.small(root * (1 + pct / 100))}`, apply: edit((x) => scaleFin(x, 1 + pct / 100)) } });
  }

  // one more fin
  if (fin.count < 4 && marginAfter(r, edit((x) => { x.count += 1; })) >= Math.min(target, minimum + 0.2)) {
    const n = fin.count + 1;
    options.push({ cost: 0.3, fix: { label: `Use ${n} fins instead of ${fin.count}`, apply: edit((x) => { x.count = n; }) } });
  }

  // weight in the nose
  const hasNose = r.stages[0]!.components[0]!.type === 'nose';
  const weighted = structuredClone(r);
  if (hasNose) tuneStability(weighted, target);
  const extra = hasNose ? analyze(weighted).mass - a.mass : 0;
  const weightWorks = extra > 0 && analyze(weighted).margin >= target - 0.1;
  // weight costs height and makes the landing harder, so it is only suggested first when the fins would have to grow a lot
  if (weightWorks) options.push({ cost: (extra / a.mass) * 1.5 + 0.1, keep: 'weight', fix: { label: `Add ${f.mass(extra)} nose weight`, apply: (d) => tuneStability(d, target) } });

  // a bit of each, when neither alone is a small change
  if (hasNose && Math.min(...options.map((o) => o.cost), Infinity) > 0.45) {
    const wider = whole(span * Math.min(1.4, spanMax / span), true);
    const both = (d: Rocket) => { edit((x) => setFinSpan(x, wider))(d); if (analyze(d).margin < target) tuneStability(d, target); };
    const mixed = structuredClone(r);
    both(mixed);
    const added = analyze(mixed).mass - a.mass;
    if (analyze(mixed).margin >= target - 0.1 && added > 0 && (!weightWorks || added < extra * 0.8)) {
      options.push({ cost: (wider / span - 1) * 0.5 + (added / a.mass) * 1.5, fix: { label: `Widen fins to ${f.small(wider)} and add ${f.mass(added)} weight`, apply: both } });
    }
  }

  // do not lead with a change that trades one danger for another
  if (flight?.ok) {
    const flutter = (d: Rocket) => Math.min(...flutterCheck(d, flight).map((x) => x.minMargin));
    if (flutter(r) >= minFlutter) for (const o of options) {
      const d = structuredClone(r);
      o.fix.apply!(d);
      if (flutter(d) < minFlutter) o.cost += 2;
    }
  }

  // nothing sensible reaches the target: offer the large change rather than none
  if (!options.length) {
    const big = nearest(1, 8, (v) => marginAfter(r, edit((x) => scaleFin(x, v))) >= minimum * 1.5);
    if (big !== null) options.push({ cost: 1, fix: { label: `Make the whole fin ${Math.ceil((big - 1) * 100)}% bigger`, apply: edit((x) => scaleFin(x, big)) } });
  }
  return best(options);
}

/** Options for a rocket whose margin is far above the maximum: it turns into the wind, so shrink the fins or take weight out of the nose. */
export function lessStable(r: Rocket, finId: string, units: UnitSystem, target = 2): Fix[] {
  const f = makeFmt(units);
  const fin = finOf(r, finId);
  if (!fin) return [];
  const span = finSpan(fin), root = fin.rootChord;
  const edit = (change: (x: FinSet) => void) => (d: Rocket) => { const x = finOf(d, finId); if (x) change(x); };
  const reached = (change: (d: Rocket) => void) => marginAfter(r, change) <= target;
  const options: Option[] = [];

  const s = nearest(span, span * 0.4, (v) => reached(edit((x) => setFinSpan(x, v))));
  if (s !== null) {
    const to = whole(s, false);
    options.push({ cost: (1 - to / span) * 0.5, fix: { label: `Narrow fins: span ${f.small(span)} → ${f.small(to)}`, apply: edit((x) => setFinSpan(x, to)) } });
  }
  if ((!fin.shape || fin.shape === 'trapezoid') && fin.tipChord > 0) {
    const tip = fin.tipChord, sweep = fin.sweep;
    const at = (t: number) => (x: FinSet) => { x.tipChord = whole(tip * (1 - 0.7 * t), false); x.sweep = whole(sweep * (1 - 0.7 * t), false); };
    const t = nearest(0, 1, (v) => reached(edit(at(v))));
    if (t !== null && t > 0) {
      const after = structuredClone(fin);
      at(t)(after);
      options.push({ cost: t * 0.4, fix: { label: `Shorten the fin tips: ${f.small(tip)} → ${f.small(after.tipChord)}`, apply: edit(at(t)) } });
    }
  }
  const k = nearest(1, 0.4, (v) => reached(edit((x) => scaleFin(x, v))));
  if (k !== null) {
    const pct = Math.ceil((1 - k) * 100);
    options.push({ cost: (pct / 100) * 0.65, fix: { label: `Narrower and shorter fins: span ${f.small(span * (1 - pct / 100))}, root ${f.small(root * (1 - pct / 100))}`, apply: edit((x) => scaleFin(x, 1 - pct / 100)) } });
  }
  const weight = noseWeight(r);
  if (weight && weight.mass > 0) {
    const set = (m: number) => (d: Rocket) => { const w = noseWeight(d); if (w) w.mass = m; };
    const m = nearest(weight.mass, 0, (v) => reached(set(v)));
    // taking weight out costs nothing in flight, so it comes first when it is enough on its own
    if (m !== null) options.push({ cost: 0.05, keep: 'weight', fix: { label: `Remove ${f.mass(weight.mass - m)} of nose weight`, apply: set(m) } });
  }
  if (!options.length) options.push({ cost: 1, fix: { label: `Shrink fins to ${target.toFixed(1)} cal`, apply: (d) => tuneStability(d, target) } });
  return best(options);
}

/** For fins just added to a bare rocket: reach the target by widening them first, and use nose weight only for what is left. */
export function settleNewFins(r: Rocket, finId: string, target = 1.6): void {
  const fin = finOf(r, finId);
  if (!fin) return;
  if (analyze(r).margin < target) {
    const span = finSpan(fin), max = Math.max(span, analyze(r).refDiameter * 2.5);
    const s = nearest(span, max, (v) => marginAfter(r, (d) => setFinSpan(finOf(d, finId)!, v)) >= target);
    setFinSpan(fin, s !== null ? whole(s, true) : max);
  }
  if (analyze(r).margin < target - 0.02 || analyze(r).margin > target * 1.5) tuneStability(r, target);
}
