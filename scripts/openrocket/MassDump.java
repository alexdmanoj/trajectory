import java.io.File;
import com.google.inject.AbstractModule;
import info.openrocket.core.database.ComponentPresetDao;
import info.openrocket.core.database.ComponentPresetDatabase;
import info.openrocket.core.document.OpenRocketDocument;
import info.openrocket.core.file.GeneralRocketLoader;
import info.openrocket.core.rocketcomponent.RocketComponent;
import info.openrocket.core.startup.OpenRocketCore;

/** Prints every component with its own mass (computed from its size and material, and the mass actually used after any override), centre of gravity, axial position (of the top, from the rocket's top) and length. */
public class MassDump {
  static void walk(RocketComponent c, int depth) {
    System.out.printf(java.util.Locale.ROOT, "%s%s|%s|mass=%.5f|used=%.5f|cgx=%.4f|x=%.4f|len=%.4f%n", "  ".repeat(depth), c.getClass().getSimpleName(), c.getName(), c.getComponentMass(), c.getMass(),
      c.getCG().x, c.getComponentLocations()[0].x, c.getLength());
    for (RocketComponent k : c.getChildren()) walk(k, depth + 1);
  }
  public static void main(String[] args) throws Exception {
    OpenRocketCore.initialize(new info.openrocket.core.plugin.PluginModule(), new AbstractModule() { protected void configure() { bind(ComponentPresetDao.class).toInstance(new ComponentPresetDatabase()); } });
    OpenRocketDocument doc = new GeneralRocketLoader(new File(args[0])).load();
    walk(doc.getRocket(), 0);
  }
}
