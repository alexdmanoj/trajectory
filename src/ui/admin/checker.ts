/** Works out the status of many rockets one after another in the background, and gives up on one that never finishes. */
import type { OwnedDoc } from '../../auth/records';
import { unread, type ProjectStatus } from '../../engine/projectStatus';
import { keyOf } from './summary';

interface Helper { postMessage: (d: unknown) => void; terminate: () => void; onmessage: ((e: MessageEvent<ProjectStatus>) => void) | null; onerror: ((e: ErrorEvent) => void) | null }
const helper = (): Helper => new Worker(new URL('../../workers/status.worker.ts', import.meta.url), { type: 'module' });

/** What has been worked out before, so that Refresh only looks at rockets that changed. */
const known = new Map<string, ProjectStatus>();
const mark = (d: OwnedDoc) => `${keyOf(d)}@${d.updatedAt}`;

export function checkProjects(docs: OwnedDoc[], report: (key: string, s: ProjectStatus) => void, make: () => Helper = helper, patience = 10_000): () => void {
  const todo: OwnedDoc[] = [];
  for (const d of docs) { const s = known.get(mark(d)); if (s) report(keyOf(d), s); else todo.push(d); }
  let w: Helper | null = null, timer: ReturnType<typeof setTimeout> | undefined, i = 0;
  const stop = () => { clearTimeout(timer); w?.terminate(); w = null; i = todo.length; };
  const finish = (s: ProjectStatus) => {
    clearTimeout(timer);
    const d = todo[i];
    if (!d) return; // stopped in the meantime
    i++;
    known.set(mark(d), s); report(keyOf(d), s);
    next();
  };
  const next = () => {
    const d = todo[i];
    if (!d) { stop(); return; }
    if (!w) { w = make(); w.onmessage = (e) => finish(e.data); w.onerror = giveUp; }
    timer = setTimeout(giveUp, patience);
    w.postMessage({ id: d.id, updatedAt: d.updatedAt, deleted: false, data: d.data });
  };
  const giveUp = () => { w?.terminate(); w = null; const d = todo[i]; if (d) finish(unread(d, 'This one couldn’t be worked out.')); };
  next();
  return stop;
}
