import { getCurrentUser } from "../../services/derived";
import { useDemoState } from "../../services/store";
import DriverMonitoring from "./DriverMonitoring";
import SupervisorMonitoring from "./SupervisorMonitoring";

/** Module 09 is the shared command centre: drivers get their route view, other roles the supervisor view. */
export default function CollectionMonitoringPage() {
  const state = useDemoState();
  const currentUser = getCurrentUser(state);
  if (currentUser?.role === "driver") return <DriverMonitoring />;
  return <SupervisorMonitoring />;
}
