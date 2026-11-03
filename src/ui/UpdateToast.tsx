import { useEffect } from 'react';
import { usePwa } from '../store/pwa';
import { useToast } from '../store/toast';

export function UpdateToast() {
  const { offlineReady, updateReady, dismiss, applyUpdate } = usePwa();
  const msg = useToast();
  useEffect(() => { if (!offlineReady) return; const t = setTimeout(dismiss, 6000); return () => clearTimeout(t); }, [offlineReady, dismiss]);
  if (msg.text) return <div className={`toast${msg.tone === 'warn' ? ' toast-warn' : ''}`} role={msg.tone === 'warn' ? 'alert' : 'status'}><span>{msg.text}</span><button className="btn small" onClick={msg.hide}>OK</button></div>;
  if (!offlineReady && !updateReady) return null;
  return (
    <div className="toast" role="status">
      {updateReady
        ? <><span>A new version of Trajectory is ready.</span><button className="btn small primary" onClick={applyUpdate}>Reload to update</button></>
        : <><span>Saved for offline use. You can open Trajectory without internet.</span><button className="btn small" onClick={dismiss}>OK</button></>}
    </div>
  );
}
