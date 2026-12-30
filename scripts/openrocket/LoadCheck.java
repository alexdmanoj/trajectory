import java.io.File;
import java.util.Locale;
import com.google.inject.AbstractModule;
import info.openrocket.core.aerodynamics.BarrowmanCalculator;
import info.openrocket.core.aerodynamics.FlightConditions;
import info.openrocket.core.database.ComponentPresetDao;
import info.openrocket.core.database.ComponentPresetDatabase;
import info.openrocket.core.document.OpenRocketDocument;
import info.openrocket.core.file.GeneralRocketLoader;
import info.openrocket.core.logging.WarningSet;
import info.openrocket.core.masscalc.MassCalculator;
import info.openrocket.core.masscalc.RigidBody;
import info.openrocket.core.rocketcomponent.*;
import info.openrocket.core.startup.OpenRocketCore;

/** Opens design files of any kind OpenRocket reads (.ork, .rkt, .CDX1) and prints what it makes of each: size, weight without motors, balance, centre of pressure and the parts. */
public class LoadCheck {
  public static void main(String[] args) throws Exception {
    OpenRocketCore.initialize(new info.openrocket.core.plugin.PluginModule(), new AbstractModule() { protected void configure() { bind(ComponentPresetDao.class).toInstance(new ComponentPresetDatabase()); } });
    for (String path : args) {
      File f = new File(path);
      try {
        GeneralRocketLoader loader = new GeneralRocketLoader(f);
        OpenRocketDocument doc = loader.load();
        FlightConfiguration c = doc.getRocket().getSelectedConfiguration();
        c.setAllStages();
        RigidBody m = MassCalculator.calculateStructure(c);
        FlightConditions cond = new FlightConditions(c);
        cond.setMach(0.05); cond.setAOA(0);
        double cp = new BarrowmanCalculator().getCP(c, cond, new WarningSet()).x;
        StringBuilder parts = new StringBuilder();
        for (RocketComponent p : doc.getRocket()) if (!(p instanceof Rocket)) parts.append(parts.length() > 0 ? "," : "").append(String.format(Locale.ROOT, "{\"kind\":\"%s\",\"name\":\"%s\",\"mass\":%.7f,\"x\":%.6f}", p.getClass().getSimpleName(), p.getName().replace('"', ' '), p.getMass() * p.getInstanceCount(), p.getComponentLocations()[0].x));
        System.out.printf(Locale.ROOT, "{\"file\":\"%s\",\"length\":%.6f,\"mass\":%.7f,\"cg\":%.6f,\"cp\":%.6f,\"stages\":%d,\"parts\":[%s],\"warnings\":\"%s\"}%n",
          f.getName(), c.getLengthAerodynamic(), m.getMass(), m.getCM().x, cp, doc.getRocket().getStageCount(), parts, loader.getWarnings().toString().replace('"', '\'').replace('\n', ' ').replace('\\', '/'));
      } catch (Throwable t) {
        System.out.printf("{\"file\":\"%s\",\"error\":\"%s\"}%n", f.getName(), t.toString().replace('"', '\'').replace('\n', ' ').replace('\\', '/'));
      }
    }
  }
}
