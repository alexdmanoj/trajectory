# Template library

**What it is.** For every motor in `src/data/motors.json` (718 motors from Estes, Quest, AeroTech, Cesaroni, Loki and Apogee), `src/data/templates.json` holds one rocket design found by a computer search. The Templates page (`#/templates`) lists them; "Open template" loads one into the editor, where everything can be changed.

**Result.** 653 of the 718 designs pass every rule. The other 65 are tagged "needs review" and list what failed: 17 cannot reach 15 m/s even on the longest rail the search allows (3.5 m), 60 have thrust-to-weight under 5:1, 6 have an ejection delay that is too short for the climb, 2 land outside the 4 to 6 m/s window (some fail more than one rule). They are almost all gentle, long-burn motors, which are heavy for the tube they need.

**What it is not.** Every design is a computational suggestion, not a certified plan. The builder must check it and follow local safety codes (NAR / TRA) before flying. This is shown on the Templates page, in every dialog and in the editor banner. Designs that could not meet every rule are tagged "needs review" and list what failed.

## How a design is found

1. **Genome.** A design is ten numbers between 0 and 1 (`src/engine/templates/genome.ts`): nose shape, nose length, body length, number of fins (3 or 4), fin root chord, tip taper, span, sweep, nose weight, and target descent speed. `buildFromGenome` turns them into a normal Trajectory rocket.
2. **Fixed choices.** For motors up to 160 N·s the body tube is the smallest standard tube whose inside holds the motor (Estes BT sizes; dimensions are typical, not exact). A bigger motor gets a fiberglass tube that grows with its total impulse (`tubeForMotor`: at least 0.0112 × impulse^0.3 metres across, about 54 mm for an H, 75 to 98 mm for a J, 6 in for a big K or L), because the same motor in a thin cardboard tube would pass the speed of sound. Material, wall thickness, launch lug and motor position follow from the tube size.
3. **Repair.** After building, stability is brought into 1.5 to 2.5 calibers: if too low, the fins are scaled up (to 1.6×) and then nose weight is added; if too high, the fins are scaled down. The parachute is then sized from the landing weight for the chosen descent speed (4 to 6 m/s). The ejection delay is the shortest available delay that fires just after apogee; the flight is then simulated with that delay, so a delay that fires early lowers the stored apogee and is flagged.
4. **Search.** Differential evolution (rand/1/bin, F = 0.55, CR = 0.85, population 18, 16 generations for the shipped library; 24 by 24 in the app) over the ten numbers, seeded so it is reproducible. Each candidate is flown with the apogee-only simulator.
5. **Rules (all adjustable in the app).** Stability 1.5 to 2.5 cal; at least 15 m/s at the end of a 1 m rail; average thrust at least 5 times the weight; parachute descent 4 to 6 m/s; ejection no more than 0.7 s before apogee; body matched to the motor. A candidate that breaks a rule gets a large penalty proportional to how badly.
6. **Fin flutter and rail.** Each candidate's fins are thickened until they clear the flight with a flutter margin of 1.6 (`fixFlutter`; if that is not enough they are changed to fiberglass, then carbon; a design whose fins cannot be saved is heavily penalised). A heavy rocket on a gentle motor gets a longer launch rail (1 to 3.5 m, in half-metre steps) instead of failing the 15 m/s rule: the template stores it, and opening the template sets the launch rail to match.
7. **Final numbers** for the stored template are recomputed with the accurate (not the fast) solver.

## Goals ("modes")

| Mode | What it minimises |
|---|---|
| Max altitude | minus the apogee |
| Max stability / safety | minus a score: 30 for rail speed (up to 40 m/s), 30 for thrust-to-weight (up to 20:1), 30 for stability close to 2 cal, 10 for descent speed close to 4.5 m/s |
| Lowest cost | the estimated build cost |
| Best beginner build | 5 × difficulty + 0.5 × cost − 0.01 × apogee |
| Lightest | launch weight |
| Target altitude | distance from the height you enter |

The shipped library is the **Max altitude** search for every motor. The other goals are computed on demand in the app (Templates → Details & optimize), in a Web Worker with a progress bar.

## Estimates

- **Build cost** (rough US dollars, excluding the motor): material mass times a per-kilogram price from the material table, plus the parachute at $30 per square metre of canopy, a few dollars of glue and paint, and small fixed items. The prices are rough and not tied to a supplier.
- **Difficulty** (0 to 100): grows with motor class, adds for high-power certification, fiberglass, very large tubes, tapered or swept fins, four fins, nose weight and complex nose shapes. Under 32 is "Beginner", under 58 "Intermediate".

## Tags

Power class (low, mid, high), "L1 cert" (H and I motors), "L2 cert" (I to L), "L3 cert" (M and up), "kids' first rocket" (class 1/4A to B, 18 mm or smaller, easy build), "beginner", "needs review", "discontinued motor". You can add your own tags to your saved templates.

## Editor features

- **Started from the template** banner with **Reset to template** (puts the design back exactly) and **Compare to template** (both flown in calm air on a 1 m rail: height, stability, rail speed, thrust-to-weight, weight, landing speed, cost).
- **Save as template** keeps any design in your own list (stored in the browser) with tags.

## Rebuilding the library

```
node scripts/build-templates.mjs   # about 10 to 20 minutes on 8 cores; writes src/data/templates.json
```

It runs `scripts/template-shard.ts` in parallel processes with `vite-node`. Re-run it after changing the motor database, the tube sizes or the design builder. `tests/templates.test.ts` checks the library has one template per motor and that sampled templates rebuild to the stored numbers.

## Limits

- The search is short, so the result is a good design, not a proven best one: a longer in-app search often finds a slightly better one.
- Rules are checked with the same simulator as everything else in Trajectory, which agrees with OpenRocket to a few percent on its own examples but has not been checked against real flights of these templates. Real builds will differ (finish, glue, weight of paint).
- One tube per motor from a short list; no clusters, no staging, no boat-tails, only trapezoidal fins.
- Manufacturers' maximum liftoff weights are not in the data. Thrust-to-weight is the only weight rule.
- Gentle long-burn motors in the tube they need still cannot get to speed on the longest rail the search allows; those are tagged "needs review".
- Before this check was added, 43 of 125 sampled templates had fins that would flutter, and many large motors sat in thin cardboard tubes at Mach 1.5 to 3; a scan of a third of the library (240 designs, calm air and 15 m/s wind) now flags about 1 in 10 with a warning or error from the Design Doctor, all in the "needs review" group or a close call (a delay a second off, a rail speed of 14.6 instead of 15 m/s).
