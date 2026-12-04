# NASA Space Apps 2026: Space Mission Design Game

The event has three modes (top-bar badge): **Mission Control** (the main game, `mc/`), **Model rockets** (the earlier hobby-rocket missions in the 3D designer, the files next to this README) and **Standard Designer** (the plain app).

## Mission Control (`mc/`)

A full-screen game: 12 missions modelled on real NASA flights (sounding rocket, Explorer 1, a CubeSat to the Space Station orbit, Landsat-style sun-synchronous orbit, ISS cargo, Hubble class, geostationary relay, lunar ascent, trans-lunar injection, Mars transfer, Mars ascent, a CubeSat to Mars). Nothing is ready-made: the player designs multi-stage rockets from 19 real engines (stages, clusters, strap-on boosters, tank walls, width) and, on CubeSat missions, a satellite from about 30 parts (power, radio, pointing, instruments, propulsion). Finished missions unlock engines and parts and earn up to three stars and a score out of 1000.

| Folder | What |
| --- | --- |
| `mc/data/` | worlds and launch sites, engines, CubeSat parts, the 12 missions, real-rocket templates |
| `mc/sim/` | rocket plan (rocket equation, thrust-to-weight, g-limits), the flight simulation (planar; gravity, 1976 standard atmosphere, Mars air, Moon vacuum, planet spin, max-Q, staging, closed-loop orbit insertion, steering tuner), the CubeSat evaluator (volume, mass, power, data, pointing, orbit life, science), scoring |
| `mc/ui/` | Mission map, Rocket builder, Satellite builder, Launch animation and debrief, Codex (engines, worlds, speed map, glossary, sources) |
| `mc/state.ts` | progress, designs and settings, kept in this browser (`trajectory.nasa2026.mc.v1`) |
| `tests/nasa-mc.test.ts` | a reference design that wins each of the 12 missions, physics checks, unlock and CubeSat checks |

All CSS classes in `mc/mc.css` start with `msn-` (the app already uses `mc-` for Monte Carlo) and are scoped under `.msn`.

Honest notes for Mission Control: the flight is a flat (planar) simulation of one orbital plane with automatic steering (vertical climb, kick, gravity turn, closed-loop insertion; an autopilot tunes it for each rocket). Engine figures are rounded public values (a few, such as solid motor masses, are approximate). Prices, CubeSat science scores and power and link numbers are game values. An orbit can overshoot its high point and still count if it meets the target. It is not endorsed by NASA and is not a flight-dynamics tool.

The core app gained one generic behaviour for this: when the active world has no air (`flightPatch.planet.surfaceAirDensity === 0`), the Launch conditions panels hide the wind and forecast controls ("No air on the Moon: no wind").

## The earlier model-rocket missions

A seasonal event added on top of Trajectory. Everything it needs lives in this folder, plus three small, generic plug-in points in the core app.

## Turn it off (go back to the plain designer)

- The event is off by default (`ENABLE_NASA_EVENT = false` in `src/config/events.ts`). People can turn it on in Settings > Events, or by opening the app with `?event=nasa`. Set the flag to `true` to make it the default again. With it off nothing of the event is loaded or even downloaded.
- While testing, add `?event=off` (or `?event=nasa`) to the address to override the flag.
- Users can also pick **Standard Designer** in the top-bar badge; the designer then behaves exactly as it always did.

To remove the event for good, delete `src/events/`, `src/config/events.ts` and `tests/nasa-event.test.ts`, and remove the `./events` import and the two tags (`<EventHeaderSlot />`, `<EventMount />`) from `src/App.tsx`. The plug-in points below can stay: they are empty by default.

## What lives where

| Where | What |
| --- | --- |
| `src/events/nasa-space-apps/` | missions, planets, price list, scoring, ready-made designs, all event screens |
| `src/config/events.ts` | the on/off flag and the `?event=` override |
| `src/events/index.tsx` | the only door the app uses (lazy loaded, renders nothing when off) |

## The generic plug-in points in the core (no event content in them)

- `src/engine/planet.ts` and `FlightOptions.planet` in `src/engine/flight.ts`: optional gravity, surface air density and scale height. Without a planet the flight is the same as ever (international standard atmosphere, 9.80665 m/s²).
- `src/store/extensions.ts`: an empty store that can add options to every simulated flight and replace the 3D scene's colours. `flightOptions()` reads it; the scene reads it.
- `src/ui/player/Scene.tsx` and `SkyExtras.tsx`: take ground, sky, fog and light from that store when it holds a theme (and hide trees, lakes, clouds and the space station on a bare world).

## Honest notes

- Mission targets, budgets and constraints are the ones set for this event. They are game rules, not NASA requirements.
- The price list in `cost.ts` is invented for the game (material cost from the parts library times a factor, motors by impulse class, payload per gram).
- Planet numbers (gravity, surface air density, scale height) are the standard NASA fact-sheet values; Mars and Moon flights use a simple exponential atmosphere. The flight model was matched to OpenRocket on Earth, not checked against real flights, and it has not been checked against any flight on another world.
- Earth missions use the app's own standard atmosphere, which has the same sea-level numbers.
- The Moon mission is ballistic: with no air there is no drag, no steering and no parachute, so the landing is not judged.
