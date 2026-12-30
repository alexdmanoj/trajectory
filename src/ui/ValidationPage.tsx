import { useSettings } from '../store/settings';
import { useUI } from '../store/ui';
import { authConfigured } from '../auth/config';
import { BrandMark } from './BrandMark';

/**
 * "How it's checked": what the numbers are compared against, what that does and does not show, the methods and their sources,
 * what is not modelled, and how the app was made. The figures come from docs/VALIDATION.md (reproducible with `npm test`).
 */
export function ValidationPage() {
  const go = useUI((s) => s.go);
  const dark = useSettings((s) => s.dark);
  const toggleDark = useSettings((s) => s.toggleDark);
  return (
    <div className="home tpl-page val-page">
      <header className="home-nav">
        <button className="brand link-plain" onClick={() => go('home')}><BrandMark /> Trajectory</button>
        <nav>
          <button className="link" onClick={() => go('home')}>Home</button>
          <button className="link" onClick={() => go('editor')}>Editor</button>
          <button className="btn small" onClick={toggleDark}>{dark ? 'Light' : 'Dark'}</button>
        </nav>
      </header>

      <section className="tpl-head">
        <h1>How it’s checked</h1>
        <p className="lede">What Trajectory’s numbers are compared against, what that does and does not prove, and the maths behind them.</p>
        <p className="tpl-safety" role="note"><strong>In short:</strong> Trajectory agrees closely with OpenRocket 24.12 on the same designs. It has <strong>not yet been compared with real flights</strong>. Treat every result as an estimate and follow your club’s safety code (NAR / TRA).</p>
      </section>

      <section className="val-block">
        <h2>Against OpenRocket 24.12</h2>
        <p>122 designs made in Trajectory (the five starters and 117 random ones, covering every nose shape, fin shape, edge shape, finish and material, and motors from 18 to 54 mm) were exported as <code>.ork</code> files, loaded and flown by OpenRocket 24.12 itself, and compared with Trajectory for the same design and conditions. A third of them fly in 2 to 9 m/s wind from a tilted rail.</p>
        <table className="compare-table val-table">
          <thead><tr><th>What</th><th>Median difference</th><th>Worst</th></tr></thead>
          <tbody>
            <tr><td>Weight</td><td>0.00%</td><td>1.4%</td></tr>
            <tr><td>CG (balance point)</td><td>0.02 mm</td><td>3.6 mm</td></tr>
            <tr><td>CP (centre of pressure, calm air)</td><td>0.15 mm</td><td>5.5 mm</td></tr>
            <tr><td>Apogee</td><td>0.32%</td><td>3.5% (all 122 within 5%)</td></tr>
            <tr><td>Max velocity</td><td>0.03%</td><td></td></tr>
            <tr><td>Descent rate</td><td>0.07%</td><td></td></tr>
            <tr><td>Landing point in wind</td><td>1.5%</td><td>11%</td></tr>
          </tbody>
        </table>
        <p>OpenRocket’s own example designs were also imported and flown in both: 19 single-stage flights (median apogee difference 0.3%, all within 5%) and 32 staged, booster, pod and cluster flights (median 0.8%, 30 of 32 within 5%, largest 7.2%).</p>
        <h3>Spin, changing wind and optimized designs</h3>
        <table className="compare-table val-table">
          <thead><tr><th>What</th><th>Median difference</th><th>Worst</th></tr></thead>
          <tbody>
            <tr><td>Spin on the way up (30 flights, fins at 1° to 10°)</td><td>0.9%</td><td></td></tr>
            <tr><td>Fastest spin</td><td>2.2%</td><td>2.7%</td></tr>
            <tr><td>Landing point in a wind that turns with height (15 flights, share of the height)</td><td>0.2%</td><td>0.7%</td></tr>
            <tr><td>Height gained by the optimizer (4 designs, percentage points)</td><td>0.6</td><td>1.0</td></tr>
          </tbody>
        </table>
        <p>One difference is on purpose. When a fast-spinning rocket is pushed by the wind it swings to the side, like a gyroscope. OpenRocket 24.12 leaves that term out of its equations, so the two disagree on how far a spinning rocket drifts sideways. Heights still agree within 0.4%.</p>
        <p>RockSim and RASAero II files saved here were opened in OpenRocket, which found the same length, the same balance and a CP within 3 mm. They have not been opened in RockSim or RASAero II themselves.</p>
      </section>

      <section className="val-block">
        <h2>What that does and does not show</h2>
        <p>Both programs use the same published methods, so the agreement shows that Trajectory implements them faithfully and that its <code>.ork</code> import and export are accurate. It does <strong>not</strong> show that either program matches a real flight. That needs altimeter data.</p>
        <p>If you have an altimeter log and the <code>.ork</code> for the same flight, load the log with <em>Compare real flight</em> in the editor. Real-flight comparisons are the most useful thing anyone can send.</p>
      </section>

      <section className="val-block">
        <h2>The maths</h2>
        <ul>
          <li><strong>Stability:</strong> extended Barrowman equations for the CP of the nose, transitions, fins and tube fins; CG from the mass of every part. Margin in calibers = (CP − CG) / body diameter.</li>
          <li><strong>Flight:</strong> six degrees of freedom while it climbs (position, the direction of the nose and spin), integrated with 4th-order Runge–Kutta. A rocket that nothing pushes out of the wind’s plane is flown in that plane, which gives the same answer sooner. Spin comes from the angle of the fins against the drag of turning them, and a spinning rocket turns sideways when it is pushed, as a gyroscope does. Thrust from the motor’s published curve (ThrustCurve.org); mass and CG change as propellant burns; weathercocking from the normal force at the CP.</li>
          <li><strong>Air:</strong> the International Standard Atmosphere; wind growing with height (or a real forecast, if you load one).</li>
          <li><strong>Drag:</strong> built up part by part as OpenRocket’s technical documentation (Niskanen’s thesis) describes: skin friction with surface roughness (Hoerner), nose pressure drag from NASA TR R-100, base drag, fin edge drag, rail buttons and lugs, body lift at an angle of attack (Galejs) and tube fins (Ribner).</li>
          <li><strong>Recovery:</strong> parachutes from their size and drag coefficient; streamers from OpenRocket’s streamer formula, CD = 0.034 × ((ρ + 0.025) / 0.105) × (L + 1) / L, at most 0.4, on the strip’s area.</li>
          <li><strong>Safety checks:</strong> fin flutter from NACA TN 4197; parachute opening load from the drag at the opening speed.</li>
        </ul>
      </section>

      <section className="val-block">
        <h2>Not modelled yet</h2>
        <ul>
          <li>Comparison with real flights.</li>
          <li>Tilt and spin after the top of the climb: from there the rocket is followed as a single point. Steered rockets are flown without spin.</li>
          <li>Interference drag between strap-on boosters and the core, and off-axis thrust.</li>
          <li>Dual deployment: one parachute is flown.</li>
          <li>Transonic drag is the least accurate part.</li>
          <li>Streamers use OpenRocket’s formula but have not been compared in a flight yet.</li>
        </ul>
      </section>

      <section className="val-block">
        <h2>How it was made</h2>
        <p>Most of Trajectory’s code was written with an AI coding assistant (Claude Code), directed, reviewed and tested by its author. The project has an automated test suite; the OpenRocket comparisons are run when OpenRocket’s files are available. Trajectory is not affiliated with OpenRocket, which is open source and whose documentation these methods come from.</p>
        <p>{authConfigured ? 'Accounts are optional: your designs stay in this browser, and only the rockets saved to My rockets are copied to an account if you sign in.' : 'There are no accounts. Your designs stay in this browser.'} Nothing is stored for offline use unless you turn that on in Settings.</p>
      </section>
    </div>
  );
}
