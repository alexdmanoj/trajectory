# Physics (plain English)

## Stability (Barrowman)
Every part that bends the airflow (nose, transitions, fins) adds a "normal force" coefficient (CNα). The Center of Pressure (CP) is the average of each part's centre, weighted by CNα. The Center of Gravity (CG) is the mass-weighted average of all parts. Stability margin = (CP − CG) / body diameter, in "calibers". Aim for 1 to 2.5.

## Flight simulator (`src/engine/flight.ts`)
Three degrees of freedom in the vertical plane that contains the wind: downrange distance x, altitude z, and pitch angle θ. Integrated with 4th-order Runge–Kutta (4 ms steps while the motor and coast phases run, 20 ms during descent).

**Leaning across the wind.** A rod can lean any way (`launchDirection`, degrees clockwise from straight into the wind). Straight into or with the wind the climb stays in the plane above. Any other way it is flown in three dimensions with the same forces: the nose is a unit vector that turns freely, `e' = K·α·n − damping·e − |e|²·d` with `K·α` the same turning moment, `n` the direction the air comes from across the body, `d` the nose and `e` its rate of turn. There is still no roll.

1. **Rail**: one-dimensional motion along the rod (tilted by the launch angle). Gravity, thrust and drag only. Rail-exit speed is the speed at the end of the rail.
2. **Powered flight and coast**: forces are thrust (along the rocket axis), axial drag, and a sideways "normal" force from angle of attack α, `N = ½ρV²·A·CNα·α`. The normal force acts at the CP, so it makes a torque about the CG: `I·dω/dt = (CP−CG)·N − damping·ω`, where the damping term is `1 × ½ρVA·Σ CNα_i(x_i − CG)²` (the factor 1 is a calibration against OpenRocket, see VALIDATION.md), and `I` is the pitching inertia worked out from the real mass distribution (each part and each motor's remaining weight as a rod about the balance point). The normal force and the CP are not constants: at an angle of attack α each body part adds body lift `1.1 · (side area / reference area) · sin²α/α` (Galejs, as in OpenRocket) acting at the middle of its side view, nose and transition lift is multiplied by `sin α / α`, and fin lift stops growing at 20°. This is what lets a long thin rocket lose stability when it is pushed far off its path, and the flight stops ("tumbles under thrust") when, with the motor on, the angle is over 17.5° and the CP is ahead of the balance point, as OpenRocket's does (`src/engine/aero.ts`). This is what makes a stable rocket weathercock into the wind. CG moves as propellant burns (mass follows cumulative impulse).
3. **Wind**: blows toward +x and grows with height as a power law, `w(z) = w10·(z/10)^(1/7)` (capped at 3×). The aerodynamic velocity is the rocket velocity minus the wind.
4. **Apogee**: when vertical speed turns negative after burnout, the rocket stops being aerodynamically stable (it is moving backwards relative to its axis), so it becomes a tumbling body with a drag area of about `0.6·L·D` and Cd = 0.9.
5. **Parachute**: opens at apogee, after a delay, at a height on the way down, after a timer, or when the stage below lets go. Inflation ramps in over 0.5 s (area ∝ ramp²) and the rocket's own drag is left out once it is open, as in OpenRocket. Drag uses the full air-relative velocity, so the rocket is carried by the wind. Landing speed approaches the terminal speed `v = √(2mg / (ρ·Cd·A))`.

Drift = horizontal distance between the pad and the landing point.

### Atmosphere
International Standard Atmosphere up to 11 km and isothermal above.

### Drag (`src/engine/drag.ts`)
Zero-lift drag is built up from parts, then multiplied by `1 + 3α²` at angle of attack α.

- **Skin friction.** Turbulent flat-plate coefficient `Cf = 1/(1.5·ln Re − 5.6)²` with a compressibility correction, where Re is based on the rocket length and the local speed and air density. It is limited from below by a roughness value `0.032·(k/L)^0.2` (Hoerner), where k is the surface roughness of the finish (rough 500 µm, normal paint 60 µm, smooth 20 µm, polished 2 µm). Body friction is `Cf × wetted area / reference area`, corrected by `1 + 1/(2·fineness)`. Each fin adds `Cf·(1 + 2t/chord)·2·area`.
- **Pressure drag.** A stagnation term where the body widens, a base term (`0.12 + 0.13M²` subsonic) where it narrows or ends, nose-cone and widening-transition pressure drag worked out as OpenRocket does (`src/engine/nosedrag.ts`: NASA TR R-100 tables for each shape, blended for shapes with a parameter, stretched to the real fineness ratio, conical and ogive shapes from the half-angle of the cone, and a subsonic value of `0.8 sin²φ`), fin leading-edge and trailing-edge drag with the leading-edge angle taken from the real fin outline, rail buttons that reach into the boundary layer (Gowen and Perkins), and launch lugs as short tubes with air flowing through them.
- **Hand-set drag.** A part with its own drag coefficient counts as that number and nothing else.
- **Compressibility.** Corrections to Cf and roughness follow Hoerner. Trajectory uses one nose table for all shapes in the supersonic range, so transonic drag is the least accurate part (see VALIDATION.md).

### Landing-zone analysis (`src/engine/montecarlo.ts`)
Each flight draws a wind speed and direction, a launch tilt (size and direction), a motor strength, an ejection delay and a parachute drag coefficient from normal distributions, runs the flight simulator with that flight's wind, and places the landing point on the ground using that flight's wind direction. Sideways scatter comes from (1) the wind direction changing between flights and (2) the launch tilt not being exactly along the wind, which the simulator flies in all three dimensions. Confidence ellipses assume a Gaussian spread (chi-square, 2 degrees of freedom: 50% → 1.18σ, 90% → 2.15σ, 99% → 3.03σ). The suggested field radius is the larger of the farthest extent of the 99% ellipse (or the 99th-percentile distance) plus 15%, and half the NAR Model Rocket Safety Code minimum site dimension for the motor's total impulse (low-power motors only; check the current edition of the code). Not modelled: gusts during the flight, wind direction changing with height, motor failures and staging failures. The map uses OpenStreetMap tiles by default; the satellite option uses Esri World Imagery tiles, whose terms of use apply.

### Fin shapes, tube fins and hardware
- **Trapezoidal, elliptical and freeform fins.** The lift and centre of pressure come from Barrowman's trapezoid formulas, so a fin of another shape is replaced by the trapezoid with the same root chord, span, area and centre of area (`finTrapezoid` in `geometry.ts`). It is exact for trapezoids. Weight and the outline drawn use the true shape. Against OpenRocket's freeform example the fin set's normal-force slope is within 1.5% and its centre of pressure within 1.1 mm.
- **Fin edge shape.** A square edge has a blunt leading edge (a full stagnation-pressure drag) and sheds a full base drag at the trailing edge; a rounded edge uses the leading-edge formula and half a base drag; an airfoil has no trailing-edge drag. Measured against OpenRocket on one design: +0.149, 0 and -0.013 on the rocket's Cd; this rule gives +0.150, 0 and -0.013. A design with no edge shape set is rounded, as before.
- **Tube fins** use OpenRocket's model (Ribner's ring-airfoil result): each tube gives a normal-force slope of `2·(ar'/(1+ar'))·π²·r·L / A_ref` with `ar = 2r/L` and `ar' = 2ar/π` (r the inner radius, L the length), acting a quarter of the way back along the tube. The drag is skin friction on the exposed outer surface, pipe flow inside each tube (Swamee-Jain friction factor), 0.7 of a stagnation-plus-base drag on the wall's front ring, and a full one on the small gap between tube and body. It matches OpenRocket's example to 0.8% in drag and exactly in normal force. Below Mach 0.5 only (OpenRocket's own limit for the centre of pressure); the tubes are taken as touching the body and each other.
- **Rail buttons and launch lugs** add a small drag (a bump on the surface) and weight, no lift. Both constants were scaled to one OpenRocket value each (docs/VALIDATION.md).
- **Rings, bulkheads, engine blocks, inner tubes** add weight and move the balance point only.

### Unstable and barely stable rockets
A stable rocket keeps its axis within a few degrees of the flight path, and the model above holds. Four rules cover designs that are not stable (negative or small margin). They were added because an early version let such rockets "fly" to several kilometres at thousands of metres per second, and later because a rocket the app called "will tumble" (margin 0.08 caliber) flew perfectly straight in the 3D playback:
- **Tumble drag.** When the airflow is more than about 35° off the rocket's axis, the drag blends (fully by about 70°) from axis-aligned drag to drag that always opposes the airflow, on the whole body's side-on area (the same `0.6·L·D`, Cd 0.9 used after apogee). Axis-aligned drag is wrong once the tail leads: it pushes along the velocity and adds energy.
- **Disturbance.** A perfect simulation with no disturbance would fly even a hopeless rocket dead straight, which no real rocket does. Rockets with a margin below 1 caliber get a 1° pitch nudge at rail exit. Rockets with a margin of 1 or more get none.
- **Uncertain centre of pressure.** Barrowman's centre of pressure is only good to about half a caliber, so a design that passes the stability check by less than that cannot be trusted to fly straight. Below a margin of 1 the simulator moves the centre of pressure forward by up to half a caliber (`(1 - margin) / 0.5` of it, all of it at a margin of 0.5 and below). Margin 0.08 then behaves like -0.42 and diverges; margin 0.5 behaves like 0; margin 1 or more is untouched. This is a judgement, not a measurement, and it is why the stability verdict and the playback now agree.
Even so, a rocket with a margin slightly below zero can still fly a long way in the simulator, because the disturbance has little time to grow during a short burn. Treat any margin below 1 as a failure to fix: the Design Doctor does.

### Stages, boosters, pods and clusters
The flight is planned ahead (when each motor lights, when each stage or set of boosters lets go), then flown one configuration at a time: each has its own mass, centre of gravity, centre of pressure, normal-force slope, drag and inertia. At a let-go the rocket switches configuration without moving; what falls away is flown on its own. The model, its assumptions (no interference drag, thrust on the axis, no roll), and the checks against an airless closed form and against OpenRocket's own staged examples (32 flights, median apogee difference 0.8%) are in docs/STAGING.md.

### Electronics and radio control
A rocket with an electronics bay has its parachute opened by a simulated flight computer, altimeter or radio switch, and can carry tabs on its fins that a person steers with a stick. What it assumes, and what it leaves out, is in docs/ELECTRONICS.md. A rocket without the part flies exactly as before.

### Coming down on water
This changes no number of the flight; it only decides what is drawn (`src/engine/splash.ts`). Water is where the map of a real place (OpenStreetMap) has it, or in the lakes of the plain field. The size of the splash grows with the fourth root of the energy the rocket hits with, and the rocket is a closed tube that is braked by the water, pushed up by the water it displaces, and lies down on it as deep as its weight asks for. A real rocket fills with water and may sink; waves, currents and damage are left out.

### Known limitations
- Strap-on boosters and pods have no interference drag with the core and no off-axis thrust; a dropped stage is a rough tumbling body (docs/STAGING.md).
- Wind is a steady, single-direction profile (no gusts or turbulence, no crosswind plane).
- Fin and body lift beyond Barrowman's equations, roll, and Reynolds-number effects are not modelled.
- Tumbling and descent drag use rough constants. Drift figures are not yet validated against real flights: see docs/VALIDATION.md.
- No body-lift term (the α² normal force on body tubes), so the stability margin can be slightly optimistic on long rockets at large angles of attack.
- Estimates only: not a substitute for safety review. Follow NAR / TRA safety codes.

## Landing speed
`SimResult.landingSpeed` is the total speed at touchdown (it includes the sideways drift of the wind, which is about the wind speed near the ground). `SimResult.descentSpeed` is only the straight-down part. The "Lands" figure, the Design Doctor, the Ready badge, the parachute fix and the "Land at about 5 m/s" search all use the descent speed, because that is what a parachute is sized for and what the 4 to 6 m/s guidance means. The Landing zone window still reports the total, labelled "including sideways motion".

## Why a rocket first moves upwind
A finned rocket turns its nose into the relative wind, so in a crosswind the thrust has a component toward the side the wind comes from. With the 15 m/s wind setting and the Mini rocket the model puts the rocket about 45 m upwind at 3.8 s, then it drifts downwind about 1.2 km under the parachute. This follows from the weathercocking model validated against OpenRocket's constant-wind runs (docs/VALIDATION.md); it has not been compared with real flights in strong wind.
