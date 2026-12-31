/**
 * Numbers that the page (DOM) and the 3D scene both read every frame. A plain object, not React state:
 * scrolling must not re-render anything, only move things.
 */
export const live = {
  /** Scroll progress, 0..1, as it is right now. */
  target: 0,
  /** The same, eased, so the movement glides instead of stepping with the wheel. */
  eased: 0,
  /** When the launch began (performance.now), or 0 before it. */
  launchedAt: 0,
  /** The pointer, -1..1 across the screen, for a little parallax. */
  px: 0,
  py: 0,
  /** Quiet mode (the Motion setting, or the system's): no spinning on its own, no smoke, a short launch. */
  calm: false,
};

export const isCalm = (): boolean => {
  const m = document.documentElement.dataset.motion;
  return m === 'reduce' || (m !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
};

let webgl: boolean | null = null;
/** Whether this browser can draw 3D. Asked once, as asking is slow, and the test drawing is given back. */
export const hasWebGL = (): boolean => {
  if (webgl !== null) return webgl;
  try {
    const c = document.createElement('canvas'), gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    webgl = !!gl;
  } catch { webgl = false; }
  return webgl;
};

/** Seconds from ignition until the rocket is out of sight and the page can hand over to the home page. */
export const LAUNCH_SECONDS = 5.2;
