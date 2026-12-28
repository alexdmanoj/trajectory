/** Thrown when a service takes too long to answer. */
export class TooSlow extends Error {}

/** Runs a request that is given up after `ms`, or when `outer` is cancelled, so that a stuck service never holds the app up. */
export async function withPatience<T>(ms: number, run: (signal: AbortSignal) => Promise<T>, slow: string, outer?: AbortSignal): Promise<T> {
  const c = new AbortController(), stop = () => c.abort();
  if (outer?.aborted) stop(); else outer?.addEventListener('abort', stop);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => { no(new TooSlow(slow)); c.abort(); }, ms); });
  try { return await Promise.race([run(c.signal), late]); }
  finally { clearTimeout(timer); outer?.removeEventListener('abort', stop); }
}
