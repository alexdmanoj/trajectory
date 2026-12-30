import { isGlider } from '../../engine/glider';
import type { Rocket } from '../../engine/model';
import { buildPrintPlate } from '../../engine/stl';
import { makeFmt } from '../../engine/fmt';
import { printCheck, printCheckNote, printVerdict, printWeight, type PrintVerdict } from '../../engine/printCheck';
import { makeZip } from '../../engine/zip';
import { flightOptions } from '../../store/launch';
import { usePrint } from '../../store/print';
import { useSettings } from '../../store/settings';
import { useToast } from '../../store/toast';
import { renderLabel } from './labelBitmap';

/** The print settings are kept in this browser, so the top-bar button and the guide window use the same ones. */
export const PRINT_KEYS = { bed: 'liftoff.print.bed', text: 'liftoff.print.text', size: 'liftoff.print.textsize', reads: 'liftoff.print.reads', rod: 'liftoff.print.rod' } as const;

export function readPref(key: string, fallback: string): string {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

export function download(name: string, data: string | Uint8Array, type: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-');

/**
 * Build the print file for a rocket and download it: one STL with every part laid out, or a zip with one STL per part. When the printed rocket would not be
 * ready to launch and the design on screen does not show it, the file waits for an answer first (see PrintCheckDialog).
 */
export function downloadPrintFile(rocket: Rocket, perPart = false, settings?: { bed?: string; text?: string; size?: string; reads?: string; rod?: string }) {
  if (isGlider(rocket)) {
    useToast.getState().show('A glider can’t come from a 3D printer: in solid plastic the wing would weigh about nine times what it does in light balsa, and it would not glide. Build has full-size templates for cutting it from balsa.', 'warn', 12000);
    return;
  }
  const bed = Number(settings?.bed ?? readPref(PRINT_KEYS.bed, '220'));
  const text = settings?.text ?? readPref(PRINT_KEYS.text, '');
  const size = Number(settings?.size ?? readPref(PRINT_KEYS.size, '10'));
  const reads = settings?.reads ?? readPref(PRINT_KEYS.reads, 'up');
  const rod = Number(settings?.rod ?? readPref(PRINT_KEYS.rod, '3.2')) || 3.2;
  const bitmap = renderLabel(text, size);
  const plate = buildPrintPlate(rocket, { bedX: bed, bedY: bed, bedZ: bed <= 180 ? 180 : bed <= 220 ? 250 : 300, clearance: 0.2, rod, label: bitmap ? { bitmap, raise: 1, down: reads === 'down' } : undefined });
  const name = safe(rocket.name || 'rocket');
  const { thresholds: th, units } = useSettings.getState();
  let verdict: PrintVerdict | null = null, plain: string | null = null;
  try {
    const w = printWeight(rocket, plate);
    verdict = printVerdict(rocket, w, flightOptions(), th, units);
    if (verdict.level === 'none') plain = printCheckNote(printCheck(rocket, w)); // no motor yet: only the weight and balance can be compared
  } catch { verdict = null; }
  const save = (asked: boolean) => {
    if (perPart) download(`${name} parts.zip`, makeZip(plate.parts.map((p) => ({ name: `${safe(p.name)}.stl`, data: p.stl }))), 'application/zip');
    else download(`${name} print plate.stl`, plate.stl, 'model/stl');
    const count = plate.pieces.length;
    const weight = asked || !verdict ? null : verdict.level === 'none' ? plain
      : verdict.level === 'go' ? (verdict.differs ? `Printed, it weighs up to ${makeFmt(units).mass(verdict.printed.mass)} ready to fly, not ${makeFmt(units).mass(verdict.drawn.mass)}, and still passes the checks.` : null)
        : 'This rocket is not ready to launch yet: see the Design Doctor.';
    const warn = plate.warnings.length > 0 || weight !== null;
    useToast.getState().show(`${count} piece${count === 1 ? '' : 's'} on ${plate.plates} plate${plate.plates === 1 ? '' : 's'}, ready to slice.${plate.warnings.length ? ` Note: ${plate.warnings[0]}` : ''}${weight ? ` ${weight}` : ''}`, warn ? 'warn' : 'ok', weight ? 16000 : 9000);
  };
  if (verdict?.differs && (verdict.level === 'stop' || verdict.level === 'check')) usePrint.setState({ ask: { name: rocket.name || 'Your rocket', verdict, save: () => save(true) } });
  else save(false);
}
