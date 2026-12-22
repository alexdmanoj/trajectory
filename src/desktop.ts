import { useEffect, useState } from 'react';

/**
 * True in the desktop app for Windows and Mac (built with `npm run build:desktop`), false on the website.
 * The app keeps every file on the computer, so there is no browser offline copy. It signs in like the website does.
 */
export const DESKTOP = import.meta.env.VITE_DESKTOP === '1';

/** The newest Windows installer on GitHub. Its file name has no version in it, so this link never goes stale. */
export const WINDOWS_DOWNLOAD = 'https://github.com/alexdmanoj/trajectory/releases/latest/download/Trajectory-Setup.exe';
/** The newest Mac app (one download for Intel and Apple silicon), built on GitHub for each release. */
export const MAC_DOWNLOAD = 'https://github.com/alexdmanoj/trajectory/releases/latest/download/Trajectory-mac.dmg';

/** Where the app is with a newer version: none found, fetching it, ready to install (Windows) or out to download (Mac). */
export interface UpdateState {
  status: 'idle' | 'checking' | 'none' | 'downloading' | 'ready' | 'available' | 'error';
  version?: string;
  percent?: number;
  message?: string;
}

/** What the desktop program lets the page ask (desktop/preload.cjs). Absent on the website. */
interface DesktopBridge {
  info(): Promise<{ version: string; platform: string } | null>;
  updateState(): Promise<UpdateState | null>;
  checkForUpdates(): Promise<UpdateState>;
  installUpdate(): Promise<void>;
  onUpdate(fn: (s: UpdateState) => void): () => void;
  /** From 0.1.4: signs in with Google or GitHub in the person's own browser and brings back that provider's tokens. */
  browserSignIn?(provider: 'google' | 'github'): Promise<ProviderTokens | null>;
  cancelBrowserSignIn?(): Promise<void>;
}

/** What Google or GitHub hands back after signing in: enough for Firebase to sign the app in as the same person. */
export interface ProviderTokens { idToken?: string; accessToken?: string }

/** True on the page the desktop app opens in the person's own browser to sign in there. */
export const DESKTOP_SIGNIN_PAGE = DESKTOP && typeof location !== 'undefined' && location.hash.startsWith('#/desktop-signin');

export const desktopApp: DesktopBridge | undefined = DESKTOP ? (globalThis as { trajectoryApp?: DesktopBridge }).trajectoryApp : undefined;

/** The app's version and the latest news about updates, kept current while the component is shown. */
export function useAppUpdate(): { version: string | null; mac: boolean; state: UpdateState } {
  const [state, setState] = useState<UpdateState>({ status: 'idle' });
  const [info, setInfo] = useState<{ version: string; platform: string } | null>(null);
  useEffect(() => {
    if (!desktopApp) return;
    let live = true;
    void desktopApp.info().then((i) => { if (live) setInfo(i); });
    void desktopApp.updateState().then((s) => { if (live && s) setState(s); });
    const off = desktopApp.onUpdate((s) => setState(s));
    return () => { live = false; off(); };
  }, []);
  return { version: info?.version ?? null, mac: info?.platform === 'darwin', state };
}
