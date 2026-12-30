import { describe, expect, it, vi } from 'vitest';
import { EXAMPLES } from '../src/engine/examples';
import { simulateFlight } from '../src/engine/flight';
import { useDesign } from '../src/store/design';
import { flightOptions } from '../src/store/launch';
import { pilot } from '../src/store/pilot';
import { clock, flyOn, lastSticks, unflown, usePlayer } from '../src/store/player';

// the predicted flight is normally worked out in a background worker, which there is none of here
vi.hoisted(() => { (globalThis as { Worker?: unknown }).Worker = class { postMessage() { /* never answers */ } }; });
vi.mock('../src/store/flight', async (load) => ({ ...(await load<object>()), runTrackedFlight: async (o: object) => simulateFlight(useDesign.getState().rocket, flightOptions({ track: true, ...o })) }));
const load = async (id: string, fault: 'none' | 'wire' = 'none') => {
  const r = EXAMPLES.find((e) => e.id === id)!.build();
  useDesign.setState({ rocket: r }); usePlayer.setState({ countdownOn: false });
  await usePlayer.getState().openPlayer();
  if (fault !== 'none') { usePlayer.getState().setPending({ bayFault: fault }); await usePlayer.getState().refly(); }
  usePlayer.getState().skipCountdown();
  return r;
};

describe('a live flight in the player', () => {
  it('notes the sticks, and the simulator gives exactly the same flight again from them', async () => {
    const r = await load('radio');
    expect(usePlayer.getState().radio).toBe(true); expect(usePlayer.getState().live).toBe(true); expect(clock.playing).toBe(true);
    usePlayer.getState().seek(50); expect(clock.t).toBe(0); // there is nothing to look ahead to yet
    for (let i = 0; i < 4000 && usePlayer.getState().live; i++) {
      clock.t += 1 / 60;
      flyOn(Math.sin(clock.t * 2), clock.t > 3 ? 0.5 : 0, false, 0, 0);
    }
    const st = usePlayer.getState(), log = lastSticks.log;
    expect(st.live).toBe(false); expect(unflown(st)).toBe(false); expect(log.length).toBeGreaterThan(50);
    const same = simulateFlight(r, flightOptions({ track: true, landingFault: 'none', bayFault: 'none', sticks: log }));
    expect(st.result!.flightTime).toBe(same.flightTime); expect(st.result!.drift).toBe(same.drift);
    expect(st.result!.track).toEqual(same.track);
    expect(Math.abs(st.result!.track!.y[200]! - st.plan!.track!.y[200]!)).toBeGreaterThan(1); // it did not go where it was predicted to go
    usePlayer.getState().restart(); expect(usePlayer.getState().live).toBe(false); expect(usePlayer.getState().result).toBe(st.result); // watching again shows the same flight
    usePlayer.getState().closePlayer();
  });
  it('leaves a rocket without a receiver as it was: the flight is worked out first and then played', async () => {
    await load(EXAMPLES[0]!.id);
    const st = usePlayer.getState();
    expect(st.radio).toBe(false); expect(st.live).toBe(false); expect(st.result).toBe(st.plan); expect(clock.duration).toBeGreaterThan(5);
    st.seek(3); expect(clock.t).toBe(3); usePlayer.getState().closePlayer();
  });
  it('opens the parachute when the switch is used, and says why when it could not', async () => {
    const run = (chuteAt: number) => { for (let i = 0; i < 6000 && usePlayer.getState().live; i++) { clock.t += 1 / 60; flyOn(0, 0, clock.t > chuteAt, 0, 0); } return usePlayer.getState().result!; };
    await load('radio'); const early = run(5);
    expect(early.bay!.by).toBe('radio'); expect(early.bay!.openT).toBeGreaterThan(5); expect(early.bay!.openT).toBeLessThan(5.1);
    await load('radio', 'wire'); const none = run(5);
    expect(none.deployed).toBe(false); expect(none.bay!.why).toMatch(/not connected/);
    usePlayer.getState().closePlayer();
  });
  it('starts afresh when it is launched again: the switch is off and the old sticks are gone', async () => {
    await load('radio'); pilot.chute = true; for (let i = 0; i < 60; i++) { clock.t += 1 / 60; flyOn(1, 0, false, 1, 0); }
    usePlayer.getState().restart();
    expect(pilot.chute).toBe(false); expect(clock.t).toBe(0); expect(usePlayer.getState().live).toBe(true); expect(usePlayer.getState().result!.track!.t.length).toBeLessThan(20);
    usePlayer.getState().closePlayer(); expect(usePlayer.getState().live).toBe(false);
  });
});
