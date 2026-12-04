import { useState } from 'react';
import { BODIES, SITES } from '../data/bodies';
import { ENGINES, PROP_NAME } from '../data/engines';
import { MODULES } from '../data/modules';
import { MISSIONS } from '../data/missions';
import { isEngineOpen, isModuleOpen, useMC } from '../state';
import { fmt, kn, mass, money } from './common';

type Section = 'engines' | 'worlds' | 'dv' | 'parts' | 'words' | 'sources';
const SECTIONS: Array<[Section, string]> = [['engines', 'Engines'], ['worlds', 'Worlds and launch sites'], ['dv', 'Speed map'], ['parts', 'CubeSat parts'], ['words', 'Glossary'], ['sources', 'Sources and honesty']];

const GLOSSARY: Array<[string, string]> = [
  ['Delta-v (Δv)', 'How much your speed can change before the fuel runs out. It is the “fuel gauge” of space flight. Real rockets are designed around it.'],
  ['Specific impulse (Isp)', 'How efficient an engine is, in seconds. Higher means more speed from each kilogram of fuel. Hydrogen engines reach 450 s; kerosene engines about 300 to 350 s; solid motors 250 to 270 s.'],
  ['Rocket equation', 'Δv = Isp × 9.81 × ln(full mass ÷ empty mass). Doubling the fuel does not double the speed: that is why rockets have stages.'],
  ['Staging', 'Dropping empty tanks and engines mid-flight so the rest of the rocket no longer has to carry them.'],
  ['TWR (thrust to weight)', 'Engine thrust divided by the rocket’s weight. Below 1 the rocket cannot leave the pad. Real launchers are 1.2 to 1.6 at liftoff.'],
  ['Max-Q', 'The moment of greatest air pressure on the rocket, usually 60 to 90 seconds after launch. Engines often throttle down so the structure survives it.'],
  ['Gravity turn', 'Tipping over gently after liftoff and letting gravity bend the path. It avoids side loads and wastes less fuel.'],
  ['LEO', 'Low Earth orbit, 200 to 2,000 km up. The Space Station orbits at about 400 km at 7.7 km/s.'],
  ['SSO', 'Sun-synchronous orbit: about 98° tilt so the satellite passes over each place at the same local time. Landsat uses it.'],
  ['GTO', 'Geostationary transfer orbit: an egg-shaped orbit that reaches 35,786 km. A small burn there makes a circular orbit where a satellite stays above one spot.'],
  ['C3', 'Characteristic energy: the speed² left over after escaping a planet, in km²/s². C3 of 0 means just escaping; MAVEN left Earth at about 8.2.'],
  ['Inclination', 'The tilt of an orbit compared with the equator. A launch cannot give less tilt than the latitude of the launch site.'],
  ['Perigee / apogee', 'The lowest and highest points of an orbit around Earth (periapsis and apoapsis around other worlds).'],
  ['CubeSat', 'A small satellite built from 10 cm cubes (“units”). A 1U weighs up to about 2 kg; a 3U up to 4 kg.'],
  ['Link budget', 'How much data a satellite can send: radio speed times the minutes it can see the ground station each day.'],
];

const DV: Array<[string, string, string]> = [
  ['Earth’s surface → low Earth orbit', '9.3 to 10 km/s', 'Orbit speed is 7.8 km/s; gravity and drag cost another 1.5 to 2 km/s.'],
  ['Low Earth orbit → geostationary transfer', '2.4 km/s', 'Then about 1.5 km/s more to circularise at 35,786 km.'],
  ['Low Earth orbit → Moon (trans-lunar injection)', '3.1 km/s', 'The burn Apollo’s Saturn V third stage made.'],
  ['Low Earth orbit → Mars transfer', '3.6 km/s', 'Possible every 26 months, when the planets line up.'],
  ['Moon’s surface → low lunar orbit', '1.9 km/s', 'The Apollo ascent stage did it with 2.2 km/s of capability.'],
  ['Mars’s surface → low Mars orbit', '4.1 km/s', 'About half of Earth’s: thin air and weaker gravity. Still hard from a small vehicle.'],
];

const SOURCES = [
  'NASA Sounding Rockets Program Office, Wallops Flight Facility (mission 1).',
  'NASA/JPL: Explorer 1 and the Van Allen radiation belts (mission 2; orbit 358 × 2,550 km at 33.2°).',
  'NASA CubeSat Launch Initiative and the CubeSat Design Specification, Cal Poly (missions 3 and 12).',
  'USGS and NASA: Landsat 9 (mission 4; 705 km sun-synchronous orbit).',
  'NASA Commercial Resupply Services (mission 5) and the Hubble Space Telescope servicing history (mission 6).',
  'NASA Tracking and Data Relay Satellite (TDRS) system (mission 7).',
  'NASA Apollo Lunar Module and Apollo 11 Mission Report (mission 8).',
  'NASA Artemis programme and Gateway (mission 9).',
  'NASA MAVEN Mars orbiter (mission 10) and MarCO CubeSats (mission 12), JPL; Mars Sample Return concept studies (mission 11).',
  'U.S. Standard Atmosphere 1976, NOAA/NASA/USAF (air density with altitude on Earth).',
  'NASA Planetary Fact Sheets, NSSDC (radius, gravity, day length and air for Earth, Moon, Mars).',
  'Manufacturers’ published figures for the engines (SpaceX, Rocket Lab, ULA, Aerojet Rocketdyne, Safran, Northrop Grumman, NASA).',
];

/** The reference shelf: every real number the game uses, with where it comes from and how rounded it is. */
export function Codex() {
  const [sec, setSec] = useState<Section>('engines');
  const { done, sandbox } = useMC();
  return (
    <div className="msn-codex">
      <nav aria-label="Codex sections">
        {SECTIONS.map(([id, label]) => <button key={id} aria-pressed={sec === id} onClick={() => setSec(id)}>{label}</button>)}
      </nav>
      <div className="msn-card" style={{ minWidth: 0 }}>
        {sec === 'engines' && (
          <>
            <h2>Engines</h2>
            <p className="small mute" style={{ margin: '4px 0 10px' }}>Real engines, published numbers, rounded. Prices are game prices. Locked ones open when you finish the mission shown.</p>
            <div style={{ overflowX: 'auto' }}>
              <table className="msn-table">
                <thead><tr><th>Engine</th><th>Fuel</th><th>Thrust (sea level / vacuum)</th><th>Isp (s)</th><th>Mass</th><th>Price</th><th>Flown on</th></tr></thead>
                <tbody>{ENGINES.map((e) => {
                  const open = isEngineOpen(e.id, done, sandbox);
                  return (
                    <tr key={e.id} style={open ? undefined : { opacity: 0.55 }}>
                      <td><b>{e.name}</b><div className="small mute">{e.maker}{open ? '' : ` · unlocks after mission ${e.unlock}`}</div><div className="small" style={{ color: 'var(--ink2)', maxWidth: 360 }}>{e.blurb}</div></td>
                      <td>{PROP_NAME[e.propellant]}</td>
                      <td className="n">{e.thrustSL ? kn(e.thrustSL) : '—'} / {kn(e.thrustVac)}</td>
                      <td className="n">{e.ispSL ? fmt(e.ispSL) : '—'} / {fmt(e.ispVac)}</td>
                      <td className="n">{e.solid ? `${mass(e.solid.dry)} + ${mass(e.solid.prop)} fuel` : mass(e.mass)}</td>
                      <td className="n">{money(e.cost)}</td>
                      <td>{e.flownOn}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          </>
        )}

        {sec === 'worlds' && (
          <>
            <h2>Worlds</h2>
            <div style={{ overflowX: 'auto' }}>
              <table className="msn-table" style={{ marginTop: 8 }}>
                <thead><tr><th>World</th><th>Radius</th><th>Surface gravity</th><th>Day</th><th>Air</th><th>Worth knowing</th></tr></thead>
                <tbody>{Object.values(BODIES).map((b) => (
                  <tr key={b.id}>
                    <td><b>{b.name === 'the Moon' ? 'The Moon' : b.name}</b></td>
                    <td className="n">{fmt(b.radius / 1000)} km</td>
                    <td className="n">{(b.mu / (b.radius * b.radius)).toFixed(2)} m/s²</td>
                    <td className="n">{b.day >= 86_400 ? `${(b.day / 3600).toFixed(1)} h` : `${(b.day / 3600).toFixed(1)} h`}</td>
                    <td>{b.airTop > 0 ? `to about ${fmt(b.airTop / 1000)} km` : 'none: vacuum, so no wind and no drag'}</td>
                    <td>{b.fact}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <h3 style={{ margin: '18px 0 6px' }}>Launch sites</h3>
            <div style={{ overflowX: 'auto' }}>
              <table className="msn-table">
                <thead><tr><th>Site</th><th>Latitude</th><th>Allowed headings</th></tr></thead>
                <tbody>{SITES.map((s) => <tr key={s.id}><td><b>{s.name}</b></td><td className="n">{s.lat.toFixed(1)}°</td><td className="n">{s.az[1] - s.az[0] >= 360 ? 'any' : `${s.az[0]}° to ${s.az[1]}°`}</td></tr>)}</tbody>
              </table>
            </div>
            <p className="small mute" style={{ marginTop: 8 }}>Launching east uses the planet’s spin for free: 408 m/s at Cape Canaveral, 463 m/s at the equator. Rockets are never aimed over towns, so each site only allows some headings (that is also why the Space Station’s tilt of 51.6° is reachable from Florida, but a polar orbit needs California).</p>
          </>
        )}

        {sec === 'dv' && (
          <>
            <h2>Speed map</h2>
            <p className="small mute" style={{ margin: '4px 0 10px' }}>Typical speed changes (Δv) that the missions ask for. Add them up along the route to know how much rocket you need.</p>
            <table className="msn-table">
              <thead><tr><th>Step</th><th>Δv</th><th>Note</th></tr></thead>
              <tbody>{DV.map(([a, b, c]) => <tr key={a}><td><b>{a}</b></td><td className="n">{b}</td><td>{c}</td></tr>)}</tbody>
            </table>
            <h3 style={{ margin: '18px 0 6px' }}>This game’s twelve missions</h3>
            <table className="msn-table">
              <thead><tr><th>#</th><th>Mission</th><th>Inspired by</th><th>Budget</th></tr></thead>
              <tbody>{MISSIONS.map((m) => <tr key={m.id}><td className="n">{m.id}</td><td><b>{m.title}</b></td><td>{m.inspired}</td><td className="n">{money(m.budget)}</td></tr>)}</tbody>
            </table>
          </>
        )}

        {sec === 'parts' && (
          <>
            <h2>CubeSat parts</h2>
            <p className="small mute" style={{ margin: '4px 0 10px' }}>Each part shows a real mission or spacecraft that flew something like it.</p>
            <div style={{ overflowX: 'auto' }}>
              <table className="msn-table">
                <thead><tr><th>Part</th><th>Volume</th><th>Mass</th><th>Power</th><th>Price</th><th>Flown on</th></tr></thead>
                <tbody>{MODULES.map((p) => {
                  const open = isModuleOpen(p.id, done, sandbox);
                  return (
                    <tr key={p.id} style={open ? undefined : { opacity: 0.55 }}>
                      <td><b>{p.name}</b>{open ? '' : <div className="small mute">unlocks after mission {p.unlock}</div>}<div className="small" style={{ color: 'var(--ink2)', maxWidth: 380 }}>{p.blurb}</div></td>
                      <td className="n">{p.vol} U</td>
                      <td className="n">{fmt(p.mass * 1000)} g</td>
                      <td className="n">{p.solar ? `makes up to ${p.solar.peak} W` : p.wh ? `stores ${p.wh} Wh` : p.draw ? `uses ${p.draw} W` : '—'}</td>
                      <td className="n">${fmt(p.cost)}k</td>
                      <td>{p.flown ?? '—'}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          </>
        )}

        {sec === 'words' && (
          <>
            <h2>Glossary</h2>
            <dl style={{ display: 'grid', gap: 10, margin: '10px 0 0' }}>{GLOSSARY.map(([k, v]) => <div key={k}><dt style={{ fontWeight: 700 }}>{k}</dt><dd style={{ margin: '2px 0 0', color: 'var(--ink2)' }}>{v}</dd></div>)}</dl>
          </>
        )}

        {sec === 'sources' && (
          <>
            <h2>Sources and honesty</h2>
            <p style={{ color: 'var(--ink2)' }}>Mission stories, orbits, planet sizes, gravity, day lengths and engine figures come from public NASA and manufacturer material, listed here. Please check any number you intend to quote against the originals.</p>
            <ul style={{ color: 'var(--ink2)', display: 'grid', gap: 4 }}>{SOURCES.map((s) => <li key={s}>{s}</li>)}</ul>
            <h3 style={{ margin: '14px 0 6px' }}>What is simplified</h3>
            <ul style={{ color: 'var(--ink2)', display: 'grid', gap: 4 }}>
              <li>The flight is a flat, two-dimensional simulation of one orbital plane: gravity, air (1976 Standard Atmosphere on Earth, a simple model on Mars, none on the Moon), thrust, drag, and the spin of the planet. It is not a flight-dynamics tool.</li>
              <li>Steering is automatic: a vertical climb, a kick, a gravity turn, then a closed-loop burn into orbit. Real launchers fly many more refinements.</li>
              <li>Engine thrust and Isp are rounded published values; a few (for example solid motor masses) are approximate.</li>
              <li>All prices, CubeSat science scores, power and link numbers are game values, not quotes or predictions.</li>
              <li>This is a student game made for a hackathon. It is not endorsed by NASA.</li>
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
