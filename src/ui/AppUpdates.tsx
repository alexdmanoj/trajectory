import type { ReactElement, ReactNode } from 'react';
import { desktopApp, useAppUpdate, type UpdateState } from '../desktop';

/** One line on where the update stands, for Settings. */
export function updateLine(s: UpdateState, mac: boolean): string {
  switch (s.status) {
    case 'checking': return 'Looking for a newer version…';
    case 'none': return 'You have the latest version.';
    case 'downloading': return `Downloading version ${s.version ?? ''}${s.percent ? ` (${s.percent}%)` : ''}…`;
    case 'ready': return `Version ${s.version} is downloaded and ready to install.`;
    case 'available': return mac ? `Version ${s.version} is out. Download it and drag it into Applications to replace this one.` : `Version ${s.version} is out.`;
    case 'error': return s.message ?? 'The update check did not work.';
    default: return 'Trajectory looks for a newer version each time it opens.';
  }
}

/** Settings row in the desktop app: the version, and a button to look for, download and install the newest one. */
export function AppUpdateRow({ Row }: { Row: (p: { label: string; hint?: string; children: ReactNode }) => ReactElement }) {
  const { version, mac, state } = useAppUpdate();
  if (!desktopApp) return null;
  const busy = state.status === 'checking' || state.status === 'downloading';
  const action = state.status === 'ready'
    ? <button className="btn primary" onClick={() => void desktopApp!.installUpdate()}>Restart and install</button>
    : state.status === 'available'
      ? <button className="btn primary" onClick={() => void desktopApp!.installUpdate()}>Download version {state.version}</button>
      : <button className="btn" disabled={busy} onClick={() => void desktopApp!.checkForUpdates()}>{busy ? 'Checking…' : 'Check for updates'}</button>;
  return (
    <Row label={`App version ${version ?? ''}`.trim()} hint={updateLine(state, mac)}>
      {action}
    </Row>
  );
}
