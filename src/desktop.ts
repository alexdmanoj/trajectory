/**
 * True in the Windows app (built with `npm run build:desktop`), false on the website.
 * The app keeps everything on the computer: no sign-in (Google and GitHub only allow it from the website), and no
 * browser offline copy, because the whole app is already installed.
 */
export const DESKTOP = import.meta.env.VITE_DESKTOP === '1';

/** The newest Windows installer on GitHub. Its file name has no version in it, so this link never goes stale. */
export const WINDOWS_DOWNLOAD = 'https://github.com/alexdmanoj/trajectory/releases/latest/download/Trajectory-Setup.exe';
