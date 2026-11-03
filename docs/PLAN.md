# Trajectory — Plan

## Architecture
- **Vite + React 18 + TypeScript (strict)**, Zustand store (with undo/redo via snapshot history), react-three-fiber for 3D, Dexie for persistence, uPlot/Recharts for graphs.
- **Pure-TS engine (`src/engine`)** with zero React/DOM deps so it runs identically in the UI, Web Workers, Vitest, and build-time Node scripts (template generator).
  - `model` – component tree types, factories, material presets
  - `geometry` – nose-cone profiles, fin geometry, volumes
  - `mass` – component masses, CG
  - `aero` – Barrowman CP/CNα, drag (later), atmosphere (ISA)
  - `sim` – RK4 flight integrator (Phase 2, in a worker)
  - `motors`, `io` (.eng/.rse/.ork/.rkt/CSV/STL), `optimize` (DE/CMA-ES)
- **UI (`src/ui`)**: one main screen — tree (left), viewport (center), properties (right), live stats bar (top). Units via a global unit system; every field has label + tooltip.

## Folder structure
```
src/engine/{model,geometry,mass,aero,sim,motors,io,optimize}
src/store/        zustand stores (design + history, settings)
src/ui/           layout, tree, viewport, properties, stats, primitives
src/workers/      sim + optimizer workers
scripts/          build-time template generator
docs/             PLAN, ARCHITECTURE, PHYSICS, VALIDATION
tests/            vitest (unit) + e2e (playwright)
```

## Phases
1. Setup, component model, Barrowman stability, editor layout  ← now
2. Motors (ThrustCurve + .eng/.rse), ISA, drag, RK4 sim worker, instant re-sim, graphs
3. Persistence (Dexie), undo/redo polish, snapshots, units/math fields, command palette, shortcuts
4. Wizard, Design Doctor, templates + optimizer worker, template browser
5. 3D simulation mode (playback, HUD, camera modes, events)
6. Import/export (.ork, .rkt, CSV, PDF, STL/3MF)
7. Extras: Monte Carlo + Leaflet, Open-Meteo, recovery, flutter, sweeps, cert, checklist, flight log, BOM
8. Community stubs, feedback/roadmap, plugin API, PWA, a11y, print CSS
9. Validation docs, Playwright e2e, README/demo script

## OpenRocket pain points to address (to be researched in Phase 8; initial known list)
Cluttered multi-window UI → single-screen editor; "Simulate" dialog → auto re-sim; no templates → template system; no dispersion → Monte Carlo; jargon → plain-English labels/tooltips; weak 3D → live 3D mode; no undo history clarity → versioned snapshots.
