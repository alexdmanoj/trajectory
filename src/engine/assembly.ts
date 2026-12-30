import { altimeterOf } from './altimeter';
import { analyze, stabilityVerdict } from './analysis';
import { makeFmt } from './fmt';
import { motorMounts, recoveryLabel, type LaunchLug, type MotorMount, type Parachute, type Rocket } from './model';
import { getMotor } from './motors';
import { DEFAULT_PRINT, printPieces, type PrintOptions } from './stl';
import type { UnitSystem } from './units';

export interface AssemblyStep { text: string; /** something that can hurt people or lose the rocket if skipped */ warn?: boolean }
export interface AssemblySection { id: string; title: string; intro?: string; steps: AssemblyStep[] }
export interface Assembly { sections: AssemblySection[]; pieces: Array<{ name: string; note: string }>; warnings: string[] }

const s = (text: string, warn = false): AssemblyStep => ({ text, ...(warn ? { warn } : {}) });

/**
 * Step-by-step instructions for putting the 3D-printed rocket together and flying it, written from the design: they only mention the parts
 * this rocket actually has (twist-lock sections, a screw-on motor cap, a launch lug, an altimeter holder and so on), and use its own motor,
 * parachute, weight and balance numbers. The print settings are starting points, not something tested on any particular printer.
 */
export function printedInstructions(r: Rocket, units: UnitSystem = 'metric', opt: PrintOptions = DEFAULT_PRINT): Assembly {
  const { pieces, warnings } = printPieces(r, opt);
  const list = pieces.map((p) => ({ name: p.name, note: p.note }));
  const notes = list.map((p) => p.note).join(' ');
  const has = (re: RegExp) => re.test(notes) || list.some((p) => re.test(p.name));
  const f = makeFmt(units);
  const a = analyze(r);
  const verdict = stabilityVerdict(a.margin, undefined, !!a.glider);
  const kids = r.stages.flatMap((st) => st.components.flatMap((p) => p.children));
  const mount = kids.find((c): c is MotorMount => c.type === 'motor') ?? (motorMounts(r)[0] as MotorMount | undefined);
  const motor = mount ? getMotor(mount.motorId) : undefined;
  const chute = kids.find((c): c is Parachute => c.type === 'parachute');
  const lug = kids.find((c): c is LaunchLug => c.type === 'lug');
  const nose = r.stages.flatMap((st) => st.components).find((c) => c.type === 'nose');
  const alt = nose && nose.type === 'nose' ? altimeterOf(nose) : null;
  const holder = has(/holder for the altimeter/i);
  const twist = has(/L-shaped slots/i);
  const cap = has(/motor cap/i);
  const couplers = has(/coupler/i);
  const motorName = motor ? `${motor.maker} ${motor.name}` : 'the motor in the design';
  const stages = r.stages.length > 1;

  const print: AssemblyStep[] = [
    s('Use the print-file buttons at the top of this guide. One file puts every part on the plate in its printing position; “One file per part” gives a separate STL for each. Print every part in the position it is given: nothing needs supports.'),
    s('Starting settings (a guide, not something tested on your printer): 0.4 mm nozzle, 0.2 mm layers, 3 or more wall lines, 20 to 30% infill, no supports, and a brim only if a tall thin part will not stay on the plate.'),
    s('Material: PETG or ASA is a good choice for the motor end. PLA goes soft at the kind of temperature a motor casing reaches after it burns, so if you use PLA, let everything cool fully and do not leave the rocket in a hot car or in the sun.'),
    s('Print parts of the same size from the same spool, in the same session, so the joints fit each other.'),
  ];
  if (warnings.length) print.push(s(`The print file gave ${warnings.length === 1 ? 'a note' : 'notes'} about this design: ${warnings.join(' ')}`, true));

  const fit: AssemblyStep[] = [
    s('Remove any brim and scrape off the first-layer “elephant foot” where each part stood on the plate. Check the inside of every joint for blobs or strings.'),
    s('Test every joint dry, before any glue: it should move with a firm hand, not with force. If something is tight, sand or scrape the high spot (do not force it: a forced joint can snap). A little loose is easier to fix than too tight: add a turn of masking tape.'),
  ];
  if (has(/shoulder slides into the body tube/i)) fit.push(s('The nose cone’s shoulder must slide into the body tube and come out again with a gentle tug. Its three small ribs give a light drag. The ejection charge has to be able to push it off, so a nose that needs a hard pull is too tight: sand the ribs.', true));
  if (twist) fit.push(s('Each twist-lock joint: line the pins up with the L-shaped slots (there is only one way in), push straight in, then twist until the pins stop. It should turn by hand without forcing. If a pin does not slide freely, sand the slot edges lightly.', true));
  if (cap) fit.push(s('Screw the motor cap onto the threaded end of the fin can. It should turn with the fingers all the way down; if it binds, run it on and off a few times, or lightly sand the thread crests.'));
  if (lug) fit.push(s(`Slide the launch lug along the rod you will use (the lug is cut for ${(opt.rod ?? 3.2).toFixed(1)} mm by default, which is a 1/8 inch rod). It must slide freely along the whole length with no catching.`));
  if (holder && alt) fit.push(s(`Put the real altimeter in its holder (the holder is cut for ${f.small(alt.length)} by ${f.small(alt.width)} by ${f.small(alt.thickness)}, the numbers typed into the nose cone’s settings). If it does not fit, change the size there and reprint that part.`));

  const assemble: AssemblyStep[] = [];
  if (couplers) assemble.push(s('Glue the couplers: where the print file lists a coupler, glue half of it into one part (CA glue or 2-part epoxy suit plastic) and leave the other half free so the next part slides on. Keep glue away from the free half.'));
  if (has(/Glue it into/i)) assemble.push(s('Glue each separate shoulder tube into the part it belongs to, as its note says, and let the glue cure fully.'));
  if (lug) assemble.push(s('The launch lug is already part of the tube: nothing to glue.'));
  if (twist) assemble.push(s('The tube sections join with the twist-lock, so no glue is used between them. Join them last, after the parachute and shock cord are fitted, because the cord runs through the sections.'));
  assemble.push(s(`Shock cord: use a strong braided or Kevlar cord, at least 3 times as long as the rocket body. Tie one end to the ${holder ? 'strap that runs through the two arches under the altimeter in the nose cone' : 'bar across the shoulder (or base) of the nose cone'}, with a double knot and a drop of glue on the knot.`, true));
  assemble.push(s(twist && has(/Two holes in it are for tying the shock cord/i)
    ? 'Tie the other end to one of the two cord holes in the shoulder at the front of the body section that sits nearest the nose. Check the knot cannot slip out, and that the cord will not be trapped by the twist-lock.'
    : 'Fix the other end of the cord inside the body tube about 25 mm from its front end, with epoxy and a strip of masking tape or paper over the cord, and let it cure before flight.', true));
  if (chute && chute.shape === 'streamer') assemble.push(s(`Streamer (${recoveryLabel(chute, f.size).replace(' streamer', '')}): tie one end to the shock cord about one third of the way from the nose cone. Roll it loosely from the free end; do not fold it tight, or it may not unroll.`));
  else if (chute) assemble.push(s(`Parachute (${f.size(chute.diameter)} across): tie its lines to the shock cord about one third of the way from the nose cone, so the nose does not hang straight down. Dust the canopy with a little talc, fold it loosely and keep the lines untangled.`));
  if (holder && alt) assemble.push(s('Altimeter: slide it into its holder from the shoulder end, then thread a cable tie or strap through both arches under it and pull it snug. Drill two 2 mm holes through the cone wall beside it, if you have not, so it reads the real air pressure. Pack wadding below it so the ejection gas does not blast it.', true));
  if (nose && nose.type === 'nose' && has(/weight pocket/i)) assemble.push(s('Balance weight: the pocket in the tip of the nose cone takes lead shot or modelling clay, pushed in through the hole in the sloped floor. Add it after you have weighed and balanced the finished rocket (below), then seal the hole with a dab of glue.'));
  assemble.push(s('Pack the parachute in fire-proof wadding (or a cloth made for the job) so the ejection charge cannot burn it, fold the cord in neat loops, then slide the nose cone in.', true));
  if (twist) assemble.push(s('Join the body sections by twist-locking them, last of all.'));
  assemble.push(s(`Weigh the finished rocket. The design expects about ${f.mass(a.mass)} with the motor. A rocket more than about 10% heavier will fly lower and be less stable; update the design with the real weight.`));
  assemble.push(s(`Balance test: with the motor in${chute ? ' and the parachute packed' : ''}, the rocket should balance about ${f.size(a.cg)} from the nose tip. The design’s stability margin is ${a.margin.toFixed(2)} calibers (${verdict.title.toLowerCase()}). If it balances further back, add weight to the nose.`, true));
  if (stages) assemble.push(s('This is a multi-stage rocket: test that every stage separates freely, and follow the staging items on the pre-flight checklist. Never improvise staging.', true));

  const pad: AssemblyStep[] = [
    s('Open Tools → Safety checks → Launch checklist for this design and tick every item. It is built from the design’s motor, parachute and weather.'),
    s(`Motor: ${mount && motor ? `${motorName} (${mount.delay !== undefined ? `${mount.delay} s ejection delay` : 'check the delay printed on the motor'})` : 'choose a commercially made, certified motor'}. Use only certified, factory-made motors; never make your own, and never put a motor in a part that was not made for it.`, true),
    s(cap ? 'Install the motor at the pad, not before: slide it into the fin can from the back, then screw the motor cap on until it is snug and holds the motor by its back rim. The nozzle comes out through the hole in the cap. Check the motor cannot slide back out.' : 'Install the motor so it cannot slip back or fire out the front: use a retainer or the motor clip your design provides.', true),
    s('Keep the igniter out of the motor and the launch controller disarmed until the rocket is on the pad and everyone is back.', true),
    s('Look the whole rocket over once more: no cracks, no layer splits, no crushed ends. A cracked printed part can break open under the ejection charge. Replace it.', true),
  ];

  const launch: AssemblyStep[] = [
    s('Choose an open field with no trees, power lines, roads or buildings close by, and clear dry grass from the pad. Check the wind: many clubs stop flying above about 8 m/s (18 mph).', true),
    s('Put the launch rod (or rail) on a stable stand, upright or a few degrees into the wind, with a blast deflector or plate under it. Slide the rocket’s lug onto the rod.'),
    s('Walk away. Everyone stands behind the safety line, at the distance your safety code gives for this motor (the NAR and Tripoli tables). Keep your face and body out of line with the rocket.', true),
    s('Connect the igniter to the launch controller, with the controller’s key out and the safety on until the pad is clear. Check that the circuit shows continuity.', true),
    s('Look and listen: the area and the sky overhead must be clear. Count down loudly from 5, then press the button and keep it pressed until the rocket leaves the rod.', true),
    s('Watch the rocket all the way up and keep watching it down. Never run under it. If it comes down without a parachute, step away and watch it; do not try to catch it.', true),
    s('If the motor does not start: take the key out and disarm the controller first, then wait at least a minute before going to the pad, and check the igniter and connections.', true),
  ];

  const after: AssemblyStep[] = [
    s('Do not touch the motor casing: it is hot. Let everything cool fully before you handle it or put it away, especially printed parts.'),
    s('Take the rocket apart (twist-lock first) and look at every printed part. Check the shoulder and ribs, the pins and slots, the cord anchor, the motor cap and thread, and the fins for cracks, melted spots or layer splits. Replace anything damaged: the part files can be printed again.', true),
    s('Check the shock cord for burn marks and the parachute for holes. Replace burned cord.'),
    ...(alt ? [s('Read the altimeter’s result and write it down next to the design name. Compare it with the flight in this app. The real height will differ from the simulation because of the wind, the motor and the drag of the printed surface.')] : []),
    s('Weigh the rocket again and note what changed. Fly it again, or update the design with what you found.'),
  ];

  return {
    pieces: list,
    warnings,
    sections: [
      { id: 'print', title: '1. Print it', intro: `This rocket prints as ${list.length} part${list.length === 1 ? '' : 's'}${twist ? ', joined by twist-lock sections' : ''}${cap ? ', with a screw-on motor cap' : ''}.`, steps: print },
      { id: 'fit', title: '2. Clean up and test every joint', steps: fit },
      { id: 'assemble', title: '3. Assemble it', steps: assemble },
      { id: 'pad', title: '4. Get ready for the pad', steps: pad },
      { id: 'launch', title: '5. Launch it safely', intro: 'Follow your club’s or country’s model rocket safety code (for example the NAR or Tripoli code) over anything written here. If you are new to rocketry, fly with an experienced person or a club.', steps: launch },
      { id: 'after', title: '6. After the flight', steps: after },
    ],
  };
}
