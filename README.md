# Trajectory

A free, browser-based model and high-power rocket designer and flight simulator. It reads and writes OpenRocket `.ork` files and is checked against OpenRocket 24.12 (see [How it's checked](docs/VALIDATION.md)). Not affiliated with OpenRocket.

**Award:** Houston Local Award for Best Use of Storytelling, NASA Space Apps Challenge 2026.

```
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (Vitest)
npm run build
```

## What works today
- **Checked against OpenRocket both ways**: its bundled designs imported into Trajectory, and 122 Trajectory designs (all the common parts and their advanced settings) exported to `.ork` and flown by OpenRocket 24.12: weight median 0.00% (worst 1.4%), apogee median 0.3% and all 122 within 5% (docs/VALIDATION.md §0). Not checked against real flights
- **OpenRocket-style advanced settings on every part** (Advanced view): surface finish, material and density, solid or hollow, nose and transition shoulders, transition shapes, your own weight, balance point or drag, fin tabs and glue fillets, parachute cloth and lines, rail button height and screw, a note
- Home page that opens on a real simulated flight you can change (fin size and motor), with the starter rockets and examples standing side by side at one scale, and a guided interactive tutorial
- **Stages, strap-on boosters, pods and clusters** ("+ Add part" → "Stages, boosters and pods"; a motor mount's "Motors side by side"): a stage lets go when its motor has burned out, an upper stage lights after the one below lets go (or at launch, or never), boosters let go after they burn, pods stay on, and a parachute can open when the stage below lets go. Each configuration of the rocket has its own balance, stability, drag and weight; what falls away is flown on its own and drawn landing. Checked against an airless closed form and against OpenRocket 24.12's own staged examples (32 flights: median apogee difference 0.8%, 30 within 5%, largest 7.2%); limits (no interference drag between boosters and core, thrust on the axis, rough dropped-part landing) in docs/STAGING.md
- **Boost gliders** ("+ Add part" → "Glider"): a wing, a tailplane, an upright fin and an engine pod that the ejection charge pushes off. The climb and the glide are simulated from the shape of the glider, with checks for its balance, tail sizes and wing strength and a one-click trim. The glide matches published measurements of two small balsa gliders, not a real boost glider flight. See docs/GLIDING.md
- **More parts, like OpenRocket**: trapezoidal, elliptical and freeform fins (drag the corners of a freeform fin in the side view or in 3D), tube fins, launch lug and rail buttons (one or two), centering rings, bulkheads, engine blocks and inner tubes, with fin edge shape (square, rounded, airfoil) and rotation. The 3D view and the flight playback show the lug, rail buttons and tube fins. The `.ork` importer reads all of them. Tube fins use OpenRocket's published model and match it exactly; see docs/VALIDATION.md
- Editor: parts tree, side view and 3D view, both with parts to click and handles to drag (src/ui/grips.ts holds the rules for both), a see-through 3D view of the parts inside, properties with plain-English tooltips, Beginner/Advanced, metric/imperial, math and unit input ("2*25.4", "3 in")
- Barrowman stability (CP, CG, margin in calibers) with green/yellow/red verdicts
- Library: 718 motors (Estes, Quest, AeroTech, Cesaroni, Loki, Apogee) with thrust curves from ThrustCurve.org, filters, per-motor predicted apogee; standard Estes BT tube sizes, nose cones, fins, parachutes, launch lugs
- Instant flight simulation in a Web Worker (RK4, six degrees of freedom while it climbs, including spin from canted fins, with wind that can turn with height, weathercocking, rail, parachute events, landing drift, ISA atmosphere, drag build-up): apogee, speeds, drift, landing speed (docs/PHYSICS.md)
- OpenRocket `.ork` import (button on the home page and editor, or drop a file on the page; stages, strap-on boosters, pods, clusters, tubes inside tubes and per-configuration motors, ignition, parachutes and stage separation, with warnings for anything unsupported; `src/engine/io/ork.ts`) and a comparison with OpenRocket 24.12 on its example designs: single-stage median apogee difference 0.8%, all 19 within 5%; staged, booster, pod and cluster designs median 1.2%, 30 of 32 within 5% (docs/VALIDATION.md, docs/STAGING.md)
- Real-flight comparison: load an altimeter CSV (Featherweight, Altus Metrum, PerfectFlite, Eggtimer or any time/altitude file), pick columns and units if needed, and overlay it on the predicted graph with a prediction-vs-real table and a correction factor. Detection is untested on real device files so far (docs/VALIDATION.md)
- **Fly in 3D** (editor top bar): full-screen playback of the simulated flight on a launch pad with rail, sky, ground and range markers. Cameras: free orbit (where a flight starts), chase, ground, onboard, a close-up of the motor and, for a rocket that drops boosters or a stage, one that follows those down. A rocket that comes down on water splashes and floats (how that looks follows its weight, size and speed; it is not measured). The flame and smoke are sized by the motor's thrust at that moment and coloured by its propellant (set by eye, not measured), the motor can be seen in its mount, and the sun casts real shadows. At a real place the ground is an aerial photograph (USGS and USDA NAIP in the lower 48 states, Esri elsewhere) with real hills, OpenStreetMap buildings and trees found in the photograph; these are for looks only, and the ground along the flight stays flat as in the simulation. A speed-coloured path in the free view, parachute opening, wind arrow, live telemetry (altitude, speed, acceleration, Mach, stability, angle of attack, thrust), an event timeline you can scrub, speed 0.1×–10×, frame stepping, a live graph (with your real flight overlaid if loaded), and wind/tilt sliders with "Re-fly". Keys: Space, ←/→, R, 1–5, Esc. Flame, smoke and the tumble/sway after apogee are illustrative; positions, speeds and timing come from the simulation. Stages and boosters are drawn letting go and falling to the ground, with a flame on every motor
- **Electronics and radio control** (experimental, simulation only): put a flight computer, battery, arming switch, GPS, radio and servos in your rocket, see when they open the parachute or fail to, and steer the climb by hand in the 3D flight with a stick, keys or a game controller ([docs/ELECTRONICS.md](docs/ELECTRONICS.md)).
- **Propeller landing** (experimental, simulation only): add motors, propellers, a battery and legs to your own rocket and see whether it stands up again beside the pad, with things going wrong and over 180 repeated flights. Not checked against any real landing; every assumption is in docs/LANDING.md. Inspired by [HopLab](https://hoplab.space)
- **Landing zone** (editor top bar, "Landing zone"): runs 100 to 1000 flights in a Web Worker with the wind speed and direction, launch tilt and direction, motor strength, ejection delay and parachute drag varying at random (seeded, so reproducible). Shows the landing spots on a Leaflet map (OpenStreetMap streets or Esri satellite tiles, click to move the pad) or on an offline plot, with 50% / 90% / 99% ellipses, a suggested launch-field size (with the NAR low-power minimum), landing-speed statistics and a plain-English summary. Sideways scatter is a simplified model (see docs/PHYSICS.md); no validation against real landings yet
- Smooth page, dialog and button transitions, and skeleton screens that show the layout as grey blocks while things load (editor, motor table, playback, landing zone). The editor and home placeholders show for under half a second; transitions are switched off for people who ask their system to reduce motion
- **Templates** (`#/templates`): a computer-searched design for each of the 718 motors (stable, fast off the rail, strong enough thrust, parachute for a 4 to 6 m/s landing), with a searchable grid (silhouette, predicted height, stability, difficulty, cost, tags), "Open template", Reset and Compare to template in the editor, your own saved templates with tags, and an in-app optimizer (differential evolution in a Web Worker) with six goals and adjustable rules. See docs/TEMPLATES.md
- **Weather forecast** (Launch conditions → "Weather forecast"): real hourly forecasts from Open-Meteo for any site (72 hours): wind at 10, 80, 120 and 180 m and from the model's pressure levels up to about 3 km, gusts, temperature, pressure, cloud and rain, with a plain launch-day verdict. "Use this forecast" replaces the wind setting with that day's wind speed and direction at every height (direction can turn with height, which moves the landing sideways) and sets the air density from the pad's temperature and pressure; the 3D playback shows the sideways drift and the landing zone can use the forecast winds. Offline, the last saved forecast is shown. Forecasts are model estimates, not pad measurements. See docs/WEATHER.md
- **Tools menu** (editor top bar) holds Landing zone, Weather forecast and three more:
  - **Safety checks**: fin flutter margin over the whole flight (NACA TN 4197) with a "thicker fins" fix, fin bending strength, parachute opening load, which certification the motor needs, and a printable launch checklist built from your design with tick boxes. The Design Doctor also warns about flutter. See docs/CHECKS.md
  - **Tune and compare**: sweep one design number (fin span, nose length, parachute size and more) and see height and stability across a range with the safe band shaded and a "Use the best" button; find the motors that fit and reach a target height, with the best ejection delay and an overlay of up to five flights. See docs/TOOLS.md
  - **Optimize the design**: changes fins, nose, nose weight, body, finish and parachute of your own design together (differential evolution, then a fine search, a full simulated climb for each try) for the most height, a set height, speed, low weight or the closest landing, within your limits for stability, flutter, rail speed and landing speed. Flown by OpenRocket too: the gains agree within about a percentage point (docs/VALIDATION.md §8)
  - **Build sheet**: parts list with mass, your own prices and CSV export, full-size (1:1) fin templates, and a fin marking strip, all printable
  - **Analyze**: a part-by-part table (weight, balance point, lift slope, air pressure point and each part's share of the drag at a chosen speed), the drag-against-Mach curve split into friction and pressure, and the whole flight as a graph of any two variables with a spreadsheet (CSV) download of every variable
  - **Resize the rocket**: set a new body diameter and every length scales with it (the motor keeps its real size), with a preview of weight and stability
  - **Export for OpenRocket**: saves the rocket as an `.ork` file (nose, tubes, transitions, all fin shapes, tube fins, lug, rail buttons, rings, weights, parachute and motor with its delay, plus your launch settings as a simulation). Checked by opening and flying the files in OpenRocket 24.12
  - **Other exports**: RockSim (`.rkt`) and RASAero II (`.CDX1`), both checked by opening them in OpenRocket 24.12 but not in RockSim or RASAero II themselves; the assembled rocket as a 3D model (`.obj`), a 3D print kit (`.stl`), part outlines at true size (`.dxf`, `.svg`), a dimensioned A3 design drawing (`.svg`, prints to PDF), and spreadsheets (`.csv`)
  - **Save / open design file, Copy share link**: a design as a file or as a link that opens the same rocket for anyone (nothing is uploaded; the design is inside the link)
- **Settings page** (More menu): units (including speed and temperature), light / dark / follows your system, text size, reduced motion, high contrast, accent colour, Beginner/Advanced, safety limits you can change (stability, flutter, landing, wind), whether the physics is realistic or ideal, 3D quality and markers, autosave, a back-up and restore of everything, and an About page with the validation numbers
- **More customization**: paint colours for each part (shown in the side view and 3D), fins that follow the body width, a root-edge grip as well as a tip grip on every fin, nose weight in the Tune and compare tool, motors from your own `.eng` files (Library → Motors → "Add a motor from a file", kept in this browser), and sensible limits on every number so a typing slip cannot break the design
- **Command palette** (Ctrl/⌘ K or the Search button) and a shortcut list (`?`)
- **Works offline**: production builds store the whole app on first load (service worker); maps and weather still need internet. Not yet verified in a real browser (docs/TOOLS.md)
- Unstable designs no longer fly to absurd heights: tumbling drag and a rail-exit disturbance (docs/PHYSICS.md)
- Undo/redo, autosave (localStorage), dark mode, print stylesheet

## AI assistance

Most of the source code (the app, the flight simulator, the tests, and the NASA Space Apps event in `src/events/nasa-space-apps/`) was written with Claude Code, Anthropic's AI coding assistant, under the author's direction. The author chose the features, reviewed and tested the results, and made the design decisions. There are no AI-generated images, video or audio in the app or in the demo video (made from screenshots by `promo/make_nasa_demo.py`), and no AI model runs inside the app. The same statement is in the page's `ai-assistance` meta tag.

## Refreshing the motor database
```
node scripts/fetch-motors.mjs   # rewrites src/data/motors.json from thrustcurve.org
```

## Accuracy notes
- Estes BT tube diameters are standard published sizes; nose/fin/parachute entries are typical proportions, not manufacturer drawings. Measure real parts.
- Only motors with published thrust data appear (ThrustCurve lists 22 Estes motors).
- Validated against OpenRocket 24.12 on 19 flights of its single-stage example designs (median 0.8%, all within 5%) and 32 flights of its staged, booster, pod and cluster designs (median 1.2%, 30 within 5%), not against real altimeter flights. See docs/VALIDATION.md and docs/STAGING.md for results and limits.
- Not modelled: interference drag between strap-on boosters and the core, off-axis thrust (a single booster or an uneven cluster), roll, dual-deploy recovery (one parachute is flown). The `.ork` importer warns about anything it cannot use.
- Streamers use OpenRocket's streamer drag formula (`Streamer.getComponentCD`) but have not been compared in a flight yet.
- Computational estimates only. Not a substitute for safety review. Follow NAR / TRA safety codes.

## Privacy

No tracking. Designs stay in your browser. Accounts are optional and off until a Firebase project is connected ([how to](docs/SIGN-IN.md)); someone who signs in has their saved rockets (My rockets) and email stored in that project. The app is only stored for offline use if you turn that on (Settings → Your data); turning it off deletes the stored copy. A weather forecast is fetched from Open-Meteo only when you ask for one.

## Feedback

The most useful thing you can send is a real flight: an altimeter log plus the `.ork` for the same rocket. Open an issue with both, and the comparison goes into docs/VALIDATION.md.

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE). Motor data comes from ThrustCurve.org; OpenRocket's example designs are not redistributed.
