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

/** Prints OpenRocket's per-component normal-force slope, CP and drag for a design at small angle of attack. */
public class ForceDump {
  public static void main(String[] args) throws Exception {
    OpenRocketCore.initialize(new info.openrocket.core.plugin.PluginModule(), new AbstractModule() { protected void configure() { bind(ComponentPresetDao.class).toInstance(new ComponentPresetDatabase()); } });
    double mach = Double.parseDouble(args[1]);
    OpenRocketDocument doc = new GeneralRocketLoader(new File(args[0])).load();
    FlightConfiguration cfg = doc.getRocket().getSelectedConfiguration();
    FlightConditions fc = new FlightConditions(cfg);
    double aoa = Math.toRadians(2.0);
    fc.setAOA(aoa);
    fc.setMach(mach);
    BarrowmanCalculator calc = new BarrowmanCalculator();
    WarningSet w = new WarningSet();
    Map<RocketComponent, AerodynamicForces> m = calc.getForceAnalysis(cfg, fc, w);
    for (Map.Entry<RocketComponent, AerodynamicForces> e : m.entrySet()) {
      AerodynamicForces f = e.getValue();
      System.out.printf(java.util.Locale.ROOT, "COMP|%s|%s|CNa=%.4f|cpx=%.5f|CDfric/axial=%.4f|CD=%.4f|CDtotal=%.4f%n", e.getKey().getClass().getSimpleName(), e.getKey().getName(),
        f.getCN() / aoa, f.getCP() == null ? Double.NaN : f.getCP().x, f.getCDaxial(), f.getCD(), f.getCDTotal());
    }
    AerodynamicForces t = calc.getAerodynamicForces(cfg, fc, w);
    System.out.printf(java.util.Locale.ROOT, "TOTAL|CNa=%.4f|cpx=%.5f|CD=%.4f|CDaxial=%.4f%n", t.getCN() / aoa, t.getCP().x, t.getCD(), t.getCDaxial());
    System.out.println("WARN|" + w);
  }
}
