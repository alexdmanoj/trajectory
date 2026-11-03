import java.io.PrintWriter;
import com.google.inject.AbstractModule;
import info.openrocket.core.database.ComponentPresetDao;
import info.openrocket.core.database.ComponentPresetDatabase;
import info.openrocket.core.database.motor.ThrustCurveMotorSet;
import info.openrocket.core.database.motor.ThrustCurveMotorSetDatabase;
import info.openrocket.core.motor.ThrustCurveMotor;
import info.openrocket.core.startup.Application;
import info.openrocket.core.startup.OpenRocketCore;

/** Writes every motor in OpenRocket's own motor database, with its thrust curve, as one JSON object per line: java ... MotorDb.java out.jsonl */
public class MotorDb {
  static String esc(String s) { return s == null ? "" : s.replace("\\", "\\\\").replace("\"", "'"); }
  public static void main(String[] args) throws Exception {
    OpenRocketCore.initialize(new info.openrocket.core.plugin.PluginModule(), new AbstractModule() { protected void configure() { bind(ComponentPresetDao.class).toInstance(new ComponentPresetDatabase()); } });
    ThrustCurveMotorSetDatabase db = (ThrustCurveMotorSetDatabase) Application.getMotorSetDatabase();
    int last = -1, same = 0; // the motors load on a background thread: wait until the count stops growing
    while (same < 4) { Thread.sleep(1000); int n = db.getMotorSets().size(); same = n == last && n > 0 ? same + 1 : 0; last = n; }
    try (PrintWriter out = new PrintWriter(args[0], "UTF-8")) {
      for (ThrustCurveMotorSet set : db.getMotorSets()) {
        for (ThrustCurveMotor m : set.getMotors()) {
          StringBuilder t = new StringBuilder(), f = new StringBuilder();
          double[] tp = m.getTimePoints(), fp = m.getThrustPoints();
          for (int i = 0; i < tp.length; i++) { if (i > 0) { t.append(','); f.append(','); } t.append(String.format(java.util.Locale.ROOT, "%.4f", tp[i])); f.append(String.format(java.util.Locale.ROOT, "%.4f", fp[i])); }
          double[] delays = m.getStandardDelays();
          StringBuilder dl = new StringBuilder();
          for (int i = 0; i < delays.length; i++) { if (i > 0) dl.append(','); dl.append(delays[i]); }
          out.printf(java.util.Locale.ROOT,
            "{\"maker\":\"%s\",\"designation\":\"%s\",\"common\":\"%s\",\"dia\":%.5f,\"len\":%.5f,\"type\":\"%s\",\"impulse\":%.4f,\"avg\":%.4f,\"max\":%.4f,\"burn\":%.4f,\"launchMass\":%.5f,\"burnoutMass\":%.5f,\"digest\":\"%s\",\"delays\":\"%s\",\"t\":[%s],\"f\":[%s]}%n",
            esc(m.getManufacturer().getSimpleName()), esc(m.getDesignation()), esc(m.getCommonName()), m.getDiameter(), m.getLength(), m.getMotorType(),
            m.getTotalImpulseEstimate(), m.getAverageThrustEstimate(), m.getMaxThrustEstimate(), m.getBurnTimeEstimate(), m.getLaunchMass(), m.getBurnoutMass(), m.getDigest(), dl, t, f);
        }
      }
    }
  }
}
