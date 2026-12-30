# Reproducing the OpenRocket comparison

These Java programs run OpenRocket headless to produce reference numbers. They need Java 17+ (OpenRocket 24.12 requires it).

1. Download `OpenRocket-24.12.jar` from https://github.com/openrocket/openrocket/releases/tag/release-24.12 and a JDK 17+ (for example Eclipse Temurin). Keep them in their own folders.
2. Extract the example designs: `jar xf OpenRocket-24.12.jar datafiles/examples` (the `.ork` files are GPL data, so they are not committed here).
3. Run a program from outside the examples folder, passing paths as arguments:

```
java -Djava.awt.headless=true -cp OpenRocket-24.12.jar scripts/openrocket/Harness.java  path/to/*.ork   # simulation results, one JSON object per line
java -Djava.awt.headless=true -cp OpenRocket-24.12.jar scripts/openrocket/ForceDump.java "path/to/A simple model rocket.ork" 0.05   # per-component CNα, CP, Cd at Mach 0.05
java -Djava.awt.headless=true -cp OpenRocket-24.12.jar scripts/openrocket/MassDump.java  "path/to/A simple model rocket.ork"        # per-component mass and position
java -Djava.awt.headless=true -cp OpenRocket-24.12.jar scripts/openrocket/MotorDump.java "path/to/A simple model rocket.ork"        # motor data OpenRocket used
```

For the staged designs, `python scripts/openrocket/motordump.py <jar> <java> <examples folder> <output.json>` runs `MotorDump.java` on each of them and writes the motor data OpenRocket used (`tests/reference/openrocket-24.12-staged-motors.json`). To check designs made in Trajectory, `MotorDb.java` writes OpenRocket's whole motor database (with every thrust curve), `map-motors.py` maps Trajectory's catalogue onto it (`src/data/orMotors.json`, so an export names each motor the way OpenRocket does), and `tests/openrocket-roundtrip.test.ts` exports designs, flies them with `Harness.java` and compares. It needs three environment variables: `OPENROCKET_JAR`, `OPENROCKET_JAVA` and `OPENROCKET_MOTORDB` (the file `MotorDb.java` wrote); `OPENROCKET_RUNS` sets how many random designs (default 60) and `OPENROCKET_WINDY=1` flies them all in wind. `AoaDump.java` and `DragDump.java` print OpenRocket's lift and centre of pressure over angle of attack, and its drag by component over Mach number, for any `.ork`: these are how the differences were tracked down.

`RollRun.java` prints how fast a rocket with canted fins spins on the way up, `LevelRun.java` flies designs in a wind that changes with height, and `LoadCheck.java` opens `.ork`, `.rkt` and `.CDX1` files and prints the size, weight, balance and parts OpenRocket finds in each. `tests/openrocket-roll.test.ts`, `openrocket-windlevels.test.ts`, `openrocket-optimizer.test.ts` and `openrocket-exports.test.ts` use them, with the same three environment variables.

The results used by the tests are stored in `tests/reference/openrocket-24.12.json`. To compare, extract the examples and run:

```
OPENROCKET_EXAMPLES=path/to/datafiles/examples npm test   # includes tests/openrocket-staged.test.ts
```

Without that variable the OpenRocket comparison tests are skipped.
