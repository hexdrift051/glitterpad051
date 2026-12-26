import type {
  Area,
  CitizenReport,
  CollectionPoint,
  CollectionRecord,
  CollectionTask,
  DemoState,
  DriverProfile,
  DriverShift,
  Facility,
  Notification as DemoNotification,
  PriorityAssessment,
  RoutePlan,
  RouteStop,
  TaskAssignment,
  TaskStop,
  Truck,
  User,
  WasteContainer,
  Zone,
} from "../types/domain";
import { DEMO_DATE, DEMO_NOW_ISO } from "../data/constants";
import { formatShortDate } from "../utils/format";

/* ----------------------------- Basic lookups ----------------------------- */

export function getCurrentUser(state: DemoState): User | null {
  return state.users.find((u) => u.userId === state.session.userId) ?? null;
}

export function getUser(state: DemoState, userId: string | null | undefined): User | null {
  if (!userId) return null;
  return state.users.find((u) => u.userId === userId) ?? null;
}

export function getArea(state: DemoState, areaId: string | null | undefined): Area | null {
  if (!areaId) return null;
  return state.areas.find((a) => a.areaId === areaId) ?? null;
}

export function getZone(state: DemoState, zoneId: string | null | undefined): Zone | null {
  if (!zoneId) return null;
  return state.zones.find((z) => z.zoneId === zoneId) ?? null;
}

export function getPointArea(state: DemoState, point: CollectionPoint): Area | null {
  return getArea(state, point.areaId);
}

export function getPointZone(state: DemoState, point: CollectionPoint): Zone | null {
  const area = getPointArea(state, point);
  return area ? getZone(state, area.zoneId) : null;
}

export function getPointZoneId(state: DemoState, point: CollectionPoint): string | null {
  return getPointArea(state, point)?.zoneId ?? null;
}

export function getPointContainers(state: DemoState, pointId: string): WasteContainer[] {
  return state.wasteContainers.filter((c) => c.pointId === pointId);
}

export function containerSummary(point: CollectionPoint, containers: WasteContainer[]): string {
  if (containers.length === 0) return "No container installed";
  const active = containers.filter((c) => c.containerStatus !== "removed");
  const list = active.length > 0 ? active : containers;
  const counts = new Map<string, number>();
  list.forEach((c) => counts.set(c.containerType, (counts.get(c.containerType) ?? 0) + 1));
  const labels: Record<string, string> = { skip: "Skip", trolley: "Trolley", wheel_bin: "Wheel Bin", other: "Container" };
  return Array.from(counts.entries())
    .map(([type, count]) => `${count} × ${labels[type] ?? type}`)
    .join(" · ");
}

export function getTruckOwnerType(truck: Truck, state: DemoState): "cda" | "contractor" | "joint_venture" {
  if (!truck.contractorId) return "cda";
  const c = state.contractors.find((x) => x.contractorId === truck.contractorId);
  return c?.operatingType === "joint_venture" ? "joint_venture" : "contractor";
}

export function getContractorName(state: DemoState, contractorId: string | null): string {
  if (!contractorId) return "CDA-operated";
  return state.contractors.find((c) => c.contractorId === contractorId)?.name ?? "Unknown operator";
}

export function getTruckTelemetry(state: DemoState, truckId: string) {
  return state.vehicleTelemetry
    .filter((t) => t.truckId === truckId)
    .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime())[0];
}

/* ------------------------------ Truck / driver ---------------------------- */

export function getCurrentTruckLink(state: DemoState, truckId: string) {
  return state.truckDriverAssignments.find((l) => l.truckId === truckId && l.isCurrent);
}

export function getCurrentDriverForTruck(state: DemoState, truckId: string): DriverProfile | null {
  const link = getCurrentTruckLink(state, truckId);
  if (!link) return null;
  return state.driverProfiles.find((d) => d.driverId === link.driverId) ?? null;
}

export function getCurrentTruckForDriver(state: DemoState, driverId: string): Truck | null {
  const link = state.truckDriverAssignments.find((l) => l.driverId === driverId && l.isCurrent);
  if (!link) return null;
  return state.trucks.find((t) => t.truckId === link.truckId) ?? null;
}

export function getDriverUser(state: DemoState, driverId: string): User | null {
  const profile = state.driverProfiles.find((d) => d.driverId === driverId);
  return profile ? getUser(state, profile.userId) : null;
}

export function getDriverName(state: DemoState, driverId: string): string {
  return getDriverUser(state, driverId)?.fullName ?? "Unassigned driver";
}

export function getDriverProfileForUser(state: DemoState, userId: string | null | undefined): DriverProfile | null {
  if (!userId) return null;
  return state.driverProfiles.find((d) => d.userId === userId) ?? null;
}

/* --------------------------------- Tasks ---------------------------------- */

export function getTaskStops(state: DemoState, taskId: string): TaskStop[] {
  return state.taskStops.filter((s) => s.taskId === taskId);
}

export function getActiveAssignment(state: DemoState, taskId: string): TaskAssignment | undefined {
  return state.taskAssignments.find(
    (a) => a.taskId === taskId && ["assigned", "active"].includes(a.assignmentStatus),
  );
}

export function getLatestAssignment(state: DemoState, taskId: string): TaskAssignment | undefined {
  return state.taskAssignments
    .filter((a) => a.taskId === taskId)
    .sort((a, b) => new Date(b.assignedAt).getTime() - new Date(a.assignedAt).getTime())[0];
}

export function getAssignmentById(state: DemoState, assignmentId: string | null | undefined): TaskAssignment | undefined {
  if (!assignmentId) return undefined;
  return state.taskAssignments.find((a) => a.assignmentId === assignmentId);
}

export function getRoutePlanForAssignment(state: DemoState, assignmentId: string | undefined): RoutePlan | undefined {
  if (!assignmentId) return undefined;
  return state.routePlans
    .filter((rp) => rp.assignmentId === assignmentId && rp.routeStatus !== "cancelled")
    .sort((a, b) => {
      if (b.versionNumber !== a.versionNumber) return b.versionNumber - a.versionNumber;
      return new Date(b.generatedAt).getTime() - new Date(a.generatedAt).getTime();
    })[0];
}

export function getRoutePlanForTask(state: DemoState, taskId: string): RoutePlan | undefined {
  const assignment = getActiveAssignment(state, taskId) ?? getLatestAssignment(state, taskId);
  return getRoutePlanForAssignment(state, assignment?.assignmentId);
}

export function getRouteStops(state: DemoState, routePlanId: string | undefined): RouteStop[] {
  if (!routePlanId) return [];
  return state.routeStops
    .filter((rs) => rs.routePlanId === routePlanId)
    .sort((a, b) => a.sequenceNumber - b.sequenceNumber);
}

export function getTaskDestination(state: DemoState, routePlan: RoutePlan | undefined): Facility | null {
  if (!routePlan) return null;
  return state.facilities.find((f) => f.facilityId === routePlan.destinationFacilityId) ?? null;
}

export function getTaskArea(state: DemoState, task: CollectionTask): Area | null {
  if (task.areaId) return getArea(state, task.areaId);
  const firstStop = getTaskStops(state, task.taskId)[0];
  if (!firstStop) return null;
  const point = state.collectionPoints.find((p) => p.pointId === firstStop.pointId);
  return point ? getPointArea(state, point) : null;
}

export interface RouteProgress {
  total: number;
  collectionTotal: number;
  completed: number;
  incomplete: number;
  missed: number;
  pending: number;
  delayed: number;
  resolvedCollection: number;
  progressPct: number;
  landfillStatus: RouteStop["stopStatus"] | "none";
}

export function getRouteProgress(state: DemoState, taskId: string): RouteProgress {
  const plan = getRoutePlanForTask(state, taskId);
  const routeStops = getRouteStops(state, plan?.routePlanId);
  const collection = routeStops.filter((rs) => rs.stopType === "collection");
  const collectionTotal = collection.length;
  const completed = collection.filter((rs) => rs.stopStatus === "completed").length;
  const incomplete = collection.filter((rs) => rs.stopStatus === "incomplete").length;
  const missed = collection.filter((rs) => rs.stopStatus === "missed").length;
  const pending = collection.filter((rs) => rs.stopStatus === "pending" || rs.stopStatus === "in_progress").length;
  const stopById = new Map(state.taskStops.map((s) => [s.taskStopId, s]));
  const delayed = collection.filter((rs) => {
    if (!rs.taskStopId) return false;
    const ts = stopById.get(rs.taskStopId);
    return ts?.delayFlag ?? false;
  }).length;
  const resolvedCollection = completed + incomplete + missed;
  return {
    total: routeStops.length,
    collectionTotal,
    completed,
    incomplete,
    missed,
    pending,
    delayed,
    resolvedCollection,
    progressPct: collectionTotal > 0 ? Math.round((resolvedCollection / collectionTotal) * 100) : 0,
    landfillStatus: routeStops.find((rs) => rs.stopType === "landfill")?.stopStatus ?? "none",
  };
}

export function getDriverTodayRuns(state: DemoState, driverId: string, dateKey: string = DEMO_DATE): number {
  return state.collectionRecords.filter(
    (r) => r.driverId === driverId && r.outcome === "completed" && dateKeyInKarachi(r.recordedAt) === dateKey,
  ).length;
}

export function dateKeyInKarachi(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Karachi",
  }).format(d);
}

/* --------------------------------- Shifts --------------------------------- */

export function getShiftsForDriverOnDate(state: DemoState, driverId: string, dateKey: string): DriverShift[] {
  return state.driverShifts
    .filter((s) => s.driverId === driverId && s.shiftDate === dateKey)
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
}

export function getShiftForInstant(state: DemoState, driverId: string, iso: string): DriverShift | undefined {
  const t = new Date(iso).getTime();
  return state.driverShifts.find(
    (s) =>
      s.driverId === driverId &&
      ["scheduled", "active"].includes(s.shiftStatus) &&
      new Date(s.startTime).getTime() <= t &&
      new Date(s.endTime).getTime() > t,
  );
}

export function getTaskShift(state: DemoState, task: CollectionTask, driverId: string | null | undefined): DriverShift | undefined {
  if (!driverId || !task.scheduledFor) return undefined;
  const startMs = new Date(task.scheduledFor).getTime();
  const endMs = startMs + state.policies.maxShiftHours * 3_600_000;
  return state.driverShifts.find(
    (s) =>
      s.driverId === driverId &&
      ["scheduled", "active"].includes(s.shiftStatus) &&
      new Date(s.startTime).getTime() < endMs &&
      new Date(s.endTime).getTime() > startMs,
  );
}

export function driverHasShiftCovering(state: DemoState, driverId: string, scheduledFor: string): boolean {
  const startMs = new Date(scheduledFor).getTime();
  const endMs = startMs + state.policies.maxShiftHours * 3_600_000;
  return state.driverShifts.some(
    (s) =>
      s.driverId === driverId &&
      ["scheduled", "active"].includes(s.shiftStatus) &&
      new Date(s.startTime).getTime() < endMs &&
      new Date(s.endTime).getTime() > startMs,
  );
}

export function isDriverFree(state: DemoState, driverId: string): boolean {
  return !state.taskAssignments.some(
    (a) => a.driverId === driverId && ["assigned", "active"].includes(a.assignmentStatus),
  );
}

export function isTruckFreeForTask(state: DemoState, truckId: string): boolean {
  return !state.taskAssignments.some(
    (a) => a.truckId === truckId && ["assigned", "active"].includes(a.assignmentStatus),
  );
}

/* ---------------------------- Reports & history --------------------------- */

export function getPointReports(state: DemoState, pointId: string): CitizenReport[] {
  return state.citizenReports
    .filter((r) => r.pointId === pointId)
    .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
}

export function getPointVerifiedReports(state: DemoState, pointId: string): CitizenReport[] {
  return getPointReports(state, pointId).filter((r) => r.reportStatus === "verified");
}

export function getReportVerifications(state: DemoState, reportId: string) {
  return state.reportVerifications
    .filter((v) => v.reportId === reportId)
    .sort((a, b) => new Date(b.reviewedAt).getTime() - new Date(a.reviewedAt).getTime());
}

export function getReportLedgerEntries(state: DemoState, reportId: string) {
  return state.pointsLedger
    .filter((e) => e.reportId === reportId)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

export interface PointHistoryRow {
  record: CollectionRecord;
  taskReference: string;
  taskStopId: string;
  driverName: string;
  truckCode: string;
  outcome: CollectionRecord["outcome"];
  recordedAt: string;
}

export function getPointHistory(state: DemoState, pointId: string): PointHistoryRow[] {
  const stops = state.taskStops.filter((s) => s.pointId === pointId);
  const stopById = new Map(stops.map((s) => [s.taskStopId, s]));
  const taskById = new Map(state.collectionTasks.map((t) => [t.taskId, t]));
  return state.collectionRecords
    .filter((r) => stopById.has(r.taskStopId))
    .map((record) => {
      const stop = stopById.get(record.taskStopId) as TaskStop;
      const task = taskById.get(stop.taskId);
      const truck = state.trucks.find((t) => t.truckId === record.truckId);
      return {
        record,
        taskReference: task?.taskReference ?? "—",
        taskStopId: record.taskStopId,
        driverName: getDriverName(state, record.driverId),
        truckCode: truck?.vehicleCode ?? "—",
        outcome: record.outcome,
        recordedAt: record.recordedAt,
      };
    })
    .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
}

export function getCollectionHistoryRows(state: DemoState): Array<PointHistoryRow & { pointName: string; areaName: string | null; zoneName: string | null }> {
  const stopById = new Map(state.taskStops.map((s) => [s.taskStopId, s]));
  const pointById = new Map(state.collectionPoints.map((p) => [p.pointId, p]));
  const areaById = new Map(state.areas.map((a) => [a.areaId, a]));
  return state.collectionRecords
    .map((record) => {
      const stop = stopById.get(record.taskStopId);
      const task = state.collectionTasks.find((t) => t.taskId === stop?.taskId);
      const point = stop ? pointById.get(stop.pointId) : undefined;
      const area = point?.areaId ? areaById.get(point.areaId) : undefined;
      const zone = area?.zoneId ? state.zones.find((z) => z.zoneId === area.zoneId) : undefined;
      const truck = state.trucks.find((t) => t.truckId === record.truckId);
      return {
        record,
        taskReference: task?.taskReference ?? "—",
        taskStopId: record.taskStopId,
        driverName: getDriverName(state, record.driverId),
        truckCode: truck?.vehicleCode ?? "—",
        outcome: record.outcome,
        recordedAt: record.recordedAt,
        pointName: point?.name ?? "Removed point",
        areaName: area?.name ?? null,
        zoneName: zone?.name ?? null,
      };
    })
    .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
}

/* ------------------------------- Priorities ------------------------------- */

export function getAssessmentForPoint(state: DemoState, pointId: string): PriorityAssessment | null {
  return state.priorityAssessments.find((a) => a.pointId === pointId) ?? null;
}

export interface PointTrendDatum {
  label: string;
  verifiedReports: number;
  completedPickups: number;
}

export function getPointTrend(state: DemoState, pointId: string, weeks = 6): PointTrendDatum[] {
  const base = new Date(DEMO_NOW_ISO).getTime();
  const weekMs = 7 * 86_400_000;
  const reports = state.citizenReports.filter(
    (r) => r.pointId === pointId && r.reportStatus === "verified",
  );
  const history = getPointHistory(state, pointId).filter((h) => h.record.outcome === "completed");
  const out: PointTrendDatum[] = [];
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const end = base - i * weekMs;
    const start = end - weekMs;
    const inWindow = (iso: string) => {
      const t = new Date(iso).getTime();
      return t > start && t <= end;
    };
    out.push({
      label: formatShortDate(new Date(start + weekMs).toISOString()),
      verifiedReports: reports.filter((r) => inWindow(r.updatedAt)).length,
      completedPickups: history.filter((h) => inWindow(h.recordedAt)).length,
    });
  }
  return out;
}

/* ------------------------------- Load sums -------------------------------- */

export function sumExpectedLoads(stops: Pick<TaskStop, "expectedLoadValue" | "expectedLoadUnit">[]): {
  value: number;
  missingCount: number;
  unit: "m3" | "tonne" | "other" | null;
  mixedUnits: boolean;
} {
  const missingCount = stops.filter((s) => s.expectedLoadValue === null).length;
  const units = new Set(stops.map((s) => s.expectedLoadUnit).filter(Boolean));
  const value = Math.round(stops.reduce((sum, s) => sum + (s.expectedLoadValue ?? 0), 0) * 100) / 100;
  return {
    value,
    missingCount,
    unit: units.size === 1 ? (Array.from(units)[0] as "m3" | "tonne" | "other") : units.size === 0 ? null : "other",
    mixedUnits: units.size > 1,
  };
}

export function getActiveTasks(state: DemoState): CollectionTask[] {
  return state.collectionTasks.filter((t) => ["assigned", "in_progress"].includes(t.taskStatus));
}

export function getUserNotifications(state: DemoState, userId: string | null | undefined): DemoNotification[] {
  if (!userId) return [];
  // DemoNotification avoids the DOM Notification type.
  return state.notifications
    .filter((n) => n.userId === userId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function getPriorityPointOrder(state: DemoState, points: CollectionPoint[]): CollectionPoint[] {
  const rank: Record<string, number> = { high: 0, medium: 1, low: 2, insufficient_data: 3 };
  return [...points].sort((a, b) => {
    const aa = getAssessmentForPoint(state, a.pointId);
    const bb = getAssessmentForPoint(state, b.pointId);
    const ar = aa ? rank[aa.priorityLevel] : 3;
    const br = bb ? rank[bb.priorityLevel] : 3;
    if (ar !== br) return ar - br;
    return (bb?.priorityScore ?? -1) - (aa?.priorityScore ?? -1);
  });
}
