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

/** Prints OpenRocket's total normal-force slope (CN/alpha) and centre of pressure for a design over a range of angles of attack: java ... AoaDump.java design.ork mach */
public class AoaDump {
  public static void main(String[] args) throws Exception {
    OpenRocketCore.initialize(new info.openrocket.core.plugin.PluginModule(), new AbstractModule() { protected void configure() { bind(ComponentPresetDao.class).toInstance(new ComponentPresetDatabase()); } });
    double mach = Double.parseDouble(args[1]);
    OpenRocketDocument doc = new GeneralRocketLoader(new File(args[0])).load();
    FlightConfiguration cfg = doc.getRocket().getSelectedConfiguration();
    FlightConditions fc = new FlightConditions(cfg);
    BarrowmanCalculator calc = new BarrowmanCalculator();
    for (double deg : new double[] { 1, 2, 5, 10, 15, 17.5, 20, 25, 30, 40, 50, 60, 75, 89 }) {
      double aoa = Math.toRadians(deg);
      fc.setAOA(aoa);
      fc.setMach(mach);
      AerodynamicForces t = calc.getAerodynamicForces(cfg, fc, new WarningSet());
      System.out.printf(java.util.Locale.ROOT, "AOA|%.1f|CNa=%.4f|cpx=%.5f|CN=%.4f%n", deg, t.getCN() / aoa, t.getCP().x, t.getCN());
    }
  }
}
