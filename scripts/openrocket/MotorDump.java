import java.io.File;
import com.google.inject.AbstractModule;
import info.openrocket.core.database.ComponentPresetDao;
import info.openrocket.core.database.ComponentPresetDatabase;
import info.openrocket.core.document.OpenRocketDocument;
import info.openrocket.core.document.Simulation;
import info.openrocket.core.file.GeneralRocketLoader;
import info.openrocket.core.motor.Motor;
import info.openrocket.core.motor.MotorConfiguration;
import info.openrocket.core.startup.OpenRocketCore;

/** Prints the motor data (impulse, thrust, burn time, masses) OpenRocket uses for every simulation in a design. */
public class MotorDump {
  public static void main(String[] args) throws Exception {
    OpenRocketCore.initialize(new info.openrocket.core.plugin.PluginModule(), new AbstractModule() { protected void configure() { bind(ComponentPresetDao.class).toInstance(new ComponentPresetDatabase()); } });
    OpenRocketDocument doc = new GeneralRocketLoader(new File(args[0])).load();
    for (Simulation sim : doc.getSimulations()) {
      for (MotorConfiguration mc : sim.getActiveConfiguration().getActiveMotors()) {
        Motor m = mc.getMotor();
        System.out.printf(java.util.Locale.ROOT, "MOTOR|%s|%s|impulse=%.3f|avg=%.3f|max=%.3f|burn=%.3f|launchMass=%.5f|burnoutMass=%.5f%n",
          sim.getName(), m.getDesignation(), m.getTotalImpulseEstimate(), m.getAverageThrustEstimate(), m.getMaxThrustEstimate(), m.getBurnTimeEstimate(),
          m.getLaunchMass(), m.getBurnoutMass());
      }
    }
  }
}
