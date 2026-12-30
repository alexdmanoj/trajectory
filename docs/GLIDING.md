# Boost gliders

A boost glider climbs like a rocket and comes back down on its wings instead of under a parachute. Trajectory simulates the whole flight: the climb with a wing on, the moment the engine pod lets go, and the glide to the ground. This page says how, what it was compared with, and what is only an estimate.

**In short:** the climb, the balance and the way a glider goes wrong are worked out from its shape. The glide was set against measured flights of two small balsa gliders and matches them. It has **not** been compared with a real boost glider's flight. Take the time in the air and the distance as a best case, for still air and a well built model.

## What you can build

| Part | In the editor | What it does |
| --- | --- | --- |
| **Wing** | "+ Add part" → "Glider" → Wing | Turns the rocket into a glider. Width, chords, sweep, dihedral, arch (camber) and thickness |
| **Tailplane** | Same menu | Holds the nose. Its tilt sets the speed of the glide. It can stay flat in the climb and pop up when the glide starts |
| **Upright fin** | Same menu | Keeps it pointing into the air. Usually hangs under the fuselage, clear of the engine pod |
| **Engine pod that drops off** | Same menu | Carries the motor on a short pylon. The ejection charge pushes it off, and it comes down under its own small parachute |

There is a worked example on the home page and in the command palette ("Boost glider"). "Trim the glider" in the wing's panel adds nose weight and sets the tailplane, as you would by hand.

## How the flight is worked out

`src/engine/wing.ts` gives the lift and drag of one surface, `src/engine/glider.ts` adds them up for the whole model, and `src/engine/flight.ts` (`stepGlider`) flies it.

- **Lift** grows with the angle to the air by Helmbold's formula for wings of finite width (with DATCOM's term for sweep), times a share that depends on the Reynolds number. It levels off at the stall. Past about 30 degrees the wing is a flat plate in the wind.
- **Drag** is the drag model of the rocket, a floor for thin wings at low Reynolds numbers, the induced drag, and the loss of leading-edge suction, which is large for small wings.
- **The tailplane** sits in the downwash of the wing. The turning of the glider changes the angle each surface meets the air at, which is what damps its swings.
- **One set of forces** is used from the end of the launch rod to the ground. The pull of a wing toward its back in the climb, the arc it bends the climb into and the way a badly balanced glider loops all come from it.
- **Height, speed and heading** are stepped with fourth-order Runge-Kutta, with more, shorter steps while a light glider swings quickly at rocket speed.

Two things are set, not worked out from forces:

- **Roll.** In the climb the glider turns slowly about its length, as a small twist between the wing halves makes it do (1 degree unless you change it). In the glide the dihedral is taken to bring it to the bank its circle needs. If the dihedral or the fin is too small for that, the checks say so, but the picture does not show a spiral dive.
- **The circle.** Most gliders are trimmed to turn. The default is a circle 40 m wide.

## What it was compared with

| Compared with | Theirs | Trajectory |
| --- | --- | --- |
| Balsa glider, wing 30.4 cm, 8.45 g [1]: lift slope, per radian | 3.26 | 3.26 |
| Drag that grows with lift squared (K) | 0.196 | 0.196 |
| Drag at no lift | 0.072 | 0.066 |
| Best glide | about 4.2 to 1 | 4.3 to 1 |
| Balsa glider, wing 24.4 cm [1]: lift slope | 3.14 | 3.06 |
| K | 0.217 | 0.211 |
| Drag at no lift | 0.063 | 0.067 |
| Best glide | about 4.3 to 1 | 4.2 to 1 |
| Neutral point of both, part of the root chord | 40 to 60% in flight, 41 to 45% in theory | 37 to 39% |
| Large wings: 2π / (1 + 2 / aspect ratio) [2] | | within 10% |
| Neutral point of the example, MIT's rule [2] | | within 0.12 of the chord |

The two shares for small wings (`slopeFactor` and `suction`) were **set from** the flights in the first rows, so those rows show that the model can match them, not that it predicts them. The drag at no lift was partly set from them too: 0.01 is added for joints and rough edges, about what both gliders had beyond their skin and edges. The neutral point and the large wings were not used to set anything, so those rows are real checks. The neutral point comes out a little further forward than was measured, which errs on the safe side.

`tests/glider.test.ts` also checks that a glide never gains energy, that the circle is as wide as asked with the bank that turns it, that the glide in the simulation is the one the design panel gives, and that wind carries a glider along without changing its glide through the air.

## What is an estimate

- **8 to 1 for the example is a best case.** It has an arched, streamlined wing 46 cm wide. The gain from the arch is textbook theory taken at 60%, not measured. Estes gives about 3 to 1 as typical for boost gliders [3], and the measured flat gliders above reached 4 to 5. A flat, warped or rough wing glides much less far.
- **Rising and sinking air** is left out. It decides many real glides.
- **When a wing breaks** is a guide only: a solid wing with book values for each material. Balsa varies by a factor of two or more from sheet to sheet, and glue joints and tissue covering are not counted.
- **The bend of the climb** depends on how straight the model is built. Real models with the same drawing fly differently.
- Not covered: rocket gliders that move their wings or their motor, flex wings, helicopter recovery, folding wings, and radio control of a glide.

## Rules of thumb behind the checks

| Check | Good | From |
| --- | --- | --- |
| Balance point ahead of the neutral point | 5 to 15% of the chord ("Trim" aims for 8%) | [2] |
| Size of the tailplane (tail volume) | 0.30 to 0.60 | [2] |
| Size of the upright fin (fin volume) | 0.02 to 0.05 | [2] |
| Rolling out of a turn by itself (spiral number) | about 5; 3 to 4 is still flyable | [2] |
| Tailplane about 30% of the wing, tilt 1 to 3 degrees | | [3] |
| Stalls: add nose weight. Dives: take some out | | [3] |

## Sources

1. D. Uhlig, M. Selig and others, *Motion tracking of small gliders in free flight* (AIAA 2010-8416 and AIAA 2011-3659), University of Illinois: <https://m-selig.ae.illinois.edu/pubs/UhligSareenSukumarRaoSelig-2010-AIAA-2010-8416-MotionTrackingAero.pdf>
2. MIT Unified Engineering, *Basic Aircraft Design Rules*: <https://web.mit.edu/16.unified/www/SPRING/systems/Lab_Notes/desrules.pdf>
3. T. E. Beach, *Boost Gliders*, Estes technical report TR-4, 2012: <https://opendesignengine.net/attachments/download/535/2266_TR-4_Boost_Gliders.pdf>

The bending strength of the materials and the size of trim weights come from general reference values, not from one source.
