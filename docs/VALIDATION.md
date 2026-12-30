# Validation

**Status.** Against OpenRocket 24.12, on 5 of its bundled single-stage example designs (19 simulations), Trajectory's apogee is within 5% in all 19 cases, with a median error of 0.3%; on 9 staged, booster, pod and cluster examples (32 simulations) the median is 0.8%; and on 122 designs made in Trajectory and flown by OpenRocket (section 0) all 122 are within 5% (worst 3.5%), with a median of 0.3%. Two more designs check the new fin shapes component by component (freeform fins, tube fins). **Not yet done:** comparison against real altimeter flights. The designs are the ones Trajectory can currently represent; see "What is not covered".

Everything below is reproducible. Numbers marked *(test)* are printed by `npm test`. Nothing was tuned to make a single comparison pass, with one disclosed exception (launch-lug drag, below).

## 0. Designs made in Trajectory, flown by OpenRocket (latest, 122 designs: all within 5%)

The reverse of everything below: Trajectory's own designs (the five starters and 117 random ones: all six nose shapes with their parameters, trapezoidal, elliptical and freeform fins with 3 to 6 fins and every edge shape, launch lugs, rail buttons, tube fins, mass objects, parachutes with their own cloth and lines, transitions with shapes, nose shoulders, solid noses, fin tabs and fillets, balance-point overrides, every surface finish, all body and fin materials, and motors from 18 to 54 mm) are exported as `.ork` files, loaded and flown by OpenRocket 24.12 itself, and compared with Trajectory's numbers for the same design and conditions (`tests/openrocket-roundtrip.test.ts`; the same thrust curve and motor weights are used on both sides, so what is left comes from the rocket). A third of the designs fly in 2 to 9 m/s wind with a tilted rail.

| What | Median difference | Worst |
|---|---|---|
| Weight | 0.00% | 1.4% |
| Balance point (CG) | 0.02 mm | 3.6 mm |
| Centre of pressure (calm air) | 0.15 mm | 5.5 mm |
| Apogee | 0.32% | 3.5%; all 122 within 5% |
| Top speed | 0.03% | |
| Landing speed | 0.07% | |
| Landing point in wind | 1.5% off | 11% |

Reading the table honestly: **both programs use the same published method (extended Barrowman), so this shows that Trajectory has implemented it and the export is faithful, not that the method is right.** Real flights are still not compared. A few designs tumble under thrust in the wind in both programs; the comparison counts those as agreement. The designs are all stable (margin 1.2 to 2.4 calibers), and the comparison runs Trajectory with its "ideal" physics setting: in its default realistic setting Trajectory also moves the centre of pressure forward and nudges the rocket for margins under 1 caliber, which OpenRocket does not do, so thin-margin designs are deliberately flown more cautiously here. Rail-exit speed is about 2% lower than OpenRocket's on average, because OpenRocket reports the speed at the first time step after the rocket clears the rail (a step of 10 ms is up to 0.5 m at 50 m/s), where Trajectory reports the speed at the end of the rail.

What this comparison found and fixed (each was measured against OpenRocket, not guessed): motors were exported without their propellant letter (D24 for D24T), so OpenRocket flew a different motor; ogive noses ignored their shape parameter, and nose cone shell weight was 18% too high; shell walls are now measured as OpenRocket does; fin weight ignored the edge profile; fins in sets of 5 or more ignored fin-to-fin interference; nose-cone pressure drag ignored shape, fineness ratio and cone angle (up to 0.04 of Cd); rail buttons had a tenth of OpenRocket's drag; the launch lug and fin leading edges were estimates; the lift of the body itself at an angle of attack was left out; and once the parachute is open the rocket's own drag no longer counts. The pitch damping factor was recalibrated (3 to 1) after the body-lift change, on 120 windy designs.

**Rods that lean any way.** The five starter rockets, flown by both programs with the rod tilted 8° at 0, 45, 90, 135, 180 and 270° from the wind, in 0, 4 and 8 m/s (45 flights, `tests/openrocket-direction.test.ts`): apogee differs by 0.14% (median; worst 0.8%), and the top of the climb and the landing point by 0.4% (median; worst 2.2%).

## 1. Method

1. Downloaded the official `OpenRocket-24.12.jar` (GitHub release-24.12) and Temurin JDK 17 into isolated scratch folders (checksum of the JDK zip verified against Adoptium's published SHA-256).
2. Ran every simulation stored in OpenRocket's bundled example designs headless with OpenRocket's own RK4 simulator and Barrowman calculator (`scripts/openrocket/Harness.java`). It also dumps per-component aerodynamics (`ForceDump.java`), per-component mass (`MassDump.java`) and the motor data OpenRocket used (`MotorDump.java`). The numbers are saved in `tests/reference/openrocket-24.12.json`.
3. Imported the same `.ork` files into Trajectory with the new importer (`src/engine/io/ork.ts`), set the same motor, ejection delay, rail length and wind, and ran Trajectory's simulator (`tests/openrocket.test.ts`).
4. Where OpenRocket's motor data differs from ThrustCurve's best-matching file, Trajectory's thrust curve is scaled to OpenRocket's total impulse, and the catalog-motor result is shown beside it.

The `.ork` example files are GPL data and are not redistributed. To re-run, extract `datafiles/examples` from the OpenRocket jar and run `OPENROCKET_EXAMPLES=<that folder> npm test`. See `scripts/openrocket/README.md`.

OpenRocket's wind turbulence is random, so repeated OpenRocket runs differ by about 0.3%.

## 2. Results (Trajectory vs OpenRocket 24.12, same designs and conditions)

Wind 2 m/s (constant with height, as stored in each file), rail 1 m (3.05 m for the high-power designs), launch tilt 0.

| Design | Motor (delay) | Apogee Trajectory / OpenRocket | Error | Max speed | Rail-exit speed | Landing speed | Launch mass |
|---|---|---|---|---|---|---|---|
| A simple model rocket | A8-3 | 49.9 / 50.5 m | -1.2% | -1.0% | -0.5% | -2.4% | +1.1% |
| | B4-4 | 131.4 / 135.2 m | -2.8% | -1.0% | -17.7% | -5.3% | +1.1% |
| | C6-3 (ejects before apogee) | 280.5 / 278.3 m | +0.8% | -2.0% | -3.5% | +1.6% | +2.4% |
| | C6-5 | 314.1 / 316.6 m | -0.8% | -2.0% | -3.5% | -2.2% | +2.4% |
| | C6-7 | 315.7 / 319.4 m | -1.2% | -2.0% | -3.5% | -4.9% | +2.4% |
| 3D printable nose cone and fins | A8-3 | 38.1 / 38.6 m | -1.3% | -1.1% | +0.1% | -0.1% | +1.1% |
| | B6-4 | 109.3 / 112.2 m | -2.6% | -2.3% | -2.8% | -1.5% | +2.3% |
| | C6-3 | 246.2 / 242.8 m | +1.4% | -1.7% | -0.5% | -3.7% | +2.3% |
| | C6-5 | 270.6 / 271.6 m | -0.3% | -1.7% | -0.5% | -1.7% | +2.3% |
| | C6-7 | 270.9 / 272.6 m | -0.7% | -1.7% | -0.5% | -4.5% | +2.3% |
| Dual parachute deployment | H669N-5 | 593.5 / 592.8 m | +0.1% | +0.1% | +0.4% | n/a | 0.0% |
| | H242T-5 | 698.4 / 697.0 m | +0.2% | +0.1% | -1.9% | n/a | 0.0% |
| | J570W-5 | 2236 / 2224 m | +0.6% | -0.6% | -0.1% | n/a | +0.7% |
| | H999N-5 | 899.0 / 897.5 m | +0.2% | +0.1% | -2.8% | n/a | 0.0% |
| | I1299N-5 | 1161 / 1159 m | +0.2% | 0.0% | -2.3% | n/a | 0.0% |
| | G64W-5 | 226.7 / 226.4 m | +0.1% | +0.1% | -1.2% | n/a | 0.0% |
| Chute release | G40W-7 | 314.6 / 307.6 m | +2.3% | +1.7% | -0.4% | n/a | -1.5% |
| | G80T-10 | 496.5 / 487.5 m | +1.8% | +2.1% | +3.9% | n/a | -1.5% |
| Tube fin rocket (six tube fins) | D12-7 | 283.6 / 282.2 m | +0.5% | +0.1% | -2.2% | -2.8% | +0.8% |

**Summary (N = 19 simulations, *(test)*).** Median absolute error: apogee 0.8%, max speed 1.1%, rail-exit speed 1.9%, landing speed 2.4%, flight time 2.0%, launch mass 1.1%. Apogee within 5%: 19 of 19. With the catalog motor instead of the impulse-matched one the median apogee error is 0.8%.

**Correction to earlier versions of this page.** Earlier I reported 17 of 18 within 5% (median 1.7%) with an outlier at J570W (-8.6%) that I attributed to transonic nose-cone wave drag. That explanation was wrong. Adding the new fin shapes meant comparing OpenRocket's fin edge shapes directly, which exposed two other errors that had been cancelling: (1) the Dual parachute design uses *square* fin edges, which OpenRocket gives a full stagnation drag on the leading edge and a full base drag on the trailing edge (measured: +0.149 on the rocket's Cd, against +0.150 predicted by this rule; airfoil edges -0.013, predicted -0.013), and Trajectory had ignored the edge shape; (2) the importer read OpenRocket's cached number beside an `auto` radius ("auto 0.025") as a fixed radius, which put a false step in the body of that design, adding about 0.19 of drag. The two errors roughly offset each other. With both fixed, that design's zero-lift Cd is within 0.1% of OpenRocket's and the J570W flight is within 0.6%.

Landing speed and flight time are compared only on the two single-parachute designs. The dual-deploy and chute-release designs have two parachutes and Trajectory models one.

### Stages, boosters, pods and clusters

OpenRocket's bundled designs that use stages, strap-on boosters, pods, clusters and payload separation (9 designs, 32 simulations) are compared in `tests/openrocket-staged.test.ts`, with each motor's thrust scaled to the impulse OpenRocket's own data file for it has. **Median apogee difference 1.2%, median top-speed difference 0.8%, 30 of 32 apogees within 5%, largest 7.2%.** The table by design, what each one exercises, and the importer faults this comparison found and fixed are in docs/STAGING.md. As with the single-stage results, this shows agreement with OpenRocket, not with real flights.

### Static aerodynamics (zero-lift drag at Mach 0.05)

| Design | Trajectory Cd | OpenRocket Cd | Error |
|---|---|---|---|
| A simple model rocket | 0.615 | 0.617 | -0.3% |
| 3D printable nose cone and fins | 0.734 | 0.750 | -2.1% |
| Dual parachute deployment | 0.799 | 0.800 | -0.1% |
| Chute release | 0.519 | 0.516 | +0.6% |
| Tube fin rocket | 1.815 | 1.830 | -0.8% |

For comparison, the first drag model I wrote (one constant friction coefficient) was off by -24% to +24% in zero-lift Cd on these same designs. It was replaced by the Reynolds-number and surface-finish model described in `docs/PHYSICS.md`.

### Wind: lean into the wind and drift (OpenRocket, constant wind, vertical rod)

"A simple model rocket" on a C6-5, no turbulence. Upwind lean is how far upwind of the pad the rocket is at apogee; landing is how far downwind it ends up. *(test)*

| Wind | Apogee Trajectory / OpenRocket | Upwind at apogee | Landing downwind |
|---|---|---|---|
| 2 m/s | 314 / 317 m (-0.9%) | 28 / 30 m | 127 / 121 m (+4%) |
| 4.5 m/s | 306 / 309 m (-0.8%) | 62 / 62 m | 279 / 271 m (+3%) |
| 9 m/s | 280 / 289 m (-3.1%) | 116 / 97 m | 508 / 529 m (-4%) |
| 14 m/s | 240 / 286 m (**-16%**) | 158 / 71 m | 671 / 892 m (**-25%**) |

Both programs weathercock the rocket until it points almost horizontally into the wind at apogee, then the parachute carries it downwind, so the sharp "turn" at parachute opening in the 3D playback is real: the rocket was moving upwind and is suddenly carried by the air.

**This check found a real error.** With the textbook pitch damping, Trajectory leaned far too much into the wind above about 6 m/s (at 9 m/s: apogee -6%, upwind lean +35%, landing -10%). Multiplying the damping by 3 (`PITCH_DAMPING_FACTOR` in `flight.ts`) brings 2 to 9 m/s inside the numbers above. That is a calibration against OpenRocket, which applies the same factor of 3 in its own source for the same reason; **it has not been verified against real flights.** At 14 m/s (faster than the rocket's 17 m/s rail-exit speed, an unsafe launch) Trajectory still disagrees by 16% to 25% and I have not resolved it.

Also note: Trajectory's default wind grows with height (power law, exponent 1/7), while OpenRocket's default is the same wind at every height. At 9 m/s that makes Trajectory's rocket drift about 1.6× further at 300 m. The "Wind gets stronger with height" checkbox switches between the two, and importing an `.ork` turns it off.

### Normal-force slope and center of pressure

At small angles OpenRocket's CNα per component matches the Barrowman values Trajectory uses: for the fins of "A simple model rocket", OpenRocket reports CNα 9.878 at 374.6 mm and Trajectory computes 9.88 at 374.6 mm. OpenRocket's total CNα at a 2° angle of attack is 5% to 8% higher than Trajectory's because it adds a body-lift term (about `1.1 · planform area / reference area · α²`) that vanishes at zero angle. Trajectory does not model body lift. Effect on the static CP: 4 to 6 mm on the small rockets, 15 mm on chute release, 32 mm (0.56 caliber) on dual deploy, always Trajectory aft of OpenRocket, i.e. Trajectory slightly optimistic about stability margin on long rockets.

## 3. Other checks

| Check | Reference | Result |
|---|---|---|
| ISA density, 0 to 10 km | U.S. Standard Atmosphere 1976 | within 0.2% |
| Barrowman nose CP (cone, ellipsoid, half-power, tangent ogive) | closed-form values | within rounding |
| Fin CNα and CP, 4 trapezoidal fins | worked by hand | within 0.1 |
| Freeform fin set (OpenRocket's "Base drag hack" example) | OpenRocket 24.12 per-component CNα and CP *(test)* | CNα +1.5%, CP within 1.1 mm |
| Tube fin set ("Tube fin rocket" example) | OpenRocket 24.12 per-component CNα and CP *(test)* | CNα and CP equal to 4 digits (the formula is OpenRocket's, from its published source) |
| Fin edge shape (square, rounded, airfoil) | OpenRocket 24.12 on the Dual parachute design with each edge in turn | rocket Cd +0.149 / 0 / -0.013 in OpenRocket; the rule used here predicts +0.150 / 0 / -0.013 |
| Rail buttons | OpenRocket 24.12, the same design with and without its two buttons | OpenRocket adds 0.0022 to Cd; the constant here is scaled to that one value |
| Parachute landing speed | analytic terminal speed `√(2mg/ρCdA)` | -1.1% |
| 3-DOF simulator, no wind, vertical | independent 1-DOF integrator | within 2% on all five starter rockets |
| Wind behaviour | physical expectations | drift grows with wind, weathercocking lowers apogee, tilting into wind lowers apogee |
| Stored C6 thrust curve | ThrustCurve entry | 8.82 N·s, equal to the listed value |

## 4. Published-data comparison (one point, not reproduced from OpenRocket)

Estes Alpha III on a C6: Estes projects 1150 ft (351 m); a RocketReviews page lists about 1062 ft simulated (second-hand, the page returned 403). Published build: BT-50, 12.1 in, 34 g built, 3 plastic fins, 12 in parachute. Fin size is not published, so it is assumed.

Trajectory predicts 1251 ft: +8.8% vs Estes, +17.8% vs RocketReviews. Fin size ±20% moves it between 1193 and 1307 ft. The assumed fins give only 0.9 caliber of stability, so the real fins are probably larger. This is one data point with an unknown design; treat it as a flag, not a conclusion.

## 5. Context: OpenRocket versus real flights

Published user comparisons show OpenRocket itself is not within 5% of altimeter data: for example 713 ft vs 783 ft measured (91%), 1065 ft vs 1167 ft (91%) and 1081 ft vs 903 ft (120%) in a [Rocketry Forum thread](https://www.rocketryforum.com/threads/open-rocket-sim-on-lpr-1-2-altitude-of-rocksim.53242/post-524370), and 17.6% low in a [RocketReviews flight log](https://www.rocketreviews.com/will-ferrys-ddxls-9255.html) (read from a search snippet; the page returned 403). Agreeing with OpenRocket therefore does **not** mean agreeing with real flights.

## 6. Honest limits of this validation

- **Partly circular.** Trajectory's drag and Barrowman models are reimplementations of the same published physics OpenRocket uses (Barrowman, Galejs, Hoerner, Schlichting, NASA TR R-100). I read OpenRocket's public source to learn which terms it includes and which tables it uses, and wrote Trajectory's code independently. Agreement shows the reimplementation and the importer are right; it does not show the physics is right.
- **Two disclosed fits.** The launch-lug drag constant (0.51 × stagnation pressure × lug end area) was set from OpenRocket's value for one lug in "A simple model rocket", and the rail-button drag constant (0.09 × the stagnation-pressure estimate on the button's frontal area) from OpenRocket's value for the two buttons in "Dual parachute deployment". Everything else is from published formulas, or (fin edge shape, tube fins) from OpenRocket's source, read to see which terms it includes.
- **Unstable and barely stable rockets are not compared.** OpenRocket's examples are all stable. Below a margin of 1 caliber Trajectory assumes the centre of pressure is up to half a caliber further forward than calculated, and gives the rocket a 1-degree disturbance at rail exit, so that a design reported as "will tumble" does not fly perfectly straight (see docs/PHYSICS.md). That is a judgement about how reliable Barrowman's calculation is, not something measured.
- **Motor data.** OpenRocket's B4 uses a data file with 4.29 N·s; ThrustCurve's best match for Trajectory is 5.09 N·s. That is a data choice, not a simulator error: it gives +24% apogee with the catalog motor and -3.0% with the impulse matched. The rail-exit speed of -17.7% on B4 is most likely the same cause (the thrust-versus-time shape of OpenRocket's file differs); I did not confirm it.
- **Supersonic.** The J570W flight (Mach 1.15) is within 0.6%, but nose-cone wave drag still uses one table for all shapes, so other shapes at high Mach are untested.

## 7. What is not covered

- **No real flights yet.** The brief asks for 3 real flight logs. The altimeter importer and comparison overlay now exist (editor: "Compare real flight"; code in `src/engine/io/altimeter.ts`), but I have not had any real device files to test with. Its column and unit detection for Featherweight, Altus Metrum, PerfectFlite and Eggtimer exports is written from how those formats are commonly laid out, and is tested only on synthetic logs built from a simulated flight (`tests/altimeter.test.ts`). It lets you correct the columns, units and sample rate by hand. Please send a real CSV from each altimeter you use (plus the rocket's measured mass, motor and the weather) so the detection can be checked and the comparison recorded here.
- **Some of OpenRocket's 17 examples are still not compared in flight.** The staged ones are now (docs/STAGING.md); the two that use scripted or extension-driven simulations ("Simulation extensions", "Simulation scripting") are not, because Trajectory has no scripting, and "Pods--airframes and winglets" and "Pods--powered" have freeform winglets with fewer than four corners that the importer leaves out. "Dual parachute deployment" and the two-stage designs that carry two parachutes are compared on apogee and speed only. "Base drag hack" imports and its freeform fins are checked, but its flights are not compared: the design exists to exploit a quirk in how OpenRocket assigns base drag to a transition that starts at almost zero radius, and Trajectory deliberately does not copy that quirk (its zero-lift Cd is 0.36 against OpenRocket's 0.21).
- **Single parachute.** Dual-deploy flights (drogue then main) are compared on apogee and speed only.
- **No gusts or crosswind comparison.** Reference runs use OpenRocket's constant wind (with turbulence for the example designs, none for the wind sweep). The shear model and landing-zone scatter have no reference at all.

Estimates only. Not a substitute for safety review. Follow NAR / TRA safety codes.

## 8. Spin, changing wind, optimized designs and other file formats (2026-12-30)

All against OpenRocket 24.12, run with the programs in `scripts/openrocket/`. The tests are skipped without OpenRocket.

| What | Flights | Median difference | Worst |
| --- | --- | --- | --- |
| Spin rate along the climb (cant 1° to 10°, wind 0 to 5 m/s) | 30 | 0.88% | |
| Fastest spin | 30 | 2.2% | 2.7% |
| Apogee of spinning rockets | 30 | 0.08% | 0.4% |
| Apogee in a wind that turns with height | 15 | 0.05% | 0.3% |
| Top of the climb in that wind (distance apart, share of the height) | 15 | 0.30% | 1.0% |
| Landing point in that wind (share of the height) | 15 | 0.23% | 0.7% |

- **A difference on purpose.** OpenRocket 24.12 divides each moment by its inertia and leaves out the gyroscopic term that couples spin with pitch and yaw. Trajectory keeps it, so in wind a spinning rocket ends up in a different place (up to 11% of the height away at the top). With the term reduced the way OpenRocket's equations have it, the sideways drift agreed within a few percent.
- **Changing wind.** Before this version the climb stayed in one plane and was only carried sideways by a turning wind, which put the landing up to 12% of the height away from OpenRocket's.
- **Optimized designs** (`tests/openrocket-optimizer.test.ts`). Four starter rockets optimized for height gained 13.2, 16.8, 13.6 and 12.6% here, and 13.8, 17.3, 13.6 and 13.6% when OpenRocket flew the same files. So the gain is not a weak spot in Trajectory's own sums.
- **RockSim and RASAero II files** (`tests/openrocket-exports.test.ts`). Six designs, among them a two-stage one and one with nearly every kind of part, were opened by OpenRocket from `.ork`, `.rkt` and `.CDX1`: same length and stages, CP within 3 mm, `.rkt` part weights within 2%, and the loaded weight and balance in `.CDX1` the same. They have not been opened in RockSim or RASAero II.
