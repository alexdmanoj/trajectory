import type { BodyId } from './bodies';
import type { Goal } from '../sim/flight';

/** A science objective a CubeSat can meet by carrying the right instrument. */
export interface Objective { id: string; label: string; measures: string; weight: number; why: string }

export type Stretch =
  | { kind: 'cost'; value: number; text: string }
  | { kind: 'margin'; value: number; text: string }
  | { kind: 'science'; value: number; text: string }
  | { kind: 'apogee'; value: number; text: string };

export interface McMission {
  id: number;
  title: string; short: string;
  /** The real mission or milestone this one is modelled on. */
  inspired: string;
  body: BodyId;
  /** Launch sites to choose from (the first is the default). */
  sites: string[];
  goal: Goal;
  /** Wanted orbit tilt in degrees (the launch heading decides it), with how far off is still fine. */
  incl?: { deg: number; tol: number };
  payload: { kind: 'fixed'; kg: number; label: string } | { kind: 'cubesat'; sizes: string[]; carrier: number; label: string; objectives: Objective[]; months: number; altitude: number; deep?: boolean; carrierLabel?: string };
  /** Most money the launch (and the satellite, if you build one) may cost, millions of US dollars. */
  budget: number;
  /** Most acceleration the payload can take, in g. */
  gLimit: number;
  /** One line for the card. */
  hook: string;
  brief: string;
  /** Real facts about the mission, shown while you play. */
  facts: string[];
  stars: [string, string, string];
  stretch: Stretch;
  /** Money the mission pays on first success, $M (spend it in the Hangar on better parts). */
  reward: number;
}

const O = (id: string, label: string, measures: string, weight: number, why: string): Objective => ({ id, label, measures, weight, why });

export const MISSIONS: McMission[] = [
  { id: 1, title: 'Cross the Kármán Line', short: 'Sounding rocket', inspired: 'NASA Sounding Rockets Program, Wallops Flight Facility', body: 'earth', sites: ['wallops'], goal: { kind: 'suborbital', raMin: 100_000 }, payload: { kind: 'fixed', kg: 25, label: 'Instrument module (25 kg)' },
    budget: 3.5, gLimit: 20, reward: 4,
    hook: 'Fly 25 kg of instruments above 100 km: the edge of space.',
    brief: 'NASA flies about 20 sounding rockets a year from sites like Wallops Island. They go straight up for a few minutes of weightlessness above the air, then fall back by parachute. Your job: get an instrument module over 100 km, the Kármán line, and do it cheaply.',
    facts: ['The Kármán line (100 km) is where the air is too thin for wings to work and an aircraft would have to fly faster than orbital speed.', 'A sounding rocket needs about 1.4 km/s: roughly one sixth of the speed of orbit.', 'NASA’s Wallops Flight Facility in Virginia has launched rockets since 1945.'],
    stars: ['Reach 100 km', 'Stay inside the budget', 'Fly higher: reach 400 km'], stretch: { kind: 'apogee', value: 400_000, text: 'Reach an apogee of 400 km' } },
  { id: 2, title: 'Explorer 1: America’s First Satellite', short: 'First satellite', inspired: 'Explorer 1, launched 31 January 1958', body: 'earth', sites: ['ksc'], goal: { kind: 'orbit', rpMin: 300_000, raMin: 1_200_000 }, incl: { deg: 33.2, tol: 3 }, payload: { kind: 'fixed', kg: 14, label: 'Explorer 1 (14 kg) with James Van Allen’s radiation counter' },
    budget: 7, gLimit: 12, reward: 8,
    hook: 'Put 14 kg into orbit and discover the Van Allen radiation belts.',
    brief: 'In 1958 the Soviet Union already had two satellites up. The United States answered with Explorer 1: 14 kg, flown on a modified Army missile. Its Geiger counter stopped counting at high altitude, which turned out to be so many particles that the counter was jammed: the Van Allen belts. Get your satellite into an orbit that reaches the belts.',
    facts: ['Explorer 1 weighed 13.97 kg and orbited 358 km by 2,550 km at 33.2°.', 'Its instrument was designed by James Van Allen of the University of Iowa. It discovered the radiation belts that bear his name.', 'Orbit tilt: launching east from Florida gives the most free speed (the Earth turns 408 m/s there). Launching north or south of east gives a tilted orbit.'],
    stars: ['Reach a 300 × 1,200 km orbit at about 33° tilt', 'Stay inside the budget', 'Reach an apogee of 2,550 km like the real one'], stretch: { kind: 'apogee', value: 2_550_000, text: 'Match the real apogee of 2,550 km' } },
  { id: 3, title: 'Your CubeSat to the Space Station’s Orbit', short: 'CubeSat to ISS orbit', inspired: 'NASA CubeSat Launch Initiative (ELaNa missions)', body: 'earth', sites: ['ksc'], goal: { kind: 'orbit', rpMin: 380_000, raMin: 400_000 }, incl: { deg: 51.6, tol: 2 },
    payload: { kind: 'cubesat', sizes: ['1U', '2U', '3U'], carrier: 0, label: 'Your CubeSat', months: 6, altitude: 400_000,
      objectives: [O('rad', 'Measure the radiation environment', 'radiation', 2, 'Explorer 1’s question, asked again with modern sensors.'), O('mag', 'Map the magnetic field', 'magnetic', 1, 'Earth’s field changes from place to place and day to day.')] },
    budget: 8, gLimit: 8, reward: 10,
    hook: 'Design a CubeSat. Then design the rocket that carries it.',
    brief: 'Universities and schools fly CubeSats through the NASA CubeSat Launch Initiative. Design a 1U to 3U CubeSat that can answer two science questions, then build a small launcher to put it at the Space Station’s altitude: 400 km, tilted 51.6° so it passes over most of the world’s people.',
    facts: ['A CubeSat is made of 10 cm cubes called units (U). The idea began in 1999 at Cal Poly and Stanford so students could build real spacecraft.', 'NASA’s CubeSat Launch Initiative has flown hundreds of CubeSats built by universities, schools and nonprofits since 2010.', 'At 400 km the thin air drags a small satellite down in about a year. Higher orbits last far longer.'],
    stars: ['Reach the orbit', 'Stay inside the budget', 'Return at least 70% of the science'], stretch: { kind: 'science', value: 0.7, text: 'Return at least 70% of the possible science' } },
  { id: 4, title: 'Eyes on the Planet: a Sun-synchronous Earth Observer', short: 'Earth observer (SSO)', inspired: 'Landsat 9 (705 km, Sun-synchronous), launched from Vandenberg, 2021', body: 'earth', sites: ['vsfb'], goal: { kind: 'orbit', rpMin: 580_000, raMin: 600_000 }, incl: { deg: 97.8, tol: 2 },
    payload: { kind: 'cubesat', sizes: ['3U', '6U', '12U'], carrier: 0, label: 'Your Earth-observation CubeSat', months: 12, altitude: 600_000,
      objectives: [O('img', 'Photograph the ground at 30 m resolution', 'imaging', 3, 'Like Landsat: watching forests, farms, glaciers and cities change.'), O('wx', 'Measure humidity and temperature profiles', 'weather', 1, 'Radio signals bending through the air carry weather data.'), O('aer', 'Measure aerosols and haze', 'aerosols', 1.5, 'HARP flew this kind of instrument on a 3U CubeSat.')] },
    budget: 10, gLimit: 8, reward: 12,
    hook: 'A 600 km polar orbit that sees the whole Earth, and a satellite that returns its data.',
    brief: 'A Sun-synchronous orbit tips just past the poles (98°) so the satellite crosses each place at the same local time every pass, and the shadows always fall the same way. That is how Landsat compares one year to the next. Design an Earth-imaging CubeSat that points accurately, makes power, and downlinks its pictures, then launch it from Vandenberg heading south over the Pacific.',
    facts: ['Landsat has watched Earth since 1972. Landsat 9 flies at 705 km in a Sun-synchronous orbit at 98.2°.', 'A 30 m camera makes a lot of data. A 9.6 kbit/s UHF radio would take months to send one day of pictures, so you need S-band or X-band.', 'Launching south from California is slightly against the Earth’s spin and costs about 60 m/s, but it is the only safe heading over the sea.', 'At 600 km a CubeSat stays up for decades. The NASA 25-year rule (the FCC now says 5 years) means you should carry a drag sail or a thruster to come down.'],
    stars: ['Reach the orbit', 'Stay inside the budget', 'Return at least 75% of the science'], stretch: { kind: 'science', value: 0.75, text: 'Return at least 75% of the possible science' } },
  { id: 5, title: 'Resupply the Space Station', short: 'Space station cargo', inspired: 'NASA Commercial Resupply Services (Cygnus, Dragon)', body: 'earth', sites: ['ksc'], goal: { kind: 'orbit', rpMin: 190_000, raMin: 400_000 }, incl: { deg: 51.6, tol: 2 }, payload: { kind: 'fixed', kg: 3_500, label: 'Cargo capsule (3,500 kg)' },
    budget: 45, gLimit: 5, reward: 20,
    hook: 'Three and a half tonnes of food and experiments for the crew.',
    brief: 'The astronauts on the International Space Station use about 3 tonnes of supplies each month. Since 2008 NASA has bought commercial rockets to carry it. Build a rocket that puts a 3,500 kg cargo capsule into the station’s orbit for under $70 million.',
    facts: ['The ISS has been continuously crewed since November 2000 and orbits at about 400 km, once every 92 minutes.', 'Cargo capsules fly the last few hundred metres to the station on their own and are caught by the robot arm.', 'Falcon 9 first stages fire at 845 kN each, nine of them: 7.6 MN at liftoff.'],
    stars: ['Deliver the cargo', 'Stay inside the budget', 'Finish with 300 m/s of spare speed'], stretch: { kind: 'margin', value: 300, text: 'Finish with 300 m/s of spare speed in the last stage' } },
  { id: 6, title: 'Hubble-class Observatory', short: 'Space telescope', inspired: 'Hubble Space Telescope, 1990 (11,110 kg)', body: 'earth', sites: ['ksc'], goal: { kind: 'orbit', rpMin: 520_000, raMin: 540_000 }, incl: { deg: 28.5, tol: 2 }, payload: { kind: 'fixed', kg: 11_000, label: 'Space telescope (11,000 kg)' },
    budget: 90, gLimit: 4, reward: 30,
    hook: 'Lift 11 tonnes to 540 km, as heavy as Hubble.',
    brief: 'Hubble was carried up in the Space Shuttle’s payload bay in April 1990, to 540 km, high enough for little air drag and low enough to be serviced. A modern rocket has to loft an 11 tonne telescope there on its own. Heavy payload, big rocket, careful budget.',
    facts: ['Hubble weighs about 11 tonnes and has been looking at the universe for more than 30 years.', 'Hubble orbits at 28.5°, the latitude of Cape Canaveral: the cheapest orbit to reach from Florida.', 'The astronauts serviced it five times between 1993 and 2009.'],
    stars: ['Reach 540 km', 'Stay inside the budget', 'Finish with 400 m/s of spare speed'], stretch: { kind: 'margin', value: 400, text: 'Finish with 400 m/s of spare speed in the last stage' } },
  { id: 7, title: 'Geostationary Relay Satellite', short: 'Comsat to GTO', inspired: 'TDRS: NASA’s Tracking and Data Relay Satellites (TDRS-M, 2017)', body: 'earth', sites: ['ksc', 'kourou'], goal: { kind: 'orbit', rpMin: 185_000, raMin: 35_786_000 }, payload: { kind: 'fixed', kg: 3_450, label: 'Relay satellite (3,450 kg)' },
    budget: 130, gLimit: 4.5, reward: 40,
    hook: 'Put a 3.5 tonne relay satellite on a transfer orbit to 35,786 km.',
    brief: 'The Space Station and Hubble talk to the ground through TDRS, relay satellites parked 35,786 km up where one orbit takes exactly one day. A rocket delivers them to a long egg-shaped “transfer orbit” (GTO) that reaches that height; the satellite finishes the job itself. Your upper stage has to find the energy.',
    facts: ['At 35,786 km an orbit takes 23 h 56 min, the same as one turn of the Earth, so a satellite there appears to hang still.', 'TDRS lets the ISS talk to the ground almost all the time: from low orbit alone it would be in touch only a few minutes per pass.', 'Hydrogen upper stages (like Centaur’s RL10) are 40% more efficient than kerosene ones, which is why they fly the long high-energy jobs.'],
    stars: ['Reach the transfer orbit', 'Stay inside the budget', 'Finish with 250 m/s of spare speed'], stretch: { kind: 'margin', value: 250, text: 'Finish with 250 m/s of spare speed in the last stage' } },
  { id: 8, title: 'Liftoff from the Moon', short: 'Lunar ascent', inspired: 'Apollo lunar module ascent stage, July 1969', body: 'moon', sites: ['tranq'], goal: { kind: 'orbit', rpMin: 15_000, raMin: 80_000 }, payload: { kind: 'fixed', kg: 2_000, label: 'Crew cabin with two astronauts and 21 kg of Moon rock (2,000 kg)' },
    budget: 8, gLimit: 6, reward: 35,
    hook: 'No air, no wind: lift two astronauts off the Moon into orbit.',
    brief: 'On 21 July 1969 the Apollo 11 ascent stage lit its one engine and left Tranquility Base to meet Michael Collins in lunar orbit. There is no air on the Moon, so no drag, no wind and no Max-Q. Every bit of thrust becomes speed, but the engine has to light the first time, because there is no second try. Design the ascent stage.',
    facts: ['The ascent engine produced 15.6 kN with the propellants burning on contact (hypergolic), the simplest possible engine: two valves, no pumps.', 'Lunar orbital speed near the surface is 1.7 km/s. It needs less than a quarter of Earth’s Δv, and with only 1.62 m/s² of gravity, little thrust.', 'The Moon turns once in 27 days, so launching east gives almost no speed bonus (4.6 m/s).'],
    stars: ['Reach orbit', 'Stay inside the budget', 'Finish with 150 m/s of spare speed'], stretch: { kind: 'margin', value: 150, text: 'Finish with 150 m/s of spare speed in the last stage' } },
  { id: 9, title: 'Artemis: Send a Module to the Moon', short: 'Trans-lunar injection', inspired: 'Artemis and the Lunar Gateway (SLS, Falcon Heavy)', body: 'earth', sites: ['ksc'], goal: { kind: 'orbit', rpMin: 185_000, raMin: 378_000_000 }, payload: { kind: 'fixed', kg: 8_500, label: 'Lunar space-station module (8,500 kg)' },
    budget: 260, gLimit: 4.5, reward: 80,
    hook: 'Throw 8.5 tonnes all the way out to the Moon’s distance.',
    brief: 'Artemis will return astronauts to the Moon, and the Gateway station will orbit it. To get there a rocket must launch, reach orbit, and then burn again to raise its far point to the Moon’s distance, 384,000 km away. This is called trans-lunar injection. It takes about 3.1 km/s more than just reaching low orbit.',
    facts: ['NASA’s SLS Block 1 rocket can send more than 27 tonnes to the Moon. Apollo’s Saturn V sent about 43 tonnes.', 'Trans-lunar injection adds about 3.1 km/s to an orbit already at 7.8 km/s.', 'The Moon is an average of 384,400 km away: three days of flight.'],
    stars: ['Reach the Moon’s distance', 'Stay inside the budget', 'Finish with 300 m/s of spare speed'], stretch: { kind: 'margin', value: 300, text: 'Finish with 300 m/s of spare speed in the last stage' } },
  { id: 10, title: 'MAVEN: a Mars Atmosphere Orbiter', short: 'Mars transfer', inspired: 'MAVEN, launched 18 November 2013 on an Atlas V', body: 'earth', sites: ['ksc'], goal: { kind: 'escape', rpMin: 185_000, c3Min: 8.2 }, payload: { kind: 'fixed', kg: 2_450, label: 'Mars orbiter (2,450 kg)' },
    budget: 130, gLimit: 4.5, reward: 80,
    hook: 'Leave Earth for Mars: a launch window that opens only every 26 months.',
    brief: 'MAVEN studied why Mars lost most of its air. To get there it had to leave Earth fast enough to coast to Mars: a speed over what it takes to just escape. That excess speed squared is called C3, and MAVEN needed about 8 km²/s². Build a rocket that sends 2,450 kg out of Earth’s grip with that much to spare.',
    facts: ['C3 is the speed² the spacecraft still has far from the planet. Zero is the exact speed of escape (11.2 km/s from the ground).', 'Earth and Mars line up for an efficient trip only about every 26 months, so missions wait for a launch window.', 'MAVEN was built at Lockheed Martin and launched from Cape Canaveral on an Atlas V 401 with an RD-180 first stage and a Centaur upper stage.'],
    stars: ['Reach a C3 of 8.2', 'Stay inside the budget', 'Finish with 200 m/s of spare speed'], stretch: { kind: 'margin', value: 200, text: 'Finish with 200 m/s of spare speed in the last stage' } },
  { id: 11, title: 'Mars Ascent Vehicle', short: 'Mars ascent', inspired: 'NASA/ESA Mars Sample Return (planned Mars Ascent Vehicle)', body: 'mars', sites: ['jezero'], goal: { kind: 'orbit', rpMin: 330_000, raMin: 350_000 }, payload: { kind: 'fixed', kg: 30, label: 'Sample container and orbiter-capture sphere (30 kg)' },
    budget: 9, gLimit: 12, reward: 70,
    hook: 'The first rocket ever to launch from another planet’s surface into orbit.',
    brief: 'Perseverance is filling sample tubes in Jezero Crater. To bring them to Earth, a small rocket has to lift them to orbit from Mars, in air 100 times thinner than Earth’s, and cold enough to freeze its propellants. It has to be small enough to be landed on Mars. Design the Mars Ascent Vehicle.',
    facts: ['Getting to orbit from Mars takes about 4.1 km/s, half of Earth’s, because gravity is 38% of Earth’s and the air is thin.', 'Perseverance landed in Jezero Crater on 18 February 2021. It is collecting rock cores in sealed tubes.', 'Every kilogram you land on Mars costs about 100 kg at launch from Earth, so the ascent vehicle has to be tiny.'],
    stars: ['Reach orbit', 'Stay inside the budget', 'Finish with 120 m/s of spare speed'], stretch: { kind: 'margin', value: 120, text: 'Finish with 120 m/s of spare speed in the last stage' } },
  { id: 12, title: 'MarCO: CubeSats to Mars', short: 'Interplanetary CubeSat', inspired: 'MarCO-A and MarCO-B with the InSight lander, 2018', body: 'earth', sites: ['ksc', 'vsfb'], goal: { kind: 'escape', rpMin: 185_000, c3Min: 8.2 },
    payload: { kind: 'cubesat', sizes: ['6U', '12U'], carrier: 720, carrierLabel: 'InSight lander (720 kg)', label: 'Your Mars CubeSat', months: 8, altitude: 0, deep: true,
      objectives: [O('relay', 'Relay the lander’s landing signal to Earth in real time', 'relay', 4, 'This is what MarCO did for InSight on 26 November 2018.'), O('sun', 'Measure the Sun’s X-rays in transit', 'sun', 1, 'Solar flares matter for crews on the way to Mars.'), O('bio', 'Grow yeast in deep-space radiation', 'biology', 1.5, 'BioSentinel studies this on Artemis I.')] },
    budget: 160, gLimit: 4.5, reward: 120,
    hook: 'The grand finale: your own CubeSat, on its way to Mars.',
    brief: 'In 2018 two briefcase-sized CubeSats called MarCO flew to Mars alongside the InSight lander, the first CubeSats ever to leave Earth orbit. When InSight landed they relayed the news home in minutes instead of hours. Design a CubeSat that can survive the trip, talk to Earth from Mars distance, and make power far from the Sun. Then build a rocket that launches it and the 720 kg lander.',
    facts: ['MarCO-A and MarCO-B were 6U CubeSats of about 13.5 kg each, with a flat folded antenna and a deep-space radio.', 'At Mars, sunlight is only 43% as strong as at Earth, so the solar panels make less than half the power.', 'InSight landed on 26 November 2018 and MarCO relayed its signal in near real time.'],
    stars: ['Reach a C3 of 8.2', 'Stay inside the budget', 'Return at least 75% of the science'], stretch: { kind: 'science', value: 0.75, text: 'Return at least 75% of the possible science' } },
];
export const getMission = (id: number): McMission => MISSIONS.find((m) => m.id === id) ?? MISSIONS[0]!;
