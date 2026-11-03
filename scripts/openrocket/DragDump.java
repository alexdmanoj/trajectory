import java.io.File;
import java.util.Map;
import com.google.inject.AbstractModule;
import info.openrocket.core.aerodynamics.AerodynamicForces;
import info.openrocket.core.aerodynamics.BarrowmanCalculator;
import info.openrocket.core.aerodynamics.FlightConditions;
import info.openrocket.core.database.ComponentPresetDao;
import info.openrocket.core.database.ComponentPresetDatabase;
import info.openrocket.core.document.OpenRocketDocument;
import info.openrocket.core.file.GeneralRocketLoader;
import info.openrocket.core.logging.WarningSet;
import info.openrocket.core.rocketcomponent.FlightConfiguration;
import info.openrocket.core.rocketcomponent.RocketComponent;
import info.openrocket.core.startup.OpenRocketCore;

/** Prints OpenRocket's total axial drag coefficient, and each component's, over a range of Mach numbers: java ... DragDump.java design.ork */
public class DragDump {
  public static void main(String[] args) throws Exception {
    OpenRocketCore.initialize(new info.openrocket.core.plugin.PluginModule(), new AbstractModule() { protected void configure() { bind(ComponentPresetDao.class).toInstance(new ComponentPresetDatabase()); } });
    OpenRocketDocument doc = new GeneralRocketLoader(new File(args[0])).load();
    FlightConfiguration cfg = doc.getRocket().getSelectedConfiguration();
    FlightConditions fc = new FlightConditions(cfg);
    BarrowmanCalculator calc = new BarrowmanCalculator();
    for (double mach : new double[] { 0.05, 0.3, 0.6, 0.9, 1.1, 1.5, 2.5 }) {
      fc.setAOA(Math.toRadians(0.01));
      fc.setMach(mach);
      WarningSet w = new WarningSet();
      Map<RocketComponent, AerodynamicForces> m = calc.getForceAnalysis(cfg, fc, w);
      StringBuilder parts = new StringBuilder();
      for (Map.Entry<RocketComponent, AerodynamicForces> e : m.entrySet()) {
        String type = e.getKey().getClass().getSimpleName();
        if (type.equals("Rocket") || type.equals("AxialStage")) continue;
        parts.append(String.format(java.util.Locale.ROOT, ";%s=%.4f", type, e.getValue().getCDTotal()));
      }
      AerodynamicForces t = calc.getAerodynamicForces(cfg, fc, w);
      System.out.printf(java.util.Locale.ROOT, "DRAG|%.2f|%.4f%s%n", mach, t.getCDaxial(), parts);
    }
  }
}
