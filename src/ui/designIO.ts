import { isGlider } from '../engine/glider';
import { exportOrk } from '../engine/io/orkExport';
import { flightOptions } from '../store/launch';
import { decodeShare, encodeShare, parseDesign, serializeDesign } from '../engine/designfile';
import { useDesign } from '../store/design';
import { useToast } from '../store/toast';
import { useUI } from '../store/ui';

const safeName = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'rocket';

function download(name: string, data: string | Uint8Array, type: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Save the current design as a file the person can keep, send or open on another computer. */
export function saveDesignFile(): void {
  const r = useDesign.getState().rocket;
  download(`${safeName(r.name)}.trajectory.json`, serializeDesign(r), 'application/json');
  useToast.getState().show('Saved a Trajectory file. Open it again here with Tools → Open a Trajectory file. OpenRocket cannot open it: use Tools → Export for OpenRocket for that.', 'ok', 8000);
}

/** Save the design as an OpenRocket file (.ork) that OpenRocket opens with its motor, launch settings and parts. */
export function exportOrkFile(): void {
  const r = useDesign.getState().rocket;
  const o = flightOptions();
  download(`${safeName(r.name)}.ork`, exportOrk(r, { railLength: o.railLength, launchAngle: o.launchAngle, launchDirection: o.launchDirection, windSpeed: o.windSpeed, launchAltitude: o.siteAltitude }), 'application/zip');
  useToast.getState().show(`Saved as an OpenRocket file. Open it in OpenRocket with File → Open.${isGlider(r) ? ' The wing, tailplane and fin go along as fins. As far as we know OpenRocket has no glide, so its flight ends differently.' : ''}`);
}

/** Put a design into the editor in a way Undo can take back. */
export function openRocket(rocket: ReturnType<typeof useDesign.getState>['rocket']): void {
  useDesign.getState().openDesign(rocket);
  useUI.getState().go('editor');
}

/** Ask for a file, check it, and open it. */
export function openDesignFile(): void {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.json,application/json';
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    const res = parseDesign(await f.text());
    if (!res.ok) { useToast.getState().show(res.reason, 'warn', 6000); return; }
    openRocket(res.rocket);
    useToast.getState().show(`Opened “${res.rocket.name}”. Undo (Ctrl+Z) brings your previous design back.`, 'ok', 6000);
  };
  input.click();
}

/** The address of this design: anyone who opens it sees the same rocket. */
export function shareLink(): string {
  const r = useDesign.getState().rocket;
  const base = location.href.split('#')[0]!;
  return `${base}#/editor?d=${encodeShare(r)}`;
}

export async function copyShareLink(): Promise<void> {
  const link = shareLink();
  try { await navigator.clipboard.writeText(link); useToast.getState().show('Link copied. Anyone who opens it gets this design.'); }
  catch { window.prompt('Copy this link:', link); }
}

/** If the page was opened from a share link, open that design. Returns true when it did. */
export function openFromLocation(): boolean {
  const m = /[?&]d=([A-Za-z0-9_-]+)/.exec(location.hash);
  if (!m) return false;
  const res = decodeShare(m[1]!);
  history.replaceState(null, '', location.pathname + location.search + '#/editor'); // the link is spent: keep the address tidy
  if (!res.ok) { useToast.getState().show(res.reason, 'warn', 7000); return true; }
  openRocket(res.rocket);
  useToast.getState().show(`Opened the shared design “${res.rocket.name}”. Undo (Ctrl+Z) brings your previous design back.`, 'ok', 8000);
  return true;
}
