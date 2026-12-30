# Stages, boosters, pods and clusters

Trajectory flies rockets with more than one stage, strap-on boosters, pods and clusters of motors. This page says what the model does, what it assumes, how it was checked and what it does not do.

## What you can build

| Part | In the editor | What it does in the flight |
| --- | --- | --- |
| **Stage** | "+ Add part" → "Stages, boosters and pods" → Stage. The tree shows each stage as a heading; click one to set when it lets go | Stages are listed from the top (the part that keeps flying and lands under its parachute) to the bottom (lights first). When a stage lets go, it and every stage below it fall away |
| **Boosters** | Same menu. A set of identical bodies (nose, tube, fins, motor) hung on the side of a body tube, spaced evenly round it | Light at launch, and let go a set time after their motors have burned out |
| **Pods** | Same menu, "Pods" kind | The same kind of side body, but it stays on the rocket the whole flight (extra payload, weight, or motors that fly with the core) |
| **Cluster** | A motor mount's "Motors side by side" field (Advanced) | N identical motors in one mount, lit together. Thrust, weight and propellant are multiplied by N |
| **When a motor lights** | The motor's "Lights" field | At launch; after the stage below lets go (the usual way for an upper stage), with a delay; or never (the motor stays on board unlit) |
| **Parachute opens** | The parachute's "Opens" field | Besides apogee, altitude, timer and ejection: "When the stage below lets go" (a payload section above a booster) |

Two worked examples are on the home page and in the command palette ("Open the example"): a two-stage rocket (a booster with an F39 and a sustainer with an E12 that lights 0.3 s after the booster lets go, each on its own parachute) and a rocket with two strap-on boosters around a core. Both fly cleanly (stable after every let-go, no Design Doctor warnings) and are tested to stay that way.

## How the flight is worked out

`src/engine/staging.ts` builds a **plan** before the first simulation step:

1. Every motor gets its light-up time. The bottom stage and strap-ons light at launch plus their delay. An upper stage lights `delay` seconds after the stage below lets go.
2. A stage lets go `separationDelay` seconds after its last motor has burned out (a stage with no motor lets go with the stage below it). A set of boosters lets go `separationDelay` seconds after its motors have burned out. "Never" keeps a stage or a set of boosters on for the whole flight.
3. The plan then lists the **configurations** of the rocket after each let-go. Each configuration has its own mass, centre of gravity, centre of pressure, normal-force slope, drag model, inertia and reference area, worked out by the same analysis and drag code as a one-piece rocket.

`src/engine/flight.ts` then flies it. The step size is clamped so a step ends exactly at each light-up and each let-go. At a let-go the rocket switches to its next configuration; the centre of gravity moves along the body without moving the rocket's path, so nothing jumps. Thrust is the sum over the motors that are lit (count × thrust curve at time since that motor's own ignition); mass is the dry mass of the current configuration plus each motor's casing and its propellant still unburned.

What falls away is flown on its own from the moment it lets go (`simulateDrop`): it leaves end-on, with the area of its own cross-section, and meets the air more and more from the side as it turns over, up to a tumbling body of side-on area 0.6 × its own length × its own diameter, at drag coefficient 0.9; or it comes down under its own parachute if it has one (it opens at its top of climb), in the same wind. The path is sampled every 0.02 s for the first 1.5 s and every 0.1 s after that, so the 3D playback shows it falling and lying where it lands, and the Design Doctor can check where it comes down and how fast.

The 3D playback draws every flame in its own place, switches the drawn rocket at each let-go, and shows boosters and dropped stages falling behind to their own sides, coming down under the parachutes they have, and lying where they land. The "Boosters" camera (key 8) stays with them all the way down.

## What it assumes

- **Strap-on aerodynamics.** A set of boosters or pods is analysed as its own small rocket against the *main* body's reference area, then multiplied by the number of copies for mass and normal-force slope. Its drag (friction, nose and step pressure, base, fins) is added to the core's, multiplied by the number of copies. There is **no interference drag** between a booster and the core, and no change to the fins' lift from the nearby body.
- **Thrust is on the axis.** A set of two or more boosters spaced evenly round the body gives straight thrust. A **single** strap-on, or boosters of unequal burn, would push the rocket sideways; that is not modelled (the Design Doctor says so for a single booster).
- **No roll.** Fin cant is drawn and the 3D view spins the rocket for show, but the flight has no roll rate, in OpenRocket as here for the parts that matter to height.
- **Clusters are on the axis too.** The motors of a cluster are not placed off-axis; there is no extra base drag from the extra nozzles.
- **A dropped part tumbles.** There is no per-part orientation physics for what falls away; its landing speed is an estimate. Do not use it to decide where people may stand.
- **Pods keep their mass and drag** for the whole flight; a pod's own parachute is not simulated.
- **The landing-zone analysis and the "find a motor" search** change only the first motor in the design (the one in the first mount, which is the top stage's); the others stay as set.

## How it was checked

| Check | What it shows | Result |
| --- | --- | --- |
| **One-piece rockets did not change** | A 119-value snapshot (mass, balance, drag at five speeds, every flight metric, the track and the event list) of the five starters and a spread of templates, taken before the staging work, compared after it | Identical, bit for bit |
| **Independent physics (airless)** | In a vacuum (site altitude 120 km, ideal stability) a rocket's speed and height have a closed form: the integral of thrust over mass minus gravity. `tests/staging.test.ts` computes it separately from the thrust curves and compares it with the simulation for a two-stage rocket, a long coast between stages, strap-on boosters and pods | Within 1% |
| **Consistency** | Speed and height are continuous at a let-go; thrust has no gap where it should not; events come in order; the dropped part's path agrees with a plain projectile; a parachute on a dropped stage slows it; stability is checked after every let-go | Passing (20 tests) |
| **OpenRocket 24.12 on its own staged examples** | The bundled designs that use stages, boosters, pods, clusters and payload separation, with each motor's thrust scaled to the impulse OpenRocket's data file for it has (so the test is about staging and aerodynamics, not motor data files) | 32 simulations: median apogee difference **0.8%**, median top-speed difference 0.8%, **30 of 32 within 5%**, largest 7.2% |

OpenRocket comparison by design (apogee difference; the differences are Trajectory minus OpenRocket):

| Design | Simulations | Apogee difference | What it exercises |
| --- | --- | --- | --- |
| Two stage high power rocket | 2 | -0.7 to +0.1% | two stages; staging on burnout or on upper ignition; two parachutes that open differently per configuration |
| Three stage low power rocket | 3 | -5.1 to -2.1% | three stages |
| Parallel booster staging | 2 | -0.0 to +0.2% | two strap-on boosters; one configuration where they carry no motor |
| Airstart timing | 5 | +0.2 to +0.3% | a three-motor cluster plus a centre motor, lit at 0, 1, 2, 4 and 6 s |
| Pods, powered with recovery deployment | 4 | -2.5 to -0.5% | powered pods, an upper stage, motors that never light, stages switched off |
| Clustered motors | 5 | -0.8 to +1.4% | a four-motor cluster |
| Deployable payload | 5 | -2.4 to +1.4% | a payload parachute that opens when the lower stage lets go |
| ARC payload rocket | 1 | -0.0% | two stages with a payload parachute |
| Pods, airframes and winglets | 5 | -7.2 to -2.8% | unpowered pods with freeform winglets. The 7% is the first simulation, a 30 m flight on an A motor, which is sensitive to the exact thrust-curve shape; the importer now keeps three-point freeform fins |

Reproduce it with the steps in `scripts/openrocket/README.md`, then `OPENROCKET_EXAMPLES=<folder> npx vitest run tests/openrocket-staged.test.ts`. The reference numbers are in `tests/reference/` (made by OpenRocket 24.12 itself); the example `.ork` files are GPL data and are not included.

Running this comparison found and fixed real faults in the importer before it reached you: motor mounts nested inside other tubes were dropped, and so were the rings, bulkheads, couplers and parachutes inside couplers (23% of the two-stage rocket's weight); clusters were silently read as one motor (-90% apogee); and the settings OpenRocket keeps per flight configuration (parachute opening, when each motor lights, when each stage lets go, which stages are switched off) were ignored.

## What is not verified

- **No real flights.** Everything above compares Trajectory with OpenRocket and with physics, not with flights you can measure. OpenRocket is itself not within 5% of real altimeters (docs/VALIDATION.md §5), so agreement with it is not agreement with reality.
- **Interference between boosters and the core** is not modelled, and OpenRocket does not model it either for these designs; real boosters have it.
- **Separation dynamics.** The instant of separation, the push-off and any collision of a stage with the one above it are not modelled.
- **Off-axis thrust** (a single booster, or an uneven cluster).
- **Dropped parts** are rough: tumbling drag, no wake, no spin. The landing speed and place of a stage is an estimate.
- **Booster and stage recovery under a parachute** assumes the parachute opens cleanly at the set time.
- **In-app visuals** were checked by looking at both examples in a desktop browser (editor, side view, 3D playback with flames, let-go and landing, no console errors) on the development build, not on phones or every browser.
- Designs that set a motor to light on an **altitude** or **launch** event of another stage, or let a stage go on an **altitude** event, are approximated (a warning appears when importing).

## Importing from OpenRocket

The importer reads stages, parallel stages ("booster set"), pod sets, clusters, tubes inside tubes, and per-configuration motors, ignition, parachute opening, stage separation and active stages. The import dialog lists every flight configuration in the file by the motors in it. Parts Trajectory has no equivalent for (for example a freeform fin with fewer than four corners, as in the pod designs' winglets) are left out, and the import dialog says so. Export writes stages, boosters, pods, clusters, ignition and separation back out (checked by reading the file with Trajectory's own importer; not opened in OpenRocket).
