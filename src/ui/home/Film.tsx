import { useEffect, useRef, useState } from 'react';

/** The 51-second film. Only its cover loads with the page; the video itself is fetched when someone presses play. */
export function Film() {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'stopped' | 'loading' | 'playing'>('stopped');
  const [started, setStarted] = useState(false); // the cover stays up until there is a picture to show
  const [failed, setFailed] = useState(false);
  // it plays with sound, so it stops when it is scrolled out of sight
  useEffect(() => {
    const v = video.current;
    if (state === 'stopped' || !v || !('IntersectionObserver' in window)) return;
    const watch = new IntersectionObserver(([e]) => { if (e && !e.isIntersecting) v.pause(); });
    watch.observe(v);
    return () => watch.disconnect();
  }, [state]);
  const fail = () => { setState('stopped'); setStarted(false); setFailed(true); };
  // no player bar: the whole picture is the button, a click plays and a click pauses
  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (state !== 'stopped') { v.pause(); return; }
    setFailed(false);
    setState('loading');
    if (v.error) v.load(); // after a failed download it has to start over
    v.play().catch((e: unknown) => { if ((e as DOMException).name !== 'AbortError') fail(); });
  };
  return (
    <section className="ld-film" id="film" aria-labelledby="film-title" data-started={started || undefined}>
      <h2 id="film-title">From a drawing to a 3D-printed rocket, in 51 seconds</h2>
      <div className="film-frame">
        <video ref={video} src="film/trajectory.mp4" preload="none" playsInline disablePictureInPicture aria-hidden={!started}
          onPlaying={() => { setStarted(true); setState('playing'); }} onWaiting={() => setState('loading')} onPause={() => setState('stopped')}
          onEnded={() => { setState('stopped'); setStarted(false); }} onError={fail}
          aria-label="Animated film: a rocket is drawn, built from its parts, checked for stability and launched. It lands by parachute among 300 simulated landing spots. Then its parts are 3D printed and put together." />
        <button type="button" className="film-cover" onClick={toggle} aria-label={state === 'stopped' ? undefined : 'Pause the film'}>
          {!started && <img src="film/cover.jpg" alt="" width={1920} height={1080} loading="lazy" decoding="async" />}
          {state === 'loading' && <span className="film-play">Loading…</span>}
          {state === 'stopped' && <span className="film-play"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor" /></svg>{started ? 'Keep watching' : 'Play the film'}</span>}
        </button>
      </div>
      {failed && <p className="film-note" role="status">The film couldn&rsquo;t load. Check your connection, then press play again.</p>}
    </section>
  );
}
