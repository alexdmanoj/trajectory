import { analyze } from '../../engine/analysis';
import { getMaterial, walk, type Rocket } from '../../engine/model';
import { getMotor } from '../../engine/motors';

/**
 * What a design costs in the NASA event. This is a game price list, not a quote: it lives here so the parts library stays untouched.
 * A part costs a fixed fee for making it plus its material (the library's price per kilogram, times a flight-grade factor); a motor costs by
 * its impulse class; the scientific payload costs per gram.
 */
export const MATERIAL_FACTOR = 6;
export const PAYLOAD_PER_G = 0.5;
export const FIXED_FEE: Record<string, number> = { nose: 6, tube: 4, transition: 5, fins: 4, lug: 1, railbutton: 2, tubefins: 4, ring: 1.5, innertube: 2, strapon: 0 };
export const BALLAST_PER_G = 0.03;
export const CHUTE_BASE = 8, CHUTE_PER_M2 = 30; // parachute: a fee plus a price per square metre of diameter squared

/** US dollars for one motor of this total impulse (N·s), by NAR/TRA impulse class A to O. */
export const MOTOR_PRICE: Array<{ cls: string; maxNs: number; usd: number }> = [
  { cls: 'A', maxNs: 2.5, usd: 4 }, { cls: 'B', maxNs: 5, usd: 5 }, { cls: 'C', maxNs: 10, usd: 7 }, { cls: 'D', maxNs: 20, usd: 11 },
  { cls: 'E', maxNs: 40, usd: 16 }, { cls: 'F', maxNs: 80, usd: 24 }, { cls: 'G', maxNs: 160, usd: 38 }, { cls: 'H', maxNs: 320, usd: 62 },
  { cls: 'I', maxNs: 640, usd: 95 }, { cls: 'J', maxNs: 1280, usd: 150 }, { cls: 'K', maxNs: 2560, usd: 240 }, { cls: 'L', maxNs: 5120, usd: 380 },
  { cls: 'M', maxNs: 10240, usd: 620 }, { cls: 'N', maxNs: 20480, usd: 1000 }, { cls: 'O', maxNs: Infinity, usd: 1600 },
];
export const impulseClass = (ns: number) => MOTOR_PRICE.find((c) => ns <= c.maxNs * 1.0001) ?? MOTOR_PRICE[MOTOR_PRICE.length - 1]!;

/** A mass object that carries the science: named or labelled "payload". Everything else (nose weight, ballast, batteries) is just weight. */
export const isPayload = (c: { name: string; kind?: string }): boolean => /payload/i.test(c.kind ?? '') || /payload/i.test(c.name);
export const PAYLOAD_KIND = 'Scientific payload';

export interface CostLine { name: string; what: string; usd: number }
export interface CostResult { total: number; lines: CostLine[]; payloadG: number }

export function costOf(r: Rocket): CostResult {
  const a = analyze(r);
  const massOf = new Map(a.parts.map((p) => [p.id, p.mass]));
  const lines: CostLine[] = [];
  let payloadG = 0;
  for (const { c } of walk(r)) {
    const kg = massOf.get(c.id) ?? 0;
    if (c.type === 'motor') {
      const m = getMotor(c.motorId);
      const n = Math.max(1, Math.round(c.cluster ?? 1));
      if (m) { const k = impulseClass(m.impNs); lines.push({ name: c.name, what: `${n} × ${k.cls}-class motor (${m.impNs.toFixed(0)} N·s)`, usd: k.usd * n }); }
      continue;
    }
    if (c.type === 'mass') {
      if (isPayload(c)) { payloadG += c.mass * 1000; lines.push({ name: c.name, what: `${(c.mass * 1000).toFixed(0)} g of science`, usd: c.mass * 1000 * PAYLOAD_PER_G }); }
      else lines.push({ name: c.name, what: `${(c.mass * 1000).toFixed(0)} g of weight`, usd: c.mass * 1000 * BALLAST_PER_G });
      continue;
    }
    if (c.type === 'parachute') { lines.push({ name: c.name, what: `${c.diameter.toFixed(2)} m canopy`, usd: CHUTE_BASE + CHUTE_PER_M2 * c.diameter * c.diameter }); continue; }
    if ('material' in c) lines.push({ name: c.name, what: `${getMaterial(c.material).name}, ${(kg * 1000).toFixed(0)} g`, usd: (FIXED_FEE[c.type] ?? 2) + kg * getMaterial(c.material).costPerKg * MATERIAL_FACTOR });
  }
  const total = lines.reduce((t, l) => t + l.usd, 0);
  return { total, lines, payloadG };
}
