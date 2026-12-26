import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flag,
  Gauge,
  History,
  Info,
  MapPin,
  Route,
  Truck,
  XCircle,
} from "lucide-react";
import {
  confirmLandfillDelivery,
  reportStopIssue,
  updateStopOutcome,
  useDemoState,
} from "../../services/store";
import {
  getActiveAssignment,
  getCollectionHistoryRows,
  getCurrentUser,
  getDriverName,
  getDriverProfileForUser,
  getRoutePlanForTask,
  getRouteProgress,
  getRouteStops,
  getTaskShift,
  getTruckTelemetry,
  getZone,
} from "../../services/derived";
import { PageHeader } from "../../components/layout/PageHeader";
import { Button } from "../../components/ui/Button";
import { Badge, DemoBadge, DemoTelemetryBadge } from "../../components/ui/Badge";
import { EmptyState, ProgressBar } from "../../components/ui/Basic";
import { Modal } from "../../components/ui/Overlay";
import { FormError } from "../../components/ui/Form";
import { OperationalMap } from "../../components/maps/OperationalMap";
import { useToast } from "../../components/feedback/Toast";
import {
  collectionOutcomeLabels,
  collectionOutcomeTones,
  taskStatusLabels,
  taskStatusTones,
  unitLabels,
  vehicleTypeLabels,
} from "../../utils/status";
import { formatDateTime, formatTime } from "../../utils/format";
import { cn } from "../../utils/cn";
import {
  buildRouteMap,
  buildStopRows,
  EMPTY_MAP_DATA,
  ProofPicker,
  stopStatusText,
  stopStatusTone,
} from "./monitoring-helpers";

type OutcomeAction = "completed" | "incomplete" | "missed";

const ISSUE_TYPES = [
  "Blocked access",
  "Container damaged",
  "Overflowing beyond capacity",
  "Site locked",
  "Safety hazard",
  "Other",
];

const OUTCOME_META: Record<
  OutcomeAction,
  { title: string; button: string; info: string; noteLabel: string; placeholder: string; noteRequired: boolean; variant: "primary" | "amber" | "danger" }
> = {
  completed: {
    title: "Mark stop Completed",
    button: "Save Completed outcome",
    info: "Completed means ALL waste at this stop was collected. The marker turns green, progress updates immediately and the supervisor sees the change. A completion does not guarantee the site stays clean.",
    noteLabel: "Note (optional)",
    placeholder: "e.g. Full skip collected and the bay was swept.",
    noteRequired: false,
    variant: "primary",
  },
  incomplete: {
    title: "Mark stop Incomplete",
    button: "Save Incomplete outcome",
    info: "Incomplete means only PART of the waste was collected. Add a short note so the supervisor can plan a return. The stop stays visible for follow-up.",
    noteLabel: "What was left behind? (required)",
    placeholder: "e.g. One trolley left — access blocked by a parked handcart.",
    noteRequired: true,
    variant: "amber",
  },
  missed: {
    title: "Mark stop Missed",
    button: "Save Missed outcome",
    info: "Missed means the driver could not reach the point and collected NOTHING. Add a short note. The supervisor sees a missed stop for follow-up.",
    noteLabel: "Why was the stop missed? (required)",
    placeholder: "e.g. Street locked for a procession; no access possible.",
    noteRequired: true,
    variant: "danger",
  },
};

const DRIVER_LEGEND: Array<{ label: string; dotClass: string; ring?: boolean }> = [
  { label: "Pending", dotClass: "bg-amber-500" },
  { label: "Completed", dotClass: "bg-emerald-500" },
  { label: "Incomplete", dotClass: "bg-sky-500" },
  { label: "Missed", dotClass: "bg-red-500" },
  { label: "Delayed flag", dotClass: "bg-orange-500" },
  { label: "Start", dotClass: "bg-white", ring: true },
  { label: "Landfill (final)", dotClass: "bg-amber-400" },
];

export default function DriverMonitoring() {
  const state = useDemoState();
  const toast = useToast();
  const currentUser = getCurrentUser(state);
  const profile = getDriverProfileForUser(state, currentUser?.userId);

  const [driverTaskId, setDriverTaskId] = useState<string | null>(null);
  const [driverStopId, setDriverStopId] = useState<string | null>(null);

  const [outcomeAction, setOutcomeAction] = useState<OutcomeAction | null>(null);
  const [outcomeNote, setOutcomeNote] = useState("");
  const [outcomeLoad, setOutcomeLoad] = useState("");
  const [outcomePhoto, setOutcomePhoto] = useState<string | null>(null);
  const [outcomeError, setOutcomeError] = useState<string | null>(null);

  const [issueOpen, setIssueOpen] = useState(false);
  const [issueType, setIssueType] = useState(ISSUE_TYPES[0]);
  const [issueNote, setIssueNote] = useState("");
  const [issuePhoto, setIssuePhoto] = useState<string | null>(null);
  const [issueMarkMissed, setIssueMarkMissed] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);

  const openAssignments = useMemo(() => {
    const map = new Map<string, string>();
    state.taskAssignments
      .filter((a) => ["assigned", "active"].includes(a.assignmentStatus) && a.driverId === profile?.driverId)
      .forEach((a) => map.set(a.taskId, a.assignmentId));
    return map;
  }, [state.taskAssignments, profile?.driverId]);

  const activeTasks = useMemo(() => {
    return state.collectionTasks
      .filter((t) => ["assigned", "in_progress"].includes(t.taskStatus) && openAssignments.has(t.taskId))
      .sort((a, b) => new Date(a.scheduledFor ?? 0).getTime() - new Date(b.scheduledFor ?? 0).getTime());
  }, [state.collectionTasks, openAssignments]);

  const taskId =
    driverTaskId && activeTasks.some((t) => t.taskId === driverTaskId) ? driverTaskId : activeTasks[0]?.taskId ?? null;
  const task = activeTasks.find((t) => t.taskId === taskId) ?? null;

  const assignment = task ? getActiveAssignment(state, task.taskId) : undefined;
  const truck = assignment ? state.trucks.find((t) => t.truckId === assignment.truckId) : undefined;
  const routePlan = task ? getRoutePlanForTask(state, task.taskId) : undefined;
  const routeStops = getRouteStops(state, routePlan?.routePlanId);
  const landfillStop = routeStops.find((rs) => rs.stopType === "landfill");
  const progress = task ? getRouteProgress(state, task.taskId) : null;

  const rows = useMemo(() => (task ? buildStopRows(state, task.taskId) : []), [state, task]);
  const nextStop = rows.find((r) => r.status === "pending" || r.status === "in_progress") ?? null;
  const activeStopId =
    driverStopId && rows.some((r) => r.stop.taskStopId === driverStopId)
      ? driverStopId
      : nextStop?.stop.taskStopId ?? rows[0]?.stop.taskStopId ?? null;
  const selectedRow = rows.find((r) => r.stop.taskStopId === activeStopId) ?? null;
  const isNextStop = Boolean(selectedRow && nextStop && selectedRow.stop.taskStopId === nextStop.stop.taskStopId);

  const routeOpen = Boolean(routePlan && ["assigned", "in_progress"].includes(routePlan.routeStatus));
  const pendingCount = rows.filter((r) => r.status === "pending" || r.status === "in_progress").length;
  const resolvedCount = rows.length - pendingCount;
  const landfillConfirmed = Boolean(
    landfillStop?.stopStatus === "completed" || routePlan?.routeStatus === "completed",
  );
  const canConfirmLandfill = Boolean(
    task && routeOpen && rows.length > 0 && pendingCount === 0 && landfillStop && landfillStop.stopStatus !== "completed",
  );

  const mapData = useMemo(
    () => (task ? buildRouteMap(state, task, activeStopId, [task]) : EMPTY_MAP_DATA),
    [state, task, activeStopId],
  );

  const telemetry = truck ? getTruckTelemetry(state, truck.truckId) : undefined;
  const shift = task && profile ? getTaskShift(state, task, profile.driverId) : undefined;
  const driverHistory = useMemo(
    () => (profile ? getCollectionHistoryRows(state).filter((h) => h.record.driverId === profile.driverId).slice(0, 8) : []),
    [state, profile],
  );
  const selectedArea = selectedRow?.point?.areaId ? state.areas.find((a) => a.areaId === selectedRow.point?.areaId) : undefined;
  const selectedZone = selectedArea?.zoneId ? getZone(state, selectedArea.zoneId) : null;

  const openOutcome = (action: OutcomeAction) => {
    if (!selectedRow || !routeOpen) return;
    setOutcomeAction(action);
    setOutcomeNote("");
    setOutcomePhoto(null);
    setOutcomeError(null);
    setOutcomeLoad(
      action === "completed" && selectedRow.stop.expectedLoadValue !== null
        ? String(selectedRow.stop.expectedLoadValue)
        : "",
    );
  };

  const handleSubmitOutcome = () => {
    if (!task || !selectedRow || !outcomeAction) return;
    const meta = OUTCOME_META[outcomeAction];
    const note = outcomeNote.trim();
    if (meta.noteRequired && note.length < 3) {
      setOutcomeError("Add a short note explaining why the stop was not completed (at least 3 characters).");
      return;
    }
    let collectedLoadValue: number | null = null;
    if (outcomeAction !== "missed" && outcomeLoad.trim() !== "") {
      const parsed = Number(outcomeLoad);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setOutcomeError("Collected load must be zero or greater, or left blank if unknown.");
        return;
      }
      collectedLoadValue = parsed;
    }
    const stop = selectedRow.stop;
    const nextPending =
      rows.find(
        (r) =>
          r.stop.taskStopId !== stop.taskStopId && (r.status === "pending" || r.status === "in_progress"),
      )?.stop.taskStopId ?? stop.taskStopId;
    try {
      updateStopOutcome(task.taskId, stop.taskStopId, outcomeAction, {
        note,
        proofPhoto: outcomePhoto,
        collectedLoadValue: outcomeAction === "missed" ? null : collectedLoadValue,
      });
      setOutcomeAction(null);
      setDriverStopId(nextPending);
      toast.success(
        `Stop marked ${outcomeAction === "completed" ? "Completed" : outcomeAction === "incomplete" ? "Incomplete" : "Missed"}`,
        `${selectedRow.point?.name ?? "Stop"}: outcome saved and persisted. ${task.taskReference} progress and the map marker updated for the supervisor.`,
      );
    } catch (error) {
      setOutcomeError(error instanceof Error ? error.message : "Could not save the stop outcome.");
    }
  };

  const openIssue = () => {
    if (!selectedRow || !routeOpen) return;
    setIssueOpen(true);
    setIssueType(ISSUE_TYPES[0]);
    setIssueNote("");
    setIssuePhoto(null);
    setIssueMarkMissed(false);
    setIssueError(null);
  };

  const handleSubmitIssue = () => {
    if (!task || !selectedRow) return;
    const note = issueNote.trim();
    if (note.length < 5) {
      setIssueError("Add a short note about the issue (at least 5 characters).");
      return;
    }
    const stop = selectedRow.stop;
    const nextPending =
      rows.find(
        (r) =>
          r.stop.taskStopId !== stop.taskStopId && (r.status === "pending" || r.status === "in_progress"),
      )?.stop.taskStopId ?? stop.taskStopId;
    try {
      reportStopIssue(task.taskId, stop.taskStopId, {
        issueType,
        note,
        proofPhoto: issuePhoto,
        markMissed: issueMarkMissed,
      });
      setIssueOpen(false);
      if (issueMarkMissed) setDriverStopId(nextPending);
      toast.success(
        issueMarkMissed ? "Issue reported — stop marked Missed" : "Issue reported — delay flag set",
        issueMarkMissed
          ? `${stop.taskStopId ? selectedRow.point?.name ?? "Stop" : "Stop"}: no waste collected. Saved as Missed with issue type “${issueType}”.`
          : `${selectedRow.point?.name ?? "Stop"}: the stop remains Pending and is flagged Delayed for the supervisor.`,
      );
    } catch (error) {
      setIssueError(error instanceof Error ? error.message : "Could not report the issue.");
    }
  };

  const handleConfirmLandfill = () => {
    if (!task) return;
    try {
      confirmLandfillDelivery(task.taskId);
      toast.success(
        "Landfill delivery confirmed",
        `${task.taskReference} closed at ${landfillStop?.name ?? "the landfill"}. All stop outcomes are saved in collection history.`,
      );
    } catch (error) {
      toast.error("Landfill confirmation blocked", error instanceof Error ? error.message : "Try again.");
    }
  };

  const activeTaskOptions = activeTasks.map((t) => ({ value: t.taskId, label: t.taskReference }));

  return (
    <>
      <PageHeader
        moduleNo="09"
        title="Collection Monitoring"
        description="Driver route view: follow the ordered stops, mark each stop Completed, Incomplete or Missed, report issues, then confirm delivery at the landfill. Saved outcomes persist in this browser."
        meta={
          <>
            <DemoBadge />
            <DemoTelemetryBadge />
            <Badge tone="teal" dot>DRIVER VIEW</Badge>
          </>
        }
      />

      {!profile ? (
        <div className="card p-5">
          <EmptyState
            icon={Truck}
            title="No driver profile is linked to this account"
            text="Sign in with the Driver demo account (Imran Ali) or reset the demo data from the user menu."
          />
        </div>
      ) : !task ? (
        <div className="card mb-4 p-5">
          <EmptyState
            icon={Route}
            title="No active route assigned"
            text="When a supervisor assigns a confirmed route to you, the ordered stops, map and quick actions appear here. Your last saved outcomes remain in the history below."
          />
        </div>
      ) : (() => {
        const status = progress?.landfillStatus ?? "none";
        return (
          <>
            {/* Route hero */}
            <section className="card mb-4 overflow-hidden">
              <div className="flex flex-wrap items-start justify-between gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="teal" dot>{task.taskReference}</Badge>
                    <Badge tone={taskStatusTones[task.taskStatus]} dot>{taskStatusLabels[task.taskStatus]}</Badge>
                    {routePlan ? (
                      <Badge tone={routeOpen ? "blue" : "slate"} dot>
                        Route: {routePlan.routeStatus === "assigned" ? "Confirmed & sent" : routePlan.routeStatus === "in_progress" ? "In progress" : routePlan.routeStatus === "completed" ? "Completed" : routePlan.routeStatus}
                      </Badge>
                    ) : (
                      <Badge tone="amber" dot>Route not confirmed</Badge>
                    )}
                    {activeTasks.length > 1 ? (
                      <select
                        value={task.taskId}
                        onChange={(e) => {
                          setDriverTaskId(e.target.value);
                          setDriverStopId(null);
                        }}
                        aria-label="Choose assigned route"
                        className="select select-sm h-7 w-auto text-[10.5px] font-bold"
                      >
                        {activeTaskOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    ) : null}
                  </div>
                  <h2 className="mt-2 font-display text-[19px] font-extrabold leading-tight text-ink-950">{task.taskTitle}</h2>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <Truck size={13} className="text-slate-400" aria-hidden="true" />
                      <strong className="font-bold text-ink-950">{truck?.vehicleCode ?? "No truck"}</strong> {truck ? `· ${vehicleTypeLabels[truck.vehicleType]}` : ""}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Info size={12} className="text-slate-400" aria-hidden="true" />
                      Driver: <strong className="font-bold text-ink-950">{getDriverName(state, profile.driverId)}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock size={12} className="text-slate-400" aria-hidden="true" />
                      {shift
                        ? `Shift ${formatTime(shift.startTime)}–${formatTime(shift.endTime)}${shift.plannedHours !== null ? ` (${shift.plannedHours} h)` : ""}`
                        : task.scheduledFor
                          ? `Scheduled ${formatDateTime(task.scheduledFor)}`
                          : "No shift linked"}
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Shift cap: {state.policies.maxShiftHours} h (configurable CDA note)</span>
                    <span className="text-[10px] text-slate-300" aria-hidden="true">·</span>
                    <span className="text-[10px] text-slate-500">Day start {state.policies.operationalDayStart}</span>
                  </div>
                </div>
                <div className="w-full max-w-[230px] rounded-2xl border border-brand-200/70 bg-brand-50/50 p-3">
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-brand-800">Route progress</p>
                      <p className="mt-1 font-display text-2xl font-extrabold leading-none text-ink-950">
                        {resolvedCount} <span className="text-xs font-semibold text-slate-500">/ {rows.length} stops</span>
                      </p>
                    </div>
                    <span className="text-[11px] font-extrabold text-brand-800">{progress?.progressPct ?? 0}%</span>
                  </div>
                  <ProgressBar value={progress?.progressPct ?? 0} tone={pendingCount === 0 ? "emerald" : "teal"} className="mt-2" label="Driver route progress" />
                  <p className="mt-2 text-[10px] leading-4 text-slate-600">
                    {nextStop
                      ? `Next stop: ${nextStop.point?.name ?? "Stop"} (stop ${nextStop.seq})`
                      : landfillConfirmed
                        ? "Route closed at the landfill."
                        : "All stops have an outcome — proceed to the landfill."}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-100 bg-sky-50/60 px-4 py-2.5 text-[10.5px] text-sky-900">
                <DemoTelemetryBadge />
                <span className="inline-flex items-center gap-1.5">
                  <Gauge size={12} aria-hidden="true" />
                  {telemetry ? `${telemetry.speedKmh ?? "—"} km/h · ${telemetry.odometerKm !== null ? `${telemetry.odometerKm.toLocaleString("en-GB")} km` : "—"} odometer · updated ${formatTime(telemetry.recordedAt)}` : "No demo telemetry for this truck"}
                </span>
                <span className="ml-auto text-[9.5px] text-sky-800/70">Sample truck values only — no live GPS feed is connected.</span>
              </div>
            </section>

            {!routeOpen ? (
              <div className="mb-4 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50/80 px-3.5 py-3 text-[11.5px] leading-5 text-amber-900">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  <strong className="font-bold">Stop actions are locked until the supervisor confirms and sends the route.</strong>{" "}
                  {routePlan ? `Current route status: ${routePlan.routeStatus}.` : "No confirmed route plan exists for this task yet."} You can still
                  review the stop list and map.
                </span>
              </div>
            ) : null}

            <div className="mb-4 grid items-start gap-4 xl:grid-cols-[1.15fr_0.85fr]">
              {/* Left column: map + landfill */}
              <div className="space-y-4">
                <section className="card overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
                    <div>
                      <h2 className="text-sm font-extrabold text-ink-950">Assigned route map</h2>
                      <p className="mt-0.5 text-[10.5px] text-slate-500">
                        {task.taskReference} · {landfillStop ? `numbered stops, start and final landfill` : "numbered collection stops"} · click a stop pin to select it
                      </p>
                    </div>
                    <DemoTelemetryBadge />
                  </div>
                  <div className="p-2.5">
                    <OperationalMap
                      markers={mapData.markers}
                      polylines={mapData.polylines}
                      height={300}
                      fitKey={mapData.fitKey}
                      fitToMarkers={mapData.markers.length > 0}
                      selectedMarkerId={activeStopId ? `stop-${activeStopId}` : undefined}
                      onMarkerClick={(markerId) => {
                        if (markerId.startsWith("stop-")) setDriverStopId(markerId.slice("stop-".length));
                      }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 bg-slate-50/60 px-4 py-2">
                    {DRIVER_LEGEND.map((item) => (
                      <span key={item.label} className="inline-flex items-center gap-1.5 text-[9.5px] font-medium text-slate-600">
                        <span className={cn("h-2 w-2 rounded-full", item.dotClass, item.ring && "ring-1 ring-slate-400")} aria-hidden="true" />
                        {item.label}
                      </span>
                    ))}
                    <span className="ml-auto hidden text-[9.5px] text-slate-400 lg:inline">Every pin shows its status as text</span>
                  </div>
                </section>

                <section className="card overflow-hidden">
                  <div className="flex flex-wrap items-start justify-between gap-3 p-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="amber" dot>FINAL DESTINATION</Badge>
                        <Badge tone="slate">Facility type: landfill</Badge>
                        {landfillConfirmed ? <Badge tone="emerald" icon={CheckCircle2}>Landfill delivery confirmed</Badge> : null}
                      </div>
                      <h2 className="mt-2 flex items-center gap-1.5 font-display text-base font-extrabold leading-tight text-ink-950">
                        <MapPin size={16} className="shrink-0 text-amber-500" aria-hidden="true" />
                        {landfillStop?.name ?? "Landfill destination"}
                      </h2>
                      <p className="mt-1 text-[11px] leading-4 text-slate-600">
                        The route must end at a facility typed <strong className="font-bold">landfill</strong> after the final collection stop. The landfill is never an
                        ordinary collection point. Operations inside the landfill are outside project scope.
                      </p>
                    </div>
                    <div className="flex w-full max-w-[220px] flex-col gap-1.5">
                      {landfillConfirmed ? (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-[11px] font-semibold leading-4 text-emerald-900">
                          Delivery confirmed{landfillStop?.actualDeparture ? ` at ${formatTime(landfillStop.actualDeparture)}` : ""}. The route is closed and saved in history.
                        </div>
                      ) : (
                        <Button
                          variant="primary"
                          icon={CheckCircle2}
                          onClick={handleConfirmLandfill}
                          disabled={!canConfirmLandfill}
                          fullWidth
                        >
                          Confirm landfill delivery
                        </Button>
                      )}
                      <p className="text-[10px] leading-4 text-slate-500">
                        {landfillConfirmed
                          ? "No more stop outcomes can be recorded for this closed task."
                          : !routeOpen
                            ? "Waiting for the supervisor to confirm the route."
                            : pendingCount > 0
                              ? `Record an outcome for every collection stop first (${pendingCount} still pending).`
                              : "All collection stops have an outcome. Confirm after you arrive at the landfill."}
                      </p>
                    </div>
                  </div>
                </section>
              </div>

              {/* Right column: selected stop + stop list */}
              <div className="space-y-4">
                <section className="card overflow-hidden">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
                    <h2 className="text-sm font-extrabold text-ink-950">Selected stop</h2>
                    {isNextStop ? <Badge tone="teal" dot>NEXT STOP</Badge> : <span className="text-[10px] text-slate-400">Tap any stop below to switch</span>}
                  </div>
                  {!selectedRow ? (
                    <div className="p-4">
                      <EmptyState icon={MapPin} title="No stop selected" text="This route has no collection stops yet. Ask the supervisor to check the task." compact />
                    </div>
                  ) : (
                    <div className="p-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-lg bg-ink-900 px-1.5 text-[10.5px] font-extrabold text-white">
                          Stop {selectedRow.seq}
                        </span>
                        <Badge tone={stopStatusTone(selectedRow.status)} dot>{stopStatusText(selectedRow.status)}</Badge>
                        {selectedRow.stop.delayFlag ? <Badge tone="amber" icon={Clock}>Delayed flag</Badge> : null}
                        {selectedRow.stop.issueType ? <Badge tone="slate">{selectedRow.stop.issueType}</Badge> : null}
                      </div>
                      <h3 className="mt-2 font-display text-lg font-extrabold leading-tight text-ink-950">
                        {selectedRow.point?.name ?? "Collection point"}
                      </h3>
                      <p className="mt-1 text-[11px] leading-4 text-slate-500">
                        {selectedRow.point?.pointCode ?? "No code"} · {selectedArea?.name ?? "Unassigned area"} · {selectedZone?.name ?? "No zone"}
                        {selectedRow.point?.addressOrLandmark ? ` · ${selectedRow.point.addressOrLandmark}` : ""}
                      </p>
                      <div className="mt-2.5 grid grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-xl bg-slate-50 px-2.5 py-2">
                          <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Expected load (demo)</p>
                          <p className="mt-0.5 font-bold text-ink-950">
                            {selectedRow.stop.expectedLoadValue !== null && selectedRow.stop.expectedLoadUnit
                              ? `${selectedRow.stop.expectedLoadValue} ${unitLabels[selectedRow.stop.expectedLoadUnit]}`
                              : "Load missing — check required"}
                          </p>
                        </div>
                        <div className="rounded-xl bg-slate-50 px-2.5 py-2">
                          <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Last update</p>
                          <p className="mt-0.5 font-bold text-ink-950">
                            {selectedRow.updatedAt ? formatDateTime(selectedRow.updatedAt) : "No outcome recorded yet"}
                          </p>
                        </div>
                      </div>
                      {selectedRow.stop.notes ? (
                        <p className="mt-2.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[10.5px] leading-4 text-slate-600">
                          <span className="font-bold text-slate-700">Latest note:</span> {selectedRow.stop.notes}
                        </p>
                      ) : null}
                      {selectedRow.records[0]?.proofPhoto ? (
                        <div className="mt-2 flex items-center gap-2">
                          <img src={selectedRow.records[0].proofPhoto} alt="Saved proof for this stop" className="h-11 w-16 rounded-lg border border-slate-200 object-cover" />
                          <span className="text-[10px] text-slate-500">Saved proof photo · local demo preview</span>
                        </div>
                      ) : null}

                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <Button variant="primary" size="sm" icon={CheckCircle2} onClick={() => openOutcome("completed")} disabled={!routeOpen}>
                          Completed
                        </Button>
                        <Button variant="amber" size="sm" icon={AlertTriangle} onClick={() => openOutcome("incomplete")} disabled={!routeOpen}>
                          Incomplete
                        </Button>
                        <Button variant="outlineDanger" size="sm" icon={XCircle} onClick={() => openOutcome("missed")} disabled={!routeOpen}>
                          Missed
                        </Button>
                        <Button variant="secondary" size="sm" icon={Flag} onClick={openIssue} disabled={!routeOpen}>
                          Report issue
                        </Button>
                      </div>
                      <p className="mt-2 text-[10px] leading-4 text-slate-500">
                        <strong className="font-semibold text-slate-600">Completed</strong> = all waste collected ·{" "}
                        <strong className="font-semibold text-slate-600">Incomplete</strong> = part collected ·{" "}
                        <strong className="font-semibold text-slate-600">Missed</strong> = nothing collected. Each action saves immediately; you do not need to reopen the route.
                      </p>
                      {selectedRow.status !== "pending" && selectedRow.status !== "in_progress" && routeOpen ? (
                        <p className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[10px] leading-4 text-slate-500">
                          <Info size={11} className="mt-0.5 shrink-0" aria-hidden="true" />
                          Outcome saved: {stopStatusText(selectedRow.status)}. You can record a corrected outcome until landfill delivery is confirmed.
                        </p>
                      ) : null}
                    </div>
                  )}
                </section>

                <section className="card overflow-hidden">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
                    <div>
                      <h2 className="text-sm font-extrabold text-ink-950">Route stops</h2>
                      <p className="mt-0.5 text-[10.5px] text-slate-500">Ordered stop list · {resolvedCount} of {rows.length} outcomes recorded</p>
                    </div>
                    <Badge tone={pendingCount === 0 ? "emerald" : "amber"} dot>
                      {pendingCount === 0 ? "All stops recorded" : `${pendingCount} pending`}
                    </Badge>
                  </div>
                  <div className="scroll-thin max-h-[264px] space-y-1.5 overflow-y-auto p-2.5">
                    {rows.map((row) => {
                      const rowSelected = row.stop.taskStopId === activeStopId;
                      const rowNext = nextStop?.stop.taskStopId === row.stop.taskStopId;
                      return (
                        <button
                          key={row.stop.taskStopId}
                          type="button"
                          onClick={() => setDriverStopId(row.stop.taskStopId)}
                          aria-pressed={rowSelected}
                          className={cn(
                            "flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                            rowSelected
                              ? "border-brand-500 bg-brand-50/60 ring-1 ring-brand-500"
                              : "border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50/60",
                          )}
                        >
                          <span className={cn("mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[10.5px] font-extrabold", rowSelected ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600")}>
                            {row.seq}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                              <span className="truncate text-[11.5px] font-extrabold text-ink-950">{row.point?.name ?? "Collection point"}</span>
                              <Badge tone={stopStatusTone(row.status)} dot className="!shrink-0 !px-1.5 !py-0.5 !text-[9px]">
                                {stopStatusText(row.status)}
                              </Badge>
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] text-slate-500">
                              <span>
                                {row.stop.expectedLoadValue !== null && row.stop.expectedLoadUnit
                                  ? `${row.stop.expectedLoadValue} ${unitLabels[row.stop.expectedLoadUnit]}`
                                  : "Load missing"}
                              </span>
                              {row.stop.delayFlag ? <span className="font-semibold text-amber-700">Delayed flag</span> : null}
                              {row.stop.issueType ? <span className="truncate">{row.stop.issueType}</span> : null}
                              {rowNext ? <span className="font-semibold text-brand-700">Next stop</span> : null}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {pendingCount === 0 && !landfillConfirmed ? (
                    <p className="border-t border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-[10.5px] font-semibold leading-4 text-emerald-900">
                      Every collection stop has an outcome. Continue to the landfill and confirm delivery to close the route.
                      {rows.some((r) => r.status === "incomplete" || r.status === "missed")
                        ? " Incomplete or missed stops stay on record for supervisor follow-up."
                        : ""}
                    </p>
                  ) : null}
                </section>
              </div>
            </div>
          </>
        );
      })()}

      {/* Driver outcome history */}
      {profile ? (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-ink-950">
                <History size={15} className="text-brand-600" aria-hidden="true" />
                My recent outcomes
              </h2>
              <p className="mt-0.5 text-[10.5px] text-slate-500">
                Saved stop outcomes become collection history for monitoring, reports and future priority estimates. They stay after sign-out and refresh.
              </p>
            </div>
            <Badge tone="slate" dot>{driverHistory.length} record{driverHistory.length === 1 ? "" : "s"}</Badge>
          </div>
          {driverHistory.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={History}
                title="No stop outcomes recorded yet"
                text="After you save a Completed, Incomplete or Missed outcome, it appears here with its time and note."
                compact
              />
            </div>
          ) : (
            <div className="scroll-thin max-h-[230px] overflow-auto">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
                  <tr className="table-head">
                    <th scope="col" className="px-4 py-2">Recorded</th>
                    <th scope="col" className="px-3 py-2">Collection point</th>
                    <th scope="col" className="px-3 py-2">Task / truck</th>
                    <th scope="col" className="px-3 py-2">Outcome</th>
                    <th scope="col" className="px-3 py-2">Note / proof</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {driverHistory.map((row) => (
                    <tr key={row.record.collectionRecordId} className="align-top text-[11px] hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-2 text-[10.5px] text-slate-500">{formatDateTime(row.recordedAt)}</td>
                      <td className="px-3 py-2">
                        <span className="block max-w-[200px] truncate text-[11px] font-bold text-ink-950">{row.pointName}</span>
                        <span className="mt-0.5 block max-w-[200px] truncate text-[9.5px] text-slate-500">{row.areaName ?? "Unassigned area"} · {row.zoneName ?? "No zone"}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-[10px] text-slate-600">
                        <span className="font-mono font-semibold">{row.taskReference}</span> · {row.truckCode}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={collectionOutcomeTones[row.outcome]} dot className="!text-[9.5px]">
                          {collectionOutcomeLabels[row.outcome]}
                        </Badge>
                      </td>
                      <td className="px-3 py-2">
                        <span className="flex max-w-[300px] items-start gap-1.5 text-[10px] leading-4 text-slate-600">
                          {row.record.proofPhoto ? (
                            <img src={row.record.proofPhoto} alt="Saved proof" className="h-7 w-9 shrink-0 rounded-md border border-slate-200 object-cover" />
                          ) : null}
                          <span className="line-clamp-2">{row.record.notes ?? row.record.issueType ?? "No note recorded"}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {/* Outcome modal */}
      <Modal
        open={Boolean(outcomeAction && selectedRow)}
        onClose={() => setOutcomeAction(null)}
        title={outcomeAction ? OUTCOME_META[outcomeAction].title : "Record stop outcome"}
        description={
          task && selectedRow
            ? `${task.taskReference} · stop ${selectedRow.seq} · ${selectedRow.point?.name ?? "Collection point"}`
            : undefined
        }
        size="md"
        icon={
          outcomeAction === "completed" ? (
            <CheckCircle2 size={18} aria-hidden="true" />
          ) : outcomeAction === "incomplete" ? (
            <AlertTriangle size={18} aria-hidden="true" />
          ) : (
            <XCircle size={18} aria-hidden="true" />
          )
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setOutcomeAction(null)}>Cancel</Button>
            <Button
              variant={outcomeAction ? OUTCOME_META[outcomeAction].variant : "primary"}
              icon={outcomeAction === "completed" ? CheckCircle2 : outcomeAction === "incomplete" ? AlertTriangle : XCircle}
              onClick={handleSubmitOutcome}
            >
              {outcomeAction ? OUTCOME_META[outcomeAction].button : "Save outcome"}
            </Button>
          </>
        }
      >
        {outcomeAction && selectedRow ? (
          <div className="space-y-3.5">
            <FormError message={outcomeError ?? undefined} />
            <div
              className={cn(
                "rounded-2xl border px-3.5 py-3 text-[11.5px] leading-5",
                outcomeAction === "completed" && "border-emerald-200 bg-emerald-50/70 text-emerald-900",
                outcomeAction === "incomplete" && "border-amber-200 bg-amber-50/70 text-amber-900",
                outcomeAction === "missed" && "border-red-200 bg-red-50/70 text-red-900",
              )}
            >
              <p className="flex items-start gap-2">
                <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{OUTCOME_META[outcomeAction].info}</span>
              </p>
            </div>

            <div>
              <label htmlFor="driver-outcome-note" className="label">
                {OUTCOME_META[outcomeAction].noteLabel}
                {OUTCOME_META[outcomeAction].noteRequired ? <span className="ml-0.5 text-red-500" aria-hidden="true">*</span> : null}
              </label>
              <textarea
                id="driver-outcome-note"
                rows={3}
                value={outcomeNote}
                onChange={(e) => {
                  setOutcomeNote(e.target.value);
                  if (outcomeError) setOutcomeError(null);
                }}
                placeholder={OUTCOME_META[outcomeAction].placeholder}
                className={cn(
                  "input resize-none",
                  outcomeError && OUTCOME_META[outcomeAction].noteRequired && outcomeNote.trim().length < 3 && "input-error",
                )}
                autoFocus
              />
              <p className="mt-1 text-[10px] leading-4 text-slate-500">
                {OUTCOME_META[outcomeAction].noteRequired
                  ? "A short note of at least 3 characters is required for Incomplete and Missed outcomes."
                  : "Optional. The note is saved with the collection record and is visible to the supervisor."}
              </p>
            </div>

            {outcomeAction !== "missed" ? (
              <div>
                <label htmlFor="driver-collected-load" className="label">
                  Collected load ({
                    selectedRow.stop.expectedLoadUnit ? unitLabels[selectedRow.stop.expectedLoadUnit] : "m³"
                  }) <span className="font-normal text-slate-400">— optional</span>
                </label>
                <input
                  id="driver-collected-load"
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  value={outcomeLoad}
                  onChange={(e) => {
                    setOutcomeLoad(e.target.value);
                    if (outcomeError) setOutcomeError(null);
                  }}
                  placeholder="e.g. 4.5"
                  className="input"
                />
                <p className="mt-1 text-[10px] leading-4 text-slate-500">
                  Demo value only. Leave blank if unknown; no weight is invented. Expected load for this stop:{" "}
                  {selectedRow.stop.expectedLoadValue !== null && selectedRow.stop.expectedLoadUnit
                    ? `${selectedRow.stop.expectedLoadValue} ${unitLabels[selectedRow.stop.expectedLoadUnit]}`
                    : "not recorded"}.
                </p>
              </div>
            ) : null}

            <ProofPicker value={outcomePhoto} onChange={setOutcomePhoto} label="Before / after proof photo (optional)" />

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-[10.5px] leading-4 text-slate-500">
             Stop status before this action: <strong className="font-semibold text-slate-700">{stopStatusText(selectedRow.status)}</strong>. Saving updates the map
              marker, the stop list and the supervisor view. {selectedRow.stop.delayFlag ? "A delay flag stays visible even after an outcome is saved." : ""}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Issue report modal */}
      <Modal
        open={Boolean(issueOpen && selectedRow)}
        onClose={() => setIssueOpen(false)}
        title="Report stop issue"
        description={
          task && selectedRow
            ? `${task.taskReference} · stop ${selectedRow.seq} · ${selectedRow.point?.name ?? "Collection point"}`
            : undefined
        }
        size="md"
        icon={<Flag size={18} aria-hidden="true" />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setIssueOpen(false)}>Cancel</Button>
            <Button
              variant={issueMarkMissed ? "danger" : "amber"}
              icon={Flag}
              onClick={handleSubmitIssue}
            >
              {issueMarkMissed ? "Save as Missed with issue" : "Report issue"}
            </Button>
          </>
        }
      >
        <div className="space-y-3.5">
          <FormError message={issueError ?? undefined} />
          <div className="rounded-2xl border border-sky-200 bg-sky-50/70 px-3.5 py-3 text-[11.5px] leading-5 text-sky-900">
            <p className="flex items-start gap-2">
              <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                Reporting an issue without marking the stop Missed keeps the stop Pending and flags it <strong className="font-bold">Delayed</strong> for the
                supervisor. A delay flag is not a successful collection outcome. Tick the box below only when no waste was collected.
              </span>
            </p>
          </div>

          <div>
            <label htmlFor="driver-issue-type" className="label">Issue type <span className="text-red-500" aria-hidden="true">*</span></label>
            <select
              id="driver-issue-type"
              value={issueType}
              onChange={(e) => {
                setIssueType(e.target.value);
                if (issueError) setIssueError(null);
              }}
              className="select"
            >
              {ISSUE_TYPES.map((type) => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="driver-issue-note" className="label">Short note <span className="text-red-500" aria-hidden="true">*</span></label>
            <textarea
              id="driver-issue-note"
              rows={3}
              value={issueNote}
              onChange={(e) => {
                setIssueNote(e.target.value);
                if (issueError) setIssueError(null);
              }}
              placeholder="e.g. Lane blocked by a parked truck; container cannot be reached safely."
              className={cn("input resize-none", issueError && issueNote.trim().length < 5 && "input-error")}
              autoFocus
            />
            <p className="mt-1 text-[10px] leading-4 text-slate-500">At least 5 characters. The supervisor is notified in the demo with this note and issue type.</p>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[11.5px] leading-4 text-slate-600">
            <input
              type="checkbox"
              checked={issueMarkMissed}
              onChange={(e) => setIssueMarkMissed(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-brand-600"
            />
            <span>
              Mark this stop as <strong className="font-semibold text-ink-950">Missed</strong> — I could not reach the point and collected nothing.
              <span className="mt-0.5 block text-[10px] leading-4 text-slate-500">Leave unticked if the stop should stay Pending with a Delayed flag.</span>
            </span>
          </label>

          <ProofPicker value={issuePhoto} onChange={setIssuePhoto} label="Issue photo (optional)" />
        </div>
      </Modal>
    </>
  );
}
