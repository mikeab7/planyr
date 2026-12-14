// Read each Microsoft Project XML file with MPXJ (the reader ProjectLibre and many tools use), throw the
// stored dates away by re-running MPXJ's MicrosoftScheduler (a re-implementation of Microsoft Project's
// own forward pass), and print what Project would show. Driven by ui-audit/verify-msproject-roundtrip.mjs.
import org.mpxj.*;
import org.mpxj.mspdi.MSPDIReader;
import org.mpxj.cpm.MicrosoftScheduler;
import java.io.FileInputStream;

public class RoundTrip {
  public static void main(String[] args) throws Exception {
    for (String path : args) {
      System.out.println("FILE\t" + path);
      ProjectFile pf = new MSPDIReader().read(new FileInputStream(path));
      try { new MicrosoftScheduler().schedule(pf, pf.getProjectProperties().getStartDate()); }
      catch (Exception e) { System.out.println("ERR\t" + e); continue; }
      for (Task t : pf.getTasks()) {
        if (t.getUniqueID() == 0) continue;
        System.out.println("T\t" + t.getUniqueID() + "\t" + t.getStart() + "\t" + t.getFinish() + "\t" + t.getSummary()
          + "\t" + t.getPredecessors().size() + "\t" + t.getResourceAssignments().size()
          + "\t" + (t.getNotes() == null ? "" : t.getNotes().length()) + "\t" + t.getFieldByAlias("Status") + "\t" + t.getFieldByAlias("Planyr links"));
      }
      System.out.println("CAL\t" + pf.getDefaultCalendar().getName() + "\t" + pf.getDefaultCalendar().getCalendarExceptions().size());
      System.out.println("RES\t" + (pf.getResources().size() - 1));
    }
  }
}
