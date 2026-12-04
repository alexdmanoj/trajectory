import { nasaEventEnabled } from '../../config/events';
import { useExtensions } from '../../store/extensions';
import { SCENES } from './scenes';
import { activePlanet, useNasa } from './store';

let stop: (() => void) | null = null;

/** Hand the active world to the simulator and the 3D scene (and take it back again in the standard designer). */
function apply() {
  const s = useNasa.getState();
  const ext = useExtensions.getState();
  if (!nasaEventEnabled() || s.mode !== 'mission') {
    if (ext.flightPatch !== null || ext.scene !== null) ext.set({ flightPatch: null, scene: null });
    return;
  }
  const p = activePlanet(s);
  // Earth is flown with the app's own standard atmosphere, which has these same sea-level numbers
  const patch = p.id === 'earth' ? null : { planet: { name: p.name, gravity: p.gravity, surfaceAirDensity: p.surfaceAirDensity, scaleHeight: p.scaleHeight, temperature: p.temperature, soundSpeed: p.soundSpeed } };
  const scene = SCENES[p.id];
  const same = (ext.scene === scene) && JSON.stringify(ext.flightPatch) === JSON.stringify(patch);
  if (!same) ext.set({ flightPatch: patch, scene });
}

/** Start keeping the simulator and scene in step with the event. Returns a function that stops and puts everything back. */
export function installNasaEvent(): () => void {
  if (stop) return stop;
  const unsub = useNasa.subscribe(apply);
  apply();
  stop = () => { unsub(); useExtensions.getState().set({ flightPatch: null, scene: null }); stop = null; };
  return stop;
}
