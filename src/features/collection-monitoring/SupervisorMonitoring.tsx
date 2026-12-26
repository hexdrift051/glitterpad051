import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Gauge,
  History,
  Info,
  MapPin,
  Radar,
  RotateCcw,
  Route,
  Truck,
} from "lucide-react";
import type { CollectionTask } from "../../types/domain";
import { clearStopDelay, useDemoState } from "../../services/store";
import {
  dateKeyInKarachi,
  getActiveAssignment,
  getCollectionHistoryRows,
  getCurrentUser,
  getDriverName,
  getPointHistory,
  getRouteProgress,
  getTaskArea,
  getTruckTelemetry,
  getZone,
} from "../../services/derived";
import { useUi } from "../../app/ui-context";
import { PageHeader, RoleNotice } from "../../components/layout/PageHeader";
import { Button } from "../../components/ui/Button";
import { Badge, DemoBadge, DemoTelemetryBadge } from "../../components/ui/Badge";
import { EmptyState, ProgressBar, Segmented, StatCard } from "../../components/ui/Basic";
import { Drawer } from "../../components/ui/Overlay";
import { OperationalMap } from "../../components/maps/OperationalMap";
import { useToast } from "../../components/feedback/Toast";
import {
  collectionOutcomeLabels,
  collectionOutcomeTones,
  priorityLabels,
  priorityTones,
  roleLabels,
  taskStatusLabels,
  taskStatusTones,
  unitLabels,
  vehicleTypeLabels,
} from "../../utils/status";
import { formatDateTime, formatShortDate, formatTime } from "../../utils/format";
import { cn } from "../../utils/cn";
import {
  buildRouteMap,
  buildStopRows,
  EMPTY_MAP_DATA,
  karachiHour,
  stopStatusText,
  stopStatusTone,
  type StopRow,
} from "./monitoring-helpers";

interface HistoryFilters {
  date: string;
  truck: string;
  driver: string;
  area: string;
  status: string;
}

const DEFAULT_HISTORY_FILTERS: HistoryFilters = {
  date: "all",
  truck: "all",
  driver: "all",
  area: "all",
  status: "all",
};

const LEGEND: Array<{ label: string; dotClass: string; ring?: boolean }> = [
  { label: "Pending", dotClass: "bg-amber-500" },
  { label: "Completed", dotClass: "bg-emerald-500" },
  { label: "Incomplete", dotClass: "bg-sky-500" },
  { label: "Missed", dotClass: "bg-red-500" },
  { label: "Delayed flag", dotClass: "bg-orange-500" },
  { label: "Truck (demo)", dotClass: "bg-brand-400" },
  { label: "Start", dotClass: "bg-white", ring: true },
  { label: "Landfill (final)", dotClass: "bg-amber-400" },
];

export default function SupervisorMonitoring() {
  const state = useDemoState();
  const toast = useToast();
  const { zoneFilter, setZoneFilter, date, setDate, shift, setShift } = useUi();
  const currentUser = getCurrentUser(state);
  const canSupervise = Boolean(currentUser && ["supervisor", "admin"].includes(currentUser.role));

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [bottomTab, setBottomTab] = useState<"stops" | "history">("stops");
  const [historyFilters, setHistoryFilters] = useState<HistoryFilters>(DEFAULT_HISTORY_FILTERS);
  const [stopDrawerOpen, setStopDrawerOpen] = useState(false);
  const [stopDrawerId, setStopDrawerId] = useState<string | null>(null);

  const activeZone = zoneFilter === "all" ? null : getZone(state, zoneFilter);
  const shiftLabel = shift === "all" ? "All shifts" : shift === "morning" ? "Morning" : "Afternoon";

  /* Active routes follow the top-bar zone, date and shift controls. */
  const activeRoutes = useMemo<CollectionTask[]>(() => {
    const openTasks = new Set(
      state.taskAssignments
        .filter((a) => ["assigned", "active"].includes(a.assignmentStatus))
        .map((a) => a.taskId),
    );
    return state.collectionTasks
      .filter((task) => {
        if (!["assigned", "in_progress"].includes(task.taskStatus)) return false;
        if (!openTasks.has(task.taskId)) return false;
        if (!task.scheduledFor || dateKeyInKarachi(task.scheduledFor) !== date) return false;
        if (shift === "morning" && karachiHour(task.scheduledFor) >= 12) return false;
        if (shift === "afternoon" && karachiHour(task.scheduledFor) < 12) return false;
        if (activeZone) {
          const area = getTaskArea(state, task);
          if (!area || area.zoneId !== activeZone.zoneId) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(a.scheduledFor ?? 0).getTime() - new Date(b.scheduledFor ?? 0).getTime());
  }, [state, date, shift, activeZone]);

  const activeTaskId =
    selectedTaskId && activeRoutes.some((t) => t.taskId === selectedTaskId)
      ? selectedTaskId
      : activeRoutes[0]?.taskId ?? null;
  const selectedTask = activeRoutes.find((t) => t.taskId === activeTaskId) ?? null;

  const selectedTaskRows = useMemo(
    () => (selectedTask ? buildStopRows(state, selectedTask.taskId) : []),
    [state, selectedTask],
  );
  const activeStopId = selectedTaskRows.some((r) => r.stop.taskStopId === selectedStopId) ? selectedStopId : null;

  const selectedProgress = selectedTask ? getRouteProgress(state, selectedTask.taskId) : null;
  const selectedAssignment = selectedTask ? getActiveAssignment(state, selectedTask.taskId) : undefined;
  const selectedTruck = selectedAssignment
    ? state.trucks.find((t) => t.truckId === selectedAssignment.truckId)
    : undefined;
  const selectedDriverName = selectedAssignment ? getDriverName(state, selectedAssignment.driverId) : "Unassigned";

  const mapData = useMemo(
    () =>
      selectedTask
        ? buildRouteMap(state, selectedTask, activeStopId, activeRoutes)
        : EMPTY_MAP_DATA,
    [state, selectedTask, activeStopId, activeRoutes],
  );

  const kpis = useMemo(() => {
    let completed = 0;
    let total = 0;
    let incomplete = 0;
    let missed = 0;
    let delayed = 0;
    const speeds: number[] = [];
    activeRoutes.forEach((task) => {
      const progress = getRouteProgress(state, task.taskId);
      completed += progress.completed;
      total += progress.collectionTotal;
      incomplete += progress.incomplete;
      missed += progress.missed;
      delayed += progress.delayed;
      const assignment = getActiveAssignment(state, task.taskId);
      if (assignment) {
        const telemetry = getTruckTelemetry(state, assignment.truckId);
        if (telemetry?.speedKmh !== null && telemetry?.speedKmh !== undefined) speeds.push(telemetry.speedKmh);
      }
    });
    const avgSpeed = speeds.length > 0 ? Math.round((speeds.reduce((s, v) => s + v, 0) / speeds.length) * 10) / 10 : null;
    const inProgress = activeRoutes.filter((t) => t.taskStatus === "in_progress").length;
    const assigned = activeRoutes.filter((t) => t.taskStatus === "assigned").length;
    return { completed, total, incomplete, missed, delayed, avgSpeed, inProgress, assigned };
  }, [state, activeRoutes]);

  /* Collection history and its independent filters. */
  const allHistory = useMemo(() => getCollectionHistoryRows(state), [state]);
  const historyOptions = useMemo(() => {
    const trucks = Array.from(new Set(allHistory.map((h) => h.truckCode))).sort();
    const drivers = new Map<string, string>();
    allHistory.forEach((h) => drivers.set(h.record.driverId, h.driverName));
    const areas = Array.from(new Set(allHistory.map((h) => h.areaName).filter((v): v is string => Boolean(v)))).sort();
    const dates = Array.from(new Set(allHistory.map((h) => dateKeyInKarachi(h.recordedAt)))).sort().reverse();
    return {
      trucks,
      drivers: Array.from(drivers.entries()).sort((a, b) => a[1].localeCompare(b[1])),
      areas,
      dates,
    };
  }, [allHistory]);

  const historyRows = useMemo(() => {
    return allHistory.filter((row) => {
      if (historyFilters.date !== "all" && dateKeyInKarachi(row.recordedAt) !== historyFilters.date) return false;
      if (historyFilters.truck !== "all" && row.truckCode !== historyFilters.truck) return false;
      if (historyFilters.driver !== "all" && row.record.recordedAt && row.record.driverId !== historyFilters.driver) return false;
      if (historyFilters.area !== "all" && (row.areaName ?? "") !== historyFilters.area) return false;
      if (historyFilters.status !== "all" && row.outcome !== historyFilters.status) return false;
      return true;
    });
  }, [allHistory, historyFilters]);

  const historyFilterActive = (Object.keys(DEFAULT_HISTORY_FILTERS) as Array<keyof HistoryFilters>).some(
    (key) => historyFilters[key] !== "all",
  );

  /* Stop detail drawer data. */
  const detailStop = stopDrawerId ? state.taskStops.find((s) => s.taskStopId === stopDrawerId) : undefined;
  const detailPoint = detailStop ? state.collectionPoints.find((p) => p.pointId === detailStop.pointId) : undefined;
  const detailTask = detailStop ? state.collectionTasks.find((t) => t.taskId === detailStop.taskId) : undefined;
  const detailRouteStop = detailStop
    ? state.routeStops.find((rs) => rs.taskStopId === detailStop.taskStopId)
    : undefined;
  const detailRecords = detailStop
    ? state.collectionRecords
        .filter((r) => r.taskStopId === detailStop.taskStopId)
        .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime())
    : [];
  const detailHistory = detailPoint ? getPointHistory(state, detailPoint.pointId).slice(0, 4) : [];
  const detailStatus: StopRow["status"] = detailRouteStop?.stopStatus ?? detailStop?.stopStatus ?? "pending";

  const openStopDetail = (taskStopId: string) => {
    setSelectedStopId(taskStopId);
    setStopDrawerId(taskStopId);
    setStopDrawerOpen(true);
  };

  const handleMapMarkerClick = (markerId: string) => {
    if (markerId.startsWith("truck-")) {
      const taskId = markerId.slice("truck-".length);
      if (activeRoutes.some((t) => t.taskId === taskId)) setSelectedTaskId(taskId);
      return;
    }
    if (markerId.startsWith("stop-")) openStopDetail(markerId.slice("stop-".length));
  };

  const resetView = () => {
    setZoneFilter("all");
    setDate("2026-12-26");
    setShift("all");
    setSelectedTaskId(null);
    setSelectedStopId(null);
  };

  const clearDelay = (taskId: string, taskStopId: string) => {
    try {
      clearStopDelay(taskId, taskStopId);
      toast.success("Delay flag cleared", "The stop outcome is unchanged. Clearing the flag only records that the supervisor has reviewed the delay.");
    } catch (error) {
      toast.error("Could not clear delay flag", error instanceof Error ? error.message : "Try again.");
    }
  };

  const filtersAtDefault = zoneFilter === "all" && date === "2026-12-26" && shift === "all";
  const anyActiveIssues = kpis.incomplete + kpis.missed > 0;
  const topTabOptions: Array<{ value: "stops" | "history"; label: string }> = [
    { value: "stops", label: "Stop status board" },
    { value: "history", label: "Collection history" },
  ];

  return (
    <>
      <PageHeader
        moduleNo="09"
        title="Collection Monitoring"
        description="Operational command centre for active routes, truck progress, stop outcomes, delay flags and collection history. Map positions and vehicle readings are DEMO TELEMETRY only."
        meta={
          <>
            <DemoBadge />
            <DemoTelemetryBadge />
            <Badge tone="blue" dot>COMMAND CENTRE</Badge>
          </>
        }
        actions={
          <Button variant="secondary" icon={RotateCcw} onClick={resetView} disabled={filtersAtDefault}>
            Reset view
          </Button>
        }
      />

      {!canSupervise ? (
        <RoleNotice>
          <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            {currentUser?.role === "driver"
              ? "Driver view is available from the driver demo account."
              : `You are viewing as ${roleLabels[currentUser?.role ?? "resident"]}. The command centre is read-only for this role; supervisors and administrators can clear delay flags, and only assigned drivers can record stop outcomes.`}
          </span>
        </RoleNotice>
      ) : null}

      {/* KPIs */}
      <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <StatCard
          label="Active routes"
          value={activeRoutes.length}
          hint={`${kpis.inProgress} in progress · ${kpis.assigned} assigned`}
          icon={Radar}
          tone="teal"
        />
        <StatCard
          label="Stops completed"
          value={
            <>
              {kpis.completed}
              <span className="text-base font-bold text-slate-400"> / {kpis.total}</span>
            </>
          }
          hint="Collection stops on active routes"
          icon={CheckCircle2}
          tone="emerald"
        />
        <StatCard
          label="Incomplete / missed"
          value={kpis.incomplete + kpis.missed}
          hint={`${kpis.incomplete} incomplete · ${kpis.missed} missed`}
          icon={AlertTriangle}
          tone={anyActiveIssues ? "amber" : "slate"}
        />
        <StatCard
          label="Delayed flags"
          value={kpis.delayed}
          hint="A delay flag is not a successful outcome"
          icon={Clock}
          tone={kpis.delayed > 0 ? "amber" : "slate"}
        />
        <StatCard
          label="Avg demo speed"
          value={
            <>
              {kpis.avgSpeed !== null ? kpis.avgSpeed : "—"}
              <span className="text-base font-bold text-slate-400"> km/h</span>
            </>
          }
          hint="DEMO TELEMETRY · not live CDA data"
          icon={Gauge}
          tone="blue"
        />
      </div>

      {/* Map + active route panel */}
      <div className="mb-3 grid gap-4 xl:grid-cols-[minmax(0,1.42fr)_minmax(0,0.58fr)]">
        <section className="card flex flex-col overflow-hidden">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-ink-950">Operational map</h2>
              <p className="mt-0.5 truncate text-[10.5px] text-slate-500">
                {selectedTask
                  ? `${selectedTask.taskReference} · ${selectedTruck?.vehicleCode ?? "No truck"} · ${activeZone?.name ?? "All zones"} · ${formatShortDate(`${date}T12:00:00+05:00`)} · ${shiftLabel}`
                  : `No active route selected · ${activeZone?.name ?? "All zones"} · ${formatShortDate(`${date}T12:00:00+05:00`)} · ${shiftLabel}`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Badge tone="amber" dot className="!text-[10px]">OPERATIONAL DAY START {state.policies.operationalDayStart}</Badge>
              <DemoTelemetryBadge />
            </div>
          </div>
          <div className="p-2.5">
            <OperationalMap
              markers={mapData.markers}
              polylines={mapData.polylines}
              height={224}
              fitKey={mapData.fitKey}
              fitToMarkers={mapData.markers.length > 0}
              selectedMarkerId={activeStopId ? `stop-${activeStopId}` : undefined}
              onMarkerClick={handleMapMarkerClick}
              emptyMessage={
                <div className="w-[290px] rounded-2xl border border-slate-200 bg-white px-4 py-3.5 text-center shadow-sm">
                  <Route size={20} className="mx-auto text-slate-400" aria-hidden="true" />
                  <p className="mt-1.5 text-xs font-bold text-ink-950">No active routes for this filter</p>
                  <p className="mt-1 text-[10.5px] leading-4 text-slate-500">
                    Check the top-bar zone, date and shift. Active demo routes are scheduled on 26 Dec 2026.
                  </p>
                  <button
                    type="button"
                    onClick={resetView}
                    className="mt-2 rounded-lg bg-brand-600 px-2.5 py-1 text-[10.5px] font-bold text-white transition hover:bg-brand-700"
                  >
                    Show 26 Dec · all zones · all shifts
                  </button>
                </div>
              }
            />
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 bg-slate-50/60 px-4 py-2">
            {LEGEND.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5 text-[9.5px] font-medium text-slate-600">
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    item.dotClass,
                    item.ring && "ring-1 ring-slate-400",
                  )}
                  aria-hidden="true"
                />
                {item.label}
              </span>
            ))}
            <span className="ml-auto hidden text-[9.5px] text-slate-400 lg:inline">Status text is always shown on pins and in tables · colour is not the only cue</span>
          </div>
        </section>

        <section className="card flex min-h-0 flex-col overflow-hidden">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-ink-950">
                <Truck size={15} className="text-brand-600" aria-hidden="true" />
                Active trucks &amp; routes
              </h2>
              <p className="mt-0.5 text-[10.5px] text-slate-500">Select a route to focus the map and stop board</p>
            </div>
            <Badge tone="slate" dot>{activeRoutes.length} active</Badge>
          </div>
          {activeRoutes.length === 0 ? (
            <div className="p-3">
              <EmptyState
                icon={Route}
                title="No active routes"
                text="No assigned or in-progress routes match the current top-bar filter. Clear the filter or choose 26 Dec 2026."
                compact
                action={<Button variant="secondary" size="sm" onClick={resetView}>Reset view</Button>}
              />
            </div>
          ) : (
            <div className="scroll-thin min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5 xl:max-h-[232px]">
              {activeRoutes.map((task) => {
                const progress = getRouteProgress(state, task.taskId);
                const assignment = getActiveAssignment(state, task.taskId);
                const truck = assignment ? state.trucks.find((t) => t.truckId === assignment.truckId) : undefined;
                const rows = buildStopRows(state, task.taskId);
                const nextPending = rows.find((r) => r.status === "pending" || r.status === "in_progress");
                const selected = task.taskId === activeTaskId;
                const isClosedAtLandfill = progress.landfillStatus === "completed";
                return (
                  <button
                    key={task.taskId}
                    type="button"
                    onClick={() => {
                      setSelectedTaskId(task.taskId);
                      setSelectedStopId(null);
                    }}
                    aria-pressed={selected}
                    className={cn(
                      "block w-full rounded-2xl border p-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                      selected
                        ? "border-brand-500 bg-brand-50/60 shadow-sm ring-1 ring-brand-500"
                        : "border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50/50",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-extrabold text-ink-950">
                          {task.taskReference}
                          <Badge tone={taskStatusTones[task.taskStatus]} dot className="!px-1.5 !py-0.5 !text-[9px]">
                            {taskStatusLabels[task.taskStatus]}
                          </Badge>
                          {task.priorityLevel ? (
                            <Badge tone={priorityTones[task.priorityLevel]} className="!px-1.5 !py-0.5 !text-[9px]">
                              {priorityLabels[task.priorityLevel]} priority
                            </Badge>
                          ) : null}
                        </p>
                        <p className="mt-0.5 truncate text-[10.5px] font-medium text-slate-600">{task.taskTitle}</p>
                      </div>
                      <span className="shrink-0 text-right text-[10px] font-bold text-slate-500">
                        {progress.resolvedCollection}/{progress.collectionTotal} stops
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 text-[10px] text-slate-500">
                      <Truck size={11} className="shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="truncate">
                        {truck ? `${truck.vehicleCode} · ${vehicleTypeLabels[truck.vehicleType]}` : "No truck linked"} · {assignment ? getDriverName(state, assignment.driverId) : "Unassigned"}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <ProgressBar
                        value={progress.progressPct}
                        tone={progress.progressPct === 100 ? "emerald" : "teal"}
                        className="flex-1"
                        label={`Route progress for ${task.taskReference}`}
                      />
                      <span className="w-8 shrink-0 text-right text-[10px] font-bold text-slate-500">{progress.progressPct}%</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      {progress.delayed > 0 ? (
                        <Badge tone="amber" icon={Clock} className="!px-1.5 !py-0.5 !text-[9px]">{progress.delayed} delayed</Badge>
                      ) : null}
                      {progress.incomplete > 0 ? (
                        <Badge tone="blue" className="!px-1.5 !py-0.5 !text-[9px]">{progress.incomplete} incomplete</Badge>
                      ) : null}
                      {progress.missed > 0 ? (
                        <Badge tone="red" className="!px-1.5 !py-0.5 !text-[9px]">{progress.missed} missed</Badge>
                      ) : null}
                      <span className="ml-auto truncate text-[9.5px] text-slate-500">
                        {nextPending
                          ? `Next: ${nextPending.point?.name ?? "Stop"}`
                          : isClosedAtLandfill
                            ? "Route closed at landfill"
                            : "All stops recorded — landfill pending"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          <p className="shrink-0 border-t border-slate-100 bg-slate-50/60 px-4 py-2 text-[9.5px] leading-4 text-slate-500">
            Truck positions, speeds and mileage are sample DEMO TELEMETRY values. No live CDA GPS, command-and-control or CCTV feed is connected.
          </p>
        </section>
      </div>

      {/* Stop board / history */}
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-ink-950">Task &amp; stop tracking</h2>
            <p className="mt-0.5 text-[10.5px] text-slate-500">
              {selectedTask
                ? `${selectedTask.taskReference} · ${selectedTaskRows.length} collection stops · ${selectedDriverName} · ${selectedTruck?.vehicleCode ?? "No truck"}. Select a stop for details and history.`
                : "Select an active route to see its stops, outcomes and follow-up flags."}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {selectedProgress ? (
              <span className="hidden items-center gap-1 text-[10px] text-slate-500 sm:inline-flex">
                <CheckCircle2 size={12} className="text-emerald-500" aria-hidden="true" />
                {selectedProgress.completed} completed · {selectedProgress.incomplete} incomplete · {selectedProgress.missed} missed · {selectedProgress.pending} pending
              </span>
            ) : null}
            <Segmented options={topTabOptions} value={bottomTab} onChange={setBottomTab} size="sm" ariaLabel="Monitoring section" />
          </div>
        </div>

        {bottomTab === "stops" ? (
          !selectedTask ? (
            <div className="p-4">
              <EmptyState
                icon={MapPin}
                title="No active route selected"
                text="When a route is assigned and in progress for the current filter, its stops, outcomes and delay flags are listed here."
                compact
              />
            </div>
          ) : selectedTaskRows.length === 0 ? (
            <div className="p-4">
              <EmptyState icon={MapPin} title="This task has no collection stops" text="Add collection points to the task in Task Assignment, then confirm a route." compact />
            </div>
          ) : (
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead className="bg-slate-50/90">
                  <tr className="table-head">
                    <th scope="col" className="px-3 py-2">Seq</th>
                    <th scope="col" className="px-3 py-2">Collection point</th>
                    <th scope="col" className="px-3 py-2">Expected load</th>
                    <th scope="col" className="px-3 py-2">Outcome (text label)</th>
                    <th scope="col" className="px-3 py-2">Delay / issue</th>
                    <th scope="col" className="px-3 py-2">Updated</th>
                    <th scope="col" className="px-3 py-2 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedTaskRows.map((row) => {
                    const stop = row.stop;
                    const point = row.point;
                    const area = point?.areaId ? state.areas.find((a) => a.areaId === point.areaId) : undefined;
                    const zone = area?.zoneId ? getZone(state, area.zoneId) : null;
                    const selected = row.stop.taskStopId === activeStopId;
                    const outcomeText = stopStatusText(row.status);
                    const loadText =
                      stop.expectedLoadValue !== null && stop.expectedLoadUnit
                        ? `${stop.expectedLoadValue} ${unitLabels[stop.expectedLoadUnit]}`
                        : null;
                    return (
                      <tr
                        key={stop.taskStopId}
                        onClick={() => openStopDetail(stop.taskStopId)}
                        className={cn(
                          "cursor-pointer text-[11px] transition-colors",
                          selected ? "bg-brand-50/70" : "hover:bg-slate-50/70",
                        )}
                      >
                        <td className="px-3 py-1.5">
                          <span className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1 text-[10px] font-extrabold", selected ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600")}>
                            {row.seq}
                          </span>
                        </td>
                        <td className="px-3 py-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openStopDetail(stop.taskStopId);
                            }}
                            className="block max-w-[230px] truncate text-left text-[11.5px] font-bold text-ink-950 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded"
                          >
                            {point?.name ?? "Collection point removed"}
                          </button>
                          <span className="mt-0.5 block max-w-[230px] truncate text-[9.5px] text-slate-500">
                            {point?.pointCode ?? "No code"} · {area?.name ?? "Unassigned area"} · {zone?.name ?? "No zone"}
                          </span>
                        </td>
                        <td className="px-3 py-1.5">
                          {loadText ? (
                            <span className="font-semibold text-slate-700">{loadText}</span>
                          ) : (
                            <Badge tone="amber" icon={AlertTriangle} className="!px-1.5 !py-0.5 !text-[9px]">Load missing</Badge>
                          )}
                        </td>
                        <td className="px-3 py-1.5">
                          <Badge tone={stopStatusTone(row.status)} dot className="!text-[10px]">
                            {outcomeText}
                          </Badge>
                        </td>
                        <td className="px-3 py-1.5">
                          <div className="flex max-w-[290px] flex-wrap items-center gap-1">
                            {stop.delayFlag ? (
                              <Badge tone="amber" icon={Clock} className="!px-1.5 !py-0.5 !text-[9px]">Delayed flag</Badge>
                            ) : null}
                            {stop.issueType ? (
                              <Badge tone="slate" className="!px-1.5 !py-0.5 !text-[9px]">{stop.issueType}</Badge>
                            ) : null}
                            {!stop.delayFlag && !stop.issueType ? (
                              <span className="text-[10px] text-slate-400">—</span>
                            ) : null}
                          </div>
                          {stop.notes ? (
                            <p className="mt-0.5 line-clamp-1 max-w-[290px] text-[9.5px] leading-4 text-slate-500" title={stop.notes}>
                              {stop.notes}
                            </p>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-[10.5px] text-slate-500">
                          {row.updatedAt ? formatTime(row.updatedAt) : "—"}
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              openStopDetail(stop.taskStopId);
                            }}
                          >
                            Details
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/50 px-4 py-2.5">
              <select
                value={historyFilters.date}
                onChange={(e) => setHistoryFilters((p) => ({ ...p, date: e.target.value }))}
                aria-label="Filter history by date"
                className="select select-sm h-8 w-auto text-[11px]"
              >
                <option value="all">All dates</option>
                {historyOptions.dates.map((d) => (
                  <option key={d} value={d}>{formatShortDate(`${d}T12:00:00+05:00`)}</option>
                ))}
              </select>
              <select
                value={historyFilters.truck}
                onChange={(e) => setHistoryFilters((p) => ({ ...p, truck: e.target.value }))}
                aria-label="Filter history by truck"
                className="select select-sm h-8 w-auto text-[11px]"
              >
                <option value="all">All trucks</option>
                {historyOptions.trucks.map((code) => (
                  <option key={code} value={code}>{code}</option>
                ))}
              </select>
              <select
                value={historyFilters.driver}
                onChange={(e) => setHistoryFilters((p) => ({ ...p, driver: e.target.value }))}
                aria-label="Filter history by driver"
                className="select select-sm h-8 w-auto text-[11px]"
              >
                <option value="all">All drivers</option>
                {historyOptions.drivers.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
              <select
                value={historyFilters.area}
                onChange={(e) => setHistoryFilters((p) => ({ ...p, area: e.target.value }))}
                aria-label="Filter history by area"
                className="select select-sm h-8 w-auto text-[11px]"
              >
                <option value="all">All areas</option>
                {historyOptions.areas.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <select
                value={historyFilters.status}
                onChange={(e) => setHistoryFilters((p) => ({ ...p, status: e.target.value }))}
                aria-label="Filter history by outcome"
                className="select select-sm h-8 w-auto text-[11px]"
              >
                <option value="all">All outcomes</option>
                {(Object.keys(collectionOutcomeLabels) as Array<keyof typeof collectionOutcomeLabels>).map((status) => (
                  <option key={status} value={status}>{collectionOutcomeLabels[status]}</option>
                ))}
              </select>
              <Button
                variant="ghost"
                size="sm"
                icon={RotateCcw}
                onClick={() => setHistoryFilters(DEFAULT_HISTORY_FILTERS)}
                disabled={!historyFilterActive}
              >
                Reset filters
              </Button>
              <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-slate-500">
                <History size={12} aria-hidden="true" />
                {historyRows.length} of {allHistory.length} records
              </span>
            </div>
            {historyRows.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={History}
                  title="No collection records match"
                  text="Clear one or more history filters to see driver-recorded stop outcomes. New outcomes appear here immediately and stay after refresh."
                  compact
                  action={
                    historyFilterActive ? (
                      <Button variant="secondary" size="sm" onClick={() => setHistoryFilters(DEFAULT_HISTORY_FILTERS)}>Reset history filters</Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="scroll-thin max-h-[236px] overflow-auto">
                <table className="w-full border-collapse text-left">
                  <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
                    <tr className="table-head">
                      <th scope="col" className="px-3 py-2">Recorded</th>
                      <th scope="col" className="px-3 py-2">Collection point</th>
                      <th scope="col" className="px-3 py-2">Task</th>
                      <th scope="col" className="px-3 py-2">Truck</th>
                      <th scope="col" className="px-3 py-2">Driver</th>
                      <th scope="col" className="px-3 py-2">Outcome</th>
                      <th scope="col" className="px-3 py-2">Note / proof</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historyRows.map((row) => (
                      <tr key={row.record.collectionRecordId} className="text-[11px] align-top hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-3 py-1.5 text-[10.5px] text-slate-500">
                          {formatDateTime(row.recordedAt)}
                        </td>
                        <td className="px-3 py-1.5">
                          <span className="block max-w-[180px] truncate text-[11px] font-bold text-ink-950">{row.pointName}</span>
                          <span className="mt-0.5 block max-w-[180px] truncate text-[9.5px] text-slate-500">{row.areaName ?? "Unassigned area"} · {row.zoneName ?? "No zone"}</span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 font-mono text-[10px] text-slate-600">{row.taskReference}</td>
                        <td className="whitespace-nowrap px-3 py-1.5 font-semibold text-slate-700">{row.truckCode}</td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-slate-600">{row.driverName}</td>
                        <td className="px-3 py-1.5">
                          <Badge tone={collectionOutcomeTones[row.outcome]} dot className="!text-[9.5px]">
                            {collectionOutcomeLabels[row.outcome]}
                          </Badge>
                        </td>
                        <td className="px-3 py-1.5">
                          <span className="flex max-w-[280px] items-start gap-1.5 text-[10px] leading-4 text-slate-600">
                            {row.record.proofPhoto ? (
                              <img src={row.record.proofPhoto} alt="Driver proof" className="h-7 w-9 shrink-0 rounded-md border border-slate-200 object-cover" />
                            ) : null}
                            <span className="line-clamp-2">
                              {row.record.notes ?? row.record.issueType ?? "No note recorded"}
                            </span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
        <p className="border-t border-slate-100 bg-slate-50/60 px-4 py-2 text-[9.5px] leading-4 text-slate-500">
          Outcomes are saved by the assigned driver only and persist in this browser. Incomplete and missed stops stay visible for
          follow-up. A task is closed only when its rules are met, and the route must finish at a landfill facility.
        </p>
      </section>

      {/* Stop detail drawer */}
      <Drawer
        open={stopDrawerOpen && Boolean(detailStop)}
        onClose={() => setStopDrawerOpen(false)}
        title={detailPoint?.name ?? "Stop details"}
        subtitle={
          detailStop
            ? `${detailTask?.taskReference ?? "Task"} · Stop ${detailRouteStop?.sequenceNumber ?? detailStop.stopSequence ?? "—"} · ${detailTask?.taskTitle ?? ""}`
            : undefined
        }
        icon={<MapPin size={18} aria-hidden="true" />}
        footer={
          detailStop ? (
            <>
              <Button variant="secondary" onClick={() => setStopDrawerOpen(false)}>Close</Button>
              {detailStop.delayFlag && canSupervise ? (
                <Button
                  variant="amber"
                  icon={Clock}
                  onClick={() => clearDelay(detailStop.taskId, detailStop.taskStopId)}
                >
                  Clear delay flag
                </Button>
              ) : null}
            </>
          ) : null
        }
      >
        {detailStop ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={stopStatusTone(detailStatus)} dot>Outcome: {stopStatusText(detailStatus)}</Badge>
              {detailStop.delayFlag ? <Badge tone="amber" icon={Clock}>Delayed flag set</Badge> : null}
              {detailStop.issueType ? <Badge tone="slate">{detailStop.issueType}</Badge> : null}
              <Badge tone="slate">DEMO RECORD</Badge>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Collection point</dt>
                  <dd className="mt-0.5 font-bold text-ink-950">{detailPoint?.name ?? "Removed point"}</dd>
                  <dd className="mt-0.5 text-[10px] text-slate-500">
                    {detailPoint?.pointCode ?? "No code"} ·{" "}
                    {detailPoint?.addressOrLandmark ?? "No address"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Expected load (demo estimate)</dt>
                  <dd className="mt-0.5 font-bold text-ink-950">
                    {detailStop.expectedLoadValue !== null && detailStop.expectedLoadUnit
                      ? `${detailStop.expectedLoadValue} ${unitLabels[detailStop.expectedLoadUnit]}`
                      : "Missing — check required"}
                  </dd>
                  <dd className="mt-0.5 text-[10px] text-slate-500">Load estimates are demo values</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Task stop note</dt>
                  <dd className="mt-1 rounded-xl bg-white px-2.5 py-2 text-[11px] leading-4 text-slate-600 ring-1 ring-slate-200/70">
                    {detailStop.notes ?? "No note recorded on this stop."}
                  </dd>
                </div>
              </dl>
              {detailStop.delayFlag ? (
                <p className="mt-2.5 flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-[10.5px] leading-4 text-amber-900">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                  Delay is a supervisor follow-up flag. It is not a successful collection outcome. Clearing it does not change the stop
                  outcome or records.
                </p>
              ) : null}
            </div>

            <section>
              <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-500">Driver-recorded outcomes for this stop</h3>
              {detailRecords.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-[11px] leading-4 text-slate-500">
                  No outcome has been recorded yet. The stop stays Pending until the assigned driver saves Completed, Incomplete or Missed.
                </p>
              ) : (
                <ul className="space-y-2">
                  {detailRecords.map((record) => (
                    <li key={record.collectionRecordId} className="rounded-2xl border border-slate-200 px-3 py-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[11.5px] font-extrabold text-ink-950">{collectionOutcomeLabels[record.outcome]}</p>
                          <p className="mt-0.5 text-[10px] text-slate-500">{formatDateTime(record.recordedAt)}</p>
                        </div>
                        <Badge tone={collectionOutcomeTones[record.outcome]} dot className="!text-[9.5px]">
                          {collectionOutcomeLabels[record.outcome]}
                        </Badge>
                      </div>
                      {record.notes ? <p className="mt-1.5 text-[11px] leading-4 text-slate-600">{record.notes}</p> : null}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {record.collectedLoadValue !== null && record.collectedLoadUnit ? (
                          <Badge tone="slate" className="!text-[9.5px]">
                            Collected {record.collectedLoadValue} {unitLabels[record.collectedLoadUnit]}
                          </Badge>
                        ) : null}
                        {record.issueType ? <Badge tone="slate" className="!text-[9.5px]">{record.issueType}</Badge> : null}
                      </div>
                      {record.proofPhoto ? (
                        <div className="mt-2 flex items-center gap-2">
                          <img src={record.proofPhoto} alt="Driver proof for this stop" className="h-14 w-20 rounded-xl border border-slate-200 object-cover" />
                          <span className="text-[10px] leading-4 text-slate-500">Proof photo preview (local demo image or browser preview)</span>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                  <History size={13} aria-hidden="true" />
                  Recent history for this point
                </h3>
                <span className="text-[10px] text-slate-400">{detailHistory.length} record{detailHistory.length === 1 ? "" : "s"}</span>
              </div>
              {detailHistory.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-[11px] leading-4 text-slate-500">
                  No earlier collection records for this point. Driver outcomes become history for monitoring and future priority estimates.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {detailHistory.map((h) => (
                    <li key={h.record.collectionRecordId} className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-ink-950">
                          {h.taskReference} · {h.truckCode} · {h.driverName}
                        </p>
                        <p className="mt-0.5 text-[10px] leading-4 text-slate-500">
                          {formatDateTime(h.recordedAt)}
                          {h.record.notes ? ` · ${h.record.notes}` : ""}
                        </p>
                      </div>
                      <Badge tone={collectionOutcomeTones[h.outcome]} dot className="!shrink-0 !text-[9.5px]">
                        {collectionOutcomeLabels[h.outcome]}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 flex items-start gap-1.5 text-[10px] leading-4 text-slate-500">
                <Info size={12} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                Pickup outcomes are saved immediately. A completed pickup does not guarantee the site stays clean — open dumping can return
                quickly, so timestamps and repeated incidents are kept.
              </p>
            </section>

            {detailTask ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[10.5px] leading-4 text-slate-500">
                <span className="inline-flex items-center gap-1 font-bold text-slate-700">
                  <CheckCircle2 size={12} className="text-emerald-500" aria-hidden="true" />
                  Follow-up guidance
                </span>
                <p className="mt-1">
                  Incomplete means only part of the waste was collected. Missed means the driver could not reach the point and collected
                  nothing. Both remain visible to the supervisor for follow-up in this board and in collection history.
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
      </Drawer>
    </>
  );
}
