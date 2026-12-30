# Electronics bay and radio control

A box of electronics inside the rocket, and a stick to steer it with. Add it with "+ Add part" → "Electronics bay", or open the "Radio control rocket" example.

**This is a simulation only.** It has not been checked against real flights. Nothing in it steers by itself: a person moves the stick. It holds no software for a real rocket, and it says nothing about ejection charges. Many clubs and some countries do not allow a rocket that can be steered.

A rocket without this part flies exactly as it did before: `tests/electronics.test.ts` compares 20 flights with numbers saved before the part existed.

## What can be in the bay

The bay is a weight in the design, so it moves the balance point and lowers the height like any other part. Its weight and battery life follow from what is in it, until you type in your own. These are typical figures, not measurements:

| Part | Weight | Current |
|---|---|---|
| Altimeter | 9 g | 12 mA |
| Flight computer | 15 g | 45 mA |
| GPS and telemetry radio | 20 g | 120 mA |
| Radio control receiver | 6 g | 60 mA |
| Servo, one on each fin | 11 g | 8 mA waiting, 220 mA for all the time it moves |
| Arming switch | 4 g | |
| Battery | 7.4 V, 130 watt-hours per kilogram (500 mAh is 28 g) | 80% of its charge can be used |
| Wires, plywood sled and end discs | 4 g and more with the size of the bay | |

The battery is used up from the moment it is on: during the wait on the pad (20 min unless you change it), and for 40 min more without an arming switch, because then it is on while the rocket is being put together.

## What it decides in flight

| It notices | How |
|---|---|
| Launch | The flight computer: more than 2.5 g for 0.1 s, or 20 m up. The altimeter: 20 m up |
| The top | The flight computer: falling for 0.1 s after the motor has stopped. The altimeter: 1.5 m below the highest height it has seen. It sees the height 0.15 s late |

The parachute then opens at the top, a set time after the top, below a set height, or a set time after launch, whichever the parachute is set to. If the parachute is set to open by the motor's own charge, the electronics only watch.

## When it does not work

The parachute stays shut when the arming switch was left off, the battery is flat or runs flat, nothing is connected to it, the launch was too gentle to notice, or nothing in the bay can tell when to open it. The rocket then comes down nose first. "What goes wrong" in the 3D flight lets you try these.

## Radio

- The signal weakens with the square of the distance. It is full at a sixteenth of the range and gone at the range (800 m for the sticks and 2000 m for the telemetry unless you change them).
- With the rocket within 2 m of the ground, the radio reaches a fifth as far.
- When the sticks lose the rocket, the last position holds for half a second and then the tabs centre. The parachute switch does nothing until the signal is back.
- The telemetry keeps the last position it heard.
- Hills, trees, other radios and which way the aerial points are left out.

## Steering

- The servos turn a small tab along the back edge of each of the lowest fins on the stage that carries the bay. It takes at least three fins. A tab is 20% of the fin's chord and turns up to 10 degrees, at 0.1 s for 60 degrees, unless you change that.
- A tab makes the share of the fin's lift that thin-aerofoil theory gives for a plain flap, times 0.7 for its gap and short span. It pushes the tail one way, which turns the nose the other way. It also slows the rocket a little.
- The push grows with the square of the speed, so the stick does most while the rocket is fast and next to nothing near the top.
- Past the angle where the fins let go of the air, the tabs lose their hold as well.
- Roll is left out. The stick is turned into the two directions of the fins as you see them on the screen, so right is right from where you look. On a real rocket that slowly rolls, this is the hard part.
- The parachute switch does nothing while the motor pushes.

"Full stick holds the nose about …° off its path" in the part's settings is where the push of the tabs and the pull of the fins balance, with half of the propellant used.

## Flying and watching again

In the 3D flight you steer with the stick on the screen, W A S D or the arrow keys, or a game controller (left stick; its first button opens the parachute). P opens the parachute.

A flight that is steered is worked out while you watch it, in the same steps as any other. Every stick movement is kept with its time. "Watch again" shows the recorded flight. Working it out afresh from the kept stick movements gives the same flight to the last digit, and a test checks that.

The numbers in the editor are for a flight in which nobody touches the stick. If only you can open the parachute, they take it that you do so half a second after the top.

## Known limitations

- Not checked against real flights, wind tunnels or other programs.
- Weights, currents, ranges and servo speeds are typical figures.
- No roll while the rocket is steered, no bending of the fins, no play in the linkage, and no sensor noise.
- An OpenRocket file keeps the bay as a plain weight, because OpenRocket has no part like it.
