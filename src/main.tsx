import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './ui/ErrorBoundary';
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
// last, so the OpenRocket-style editor's rules win over the site-wide looks
import './ui/classic/classic.css';
import { installMicro } from './micro';
import { registerOffline } from './store/pwa';
import { startAccount } from './store/account';

registerOffline();
installMicro();
startAccount();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary><App /></ErrorBoundary>
  </StrictMode>,
);
