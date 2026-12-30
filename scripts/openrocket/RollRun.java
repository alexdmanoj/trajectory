import java.io.File;
import java.util.List;
import com.google.inject.AbstractModule;
import info.openrocket.core.database.ComponentPresetDao;
import info.openrocket.core.database.ComponentPresetDatabase;
import info.openrocket.core.document.OpenRocketDocument;
import info.openrocket.core.document.Simulation;
import info.openrocket.core.file.GeneralRocketLoader;
import info.openrocket.core.simulation.FlightDataBranch;
import info.openrocket.core.simulation.FlightDataType;
import info.openrocket.core.startup.OpenRocketCore;

/** Flies each .ork file with OpenRocket and prints how it spins: the time, speed, Mach number, roll rate and moments of inertia, about every 0.05 s up to the top. */
public class RollRun {
  static String list(List<Double> v, int[] pick, int n) { StringBuilder s = new StringBuilder("["); for (int i = 0; i < n; i++) { double x = v.get(pick[i]); s.append(i > 0 ? "," : "").append(Double.isFinite(x) ? String.format(java.util.Locale.ROOT, "%.6g", x) : "null"); } return s.append("]").toString(); }
  public static void main(String[] args) throws Exception {
    OpenRocketCore.initialize(new info.openrocket.core.plugin.PluginModule(), new AbstractModule() { protected void configure() { bind(ComponentPresetDao.class).toInstance(new ComponentPresetDatabase()); } });
    for (String path : args) {
      File f = new File(path);
      try {
        OpenRocketDocument doc = new GeneralRocketLoader(f).load();
        Simulation sim = doc.getSimulation(0);
        sim.simulate();
        FlightDataBranch b = sim.getSimulatedData().getBranch(0);
        List<Double> t = b.get(FlightDataType.TYPE_TIME), alt = b.get(FlightDataType.TYPE_ALTITUDE);
        int[] pick = new int[t.size()]; int n = 0, top = 0; double next = 0;
        for (int i = 0; i < t.size(); i++) if (alt.get(i) > alt.get(top)) top = i;
        for (int i = 0; i <= top; i++) if (t.get(i) >= next) { pick[n++] = i; next = t.get(i) + 0.05; }
        System.out.println("{\"file\":\"" + f.getName() + "\",\"apogee\":" + sim.getSimulatedData().getMaxAltitude()
          + ",\"xApogee\":" + b.get(FlightDataType.TYPE_POSITION_X).get(top) + ",\"yApogee\":" + b.get(FlightDataType.TYPE_POSITION_Y).get(top)
          + ",\"t\":" + list(t, pick, n) + ",\"v\":" + list(b.get(FlightDataType.TYPE_VELOCITY_TOTAL), pick, n) + ",\"mach\":" + list(b.get(FlightDataType.TYPE_MACH_NUMBER), pick, n)
          + ",\"roll\":" + list(b.get(FlightDataType.TYPE_ROLL_RATE), pick, n) + ",\"axial\":" + list(b.get(FlightDataType.TYPE_ROTATIONAL_INERTIA), pick, n) + ",\"pitchInertia\":" + list(b.get(FlightDataType.TYPE_LONGITUDINAL_INERTIA), pick, n) + "}");
      } catch (Throwable e) { System.out.println("{\"file\":\"" + f.getName() + "\",\"error\":\"" + e.toString().replace('"', '\'') + "\"}"); }
    }
  }
}
