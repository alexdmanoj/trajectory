# Weather import

**Source.** [Open-Meteo](https://open-meteo.com) forecast API (no key needed). Weather data by Open-Meteo.com, licensed CC BY 4.0, shown in the dialog. The free service is for non-commercial use and rate-limited; for a commercial product use their paid plan or your own server.

**What is requested** (`src/engine/weather.ts`, `buildUrl`): for 3 days of hourly data at the chosen latitude/longitude, in the site's own time zone and in m/s: 2 m temperature, surface pressure, 10 m wind speed, direction and gusts, cloud cover, rain probability, wind speed and direction at 80, 120 and 180 m, and wind speed, direction and geopotential height at 1000, 975, 950, 925, 900, 850, 800 and 700 hPa.

## From forecast to wind profile

1. The 10, 80, 120 and 180 m winds give the first four levels (heights above ground).
2. Each pressure level's height above sea level, minus the site's ground elevation from the response, gives its height above the pad. Levels below 250 m above the pad are dropped (underground or already covered by the near-ground levels).
3. Directions are converted from "comes from" to "blows toward". Levels are sorted by height.
4. The simulator interpolates the east and north components between levels (so direction turns smoothly) and holds the first and last level constant outside them.

## How the simulator uses it (`src/engine/flight.ts`)

- The climb is simulated in one vertical plane, pointed along the average wind below 400 m. Wind along that plane acts on the rocket as before (weathercocking, lean into the wind).
- After apogee (falling or under the parachute) the rocket drifts with the full wind vector at each height, including the part across the plane, so a wind that turns with height moves the landing sideways. The landing point is reported in east/north metres.
- Air density comes from the forecast temperature and pressure at the pad with the standard lapse rate, instead of the standard atmosphere.
- The 3D playback draws the sideways drift. The landing-zone analysis keeps drawing its own random wind for each flight; "Use forecast winds" copies the forecast's average speed, gust spread and direction into its settings.

## Launch-day verdict

Good / Breezy / Poor from surface wind (over 5 m/s or gusts over 8 m/s is breezy; over 8 m/s or gusts over 11 m/s is poor) and rain chance (25% and 50%). These are common club limits for model rockets, not rules: your club and the NAR / TRA safety codes decide.

## Limits

- Model forecasts on a grid several kilometres wide: not measurements at the pad, and local terrain, thermals and gusts are not captured. Check the wind at the field.
- Pressure-level winds are coarse in height: between 180 m and the first pressure level the profile is a straight line between two model values.
- Only the wind direction change with height is modelled in the descent; during the climb the rocket flies in one plane, so crosswind effects during the burn are approximated by the plane's average wind.
- Tested against synthetic profiles and a real saved response (`tests/fixtures/openmeteo-sample.json`); not compared with weather balloon or rocket-borne measurements.
