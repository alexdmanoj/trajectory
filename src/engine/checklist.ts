import { canSatsOf } from './cansat';
import { bayOf, bayParts } from './electronics';
import { glideOf, podOf, wingOf } from './glider';
import { landerOf } from './lander';
import { isBuiltMotor } from './customMotor';
import { analyze, stabilityVerdict } from './analysis';
import { certificationFor, type FlutterResult } from './checks';
import { motorMounts, recoveryLabel, type FinSet, type LaunchLug, type MotorMount, type Parachute, type Rocket } from './model';
import { getMotor } from './motors';
import { makeFmt } from './fmt';
import type { UnitSystem } from './units';

export interface CheckItem { id: string; text: string; hint?: string; critical?: boolean }
export interface CheckSection { title: string; items: CheckItem[] }

export interface ChecklistContext {
  windSpeed?: number; // m/s, the wind the plan assumes
  fieldRadius?: number; // m, from the landing-zone analysis
  flutter?: FlutterResult[];
  forecastLabel?: string; // e.g. "Sat, Oct 17, 14:00"
  units?: UnitSystem;
  /** The wind your club flies up to, m/s (from Settings). */
  windLimit?: number;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
const item = (text: string, hint?: string, critical = false): CheckItem => ({ id: slug(text.replace(/\d+(\.\d+)?/g, '')), text, hint, critical });

/** A pre-flight checklist built from the design: motor, recovery, launch hardware, weather and safety. */
export function buildChecklist(r: Rocket, ctx: ChecklistContext = {}): CheckSection[] {
  const a = analyze(r);
  const kids = r.stages.flatMap((s) => s.components.flatMap((p) => p.children));
  const mount: MotorMount | undefined = kids.find((c): c is MotorMount => c.type === 'motor') ?? motorMounts(r)[0]?.mount;
  const motor = mount ? getMotor(mount.motorId) : undefined;
  const chute = kids.find((c): c is Parachute => c.type === 'parachute');
  const lug = kids.find((c): c is LaunchLug => c.type === 'lug');
  const fins = kids.find((c): c is FinSet => c.type === 'fins');
  const cert = certificationFor(r);
  const wing = landerOf(r) ? null : wingOf(r), glide = wing ? glideOf(r) : null, pod = wing ? podOf(r) : null, tail = kids.find((c): c is FinSet => c.type === 'fins' && c.glide === 'tail');
  const verdict = stabilityVerdict(a.margin, undefined, !!a.glider);
  const f = makeFmt(ctx.units ?? 'metric');
  const mm = (m: number) => f.size(m);

  const build: CheckItem[] = [
    item(`Weigh the finished rocket with the motor: the design assumes about ${f.mass(a.mass)}`, 'More than about 10% heavier lowers the height and the stability margin. Update the design with the real weight.'),
    item(`Balance the rocket with the motor in: it should balance about ${mm(a.cg)} from the nose tip`, `The stability margin is ${a.margin.toFixed(2)} cal (${verdict.title.toLowerCase()}). If it balances much further back, ${wing ? 'move the pod forward or ' : ''}add nose weight.`, true),
    item('Check every fin is straight, square to the body and glued along the full root edge'),
    item('Check the body and nose cone for cracks, dents or crushed tube ends'),
  ];
  if (fins && ctx.flutter?.some((f) => !f.safe)) build.push(item('Fins may flutter at the speed this design reaches: thicken them or use a stiffer material before flying', 'See Safety checks → Design checks.', true));
  if (lug) build.push(item(`Slide the rocket on the launch rod: the lug (${f.small(lug.outerDiameter - 2 * lug.thickness)} inside) must move freely and not catch`));

  const recovery: CheckItem[] = [];
  if (chute) {
    recovery.push(chute.shape === 'streamer'
      ? item(`Inspect the ${recoveryLabel(chute, f.size)}: no tears, firmly tied to the shock cord`, 'Roll it loosely, not folded tight, so it unrolls at ejection.')
      : item(`Inspect the ${recoveryLabel(chute, f.size)}: no tears, lines untangled and attached`, 'Dust the canopy with talc so it unfolds.'));
    recovery.push(item('Check the shock cord is firmly attached to the body and the nose cone, with no frayed or burnt parts', 'The cord should be at least 3 times the body length for most model rockets.', true));
    recovery.push(item('Pack fresh recovery wadding (or a fire-proof cloth) ahead of the parachute so the ejection charge cannot burn it', undefined, true));
    recovery.push(item('Fold the parachute loosely and pack it: the nose cone must slide off easily with a firm tug (not stuck)', undefined, true));
  } else if (wing) {
    recovery.push(item(`Take the ${pod ? 'engine pod off' : 'motor out'} and balance the glider on two fingertips under the wing: ${glide ? `about ${mm(glide.cg - glide.front)} behind the front of the wing (${(glide.balance * 100).toFixed(0)}% of its average width)` : 'about a third of the way back'}`, 'Add clay to the nose, or take some off, until it balances there.', true));
    recovery.push(item('Throw it gently, level and into the wind, over long grass: it must glide flat and turn slowly. If it swoops and drops its nose, add a little nose weight; if it dives, take some off or raise the back edge of the tailplane', 'Do this before the first launch and after every repair.', true));
    recovery.push(item('Check that the wing halves and the tailplane are not twisted, and that both wing tips rise by the same amount', undefined, true));
    if (pod) {
      recovery.push(item('Slide the engine pod on and pull it off a few times: it must sit straight, and come off by itself when the charge pushes', 'A pod that stays on turns the glide into a dive.', true));
      recovery.push(item('Pack the pod’s parachute or streamer over wadding, and check that it cannot catch on the glider’s wing or tail', 'Flyers call it a “Red Baron” when the pod hangs on to the glider.', true));
    }
    if (tail?.popUp) recovery.push(item('Work the tailplane by hand: it must stay flat while it is held, and pop up fully when it is let go', undefined, true));
    recovery.push(item('Write your name and phone number on the glider: rising air can carry it a long way', undefined));
  } else if (!landerOf(r)) recovery.push(item('There is no parachute in this design: add recovery before flying', undefined, true));
  if (mount && motor) {
    const catalogDelay = (motor.delays ?? '').split(/[,\s]+/).map(Number.parseFloat).find((x) => Number.isFinite(x) && x > 0) ?? NaN;
    const delay = mount.delay ?? (Number.isFinite(catalogDelay) ? catalogDelay : undefined);
    recovery.push(item(delay !== undefined ? `Motor ejection delay: ${delay} s on the ${motor.maker} ${motor.name}` : `Check the ejection delay printed on the ${motor.maker} ${motor.name} (the design has none set)`, wing ? 'The charge starts the glide, so it should fire at the highest point. Too short and it loops; too long and it dives first.' : 'The delay should fire just after the highest point. Too short opens the parachute at speed; too long lets the rocket fall.', true));
  }

  const bay = bayOf(r)?.bay, inBay = bay ? bayParts(bay) : null;
  const bayItems: CheckItem[] = inBay ? [
    item('Do not trust the parachute to these numbers alone: the electronics here are a simulation, not checked against real flights', 'Follow the instructions of your own flight computer or altimeter, and test it on the ground the way its maker says.', true),
    item('Charge the battery fully, check its voltage, and fix it so that it cannot shift in flight', undefined, true),
    item(inBay.armSwitch ? 'Leave the arming switch off until the rocket stands on the pad and everybody else is clear. Then switch on, and wait for it to report that it is ready' : 'Plug the battery in only once the rocket stands on the pad and everybody else is clear, and wait for it to report that it is ready', undefined, true),
    ...(inBay.radio ? [item('Check that the ground station shows a position, and write down the one of the pad', 'You may only use radio bands and powers that are allowed where you fly.')] : []),
    ...(inBay.receiver ? [
      item('Ask the club or the landowner first: many fields and some countries do not allow a rocket that can be steered', 'Steering in Trajectory is a simulation. It gives you nothing to fly a real rocket with.', true),
      item('With the transmitter off, check that the tabs go to the middle and stay there', undefined, true),
    ] : []),
  ] : [];

  const pad: CheckItem[] = [
    item(motor && isBuiltMotor(motor) ? `Choose a certified motor first: ${motor.name} is a what-if you described yourself and must not be flown` : motor ? `Install the ${motor.maker} ${motor.name} motor and secure it so it cannot slip back or fire out the front` : 'Choose and install a motor, and secure it', 'Use a retainer or tape as the code requires.', true),
    item('Fit a fresh igniter fully into the motor and hold it in place; keep the launch controller disarmed until the rocket is on the pad', undefined, true),
    item(`Put the rocket on a rod or rail that fits the lug; point it ${ctx.windSpeed && ctx.windSpeed > 2 ? 'a few degrees into the wind (no more than the code allows)' : 'straight up'}`),
    item('Check nothing is overhead, and that the pad is clear of dry grass, trees and power lines', undefined, true),
    item('Everybody is behind the safety line at the distance the safety code requires for this motor', 'See the NAR / TRA table for your motor’s installed total impulse.', true),
    item('Check the launch controller key is out and the safety interlock is on until the pad is clear'),
    item('Do a clear countdown (5 to 1), watch the rocket all the way up, and track it down'),
  ];

  const weather: CheckItem[] = [
    item(ctx.forecastLabel ? `Forecast used for this plan: ${ctx.forecastLabel}. Look at the real wind on the day` : 'Check the weather forecast and the wind at the field', `Many clubs stop flying above ${f.wind(ctx.windLimit ?? 8)} sustained or with strong gusts.`, true),
    item(ctx.windSpeed !== undefined ? `Planned for about ${f.wind(ctx.windSpeed)} of wind: if it is more, expect more drift and a longer walk` : 'Estimate the drift from the wind before choosing the launch spot'),
    item(ctx.fieldRadius ? `Use a field at least ${f.dist(ctx.fieldRadius * 2)} across, with the pad in the middle (from the Landing zone analysis)` : 'Choose a field with at least as much clear space as the Landing zone window recommends'),
    item('Cloud base is high enough to watch the whole flight, and no rain or lightning is close'),
  ];

  const safety: CheckItem[] = [
    item('Read the NAR (or Tripoli) safety code for your rocket and follow it', undefined, true),
    item('Check in with the range safety officer and wait for the OK before you launch', undefined, true),
  ];
  if (cert?.needsCertification && !cert.uncertified) {
    safety.push(item(`This is a high-power rocket: you need a ${cert.level} certification (or to fly under a certified person), and a high-power-approved launch site`, undefined, true));
    safety.push(item('Confirm the club has airspace permission for this height and motor size', undefined, true));
  }
  safety.push(item('Never fly with a damaged motor, cracked casing or wet igniter; never relight a motor that did not start until the controller is disarmed and a safe time has passed'));

  // stages, boosters and pods
  const staging: CheckItem[] = [];
  const sets = kids.filter((c) => c.type === 'strapon');
  if (r.stages.length > 1) {
    staging.push(item(`Check how the ${r.stages.length} stages fit together: they must slide apart freely when the lower stage lets go, with nothing to catch`, undefined, true));
    staging.push(item('Make sure the upper stage motor will be lit by the lower one (or by your own igniter circuit), and that the upper stage cannot light inside the lower one', 'Staging needs a motor made for it, or a tested electronic igniter. Never improvise this.', true));
    staging.push(item('Give every stage that drops away a parachute or streamer, and check that area is clear when it lands', 'A lower stage that falls freely can hurt someone.', true));
    staging.push(item('Balance the whole stack, then each upper part by itself without the stages below it: both need to be stable', 'The Design Doctor shows the stability after each stage lets go.', true));
  }
  if (sets.length && !pod) {
    staging.push(item('Fix strap-on boosters and pods firmly, evenly spaced and in line with the body', 'Boosters that are off line push the rocket off line.', true));
    if (sets.some((c) => c.type === 'strapon' && c.mode === 'booster')) staging.push(item('Test that the boosters let go cleanly at the right moment, and that their igniters are all connected', undefined, true));
  }
  const canItems: CheckItem[] = canSatsOf(r).length ? [
    item('Weigh the CanSat ready to fly, with its battery and parachute, and compare it with your competition’s limits', undefined, true),
    item('Slide the CanSat through the body tube: it must fall out under its own weight, with nothing to catch', undefined, true),
    item('Pull hard on the CanSat’s parachute lines and knots, and test the parachute with a drop before launch day', undefined, true),
    item('Protect the CanSat and its parachute from the hot ejection gas with wadding or a piston', undefined, true),
    item('Switch the CanSat on, and check that the ground station receives it, before the rocket goes on the pad', undefined, true),
  ] : [];
  if (motorMounts(r).length > 1) staging.push(item('Ask the range safety officer about flying more than one motor in one rocket before you build it', undefined, true));
  return [
    { title: 'Build and weigh', items: build },
    ...(staging.length ? [{ title: 'Stages and boosters', items: staging }] : []),
    ...(landerOf(r) ? [{ title: 'Propeller landing (experimental)', items: [
      item('Do not launch this from the simulation alone: it has been checked against no real landing', 'Trajectory gives you no landing software. A real one needs its own flight controller, tested on a tether first, and a launch site that allows it.', true),
      item('Use a motor with no ejection charge (a plugged one), so nothing blows the nose off during the landing', undefined, true),
      item('Check every propeller, arm and leg is tight, and keep the propellers off until everybody is clear', undefined, true),
    ] }] : []),
    ...(bayItems.length ? [{ title: 'Electronics', items: bayItems }] : []),
    ...(canItems.length ? [{ title: 'CanSat', items: canItems }] : []),
    { title: 'Recovery', items: recovery },
    { title: 'Weather and field', items: weather },
    { title: 'On the pad', items: pad },
    { title: 'Safety', items: safety },
  ];
}
