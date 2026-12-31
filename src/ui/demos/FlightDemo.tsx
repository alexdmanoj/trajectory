import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_FLIGHT, simulateFlight } from '../../engine/flight';
import { duration, sampleTrack } from '../../engine/playback';
import PlayerScene from '../player/Scene';
import { classic, hasWebGL, useLive, useTick } from './live';

const WIND = 3; // m/s
const ON_PAD = 1.2, ON_GROUND = 3; // seconds held before the launch and after the landing

/** The app's own 3D flight, flying the Classic over and over. `cover` stays on top until there is a flight to show; then drag to look around. */
export default function FlightDemo({ cover }: { cover: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const live = useLive(box);
  const rocket = useMemo(classic, []);
  const result = useMemo(() => simulateFlight(rocket, { ...DEFAULT_FLIGHT, windSpeed: WIND, track: true }), [rocket]);
  // a clock of its own, so the player in the editor is left alone
  const clock = useMemo(() => ({ t: 0, playing: false, speed: 1, duration: duration(result) }), [result]);
  const opens = useMemo(() => { const i = result.track?.chute.findIndex((c) => c > 0) ?? -1; return i < 0 ? result.apogeeTime : result.track!.t[i]!; }, [result]);
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const scene = useMemo(() => ({ rocket, clock, wind: WIND, railLength: 1, launchAngle: 0, onReady, frameloop: live.seen && ready ? ('always' as const) : ('never' as const) }), [rocket, clock, live.seen, ready, onReady]);
  const webgl = useMemo(hasWebGL, []);
  const wait = useRef(0);
  const { play } = live;
  useEffect(() => { play(); /* it was asked for with the button on the still picture */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const running = live.seen && live.allowed && ready;

  useEffect(() => { if (!running) clock.playing = false; }, [running, clock]);
  // the 3D scene moves the clock along; this decides when it runs and how fast
  useTick(running && !!result.track, (dt) => {
    if (box.current) box.current.dataset.t = clock.t.toFixed(1);
    if (clock.t >= clock.duration) {
      wait.current += dt;
      if (wait.current >= ON_GROUND) { wait.current = 0; clock.t = 0; clock.playing = false; }
      return;
    }
    if (clock.t === 0 && !clock.playing) {
      wait.current += dt;
      if (wait.current < ON_PAD) return;
      wait.current = 0;
    }
    // real time until the parachute is open, then the long ride down goes faster, slowing again to land
    clock.speed = clock.t < opens + 2 ? 1 : sampleTrack(result.track!, clock.t).z < 15 ? 2 : 5;
    clock.playing = true;
  });

  return (
    <div className="demo demo-fly" ref={box} data-playing={running} aria-label="The predicted flight in 3D. Drag to look around.">
      {webgl && result.track ? <PlayerScene result={result} demo={scene} /> : <p className="demo-no3d">This browser can&rsquo;t show 3D.</p>}
      {webgl && result.track && !ready && cover}
    </div>
  );
}
