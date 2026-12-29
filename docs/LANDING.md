# Propeller landing (experimental)

A third way down, next to a parachute and a streamer. A ring of electric motors and propellers holds the rocket upright from the top of its flight, lets it fall tail first, brakes it and sets it down on four legs.

**This is a simulation only.** It has not been compared with a real landing or with another simulator, and it is not part of the numbers in [VALIDATION.md](VALIDATION.md). It contains no software for flying a real rocket.

The idea comes from [HopLab](https://hoplab.space), Jonathan Huettmann's open-source project. No HopLab code is used here: the model below was written for Trajectory.

Code: `src/engine/lander.ts` (kit and landing), `src/engine/landingTrials.ts` (repeated flights), `tests/lander.test.ts`.

## What it does to the climb

The kit is a weight in the design, so it moves the balance point and lowers the height like any other part. Its arms, still propellers and legs add a fixed drag area. They are **not** counted as lifting surfaces, so their effect on the center of pressure is left out.

## The parts

| Item | What is assumed |
|---|---|
| Motor, propeller and speed controller | 5 g + 5.2 g per newton of push, each |
| Arms and legs | 12 g + 1.6 g per newton of total push |
| Flight controller and sensors | 45 g |
| Battery | 130 Wh per kg, 80% of it usable, at most 4000 W per kg |
| Largest usual push of a propeller | 775 N per square metre of its width squared (12.5 N for a 5 inch one) |

These are typical hobby figures chosen by hand, not measurements. Weigh your own parts and type the weight in.

"Size it for this rocket" chooses a total push of 2.4 times the landing weight, propellers a little larger than the smallest that fit, and a battery that can feed full push and at least 30 seconds of hovering.

## The way down

- The rocket moves in three dimensions, in steps of 5 ms, using the same body aerodynamics as the climb. Falling tail first, the air tries to turn it round; the propellers have to hold it.
- Power comes from momentum theory: push^1.5 / sqrt(2 x air density x propeller area), at 50% overall efficiency.
- Motors follow their orders with a 0.05 s lag. Turning force comes from the difference between the two sides, so there is none left at zero push or at full push.
- Up to 25% of the push is lost while the propellers sink through their own wash (vortex ring state).
- The fall speed is held between 3 and 25 m/s, slow enough that the propellers can still turn the rocket.
- It aims for a spot 5 m downwind of the pad, waits about 6 m up until it is over that spot and still, then comes down.
- Gusts are a quarter of the wind speed, coming and going over one to six seconds. The position is off by up to 1.2 m in the repeated flights.

Not modeled: ground effect, the exhaust and casing heat, vibration, sensor noise and drift, battery voltage dropping as it empties, bending of the arms and legs, rough or sloping ground, and roll.

## How a landing is judged

| Result | When |
|---|---|
| Lands upright | 1.5 m/s or slower, within 12 degrees of upright, and it stays up |
| Lands hard | Stays up, but faster or more tilted than that |
| Tips over | Sideways speed at touchdown, or the wind, carries it over its feet |
| Crashes | Faster than 4 m/s, more than 34 degrees over, or the propellers never started |
| Saved by its parachute | The landing was given up higher than 15 m and the backup opened |

## The repeated flights

The panel flies 30 flights for each of six cases. In every one the wind, launch angle, motor thrust, gusts and position error differ a little.

| Case | What changes |
|---|---|
| Normal flight | Your wind, give or take a quarter |
| Strong wind | Twice your wind, at least 8 m/s |
| Late start | The propellers start 1.5 s late |
| Weak battery | 25% less push |
| Position lost | No GPS: it stays upright but drifts with the wind |
| One propeller breaks | Partway down. Four cannot recover; six or eight can |

A high score means the simulated landing works under these assumptions. It is not a chance of success for a real rocket.
