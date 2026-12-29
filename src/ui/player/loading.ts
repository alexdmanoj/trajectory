/** What the 3D scene is still fetching or building. Each piece reports for itself; the flight waits until all of them are done. */
export interface Job { done: () => void; /** no longer wanted */ drop: () => void }

const jobs = new Map<number, { done: boolean; extra: boolean }>();
let last = 0;

/** `extra` is for what only makes the picture a little better, far away: the flight waits a short while for it, not for as long as it takes. */
export function startJob(extra = false): Job {
  const id = ++last;
  jobs.set(id, { done: false, extra });
  return { done: () => { const j = jobs.get(id); if (j) j.done = true; }, drop: () => { jobs.delete(id); } };
}

export interface Progress { done: number; total: number; /** pieces it cannot do without that are still missing */ needed: number }
/** How many pieces there are, and how many of them are ready. */
export function progress(): Progress {
  let done = 0, needed = 0;
  for (const j of jobs.values()) if (j.done) done++; else if (!j.extra) needed++;
  return { done, total: jobs.size, needed };
}

/** With nothing new for this long, the rest is not coming: a server that does not answer must not hold up the flight. ms */
export const STALLED = 12000;
/** How long the extras may take once everything else is there, ms. */
export const EXTRA = 5000;

/**
 * Decides, frame by frame, when the picture is complete. `frame` gets the time in ms and says whether the flight may start. The scene needs a few
 * frames to ask for its pieces, and a few smooth ones after the last piece came, because putting it on the screen takes time too.
 */
export class Readiness {
  private frames = 0; private calm = 0; private seen = -1; private moved = 0; private before = 0; private enough = Infinity;
  constructor(private readonly count: () => Progress = progress) {}
  /** How full the bar is, 0 to 0.99. It is empty until the scene has asked for everything: one ready piece out of one is not "done". Full only when the flight starts. */
  get share(): number { const { done, total } = this.count(); return this.frames < 5 || !total ? 0 : Math.min(done / total, 0.99); }
  frame(now: number): boolean {
    const { done, total, needed } = this.count(), took = this.frames ? now - this.before : 0;
    this.before = now;
    if (!this.frames++ || done !== this.seen) { this.seen = done; this.moved = now; this.calm = 0; }
    if (this.frames < 12) return false;
    if (needed) { this.calm = 0; this.enough = Infinity; return now - this.moved > STALLED; }
    this.enough = Math.min(this.enough, now);
    if (done < total) return now - this.enough > EXTRA;
    this.calm = took < 120 ? this.calm + 1 : 0;
    return this.calm >= 6 || now - this.moved > 3000; // a slow computer never gets smooth
  }
}

/** Downloads take turns, the lowest rank first: all at once on a slow connection, each would be so slow that every one of them gives up. */
const AT_ONCE = 16;
const line: Array<{ rank: number; go: () => void }> = [];
let running = 0;
function next() {
  while (running < AT_ONCE && line.length) {
    let first = 0;
    for (let i = 1; i < line.length; i++) if (line[i]!.rank < line[first]!.rank) first = i;
    running++;
    line.splice(first, 1)[0]!.go();
  }
}
export function inTurn<T>(rank: number, get: () => Promise<T>): Promise<T> {
  return new Promise<T>((done, fail) => {
    line.push({ rank, go: () => { get().then(done, fail).finally(() => { running--; next(); }); } });
    next();
  });
}
