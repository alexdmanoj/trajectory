import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './ui/ErrorBoundary';
// The type ships with the app so it works offline: B612 (made for Airbus cockpit screens) for headings,
// IBM Plex Sans for reading and controls, B612 Mono for flight numbers and tables. Latin letters only.
import '@fontsource/b612/latin-400.css';
import '@fontsource/b612/latin-700.css';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-sans/latin-700.css';
import '@fontsource/b612-mono/latin-400.css';
import '@fontsource/b612-mono/latin-700.css';
import './styles.css';
import './identity.css';
import './modern.css';
import './motion.css';
import './micro.css';
import './flight.css';
import './fluid.css';
import './intro.css';
import './tryit.css';
import './workbench.css';
import './wide.css';
// last, so the OpenRocket-style editor's rules win over the site-wide looks
import './ui/classic/classic.css';
import { installMicro } from './micro';
import { registerOffline } from './store/pwa';
import { startAccount } from './store/account';
import { DESKTOP_SIGNIN_PAGE } from './desktop';
import { startAnalytics } from './analytics';
import { startPageChanges } from './ui/liftoff/pageChange';
import DesktopSignIn from './ui/account/DesktopSignIn';

// The desktop app opens this same page in the person's own browser just to sign in (Google refuses the app's window).
if (!DESKTOP_SIGNIN_PAGE) {
  registerOffline();
  installMicro();
  startAccount();
  startAnalytics();
  startPageChanges();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {DESKTOP_SIGNIN_PAGE ? <DesktopSignIn /> : <ErrorBoundary><App /></ErrorBoundary>}
  </StrictMode>,
);
