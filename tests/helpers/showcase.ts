import { makeStrapOn, uid, type BodyTube, type Child, type FinSet, type NoseCone, type Parent, type Rocket } from '../../src/engine/model';
import { buildStarter, STARTERS } from '../../src/engine/starters';

export const starter = (id: string): Rocket => buildStarter(STARTERS.find((s) => s.id === id)!);
const tubeOf = (r: Rocket, stage = 0) => r.stages[stage]!.components.find((c): c is BodyTube => c.type === 'tube')!;
const at = (offset: number) => ({ id: uid(), anchor: 'top' as const, offset });

/** One rocket with nearly every kind of part, to see that an exporter forgets none of them. */
export function everything(): Rocket {
  const r = starter('mid'), nose = r.stages[0]!.components[0] as NoseCone, tube = tubeOf(r), D = tube.outerDiameter, fins = tube.children.find((c): c is FinSet => c.type === 'fins')!;
  nose.shape = 'power'; nose.param = 0.5; nose.aftShoulder = { length: 0.03, diameter: D - 0.003, thickness: 0.002 };
  tube.children.push(
    { ...at(0.06), type: 'ring', kind: 'centering', name: 'Centering ring', length: 0.003, outerDiameter: D - 0.002, innerDiameter: 0.03, material: 'balsa' },
    { ...at(0.12), type: 'ring', kind: 'bulkhead', name: 'Bulkhead', length: 0.003, outerDiameter: D - 0.002, innerDiameter: 0, material: 'balsa' },
    { ...at(0.13), type: 'innertube', name: 'Inner tube', length: 0.1, outerDiameter: 0.03, thickness: 0.001, material: 'cardboard' },
    { ...at(0.2), type: 'railbutton', name: 'Rail buttons', outerDiameter: 0.01, innerDiameter: 0.005, baseHeight: 0.002, flangeHeight: 0.002, height: 0.008, material: 'abs', count: 2, separation: 0.1 },
    { ...structuredClone(fins), ...at(0.05), shape: 'freeform', name: 'Free-form fins', rootChord: 0.05, points: [[0.045, 0.03], [0.02, 0.03]], span: 0.03, sweep: 0.02, tipChord: 0.025, tabLength: 0.02, tabHeight: 0.004, tabShift: 0.01, cant: 2 } as Child,
    makeStrapOn('pod', D),
  );
  r.stages[0]!.components.push({ id: uid(), type: 'transition', name: 'Boattail', length: 0.05, foreDiameter: D, aftDiameter: D * 0.7, thickness: 0.002, material: 'pla', aftShoulder: { length: 0.02, diameter: D * 0.6, thickness: 0.002 }, children: [] } as Parent);
  return r;
}
/** Two stages: the lower one is a tube with fins and a motor of its own. */
export function twoStage(): Rocket {
  const r = starter('classic'), low = structuredClone(tubeOf(r));
  low.id = uid(); low.name = 'Booster tube'; low.length = 0.12; low.children = low.children.filter((c) => c.type === 'fins' || c.type === 'motor').map((c) => ({ ...c, id: uid() }));
  r.stages.push({ id: uid(), name: 'Booster', separationDelay: 0.2, components: [low] });
  return r;
}
