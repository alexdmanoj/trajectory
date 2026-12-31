import type { RemoteDoc } from '../auth/sync';
import { projectStatus } from '../engine/projectStatus';

/** One rocket in, its status out. Kept away from the page: other people's motors must not join the ones here, and a design that never finishes can be stopped. */
self.onmessage = (e: MessageEvent<RemoteDoc>) => { self.postMessage(projectStatus(e.data)); };
