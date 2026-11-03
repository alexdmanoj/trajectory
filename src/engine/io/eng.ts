import type { Motor } from '../motors';

export interface EngResult { motors: Motor[]; skipped: string[] }

/** The letter of the power class for a total impulse in N·s (each class doubles the one before). */
export function impulseClass(ns: number): string {
  if (ns <= 0.3125) return '1/8A';
  if (ns <= 0.625) return '1/4A';
  if (ns <= 1.25) return '1/2A';
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const i = Math.min(Math.max(Math.ceil(Math.log2(ns / 1.25)) - 1, 0), letters.length - 1);
  return letters[i]!;
}

const num = (s: string | undefined): number => Number.parseFloat(s ?? '');
const hash = (s: string): string => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(16).padStart(8, '0'); };

/**
 * Read a RASP .eng file: one or more motors, each a header line (name, diameter mm, length mm, delays, propellant kg, total kg, maker)
 * followed by "time thrust" lines. Lines starting with ";" are comments. A motor that cannot be read is skipped with a reason.
 */
export function parseEng(text: string): EngResult {
  const motors: Motor[] = [], skipped: string[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line || line.startsWith(';')) { i++; continue; }
    const head = line.split(/\s+/);
    const name = head[0]!;
    const dia = num(head[1]), len = num(head[2]), propKg = num(head[4]), totKg = num(head[5]);
    i++;
    const curve: Array<[number, number]> = [];
    while (i < lines.length) {
      const l = lines[i]!;
      if (l.startsWith(';')) { if (curve.length) { i++; break; } i++; continue; }
      if (!l) { if (curve.length) { i++; break; } i++; continue; }
      const p = l.split(/\s+/);
      const t = num(p[0]), f = num(p[1]);
      if (p.length < 2 || !Number.isFinite(t) || !Number.isFinite(f)) break; // the next motor's header
      curve.push([t, f]); i++;
    }
    if (head.length < 6 || !Number.isFinite(dia) || !Number.isFinite(len) || dia <= 0 || len <= 0) { skipped.push(`${name}: the first line is not a motor description`); continue; }
    if (curve.length < 2) { skipped.push(`${name}: it has no thrust curve`); continue; }
    curve.sort((a, b) => a[0] - b[0]);
    if (curve[0]![0] > 0) curve.unshift([0, 0]);
    if (curve[curve.length - 1]![1] > 0) curve.push([curve[curve.length - 1]![0] + 0.01, 0]);
    if (curve.some(([t, f]) => t < 0 || f < 0)) { skipped.push(`${name}: the thrust curve has negative numbers`); continue; }
    let area = 0;
    for (let k = 1; k < curve.length; k++) area += ((curve[k]![1] + curve[k - 1]![1]) / 2) * (curve[k]![0] - curve[k - 1]![0]);
    const burn = curve[curve.length - 1]![0];
    if (!(area > 0.05)) { skipped.push(`${name}: the thrust curve adds up to no impulse`); continue; }
    const delays = (head[3] ?? '').split(/[-,]/).map(num).filter((n) => Number.isFinite(n) && n > 0).join(',') || (/^p/i.test(head[3] ?? '') ? 'P' : '');
    const propG = Number.isFinite(propKg) && propKg > 0 ? propKg * 1000 : Math.max(area / 2.5, 0.5);
    const totG = Number.isFinite(totKg) && totKg > propKg ? totKg * 1000 : propG * 2.2;
    const maker = head.slice(6).join(' ') || 'Custom';
    motors.push({
      id: `custom-${hash(`${name}|${maker}|${dia}|${len}|${curve.map((c) => c.join(':')).join(',')}`)}`, maker: 'Custom', name: maker === 'Custom' ? name : `${name} (${maker})`,
      cls: impulseClass(area), dia, len, type: 'SU', avgN: area / burn, maxN: Math.max(...curve.map((c) => c[1])), impNs: area, burn,
      totG, propG, delays, prop: '', cert: 'Unknown', oop: false, curve,
    });
  }
  return { motors, skipped };
}
