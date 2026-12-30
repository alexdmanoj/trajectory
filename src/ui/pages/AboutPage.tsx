import { MOTORS } from '../../engine/motors';
import { useUI } from '../../store/ui';
import { PageShell } from './PageShell';

export function AboutPage() {
  const go = useUI((s) => s.go);
  return (
    <PageShell title="About Trajectory" lede="A free model and high-power rocket designer and flight simulator that runs in a web browser.">
      <section className="val-block">
        <h2>Who made it</h2>
        <p>Alex Daniel Manoj, a student at Cypress Woods High School. Trajectory won the Houston Local Award for Best Use of Storytelling in the NASA Space Apps Challenge 2026.</p>
      </section>

      <section className="val-block">
        <h2>What it does</h2>
        <ul>
          <li>Design single-stage, staged, clustered and strap-on booster rockets.</li>
          <li>Work out stability with the Barrowman equations.</li>
          <li>Simulate the climb in six degrees of freedom, including spin from angled fins, with wind that can change speed and direction with height, a launch rail and a parachute or streamer.</li>
          <li>Choose from {MOTORS.length} motors with published thrust curves from ThrustCurve.org, or add your own .eng file.</li>
          <li>Search for a better design: fins, nose, weight, body and finish together, for the most height, a set height, speed, low weight or a close landing.</li>
          <li>Open and save OpenRocket .ork files, and export to RockSim (.rkt), RASAero II (.CDX1), 3D models (.obj, .stl), outlines (.dxf, .svg), a dimensioned drawing and spreadsheets (.csv).</li>
          <li>Estimate where it will land over many flights, check fin flutter, print fin templates and parts lists, and export parts for 3D printing.</li>
          <li>Lay your altimeter log over the predicted flight.</li>
        </ul>
      </section>

      <section className="val-block">
        <h2>Where it stands next to OpenRocket</h2>
        <p>OpenRocket is the established, open-source simulator that many rocketeers rely on, and it is the reference Trajectory is measured against. Many of the methods here follow OpenRocket’s technical documentation (Sampo Niskanen’s thesis). Trajectory is a separate project, not affiliated with or endorsed by OpenRocket.</p>
        <p>It is not a full replacement. If OpenRocket already does what you need, keep using it. Trajectory is for when you want to open a rocket in a browser with nothing to install.</p>
      </section>

      <section className="val-block">
        <h2>How far to trust it</h2>
        <p>Its results are close to OpenRocket’s on the designs compared, but they have <strong>not been checked against real flights</strong>. Treat every number as an estimate and follow your club’s safety code (NAR or Tripoli).</p>
        <p><button className="btn small" onClick={() => go('validation')}>See how it’s checked</button></p>
      </section>

      <section className="val-block">
        <h2>How it was built</h2>
        <p>Most of the code, including the flight simulator and its tests, was written with Claude Code, an AI coding assistant, under the author’s direction. The author chose the features, tested the results and made the design decisions. No AI model runs inside the app.</p>
        <p>The source is public under GPL-3.0, so you can read exactly how a number is worked out: <a href="https://github.com/alexdmanoj/trajectory" target="_blank" rel="noreferrer">github.com/alexdmanoj/trajectory</a>.</p>
      </section>

      <section className="val-block">
        <h2>Found something wrong?</h2>
        <p><button className="btn primary" onClick={() => go('feedback')}>Send feedback</button></p>
      </section>
    </PageShell>
  );
}
