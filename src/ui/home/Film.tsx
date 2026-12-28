import { useEffect, useRef, useState } from 'react';

/** The 39-second film. Only its cover loads with the page; the video itself is fetched when someone presses play. */
export function Film() {
  const video = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  // it plays with sound, so it stops when it is scrolled out of sight
  useEffect(() => {
    const v = video.current;
    if (!started || !v || !('IntersectionObserver' in window)) return;
    const watch = new IntersectionObserver(([e]) => { if (e && !e.isIntersecting && !document.fullscreenElement && !document.pictureInPictureElement) v.pause(); });
    watch.observe(v);
    return () => watch.disconnect();
  }, [started]);
  const play = () => {
    const v = video.current;
    if (!v) return;
    setFailed(false);
    setStarted(true);
    v.focus({ preventScroll: true });
    // edge to edge, the film is taller than most windows: full screen shows all of it (where that isn't allowed it plays in the page)
    if (v.offsetHeight > window.innerHeight - 60) v.requestFullscreen?.().catch(() => {});
    v.play().catch((e: unknown) => { if ((e as DOMException).name !== 'AbortError') { setStarted(false); setFailed(true); } });
  };
  return (
    <section className="ld-film" id="film" aria-labelledby="film-title" data-started={started || undefined}>
      <h2 id="film-title">From a drawing to a landing, in 39 seconds</h2>
      <div className="film-frame">
        <video ref={video} src="film/trajectory.mp4" preload="none" playsInline controls={started} tabIndex={started ? 0 : -1} aria-hidden={!started}
          onEnded={() => { if (document.fullscreenElement === video.current) void document.exitFullscreen(); }}
          aria-label="Animated film: a rocket is drawn, built from its parts, checked for stability and launched. It lands by parachute among 300 simulated landing spots." />
        {!started && (
          <button type="button" className="film-cover" onClick={play}>
            <img src="film/cover.jpg" alt="" width={1920} height={1080} loading="lazy" decoding="async" />
            <span className="film-play"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor" /></svg>Play the film</span>
          </button>
        )}
      </div>
      {failed && <p className="film-note" role="status">The film couldn&rsquo;t load. Check your connection, then press play again.</p>}
    </section>
  );
}
