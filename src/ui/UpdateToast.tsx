import { useEffect, useState } from 'react';
import { desktopApp, useAppUpdate } from '../desktop';
import { usePwa } from '../store/pwa';
import { useToast } from '../store/toast';

export function UpdateToast() {
  const { offlineReady, updateReady, dismiss, applyUpdate } = usePwa();
  const msg = useToast();
  const app = useAppUpdate();
  const [later, setLater] = useState<string | null>(null);
  useEffect(() => { if (!offlineReady) return; const t = setTimeout(dismiss, 6000); return () => clearTimeout(t); }, [offlineReady, dismiss]);
  if (msg.text) return <div className={`toast${msg.tone === 'warn' ? ' toast-warn' : ''}`} role={msg.tone === 'warn' ? 'alert' : 'status'}><span>{msg.text}</span><button className="btn small" onClick={msg.hide}>OK</button></div>;
  // the desktop app: a newer version was found when it opened (Windows has already downloaded it)
  const s = app.state;
  if (desktopApp && (s.status === 'ready' || s.status === 'available') && later !== s.version) {
    return (
      <div className="toast" role="status">
        <span>{s.status === 'ready' ? `Trajectory ${s.version} is ready to install.` : `Trajectory ${s.version} is out.`}</span>
        <button className="btn small primary" onClick={() => void desktopApp!.installUpdate()}>{s.status === 'ready' ? 'Restart and install' : 'Download it'}</button>
        <button className="btn small" onClick={() => setLater(s.version ?? '')}>Later</button>
      </div>
    );
  }
  if (!offlineReady && !updateReady) return null;
  return (
    <div className="toast" role="status">
      {updateReady
        ? <><span>A new version of Trajectory is ready.</span><button className="btn small primary" onClick={applyUpdate}>Reload to update</button></>
        : <><span>Saved for offline use. You can open Trajectory without internet.</span><button className="btn small" onClick={dismiss}>OK</button></>}
    </div>
  );
}
