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
import info.openrocket.core.simulation.FlightEvent;
import info.openrocket.core.simulation.SimulationOptions;
import info.openrocket.core.startup.OpenRocketCore;

/** Runs every simulation in the given .ork files with OpenRocket and prints one JSON object per line. */
public class Harness {
  static double first(FlightDataBranch b, FlightDataType t) { List<Double> l = b.get(t); if (l != null) for (Double v : l) if (v != null && !v.isNaN()) return v; return Double.NaN; }
  static double cdAtMaxMach(FlightDataBranch b) {
    List<Double> m = b.get(FlightDataType.TYPE_MACH_NUMBER), cd = b.get(FlightDataType.TYPE_DRAG_COEFF);
    int k = 0; for (int i = 0; i < m.size(); i++) if (m.get(i) > m.get(k)) k = i;
    return cd.get(k);
  }
  static double last(FlightDataBranch b, FlightDataType t) { List<Double> l = b.get(t); return l == null || l.isEmpty() ? Double.NaN : l.get(l.size() - 1); }
  /** The value of a variable at the highest point of the flight. */
  static double atApogee(FlightDataBranch b, FlightDataType t) {
    List<Double> alt = b.get(FlightDataType.TYPE_ALTITUDE), v = b.get(t);
    if (alt == null || v == null || alt.isEmpty()) return Double.NaN;
    int k = 0; for (int i = 0; i < alt.size(); i++) if (alt.get(i) > alt.get(k)) k = i;
    return v.get(k);
  }
  static double eventTime(FlightDataBranch b, FlightEvent.Type t) { FlightEvent e = b.getFirstEvent(t); return e == null ? -1 : e.getTime(); }

  public static void main(String[] args) throws Exception {
    OpenRocketCore.initialize(new info.openrocket.core.plugin.PluginModule(), new AbstractModule() { protected void configure() { bind(ComponentPresetDao.class).toInstance(new ComponentPresetDatabase()); } });
    for (String path : args) {
      File f = new File(path);
      OpenRocketDocument doc = new GeneralRocketLoader(f).load();
      int i = 0;
      for (Simulation sim : doc.getSimulations()) {
        i++;
        try {
          sim.simulate();
          FlightData d = sim.getSimulatedData();
          SimulationOptions o = sim.getOptions();
          FlightDataBranch b = d.getBranch(0);
          System.out.printf(java.util.Locale.ROOT,
            "{\"file\":\"%s\",\"sim\":\"%s\",\"index\":%d,\"config\":\"%s\",\"branches\":%d,\"wind\":%.3f,\"rod\":%.3f,\"angle\":%.3f,\"altitude\":%.1f,"
            + "\"apogee\":%.3f,\"tApogee\":%.3f,\"vmax\":%.3f,\"amax\":%.3f,\"mach\":%.4f,\"flight\":%.3f,\"ground\":%.3f,\"rodVelocity\":%.3f,"
            + "\"mass0\":%.5f,\"cg0\":%.5f,\"cp0\":%.5f,\"stability0\":%.4f,\"refLength\":%.5f,\"cdAtMaxMach\":%.4f,\"tBurnout\":%.3f,\"tEjection\":%.3f,\"tLaunchRod\":%.3f,\"xApogee\":%.2f,\"yApogee\":%.2f,\"xLanding\":%.2f,\"yLanding\":%.2f}%n",
            f.getName(), sim.getName(), i, sim.getFlightConfigurationId().toString(), d.getBranchCount(), o.getWindSpeedAverage(), o.getLaunchRodLength(),
            Math.toDegrees(o.getLaunchRodAngle()), o.getLaunchAltitude(),
            d.getMaxAltitude(), d.getTimeToApogee(), d.getMaxVelocity(), d.getMaxAcceleration(), d.getMaxMachNumber(), d.getFlightTime(), d.getGroundHitVelocity(), d.getLaunchRodVelocity(),
            first(b, FlightDataType.TYPE_MASS), first(b, FlightDataType.TYPE_CG_LOCATION), first(b, FlightDataType.TYPE_CP_LOCATION), first(b, FlightDataType.TYPE_STABILITY),
            first(b, FlightDataType.TYPE_REFERENCE_LENGTH), cdAtMaxMach(b),
            eventTime(b, FlightEvent.Type.BURNOUT), eventTime(b, FlightEvent.Type.EJECTION_CHARGE), eventTime(b, FlightEvent.Type.LAUNCHROD),
            atApogee(b, FlightDataType.TYPE_POSITION_X), atApogee(b, FlightDataType.TYPE_POSITION_Y), last(b, FlightDataType.TYPE_POSITION_X), last(b, FlightDataType.TYPE_POSITION_Y));
        } catch (Throwable t) {
          System.out.printf("{\"file\":\"%s\",\"sim\":\"%s\",\"error\":\"%s\"}%n", f.getName(), sim.getName(), t.toString().replace('"', '\''));
        }
      }
    }
  }
}
