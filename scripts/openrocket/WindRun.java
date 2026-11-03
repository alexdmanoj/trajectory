import java.io.File;
import java.util.List;
import com.google.inject.AbstractModule;
import info.openrocket.core.database.ComponentPresetDao;
import info.openrocket.core.database.ComponentPresetDatabase;
import info.openrocket.core.document.OpenRocketDocument;
import info.openrocket.core.document.Simulation;
import info.openrocket.core.file.GeneralRocketLoader;
import info.openrocket.core.simulation.FlightData;
import info.openrocket.core.simulation.FlightDataBranch;
import info.openrocket.core.simulation.FlightDataType;
import info.openrocket.core.simulation.SimulationOptions;
import info.openrocket.core.startup.OpenRocketCore;

/** Runs one simulation of a design at several wind speeds (constant wind, no turbulence, vertical rod) and prints the ground track. */
public class WindRun {
  public static void main(String[] args) throws Exception {
    OpenRocketCore.initialize(new info.openrocket.core.plugin.PluginModule(), new AbstractModule() { protected void configure() { bind(ComponentPresetDao.class).toInstance(new ComponentPresetDatabase()); } });
    OpenRocketDocument doc = new GeneralRocketLoader(new File(args[0])).load();
    int index = Integer.parseInt(args[1]); // simulation number (1-based)
    Simulation sim = doc.getSimulation(index - 1);
    for (int i = 2; i < args.length; i++) {
      double w = Double.parseDouble(args[i]);
      SimulationOptions o = sim.getOptions();
      o.setWindSpeedAverage(w);
      o.setWindSpeedDeviation(0.0);
      o.setWindTurbulenceIntensity(0.0);
      o.setLaunchRodAngle(0.0);
      sim.simulate();
      FlightData d = sim.getSimulatedData();
      FlightDataBranch b = d.getBranch(0);
      List<Double> t = b.get(FlightDataType.TYPE_TIME), alt = b.get(FlightDataType.TYPE_ALTITUDE);
      List<Double> px = b.get(FlightDataType.TYPE_POSITION_X), py = b.get(FlightDataType.TYPE_POSITION_Y), zen = b.get(FlightDataType.TYPE_ORIENTATION_THETA);
      int k = 0; for (int j = 0; j < alt.size(); j++) if (alt.get(j) > alt.get(k)) k = j;
      int n = t.size() - 1;
      System.out.printf(java.util.Locale.ROOT, "WIND|%.1f|apogee=%.1f|tApogee=%.2f|xAtApogee=%.1f|yAtApogee=%.1f|zenithAtApogeeDeg=%.1f|xLanding=%.1f|yLanding=%.1f|flight=%.1f|ground=%.2f%n",
        w, d.getMaxAltitude(), d.getTimeToApogee(), px.get(k), py.get(k), Math.toDegrees(zen.get(k)), px.get(n), py.get(n), d.getFlightTime(), d.getGroundHitVelocity());
    }
  }
}
