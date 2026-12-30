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
import info.openrocket.core.models.wind.MultiLevelPinkNoiseWindModel;
import info.openrocket.core.models.wind.WindModelType;
import info.openrocket.core.simulation.SimulationOptions;
import info.openrocket.core.startup.OpenRocketCore;

/** Flies designs in a wind that changes with height: arguments are pairs of an .ork file and its levels, "height,speed,direction it comes from in degrees" joined by ";". No turbulence. */
public class LevelRun {
  public static void main(String[] args) throws Exception {
    OpenRocketCore.initialize(new info.openrocket.core.plugin.PluginModule(), new AbstractModule() { protected void configure() { bind(ComponentPresetDao.class).toInstance(new ComponentPresetDatabase()); } });
    for (int k = 0; k + 1 < args.length; k += 2) {
      File f = new File(args[k]);
      try {
        OpenRocketDocument doc = new GeneralRocketLoader(f).load();
        Simulation sim = doc.getSimulation(0);
        SimulationOptions o = sim.getOptions();
        o.setWindModelType(WindModelType.MULTI_LEVEL);
        MultiLevelPinkNoiseWindModel m = o.getMultiLevelWindModel();
        m.clearLevels();
        for (String level : args[k + 1].split(";")) { String[] v = level.split(","); m.addWindLevel(Double.parseDouble(v[0]), Double.parseDouble(v[1]), Math.toRadians(Double.parseDouble(v[2])), 0.0); }
        sim.simulate();
        FlightDataBranch b = sim.getSimulatedData().getBranch(0);
        List<Double> alt = b.get(FlightDataType.TYPE_ALTITUDE), x = b.get(FlightDataType.TYPE_POSITION_X), y = b.get(FlightDataType.TYPE_POSITION_Y);
        int top = 0, n = alt.size() - 1; for (int i = 0; i <= n; i++) if (alt.get(i) > alt.get(top)) top = i;
        System.out.printf(java.util.Locale.ROOT, "{\"file\":\"%s\",\"apogee\":%.3f,\"eastTop\":%.3f,\"northTop\":%.3f,\"eastLanding\":%.3f,\"northLanding\":%.3f}%n", f.getName(), alt.get(top), x.get(top), y.get(top), x.get(n), y.get(n));
      } catch (Throwable e) { System.out.println("{\"file\":\"" + f.getName() + "\",\"error\":\"" + e.toString().replace('"', '\'') + "\"}"); }
    }
  }
}
