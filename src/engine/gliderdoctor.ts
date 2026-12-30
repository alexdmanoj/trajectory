import { analyze } from './analysis';
import { flutterCheck } from './checks';
import type { Issue } from './doctor';
import type { Fmt } from './fmt';
import { glideOf, glideParts, podOf, trimGlider, wingBreaks, wingOf, TRIM_WEIGHT, type GlideDesign } from './glider';
import { makeFin, makeTail } from './gliderkit';
import { makeComponent, motorMounts, type Parachute, type Rocket } from './model';
import { getMotor } from './motors';
import type { SimResult } from './sim';

/** What the Design Doctor has to say about a glider. The limits are those of docs/GLIDING.md: rules of thumb for small free-flying gliders, not guarantees. */

const wingHost = (r: Rocket) => glideParts(r).find((g) => g.f.glide === 'wing')?.host;
const trim = { label: 'Trim the glider', apply: (d: Rocket) => { trimGlider(d); } };
/** What trimming changes: the tilt of the tailplane, the place of the wing and the weight in the nose. */
const set3 = (r: Rocket) => [glideParts(r).find((g) => g.f.glide === 'tail')?.f.tilt ?? 0, (wingOf(r)?.offset ?? 0) * 1e3, r.stages.flatMap((s) => s.components).flatMap((p) => p.children).reduce((m, c) => m + (c.type === 'mass' && c.name === TRIM_WEIGHT ? c.mass * 1e4 : 0), 0)];
/** Trimming is only offered when, tried on a copy, it works and changes something. */
function trims(r: Rocket) {
  const d = structuredClone(r);
  if (!trimGlider(d)) return [];
  const was = set3(r);
  return set3(d).some((v, i) => Math.abs(v - was[i]!) > 0.4) ? [trim] : [];
}
const STUCK = ' Trimming alone cannot put this right: it needs a larger tailplane, a longer fuselage or less weight at the back.';
/** The dihedral that gives the spiral number `want`, whole degrees. */
export function dihedralFor(g: GlideDesign, now: number, want = 5.5): number | null {
  if (!(g.spiral > 0) || !(now > 0)) return null;
  const next = Math.ceil((now * want) / g.spiral);
  return next <= 20 ? next : null;
}

export function glideIssues(r: Rocket, flight: SimResult | null, f: Fmt): Issue[] {
  const out: Issue[] = [], g = glideOf(r), wing = wingOf(r);
  if (!g || !wing) return out;
  const parts = glideParts(r), tail = parts.find((p) => p.f.glide === 'tail')?.f, fin = parts.find((p) => p.f.glide === 'fin')?.f, pod = podOf(r);
  const pct = (v: number) => `${(v * 100).toFixed(0)}%`;
  let tried: ReturnType<typeof trims> | null = null;
  const trimmed = () => (tried ??= trims(r)), stuck = () => (trimmed().length ? '' : STUCK);
  if (!tail) {
    out.push({ id: 'glide-tail', partId: wing.id, severity: 'error', title: 'The glider has no tailplane', detail: 'The small wing at the back holds the nose at the right angle. Without it this glider would flip over.', fixes: [{ label: 'Add a tailplane', apply: (d) => { const h = wingHost(d), w = wingOf(d); if (h && w) { h.children.push(makeTail(w)); trimGlider(d); } } }] });
  } else if (g.margin < 0.03) {
    out.push({ id: 'glide-balance', partId: wing.id, severity: 'error', title: 'It balances too far back to glide', detail: `The balance point is at ${pct(g.balance)} of the wing's chord. It has to be ahead of ${pct(g.neutral)}, with some room to spare, or the nose will not stay level. Weight in the nose, a larger tailplane or a longer fuselage helps.${stuck()}`, fixes: trimmed() });
  } else if (g.state === 'stalls') {
    out.push({ id: 'glide-trim', partId: tail.id, severity: 'error', title: 'It would stall instead of gliding', detail: `The tailplane pushes the nose up too far: the glider slows down, drops its nose, picks up speed and does it again. Tilt the tailplane less, or put weight in the nose.${stuck()}`, fixes: trimmed() });
  } else if (g.state === 'dives') {
    out.push({ id: 'glide-trim', partId: tail.id, severity: 'error', title: 'It would dive instead of gliding', detail: `Nothing lifts the nose out of a dive. Tilt the front edge of the tailplane down a little more, or take weight out of the nose.${stuck()}`, fixes: trimmed() });
  } else {
    if (g.margin < 0.05) out.push({ id: 'glide-balance', partId: wing.id, severity: 'warn', title: 'Little room to spare in the balance', detail: `The balance point is ${pct(g.margin)} of the chord ahead of the point where the glider stops being stable. Aim for 5 to 15%: balsa varies, and a few grams at the tail would use this up.`, fixes: trimmed() });
    else if (g.margin > 0.3) out.push({ id: 'glide-balance', partId: wing.id, severity: 'info', title: 'It balances far forward', detail: `It is very stable, but it needs a lot of tailplane tilt to glide, which tends to loop it on the way up.`, fixes: trimmed() });
    if (g.near > 0.85) out.push({ id: 'glide-trim', partId: tail.id, severity: 'warn', title: 'It glides close to a stall', detail: `The wing works at ${pct(g.near)} of the most lift it can make. A gust could stall it. Tilt the tailplane a little less.`, fixes: trimmed() });
    if (g.tailVolume < 0.3) out.push({ id: 'glide-tail', partId: tail.id, severity: 'warn', title: 'The tailplane is small for this wing', detail: 'A larger one, or one further back, holds the nose more firmly. Estes suggests about 30% of the wing’s area, some 2.4 chords behind the wing.', fixes: [{ label: 'Use a tailplane of 30%', apply: (d) => { const h = glideParts(d).find((p) => p.f.glide === 'tail')?.f, w = wingOf(d); if (h && w) { const n = makeTail(w); Object.assign(h, { rootChord: n.rootChord, tipChord: n.tipChord, span: n.span, sweep: n.sweep }); trimGlider(d); } } }] });
  }
  if (!fin) {
    out.push({ id: 'glide-fin', partId: wing.id, severity: 'error', title: 'The glider has no upright fin', detail: 'Without one nothing keeps the nose pointing the way it flies.', fixes: [{ label: 'Add a fin', apply: (d) => { const h = wingHost(d), w = wingOf(d); if (h && w) { h.children.push(makeFin(w)); trimGlider(d); } } }] });
  } else if (g.finVolume < 0.02) {
    out.push({ id: 'glide-fin', partId: fin.id, severity: 'warn', title: 'The upright fin is small', detail: 'It may wag its tail or slide sideways. Fins of 5 to 10% of the wing’s area, near the tail, are usual.', fixes: [{ label: 'Make the fin larger', apply: (d) => { const x = glideParts(d).find((p) => p.f.glide === 'fin')?.f, k = Math.sqrt(0.025 / Math.max(g.finVolume, 0.002)); if (x) { x.rootChord *= k; x.tipChord *= k; x.span *= k; x.sweep *= k; trimGlider(d); } } }] });
  } else if (g.spiral < 4.8) {
    const more = dihedralFor(g, wing.dihedral ?? 0);
    out.push({ id: 'glide-dihedral', partId: wing.id, severity: g.spiral < 3 ? 'warn' : 'info', title: 'The wing is nearly flat', detail: `Wing tips that point up a little bring the glider level again after a bump. With so little it may tighten its circle into a spiral dive, which this simulation does not show. ${more ? `About ${more}° would do.` : 'A smaller upright fin helps too.'}`, ...(more ? { fixes: [{ label: `Raise the tips to ${more}°`, apply: (d: Rocket) => { const w = wingOf(d); if (w) w.dihedral = more; } }] } : {}) });
  }

  const s = flight?.ok ? flight.glide : undefined;
  if (flight?.ok) {
    const most = wingBreaks(r), load = s?.load ?? 0;
    if (most && load > most / 3) out.push({ id: 'glide-strength', partId: wing.id, severity: load > most / 1.5 ? 'error' : 'warn', title: load > most / 1.5 ? 'The wing would probably break' : 'The wing has little strength to spare', detail: `At ${(s?.loadAt ?? 0).toFixed(1)} s it carries about ${load.toFixed(0)} N, ${(s?.loadG ?? 0).toFixed(0)} times the weight. By typical figures for ${wing.material} it breaks at about ${most.toFixed(0)} N. A thicker wing, a gentler motor or less tailplane tilt helps.`, fixes: [{ label: 'Make the wing thicker', apply: (d) => { const w = wingOf(d); if (w) { w.thickness = Math.round(w.thickness * Math.sqrt((3.3 * load) / most) * 2000) / 2000; trimGlider(d); } } }] });
    if (!s && flight.deployed) {
      const spare = pod !== null && motorMounts(r).some((m) => !m.strapOn);
      out.push({ id: 'glide-chute', partId: wing.id, severity: 'error', title: 'It comes down under its parachute, not gliding', detail: `The parachute opens before the wing can do its work.${spare ? ' The motor in the body and the rocket fins also stay on, and make the tail too heavy to glide.' : ''} A glider needs none of these. Starting from the "Boost glider" example is easier than changing an ordinary rocket.`, fixes: [{ label: spare ? 'Take out what a glider does not need' : 'Take out the parachute', apply: (d) => { onlyGlider(d); } }] });
    } else if (!s) {
      out.push({ id: 'glide-loop', partId: pod?.id ?? wing.id, severity: 'error', title: 'It hits the ground before it glides', detail: 'Its wings turn it over on the way up. A pod further forward, less tailplane tilt, or a tailplane that only tilts once the glide starts keeps it climbing.', fixes: loopFixes(r) });
    } else {
      if (s.arc > 75) out.push({ id: 'glide-loop', partId: pod?.id ?? wing.id, severity: s.arc > 150 ? 'error' : 'warn', title: s.arc > 300 ? 'It loops while the motor burns' : 'It arcs over on the way up', detail: `Its nose swings round by about ${s.arc.toFixed(0)}° before the motor burns out, and it loses height. A pod further forward, less tailplane tilt, or a tailplane that only tilts once the glide starts helps.`, fixes: loopFixes(r) });
      if (s.outcome !== 'landed') out.push({ id: 'glide-land', partId: wing.id, severity: s.outcome === 'crashed' ? 'error' : 'warn', title: s.outcome === 'crashed' ? `It dives into the ground at ${f.speed(flight.landingSpeed)}` : 'It meets the ground hard', detail: 'It has no steady glide by the time it is down: it began too low, or it is not trimmed. More height, an ejection closer to the highest point, or trimming it helps.', fixes: trimmed() });
      const mount = pod ? motorMounts(r).find((m) => m.strapOn?.id === pod.id)?.mount : motorMounts(r)[0]?.mount;
      if (mount && wing.glideStart !== 'top') {
        const late = s.t - flight.apogeeTime, coast = flight.apogeeTime - flight.burnout, offered = (getMotor(mount.motorId)?.delays ?? '').split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
        // a glider that is let go early keeps climbing, so an early one is judged by its speed
        const i = flight.t.findIndex((t) => t >= s.t), v = i >= 0 ? flight.vel[i]! : 0, delay = mount.delay ?? offered[0] ?? 5, best = offered.length ? offered.reduce((b, d) => (Math.abs(d - coast) < Math.abs(b - coast) ? d : b)) : Math.round(coast);
        const early = late < 0 && v > 15;
        if (early || late > 1.8) out.push({ id: 'delay', partId: mount.id, severity: early || late > 3.5 ? 'warn' : 'info', title: early ? `The glide starts while it still climbs at ${f.speed(v)}` : `It falls for ${late.toFixed(1)} s before the glide starts`, detail: `${early ? 'The tailplane then pulls it into a loop, and the pod can hit the wing.' : 'It dives in the meantime and gives away height.'} It coasts for about ${coast.toFixed(1)} s after burnout.${offered.length ? ` This motor comes with ${offered.join(', ')} second delays.` : ''}`, fixes: best === delay ? [{ label: 'Browse other motors', ui: 'motors' }] : [{ label: `Set the delay to ${best} s`, apply: (d) => { const m = motorMounts(d).find((x) => x.mount.id === mount.id)?.mount; if (m) m.delay = best; } }] });
      }
      if (flight.drift > 400) out.push({ id: 'drift', partId: wing.id, severity: 'info', title: `Lands about ${f.dist(flight.drift)} from the pad`, detail: 'A glider goes where the wind goes, for as long as it stays up. Rising warm air (not simulated) can carry it much further: write your phone number on it.' });
    }
    const worst = flutterCheck(r, flight).filter((x) => parts.some((p) => p.f.id === x.finId)).sort((x, y) => x.minMargin - y.minMargin)[0];
    if (worst && worst.minMargin < 1.5) out.push({ id: 'flutter', partId: worst.finId, severity: 'warn', title: `${worst.finName} may flutter (${worst.minMargin.toFixed(1)}× margin)`, detail: `At ${f.speed(worst.speedThen)} it could start to shake, which can break it. The formula is made for rocket fins, so it is only a rough guide for a wing. Thicker or stiffer wood, or a gentler motor, helps.`, fixes: [{ label: 'Browse gentler motors', ui: 'motors' }] });
  }
  if (pod && !pod.components.some((p) => p.children.some((c) => c.type === 'parachute'))) out.push({ id: 'glide-pod', partId: pod.id, severity: 'warn', title: 'The engine pod has no streamer', detail: 'It is let go at the top and would fall freely. A streamer slows it down and makes it easy to find.', fixes: [{ label: 'Add a streamer', apply: (d) => { const p = podOf(d), t = p?.components.find((x) => x.type === 'tube'); if (t) t.children.push(Object.assign(makeComponent('parachute') as Parachute, { name: 'Streamer', shape: 'streamer', stripLength: 0.6, stripWidth: 0.03, packedLength: 0.035, deploy: { event: 'ejection', value: 0 } })); } }] });
  out.push({ id: 'glide-note', partId: wing.id, severity: 'info', title: 'The glide is an estimate for still air', detail: 'It comes from wing theory, fitted to published measurements of two small balsa gliders. A hand-made glider usually comes down faster, and it still has to be trimmed by hand throws. Rising and sinking air, rolling and spiral dives are not simulated.' });
  return out;
}

export interface GliderCheck { id: string; level: 'ok' | 'warn' | 'fail'; label: string; text: string }
/** The same findings as a short list for the glide panel, with a figure for what is all right. */
export function gliderChecks(r: Rocket, flight: SimResult | null, f: Fmt): GliderCheck[] {
  const g = glideOf(r), wing = wingOf(r);
  if (!g || !wing) return [];
  const found = glideIssues(r, flight, f), pct = (v: number) => `${(v * 100).toFixed(0)}%`, s = flight?.ok ? flight.glide : undefined, most = wingBreaks(r);
  const row = (id: string, label: string, ids: string[], fine: string | null): GliderCheck[] => {
    const bad = found.filter((i) => ids.includes(i.id)).sort((a, b) => (a.severity === 'error' ? 0 : a.severity === 'warn' ? 1 : 2) - (b.severity === 'error' ? 0 : b.severity === 'warn' ? 1 : 2))[0];
    return bad ? [{ id, label, level: bad.severity === 'error' ? 'fail' : 'warn', text: `${bad.title}.` }] : fine ? [{ id, label, level: 'ok', text: fine }] : [];
  };
  return [
    ...row('balance', 'Balance.', ['glide-balance', 'glide-tail'], `${pct(g.margin)} of the chord ahead of the limit.`),
    ...row('trim', 'Trim.', ['glide-trim'], g.state === 'good' ? `Works at ${pct(g.near)} of the most lift.` : null),
    ...row('fin', 'Upright fin.', ['glide-fin'], 'Large enough to hold the nose.'),
    ...row('dihedral', 'Raised tips.', ['glide-dihedral'], `${(wing.dihedral ?? 0).toFixed(0)}° keeps it level.`),
    ...row('climb', 'Climb.', ['glide-loop'], s ? 'Goes up without looping.' : null),
    ...row('strength', 'Wing strength.', ['glide-strength'], s && most ? `Carries ${s.load.toFixed(0)} N, breaks at about ${most.toFixed(0)} N.` : null),
    ...row('flutter', 'Flutter.', ['flutter'], null),
  ];
}

/** Take out what an ordinary rocket has and a glider does not need: its parachute and, when there is an engine pod, the motor in its body and its fins. */
export function onlyGlider(d: Rocket): void {
  const pod = podOf(d), glides = new Set(glideParts(d).map((g) => g.f.id));
  for (const p of d.stages.flatMap((s) => s.components)) p.children = p.children.filter((c) => c.type !== 'parachute' && !(pod && (c.type === 'motor' || c.type === 'tubefins' || (c.type === 'fins' && !glides.has(c.id)) || (c.type === 'mass' && c.kind === 'ballast')))) as typeof p.children;
  trimGlider(d);
  if (pod) podForward(d);
}

/** Move the engine pod forward, its pylon still on the body, until the rocket is steady on the way up. */
export function podForward(d: Rocket, want = 1.5, most = 200): void {
  const pod = podOf(d), host = d.stages.flatMap((s) => s.components).find((p) => p.children.some((c) => c === pod));
  if (!pod || !host) return;
  const way = pod.anchor === 'bottom' ? 0.005 : -0.005, blades = new Set(pod.components.flatMap((p) => p.children).filter((c) => c.type === 'fins').map((c) => c.id));
  for (let i = 0; i < most; i++) {
    const a = analyze(d);
    if (a.margin >= want) return;
    pod.offset += way;
    const b = analyze(d), front = b.layout[host.id]?.x ?? 0;
    if (b.parts.some((p) => blades.has(p.id) && p.x < front)) { pod.offset -= way; return; }
  }
}

/** That as a fix, when there is room for it: until it is steady with `want` calibers to spare, or so many steps of 5 mm. */
export function podFix(r: Rocket, want = 1.5, most = 200) {
  const d = structuredClone(r), was = podOf(r)?.offset ?? 0;
  podForward(d, want, most);
  return Math.abs((podOf(d)?.offset ?? was) - was) > 0.004 ? [{ label: 'Move the pod forward', apply: (x: Rocket) => podForward(x, want, most) }] : [];
}

function loopFixes(r: Rocket) {
  const tail = glideParts(r).find((g) => g.f.glide === 'tail')?.f;
  return [
    ...podFix(r, Infinity, 10),
    ...(tail && !tail.popUp ? [{ label: 'Tilt the tailplane only for the glide', apply: (d: Rocket) => { const t = glideParts(d).find((g) => g.f.glide === 'tail')?.f; if (t) { t.popUp = true; trimGlider(d); } } }] : []),
  ];
}
