import { designGap } from './strapon';
import { isBuiltMotor } from './customMotor';
import { analyze } from './analysis';
import { makeComponent, motorMounts, recoveryCdA, type BodyTube, type FinSet, type MassObject, type Parachute, type Rocket } from './model';
import { configurations, finalConfiguration, planStaging } from './staging';
import type { SimResult } from './sim';
import { chuteForDescent, descentRate, descentRateCdA } from './recovery';
import { lessStable, moreStable, settleNewFins } from './stabilityFixes';
import { flutterCheck, thicknessForFlutter } from './checks';
import { DEFAULT_THRESHOLDS, type Thresholds } from './thresholds';
import { bayChecks, bayOf, bayPower, bayParts, makeRoomForBay, NO_SWITCH_EXTRA, reweighBay, steeredFins, trimAngle } from './electronics';
import { wingOf } from './glider';
import { glideIssues, podFix } from './gliderdoctor';
import { fitLander, kitProp, kitPush, landerOf, propForPush, pushForProp, realPush } from './lander';
import { makeFmt } from './fmt';
import { DEFAULT_FLIGHT, simulateFlight } from './flight';
import { liftOf, strongerEstes } from './liftLimits';
import { applyMotor, getMotor } from './motors';
import { canChecks, canChuteFor, canSatsOf, canSpace, makeRoomForCan } from './cansat';
import { formatWithUnit, type UnitSystem } from './units';

export interface Fix { label: string; apply?: (r: Rocket) => void; ui?: 'motors' }
export interface Issue { id: string; severity: 'error' | 'warn' | 'info' | 'ok'; title: string; detail: string; fixes?: Fix[]; /** the part (or stage) the finding is about, so the screen can point at it */ partId?: string }

const children = (r: Rocket) => r.stages.flatMap((s) => s.components.flatMap((p) => p.children));
const mainTube = (r: Rocket) => r.stages.flatMap((s) => s.components).find((p): p is BodyTube => p.type === 'tube');
/** The part at the front; none in a design with every part deleted. */
const noseOf = (r: Rocket) => r.stages[0]?.components[0];

export { chuteForDescent, descentRate };

/** A fin set anywhere in the rocket, including on a lower stage or a strap-on booster. */
function motorFin(r: Rocket, id: string): FinSet | undefined {
  for (const st of r.stages) for (const p of st.components) for (const c of p.children) {
    if (c.type === 'fins' && c.id === id) return c;
    if (c.type === 'strapon') for (const sp of c.components) for (const sc of sp.children) if (sc.type === 'fins' && sc.id === id) return sc;
  }
  return undefined;
}


/** True when a motor is wider than the tube it sits in. The flight numbers for such a rocket describe something that cannot be built. */
export function motorTooWide(r: Rocket): boolean {
  const tube = mainTube(r);
  return motorMounts(r).some((m) => {
    if (!m.mount.motorId) return false;
    const host = m.host.type === 'tube' ? m.host : m.stageIndex >= 0 && !m.strapOn ? tube : undefined;
    return !!host && host.type === 'tube' && m.mount.motorDiameter > host.outerDiameter - 2 * host.thickness + 1e-6;
  });
}

const CAN_TITLE: Record<string, string> = { size: 'larger than the rules allow', mass: 'weight is outside the rules', fit: 'does not fit in the rocket', descent: 'descent speed is outside the rules', release: 'is never let out', shock: 'the launch is harder than the rules ask it to survive' };

export function diagnose(r: Rocket, flight: SimResult | null, th: Thresholds = DEFAULT_THRESHOLDS, units: UnitSystem = 'metric'): Issue[] {
  const f = makeFmt(units);
  const a = analyze(r);
  const issues: Issue[] = [];
  const fins = children(r).find((c): c is FinSet => c.type === 'fins');
  const plan = planStaging(r);
  const final = finalConfiguration(r, plan); // what is left to land: the part that flies on after every stage and booster has let go
  const chute = children(final.rocket).find((c): c is Parachute => c.type === 'parachute');
  const tube = mainTube(r);
  const glider = wingOf(final.rocket) !== null; // it comes down on its wing: see gliderdoctor.ts
  const staged = r.stages.length > 1 || children(r).some((c) => c.type === 'strapon');

  // ---- motor ----
  const mounts = motorMounts(r);
  const where = (i: number) => {
    const m = mounts[i]!;
    return m.strapOn ? ` in ${m.strapOn.name}` : r.stages.length > 1 ? ` in ${r.stages[m.stageIndex]!.name}` : '';
  };
  if (!mounts.length) {
    issues.push({ id: 'no-motor', severity: 'error', title: 'No motor chosen', detail: 'Without a motor the rocket cannot be flown or simulated.', fixes: [{ label: 'Choose a motor', ui: 'motors' }] });
  }
  mounts.forEach((m, i) => {
    const first = i === 0;
    if (!m.mount.motorId) {
      issues.push({ id: first ? 'no-motor' : `no-motor-${m.mount.id}`, partId: m.mount.id, severity: 'error', title: `No motor chosen${where(i)}`, detail: 'Without a motor the rocket cannot be flown or simulated.', fixes: [{ label: 'Choose a motor', ui: 'motors' }] });
    } else {
      const host = m.host.type === 'tube' ? m.host : m.stageIndex >= 0 && !m.strapOn ? tube : undefined;
      if (host && host.type === 'tube' && m.mount.motorDiameter > host.outerDiameter - 2 * host.thickness + 1e-6) {
        issues.push({ id: first ? 'motor-fit' : `motor-fit-${m.mount.id}`, partId: m.mount.id, severity: 'error', title: `Motor is wider than the body tube${where(i)}`, detail: `The motor is ${f.small(m.mount.motorDiameter)} wide but the tube is only ${f.small(host.outerDiameter - 2 * host.thickness)} inside.`, fixes: [{ label: 'Pick a smaller motor', ui: 'motors' }] });
      }
    }
  });

  // the maker's own limit for the motors that light at launch: weights here are estimates, so a little over it is a warning and well over is not safe
  const lift = liftOf(r, plan);
  if (lift && a.mass > lift.limit) {
    const other = lift.count === 1 ? strongerEstes(lift.motor, a.mass) : null;
    issues.push({
      id: 'too-heavy', partId: lift.mountId, severity: a.mass > lift.limit * 1.1 ? 'error' : 'warn', title: `Too heavy for ${lift.count > 1 ? 'these motors' : `the ${lift.name}`}: ${f.mass(a.mass)}, limit ${f.mass(lift.limit)}`,
      detail: `Estes makes ${lift.count > 1 ? 'these motors' : `the ${lift.name}`} for rockets up to ${f.mass(lift.limit)}, motor included. A heavier one leaves the rod slowly, can veer off, and may be falling fast before its parachute opens. ${other ? `An Estes ${other.name} is the same size and lifts up to ${f.mass(other.limit)}.` : 'Make the rocket lighter, or use a larger motor.'} Weigh the finished rocket before you fly it.`,
      fixes: [...(other ? [{ label: `Use an Estes ${other.name}`, apply: (d: Rocket) => { const m = motorMounts(d).find((x) => x.mount.id === lift.mountId)?.mount; if (m) { applyMotor(m, other.motor); m.delay = other.delay; } } }] : []), { label: 'Browse stronger motors', ui: 'motors' }],
    });
  }

  // ---- fins ----
  if (!fins && !children(r).some((c) => c.type === 'tubefins')) {
    issues.push({
      id: 'no-fins', severity: 'error', title: 'No fins', detail: 'Fins keep the rocket pointing forward. Without them it will tumble.',
      fixes: [{ label: 'Add fins', apply: (d) => { const t = mainTube(d); if (!t) return; const f = makeComponent('fins') as FinSet; const dia = t.outerDiameter; Object.assign(f, { rootChord: dia * 2.2, tipChord: dia, span: dia * 1.6, sweep: dia * 1.1, thickness: Math.max(0.002, dia * 0.1) }); t.children.push(f); settleNewFins(d, f.id, 1.6); } }],
    });
  }

  // ---- stability ----
  const m = a.margin;
  if (glider) {
    if (m < th.minMargin) issues.push({ id: 'unstable', partId: fins?.id, severity: m < th.minMargin / 2 ? 'error' : 'warn', title: `Stability on the way up is ${m.toFixed(2)} cal (needs ${th.minMargin} or more)`, detail: 'With the motor in, it balances too far back to climb straight. Move the engine pod forward, use a longer fuselage in front of the wing, or put weight in the nose.', fixes: podFix(r) });
  } else if (fins) {
    if (m < th.minMargin) {
      // fins (move the push of the air back) and weight (move the balance point forward) are both offered
      const fixes = moreStable(r, fins.id, units, Math.max(1.5, th.minMargin * 1.5), th.minMargin, flight, th.minFlutter);
      issues.push({ id: 'unstable', partId: fins.id, severity: m < th.minMargin / 2 ? 'error' : 'warn', title: `Stability is ${m.toFixed(2)} cal (needs ${th.minMargin} to ${th.maxMargin})`, detail: m < th.minMargin / 2 ? 'The rocket will likely tumble. Changing the fins moves the point where the air pushes further back; nose weight moves the balance point forward. Pick whichever suits your build.' : 'Marginal: it may veer off course in wind. Fin changes and nose weight both help.', fixes });
    } else if (m > th.maxMargin * 1.2) {
      issues.push({ id: 'overstable', partId: fins.id, severity: 'warn', title: `Stability is ${m.toFixed(2)} cal: too stable`, detail: 'It will turn hard into the wind (weathercock) and lose altitude on breezy days.', fixes: lessStable(r, fins.id, units, Math.min(2, th.maxMargin)) });
    }
  }

  if (mounts.some((m) => m.mount.motorId && isBuiltMotor({ id: m.mount.motorId }))) {
    issues.push({ id: 'uncertified', severity: 'error', title: 'Not a certified motor', detail: 'This is a motor you described yourself. The flight is a what-if for study: choose a certified motor before building or flying this rocket.', fixes: [{ label: 'Choose a certified motor', ui: 'motors' }] });
  }

  // ---- recovery ----
  const finalA = final.rocket === r ? a : analyze(final.rocket);
  const landingMass = finalA.mass - canSatsOf(final.rocket).reduce((t, c) => t + c.mass, 0) - plan.slots.filter((s) => finalA.parts.some((p) => p.id === s.mount.id)).reduce((acc, s) => acc + s.mount.propellantMass * s.count, 0);
  const air = flight?.ok ? flight.padAir : undefined; // warm or thin air needs a wider parachute
  const lander = landerOf(final.rocket)?.kit;
  if (lander) {
    const refit = { label: 'Size the landing kit for this rocket', apply: (d: Rocket) => fitLander(d) };
    const l = flight?.ok ? flight.landing : undefined, push = realPush(lander), weight = landingMass * 9.80665;
    if (l && l.outcome !== 'landed') {
      const wider = Math.ceil(((lander.landFeet ?? 0.1) * 1.3) * 100) / 100;
      const title = { hard: `Lands hard: ${f.speed(l.down)}`, tipped: 'Tips over when it lands', crashed: `Crashes at ${f.speed(l.down)}`, parachute: 'Has to be saved by its backup parachute' }[l.outcome];
      issues.push({ id: `land-${l.outcome}`, partId: lander.id, severity: l.outcome === 'crashed' || l.outcome === 'tipped' ? 'error' : 'warn', title, detail: l.why,
        fixes: l.outcome === 'tipped' && l.side <= 1 ? [{ label: `Put the feet ${f.size(wider)} from the middle`, apply: (d) => { const k = landerOf(d)?.kit; if (k) { k.landFeet = wider; } } }] : [refit] });
    }
    if (Math.min(push.rated, push.fed) < 1.6 * weight) issues.push({ id: 'land-weak', partId: lander.id, severity: 'warn', title: 'Little push to spare for landing', detail: `Landing needs at least about ${(1.8 * weight).toFixed(0)} N; this kit makes ${Math.min(push.rated, push.fed).toFixed(0)} N${push.fed < push.rated ? ', held back by its small battery' : ''}.`, fixes: [refit] });
    else if (push.fed < 0.95 * push.rated) issues.push({ id: 'land-battery', partId: lander.id, severity: 'info', title: 'The battery cannot feed the motors at full push', detail: `It is good for about ${push.fed.toFixed(0)} N of the ${push.rated.toFixed(0)} N the motors could make.`, fixes: [refit] });
    if (kitPush(lander) > 1.45 * pushForProp(kitProp(lander))) issues.push({ id: 'land-prop', partId: lander.id, severity: 'warn', title: 'These propellers are too small for that push', detail: `A ${f.size(kitProp(lander))} propeller usually makes about ${pushForProp(kitProp(lander)).toFixed(0)} N at most. Use one about ${f.size(propForPush(kitPush(lander)))} wide.`, fixes: [{ label: `Use ${f.size(propForPush(kitPush(lander)))} propellers`, apply: (d) => { const k = landerOf(d)?.kit; if (k) k.landProp = propForPush(kitPush(k)); } }] });
    if (!chute) issues.push({ id: 'land-backup', partId: lander.id, severity: 'warn', title: 'No backup parachute', detail: 'If the propellers fail, nothing slows it down. Add a parachute as the backup: it opens only if the landing is lost.', fixes: [{ label: 'Add a backup parachute', apply: (d) => { const t = mainTube(d); if (!t) return; const c = makeComponent('parachute') as Parachute; c.name = 'Backup parachute'; c.diameter = Math.max(0.15, chuteForDescent(landingMass, c.cd, 5, air)); t.children.push(c); } }] });
    issues.push({ id: 'land-note', partId: lander.id, severity: 'warn', title: 'Experimental: do not launch from this alone', detail: 'Propeller landing is a simulation, checked against no real landing, and it gives you no software to fly a real one. Such a rocket also needs a motor with no ejection charge (a plugged one).' });
  } else if (!chute && glider) {
    // a glider needs none
  } else if (!chute) {
    issues.push({
      id: 'no-chute', severity: 'error', title: 'No parachute', detail: 'The rocket would fall at full speed. Add a parachute or streamer.',
      fixes: [{ label: 'Add a parachute', apply: (d) => { const t = mainTube(d); if (!t) return; const c = makeComponent('parachute') as Parachute; c.diameter = Math.max(0.15, chuteForDescent(landingMass, c.cd, 5, air)); t.children.push(c); } }],
    });
  } else {
    // the simulated landing speed (it includes the drag of the rocket body) when there is one; the simple parachute formula before that
    const v = flight?.ok && flight.deployed && flight.descentSpeed > 0 ? flight.descentSpeed : descentRateCdA(landingMass, recoveryCdA(chute), air);
    const streamer = chute.shape === 'streamer';
    if (v > th.landingDanger) {
      const want = chuteForDescent(landingMass, chute.cd, 5, air);
      issues.push({ id: 'chute-small', partId: chute.id, severity: 'error', title: `Lands too fast: ${f.speed(v)}`, detail: `Safe landing speed is about ${f.speed(4)} to ${f.speed(th.landingWarn)}. Faster can break the rocket or hurt someone.${streamer ? ' A streamer slows a rocket far less than a parachute: they suit small, light rockets.' : ''}`, fixes: [{ label: `Use a ${f.size(want)} parachute${streamer ? ' instead' : ''}`, apply: (d) => { const c = children(d).find((x): x is Parachute => x.type === 'parachute'); if (c) { c.shape = 'canopy'; c.diameter = want; } } }] });
    } else if (v > th.landingWarn) {
      issues.push({ id: 'chute-ok', partId: chute.id, severity: 'warn', title: `Lands a bit fast: ${f.speed(v)}`, detail: `Aim for ${f.speed(4)} to ${f.speed(th.landingWarn)}.${streamer ? ' A longer or wider streamer slows it a little; a parachute slows it a lot more.' : ''}`, fixes: streamer ? [] : [{ label: `Resize for ${f.speed(5)}`, apply: (d) => { const c = children(d).find((x): x is Parachute => x.type === 'parachute'); if (c) c.diameter = chuteForDescent(landingMass, c.cd, 5, air); } }] });
    } else if (v < 2.5) {
      issues.push({ id: 'chute-big', partId: chute.id, severity: 'info', title: `Very slow descent: ${f.speed(v)}`, detail: `Fine, but the rocket will drift a long way in wind. ${streamer ? 'A shorter streamer' : 'A smaller parachute'} lowers drift.`, fixes: streamer ? [] : [{ label: `Resize for ${f.speed(5)}`, apply: (d) => { const c = children(d).find((x): x is Parachute => x.type === 'parachute'); if (c) c.diameter = chuteForDescent(landingMass, c.cd, 5, air); } }] });
    }
  }

  // ---- flight ----
  if (flight?.ok) {
    if (flight.railExitSpeed < th.railMin) {
      issues.push({ id: 'rail', severity: flight.railExitSpeed < th.railMin * 0.67 ? 'error' : 'warn', title: `Leaves the rail slowly: ${f.speed(flight.railExitSpeed)}`, detail: `Fins need about ${f.speed(th.railMin)} of airflow to steer. A stronger motor, a lighter rocket or a longer rail helps.`, fixes: [{ label: 'Browse stronger motors', ui: 'motors' }] });
    }
    if (flight.thrustToWeight < th.twrMin) {
      issues.push({ id: 'twr', severity: flight.thrustToWeight < th.twrMin * 0.6 ? 'error' : 'warn', title: `Thrust-to-weight is ${flight.thrustToWeight.toFixed(1)}:1`, detail: 'A common safe minimum is 5:1. Lower and the rocket may lift off sluggishly and arc over.', fixes: [{ label: 'Browse stronger motors', ui: 'motors' }] });
    }
    // a motor far too strong for the rocket: huge acceleration and supersonic speeds the airframe will not survive
    const g = flight.maxAccel / 9.80665;
    // model rockets routinely see 40 to 50 g and high-power ones reach Mach 1 to 2, so only the extreme is flagged
    const extreme = flight.maxMach > 2.5 || g > 150;
    if (extreme || flight.maxMach > 1.8 || g > 100) {
      issues.push({
        id: 'overpowered', severity: extreme ? 'error' : 'warn', title: `Motor is ${extreme ? 'far too' : 'very'} strong for this rocket: Mach ${flight.maxMach.toFixed(1)}, ${g.toFixed(0)} g`,
        detail: `This motor would push the rocket at about ${g.toFixed(0)} times its own weight and reach ${f.speed(flight.maxVelocity)} (Mach ${flight.maxMach.toFixed(1)}). Body tubes, fins and the motor mount are very unlikely to survive that. ${extreme ? 'Choose a much smaller motor or a much bigger, stronger rocket.' : 'Check that the airframe and fins are built for it, or choose a smaller motor.'}`,
        fixes: [{ label: 'Browse smaller motors', ui: 'motors' }],
      });
    }
    // ejection delay: the charge should fire just after the highest point
    // the motor whose ejection charge opens the parachute: the last one to burn out in what is left flying
    const holder = (final.rocket === r ? plan.slots : plan.slots.filter((s) => finalA.parts.some((p) => p.id === s.mount.id))).reduce<typeof plan.slots[number] | undefined>((b, s) => (!b || s.tIgn + s.burn > b.tIgn + b.burn ? s : b), undefined);
    if (holder && !lander && chute?.deploy.event === 'ejection' && flight.apogeeTime > 0) {
      // the time to the highest point of the same rocket with no parachute (an early parachute would change it)
      const bare = structuredClone(r);
      for (const st of bare.stages) for (const p of st.components) p.children = p.children.filter((c) => c.type !== 'parachute');
      const clean = simulateFlight(bare, { ...DEFAULT_FLIGHT, apogeeOnly: true });
      const offered = (getMotor(holder.mount.motorId)?.delays ?? '').split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
      const first = offered[0];
      const delay = holder.mount.delay ?? first ?? 5;
      const coast = clean.ok ? clean.apogeeTime - clean.burnout : flight.apogeeTime - flight.burnout;
      if (coast > 0 && Math.abs(delay - coast) > Math.max(2, coast * 0.25)) {
        const best = offered.length ? offered.reduce((b, d) => (Math.abs(d - coast) < Math.abs(b - coast) ? d : b)) : Math.round(coast);
        const early = delay < coast;
        issues.push({
          id: 'delay', partId: chute.id, severity: early ? 'error' : 'warn', title: `Ejection delay is ${delay} s, the highest point is ${coast.toFixed(1)} s after burnout`,
          detail: `${early ? 'The parachute would open while the rocket is still climbing fast, which can rip it off or snap the cord.' : 'The rocket would be falling for a while before the parachute opens, so it lands faster and harder.'} ${offered.length ? `This motor comes with ${offered.join(', ')} second delays: the closest is ${best} s${Math.abs(best - coast) > Math.max(2, coast * 0.25) ? ', which is still not a good match: another motor, or an altimeter, would suit this rocket better' : ''}.` : ''}`,
          fixes: best === delay ? [{ label: 'Browse other motors', ui: 'motors' }] : [{ label: `Set the delay to ${best} s`, apply: (d) => { const m = motorMounts(d).find((x) => x.mount.id === holder.mount.id)?.mount; if (m) m.delay = best; } }],
        });
      }
    }
    if (chute && !lander && flight.deployed && m >= th.minMargin / 2 && flight.drift > 100 && flight.apogee > 250 && chute.deploy.event === 'apogee') {
      issues.push({ id: 'drift', partId: chute.id, severity: 'info', title: `Drifts about ${f.dist(flight.drift)} from the pad`, detail: `In this wind the rocket lands far away. Opening the parachute lower (for example ${f.dist(150)}) cuts the drift a lot, but needs an altimeter or a motor with an early ejection.`, fixes: [{ label: `Open at ${f.dist(150)}`, apply: (d) => { const c = children(d).find((x): x is Parachute => x.type === 'parachute'); if (c) c.deploy = { event: 'altitude', value: 150 }; } }] });
    }
    if (fins) {
      const worst = flutterCheck(r, flight).sort((x, y) => x.minMargin - y.minMargin)[0];
      if (worst && worst.minMargin < th.minFlutter && !children(r).some((c) => c.type === 'fins' && c.glide && c.id === worst.finId)) {
        const thick = thicknessForFlutter(r, worst.finId, flight, 1.6);
        issues.push({
          id: 'flutter', partId: worst.finId, severity: worst.minMargin < 1 + (th.minFlutter - 1) * 0.3 ? 'error' : 'warn', title: `Fins may flutter (${worst.minMargin.toFixed(1)}× margin)`,
          detail: `Fin flutter can tear fins off. At ${f.speed(worst.speedThen)} the fins’ flutter speed is only about ${f.speed(worst.flutterThen)}. Aim for a margin of ${th.minFlutter} or more: thicker, stiffer or shorter fins, or a gentler motor.`,
          fixes: thick ? [{ label: `Make fins ${f.small(thick)} thick`, apply: (d) => { const f = children(d).find((x): x is FinSet => x.type === 'fins' && x.id === worst.finId) ?? motorFin(d, worst.finId); if (f) f.thickness = thick; } }] : [{ label: 'Browse gentler motors', ui: 'motors' }],
        });
      }
    }
    if (!flight.deployed && chute && !lander && !flight.bay?.why) {
      issues.push({ id: 'no-deploy', partId: chute.id, severity: 'error', title: 'The parachute never opens in this flight', detail: 'The deployment setting is not reached before landing. Choose “at apogee” or a lower height.', fixes: [{ label: 'Open at apogee', apply: (d) => { const c = children(d).find((x): x is Parachute => x.type === 'parachute'); if (c) c.deploy = { event: 'apogee', value: 0 }; } }] });
    }
  } else if (flight && !flight.ok && flight.reason?.includes('tumbles under thrust')) {
    issues.push({ id: 'tumble', severity: 'error', title: 'The rocket tumbles under thrust in this wind', detail: `${flight.reason} Try a longer launch rail, a stronger motor, less wind, or a larger margin of stability.` });
  } else if (flight && !flight.ok && flight.reason?.includes('too weak')) {
    issues.push({ id: 'weak', severity: 'error', title: 'This motor cannot lift the rocket', detail: 'Thrust is lower than the rocket weighs.', fixes: [{ label: 'Browse stronger motors', ui: 'motors' }] });
  }

  // ---- stages and strap-on boosters ----
  if (staged) {
    const cfgs = configurations(r, plan.cuts);
    // the part that flies on after a let-go must be stable by itself
    if (!glider) cfgs.slice(1).forEach((c, i) => {
      const margin = flight?.staging?.configs[i + 1]?.margin ?? analyze(c.rocket).margin;
      if (margin < th.minMargin) {
        issues.push({
          id: `stage-stability-${i}`, severity: margin < th.minMargin / 2 ? 'error' : 'warn',
          title: `After "${c.label}" the rocket has stability ${margin.toFixed(2)} cal`,
          detail: `What keeps flying once the lower part has gone needs fins of its own: it needs ${th.minMargin} calibers or more. Add or enlarge fins on the upper stage, or move weight forward in it.`,
        });
      } else if (margin > th.maxMargin * 1.6) {
        issues.push({ id: `stage-overstable-${i}`, severity: 'info', title: `After "${c.label}" the rocket is very stable (${margin.toFixed(2)} cal)`, detail: 'It will turn into the wind more than it needs to. Smaller fins on the upper stage would help it keep its height.' });
      }
    });
    r.stages.forEach((st, k) => {
      const hasFins = st.components.some((p) => p.children.some((c) => c.type === 'fins' || c.type === 'tubefins'));
      if (k > 0 && !hasFins) issues.push({ id: `stage-nofins-${st.id}`, partId: st.id, severity: 'warn', title: `${st.name} has no fins`, detail: 'A lower stage with no fins can tumble as soon as it lets go, and may strike the stage above. Add fins to it.' });
    });
    for (const slot of plan.slots) {
      if (!Number.isFinite(slot.tIgn)) {
        issues.push({ id: `never-lights-${slot.mount.id}`, partId: slot.mount.id, severity: 'error', title: `A motor never lights${slot.strapOnId ? '' : ` in ${r.stages[slot.stageIndex]!.name}`}`, detail: 'It is set to light after a stage lets go, but the stage below it has no motor to burn out and let go. Give the stage below a motor, or set this one to light at launch.' });
      }
    }
    if (flight?.ok && flight.staging) {
      for (const m of flight.staging.motors) {
        if (m.tIgn <= 1e-9 || !Number.isFinite(m.tIgn)) continue;
        const i = flight.t.findIndex((t) => t >= m.tIgn);
        const v = i >= 0 ? flight.vel[i]! : 0;
        const label = m.strapOnId ? 'A booster motor' : `${r.stages[m.stageIndex]!.name}'s motor`;
        if (i >= 0 && v < th.railMin) {
          issues.push({ id: `airstart-${m.mountId}`, partId: m.mountId, severity: v < th.railMin * 0.5 ? 'error' : 'warn', title: `${label} lights at only ${f.speed(v)}`, detail: `Fins need about ${f.speed(th.railMin)} of airflow to steer. Light it sooner, after a shorter delay, or let the lower stage burn longer.` });
        }
        if (i < 0) issues.push({ id: `airstart-late-${m.mountId}`, partId: m.mountId, severity: 'warn', title: `${label} would light after the rocket has landed`, detail: 'The delay before it lights is longer than the flight. Shorten it.' });
      }
      for (const d of flight.staging.drops) {
        if (d.canId) continue; // a CanSat has rules of its own, below
        const who = d.label.replace(/ (separates?|lets go)$/, '');
        if (!d.hasChute && d.landingSpeed > th.landingDanger) {
          issues.push({
            id: `drop-${d.t.toFixed(3)}-${d.stageIds.join('')}${d.strapOnIds.join('')}`, severity: 'warn',
            title: `${who} falls without a parachute: ${f.speed(d.landingSpeed)}, ${f.dist(Math.abs(d.landingX))} from the pad`,
            detail: `A dropped stage is as dangerous as any falling object. Give it a parachute or streamer, and keep people away from where it lands. (This is a rough estimate: the part is assumed to tumble.)`,
          });
        } else if (d.hasChute && d.landingSpeed > th.landingDanger) {
          issues.push({ id: `drop-fast-${d.t.toFixed(3)}`, severity: 'warn', title: `${who} lands at ${f.speed(d.landingSpeed)} under its parachute`, detail: `Use a larger parachute on it: aim for under ${f.speed(th.landingWarn)}.` });
        }
      }
    }
    for (const e of children(r)) {
      if (e.type !== 'strapon') continue;
      const gap = designGap(r, e);
      if (gap !== null && gap < -0.5) issues.push({ id: `clash-${e.id}`, partId: e.id, severity: 'warn', title: `${e.name} run into the fins, the launch rod or the body`, detail: 'As drawn, they pass through another part, so the rocket could not be built. Move them forward of the fins, turn the set round the body, make the fins smaller, or raise the distance from the middle.' });
    }
    for (const e of children(r)) {
      if (!glider && e.type === 'strapon' && Math.round(e.count) === 1 && e.components.some((p) => p.children.some((c) => c.type === 'motor'))) {
        issues.push({ id: `single-${e.id}`, partId: e.id, severity: 'info', title: `${e.name}: one booster pushes the rocket off to one side`, detail: 'The simulation assumes the thrust goes straight along the rocket. A single booster would push the nose around: use two or more, spaced evenly.' });
      }
    }
  }

  if (glider && !lander) issues.push(...glideIssues(r, flight, f));

  // ---- electronics ----
  const bay = bayOf(r)?.bay;
  if (bay) {
    const p = bayParts(bay), count = steeredFins(r)?.count ?? 4, now = bayPower(bay, count), onBay = (go: (b: MassObject, d: Rocket) => void) => (d: Rocket) => { const b = bayOf(d)?.bay; if (b) { go(b, d); reweighBay(b, ['bayBattery'], count); } };
    const enough = Math.ceil(((p.wait + (p.armSwitch ? 0 : NO_SWITCH_EXTRA)) * now.draw) / 60 / 0.8 / 0.4 / 100) * 100; // leaves 60% for the flight
    const addComputer: Fix = { label: 'Add a flight computer', apply: onBay((b) => { b.bayComputer = 'computer'; }) };
    const atTop: Fix = { label: 'Open at apogee', apply: (d) => { const c = children(d).find((x): x is Parachute => x.type === 'parachute'); if (c) c.deploy = { event: 'apogee', value: 0 }; } };
    for (const c of bayChecks(r, flight, { far: f.dist, speed: f.speed, len: f.small })) {
      if (c.level === 'ok') continue;
      const fail = c.level === 'fail', trim = c.id === 'steer' ? trimAngle(r) : 0;
      const [title, fixes, severity]: [string, Fix[], Issue['severity']] = c.id === 'power' ? [fail ? 'The electronics have no power at launch' : 'Little battery is left at launch', enough > p.battery ? [{ label: `Use a ${enough} mAh battery`, apply: onBay((b) => { b.bayBattery = enough; }) }] : [], fail ? 'error' : 'warn']
        : c.id === 'chute' ? [fail ? 'The electronics leave the parachute shut' : /switch/.test(c.text) ? 'Only you can open the parachute' : 'The parachute opens at high speed', p.computer === 'none' ? [addComputer] : fail && chute?.deploy.event !== 'apogee' ? [atTop] : [], fail ? 'error' : 'warn']
          : c.id === 'tele' ? ['The telemetry signal is lost in this flight', [], 'info']
            : c.id === 'rc' ? ['The rocket flies out of reach of the radio control', [], 'info']
              : c.id === 'steer' ? [fail ? 'The steering cannot work yet' : 'The steering needs adjusting', !p.receiver ? [{ label: 'Add a receiver', apply: onBay((b) => { b.bayReceiver = true; }) }] : trim > 14 || (trim > 0 && trim < 2) ? [{ label: 'Set how far the tabs turn', apply: onBay((b) => { b.bayThrow = Math.min(Math.max(Math.round((p.throw * 5) / trim), 1), 30); }) }] : [], 'warn']
                : ['The electronics bay does not fit', [{ label: 'Make room for it', apply: (d) => makeRoomForBay(d) }], 'warn'];
      if (c.id === 'power' && fail && chute === undefined) issues.push({ id: 'bay-power', partId: bay.id, severity: 'warn', title, detail: `${c.text}.`, fixes });
      else if (!(c.id === 'chute' && now.left <= 0)) issues.push({ id: c.id === 'power' && !fail ? 'bay-low' : `bay-${c.id}`, partId: bay.id, severity, title, detail: `${c.text}.`, fixes }); // a flat battery is one problem, not two
    }
    issues.push(p.servos
      ? { id: 'bay-note', partId: bay.id, severity: 'warn', title: 'Experimental: steering is a simulation only', detail: 'It has been checked against no real flight, and it gives you no software to fly one. Many clubs and some countries do not allow a rocket that can be steered.' }
      : { id: 'bay-note', partId: bay.id, severity: 'info', title: 'The electronics use typical figures', detail: 'Weights, battery use and radio ranges are typical, and none of it was checked against real flights. Type in the figures of your own parts.' });
  }
  // ---- CanSats ----
  for (const can of canSatsOf(r)) {
    for (const c of canChecks(r, can, flight, { len: f.small, mass: (v) => formatWithUnit(v, 'mass', units), speed: f.speed })) {
      if (c.level === 'ok') continue;
      const fixes: Fix[] = c.id === 'fit' && canSpace(r, can) ? [{ label: 'Make the body fit it', apply: (d) => makeRoomForCan(d, can.id) }]
        : c.id === 'descent' ? [{ label: `Use a ${f.small(canChuteFor(can, air))} parachute`, apply: (d) => { const x = canSatsOf(d).find((q) => q.id === can.id); if (x) x.canChute = canChuteFor(x, air); } }] : [];
      issues.push({ id: `can-${c.id}-${can.id}`, partId: can.id, severity: c.level === 'fail' ? 'error' : 'warn', title: `${can.name}: ${CAN_TITLE[c.id] ?? c.label.toLowerCase()}`, detail: `${c.text}.`, ...(fixes.length ? { fixes } : {}) });
    }
  }

  const front = noseOf(r);
  if (front && front.type !== 'nose') {
    issues.push({ id: 'order', partId: front.id, severity: 'warn', title: 'The nose cone is not at the front', detail: 'The part at the front of the list is not a nose cone. Drag the nose cone to the top of the parts list, or the drawing and the stability numbers will not mean much.' });
  }
  if (a.mass > 0 && front?.type === 'nose' && issues.length === 0) {
    issues.push({ id: 'ok', severity: 'ok', title: 'No problems found', detail: 'Stability, motor fit, recovery and launch speed all look reasonable.' });
  }
  return issues;
}
