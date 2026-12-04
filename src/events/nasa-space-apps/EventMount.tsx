import { lazy, Suspense, useEffect } from 'react';
import './event.css';
import { installNasaEvent } from './controller';
import { Debrief } from './Debrief';
import { Panel } from './Panel';
import { Tutorial } from './TourCard';
import { Welcome } from './Welcome';
import { useNasa } from './store';

import { McBoundary } from './mc/ui/McBoundary';

const MissionControl = lazy(() => import('./mc/ui/MissionControl'));

/** Everything the event puts on screen apart from the switch in the top bar. Mounting it starts the event; unmounting puts the app back. */
export default function EventMount() {
  useEffect(() => installNasaEvent(), []);
  const mode = useNasa((s) => s.mode);
  const welcomed = useNasa((s) => s.welcomed);
  const setMode = useNasa((s) => s.setMode);
  return (
    <>
      {mode === 'control' && welcomed && <McBoundary onExit={() => setMode('standard')}><Suspense fallback={<div aria-hidden="true" style={{ position: 'fixed', inset: 0, zIndex: 400, background: '#050a18' }} />}><MissionControl /></Suspense></McBoundary>}
      <Panel />
      <Debrief />
      <Welcome />
      <Tutorial />
    </>
  );
}
