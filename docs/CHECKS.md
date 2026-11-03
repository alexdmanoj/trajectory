# Safety checks (`src/engine/checks.ts`, `checklist.ts`)

Opened from **Tools → Safety checks**. Everything here is an engineering estimate from published formulas and typical material values. None of it has been tested against real fins, real glue joints or real parachute loads, and none of it replaces test flights, careful building or the NAR / Tripoli safety codes.

## Fin flutter
Flutter is a fast shaking of a fin that grows until the fin fails. The check uses the classic rocketry form of NACA TN 4197:

```
Vf = a · sqrt( G / ( 1.337·AR³·P·(λ+1) / (2·(AR+2)·(t/c)³) ) )
```

`a` is the local speed of sound, `P` the local air pressure, `G` the shear modulus of the fin material, `AR` the aspect ratio of one fin (span² / area), `λ` the taper ratio (tip / root), `t/c` the thickness over the root chord. At every point of the simulated flight the check compares `Vf` with the rocket's speed there; the **margin** is the smallest `Vf / speed`. `Vf` scales with `a/√P`, so thinner air at altitude raises it: the worst moment is usually the fast part of the climb, low down.

- Margin 1.5 or more: good. Between 1.1 and 1.5: check. Below 1.1: risk. The Design Doctor raises an error below 1.15 and a warning below 1.5.
- "Make the fins X mm thick" searches thicknesses up to 3× the current one for a margin of 1.6. If none does, it tells you to use a stiffer material, shorten the span or use a gentler motor.
- Shear moduli per material are typical handbook-style values (balsa 0.15 GPa, basswood 0.7, birch ply 0.65, G10 fiberglass 3.5, carbon fiber 5, aluminum 26 and so on). Real balsa and plywood vary a lot with grain and quality, so treat the material row as rough. The formula is for a trapezoidal fin; it ignores the stiffness of the glue joint and any fillets.

## Fin strength
Bending stress at the root of each fin from the air load at the highest dynamic pressure of the flight, at a design angle of attack of 6° (wind and gusts). The load per fin is the fin's share of `CNα × A_ref × q × α`, acting 40% of the way out the fin; the stress is `moment / (root chord × thickness² / 6)`. The safety factor is the material's typical bending strength divided by that stress (3 or more is good, below 1.5 is a risk). The glue joint is often the weakest link: this check does not see it.

## Parachute opening load
`1.8 × ½ρv²·Cd·A` of the open canopy at the speed where the parachute opens (the factor 1.8 stands in for the opening snatch). The suggestion for shock cord, knots and anchor points is three times that force, at least 100 N. Opening at high speed (a short ejection delay, or a high-power flight without a drogue) raises it a lot.

## Certification
From the chosen motor and the liftoff weight: model rocket up to 160 N·s total impulse, 125 g of propellant and 1500 g liftoff weight; Level 1 up to 640 N·s, Level 2 up to 5,120 N·s, Level 3 up to 40,960 N·s. These are the commonly quoted thresholds. Rules differ by country and change over time, so the window says so and points to the current NAR and Tripoli codes.

## Launch checklist
Built from the design: weigh and balance (with the numbers this design assumes), recovery, weather and field (using an applied forecast and the landing-zone field size when available), the pad, and safety, with items flagged as safety critical and certification items when the motor needs it. Tick boxes are saved per rocket in the browser and can be printed. It is a starting point: add whatever your club or range requires.
