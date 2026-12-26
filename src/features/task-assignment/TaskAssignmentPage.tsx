import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock,
  Info,
  ListChecks,
  MapPin,
  Plus,
  RotateCcw,
  Route,
  Search,
  Truck,
  UserRound,
} from "lucide-react";
import type { CollectionTask, LoadUnit, VehicleType } from "../../types/domain";
import { assignTask, createTask, useDemoState, type TaskStopInput } from "../../services/store";
import {
  driverHasShiftCovering,
  getActiveAssignment,
  getAssessmentForPoint,
  getCurrentTruckForDriver,
  getCurrentUser,
  getDriverName,
  getLatestAssignment,
  getPriorityPointOrder,
  getTaskArea,
  getTaskShift,
  getZone,
  getPointZone,
  isDriverFree,
  isTruckFreeForTask,
  sumExpectedLoads,
} from "../../services/derived";
import { DEMO_DATE } from "../../data/constants";
import { PageHeader, RoleNotice } from "../../components/layout/PageHeader";
import { Button } from "../../components/ui/Button";
import { Badge, DemoBadge } from "../../components/ui/Badge";
import { EmptyState, Segmented } from "../../components/ui/Basic";
import { FormError } from "../../components/ui/Form";
import { useToast } from "../../components/feedback/Toast";
import {
  ownerLabels,
  priorityLabels,
  priorityTones,
  roleLabels,
  taskStatusLabels,
  taskStatusTones,
  unitLabels,
  vehicleTypeLabels,
} from "../../utils/status";
import { getTruckOwnerType } from "../../services/derived";
import { formatDateTime, formatShortDate, formatTime } from "../../utils/format";
import { cn } from "../../utils/cn";

type PriorityChoice = "high" | "medium" | "low";
type ShiftChoice = "morning" | "afternoon";
type QueueFilter = "all" | "pending" | "active" | "closed";

const SHIFT_START: Record<ShiftChoice, string> = { morning: "07:00", afternoon: "13:00" };

const VEHICLE_TYPES = Object.entries(vehicleTypeLabels) as Array<[VehicleType, string]>;

function shiftChoiceOf(scheduledFor: string | null): ShiftChoice {
  if (!scheduledFor) return "morning";
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Karachi" }).format(new Date(scheduledFor)),
  );
  return hour >= 12 ? "afternoon" : "morning";
}

export default function TaskAssignmentPage() {
  const state = useDemoState();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const currentUser = getCurrentUser(state);
  const canPlan = Boolean(currentUser && ["supervisor", "admin"].includes(currentUser.role));

  /* Stage 1 + 2 draft state. The AI Prioritization hand-off can preselect one point. */
  const [selectedPointIds, setSelectedPointIds] = useState<string[]>(() => {
    const pid = searchParams.get("pointId");
    return pid && state.collectionPoints.some((p) => p.pointId === pid) ? [pid] : [];
  });
  const [selectedReportIds, setSelectedReportIds] = useState<string[]>([]);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDate, setTaskDate] = useState(DEMO_DATE);
  const [taskShift, setTaskShift] = useState<ShiftChoice>("morning");
  const [areaId, setAreaId] = useState("");
  const [priorityLevel, setPriorityLevel] = useState<PriorityChoice>(() => {
    const pid = searchParams.get("pointId");
    const level = pid ? getAssessmentForPoint(state, pid)?.priorityLevel : null;
    return level === "high" || level === "low" || level === "medium" ? level : "medium";
  });
  const [priorityTouched, setPriorityTouched] = useState(false);
  const [taskNotes, setTaskNotes] = useState("");
  const [draftError, setDraftError] = useState<string | null>(null);

  /* Stage 3 state */
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(() => {
    const pending = state.collectionTasks
      .filter((t) => t.taskStatus === "pending")
      .sort((a, b) => new Date(a.scheduledFor ?? 0).getTime() - new Date(b.scheduledFor ?? 0).getTime());
    return pending[0]?.taskId ?? state.collectionTasks[0]?.taskId ?? null;
  });
  const [truckTypeFilter, setTruckTypeFilter] = useState<"all" | VehicleType>("all");
  const [capacityMin, setCapacityMin] = useState<"all" | "5" | "10" | "14">("all");
  const [assignTruckId, setAssignTruckId] = useState<string | null>(null);
  const [assignDriverId, setAssignDriverId] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);

  /* Queue state */
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("all");
  const [queueSearch, setQueueSearch] = useState("");

  const zoneById = useMemo(() => new Map(state.zones.map((z) => [z.zoneId, z])), [state.zones]);

  /* ------------------------------ Stage 1 data ------------------------------ */

  const priorityPointOrder = useMemo(
    () => getPriorityPointOrder(state, state.collectionPoints),
    [state],
  );

  const suggestedLoadByPoint = useMemo(() => {
    const map = new Map<string, { value: number; unit: LoadUnit } | null>();
    state.collectionPoints.forEach((point) => {
      const stop = state.taskStops.find(
        (s) => s.pointId === point.pointId && s.expectedLoadValue !== null && s.expectedLoadUnit !== null,
      );
      map.set(point.pointId, stop ? { value: stop.expectedLoadValue as number, unit: stop.expectedLoadUnit as LoadUnit } : null);
    });
    return map;
  }, [state.collectionPoints, state.taskStops]);

  const eligibleReports = useMemo(() => {
    return state.citizenReports
      .filter(
        (r) =>
          r.reportStatus === "verified" &&
          r.pointId !== null &&
          selectedPointIds.includes(r.pointId),
      )
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [state.citizenReports, selectedPointIds]);

  const hiddenNonVerifiedCount = useMemo(
    () => state.citizenReports.filter((r) => r.reportStatus !== "verified").length,
    [state.citizenReports],
  );

  const computeSuggestedPriority = (ids: string[]): PriorityChoice => {
    const levels = ids
      .map((id) => getAssessmentForPoint(state, id)?.priorityLevel)
      .filter((level): level is NonNullable<typeof level> => Boolean(level));
    if (levels.includes("high")) return "high";
    if (levels.includes("medium")) return "medium";
    if (levels.includes("low")) return "low";
    return "medium";
  };
  const suggestedPriority = computeSuggestedPriority(selectedPointIds);

  const togglePoint = (pointId: string) => {
    if (!canPlan) return;
    const next = selectedPointIds.includes(pointId)
      ? selectedPointIds.filter((id) => id !== pointId)
      : [...selectedPointIds, pointId];
    setSelectedPointIds(next);
    setSelectedReportIds((prev) =>
      prev.filter((rid) => {
        const report = state.citizenReports.find((r) => r.reportId === rid);
        return Boolean(report?.pointId && next.includes(report.pointId));
      }),
    );
    if (!priorityTouched) setPriorityLevel(computeSuggestedPriority(next));
    setDraftError(null);
  };

  const toggleReport = (reportId: string) => {
    if (!canPlan) return;
    setSelectedReportIds((prev) =>
      prev.includes(reportId) ? prev.filter((id) => id !== reportId) : [...prev, reportId],
    );
    setDraftError(null);
  };

  const resetDraft = () => {
    setSelectedPointIds([]);
    setSelectedReportIds([]);
    setTaskTitle("");
    setTaskDate(DEMO_DATE);
    setTaskShift("morning");
    setAreaId("");
    setPriorityLevel("medium");
    setPriorityTouched(false);
    setTaskNotes("");
    setDraftError(null);
  };

  const suggestedTitle = useMemo(() => {
    if (selectedPointIds.length === 0) return "";
    const first = state.collectionPoints.find((p) => p.pointId === selectedPointIds[0]);
    const area = first?.areaId ? state.areas.find((a) => a.areaId === first.areaId) : null;
    const shiftText = taskShift === "morning" ? "morning" : "afternoon";
    return `${area?.name ?? "Priority points"} ${shiftText} clearance — ${selectedPointIds.length} point${selectedPointIds.length === 1 ? "" : "s"}`;
  }, [selectedPointIds, state.collectionPoints, state.areas, taskShift]);

  const handleCreateTask = () => {
    if (!canPlan) {
      toast.error("Supervisor role required", "Only a supervisor or administrator can create collection tasks in this demo.");
      return;
    }
    const errors: string[] = [];
    if (taskTitle.trim().length < 5) errors.push("Enter a task title (at least 5 characters).");
    if (selectedPointIds.length === 0) errors.push("Select at least one priority collection point.");
    if (!taskDate) errors.push("Choose a task date.");
    if (!["high", "medium", "low"].includes(priorityLevel)) errors.push("Choose a priority level.");
    if (errors.length > 0) {
      setDraftError(errors.join(" "));
      return;
    }
    const stops: TaskStopInput[] = selectedPointIds.map((pointId) => {
      const suggested = suggestedLoadByPoint.get(pointId) ?? null;
      return {
        pointId,
        expectedLoadValue: suggested ? suggested.value : null,
        expectedLoadUnit: suggested ? suggested.unit : null,
        notes: "",
      };
    });
    try {
      const id = createTask({
        title: taskTitle.trim(),
        scheduledFor: `${taskDate}T${SHIFT_START[taskShift]}:00+05:00`,
        priorityLevel,
        areaId: areaId || null,
        notes: taskNotes.trim(),
        stops,
        reportIds: selectedReportIds,
      });
      const created = state.collectionTasks.find((t) => t.taskId === id);
      const reference = created?.taskReference ?? "New task";
      setSelectedTaskId(id);
      setAssignTruckId(null);
      setAssignDriverId(null);
      setAssignError(null);
      setDraftError(null);
      resetDraft();
      toast.success(
        "Task created — Pending",
        `${reference}: ${stops.length} stop${stops.length === 1 ? "" : "s"} and ${selectedReportIds.length} linked verified report${selectedReportIds.length === 1 ? "" : "s"}. Allocate a truck and driver in Stage 3.`,
      );
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : "Could not create the task.");
    }
  };

  /* ------------------------------ Stage 3 data ------------------------------ */

  const targetTask: CollectionTask | null = useMemo(
    () => state.collectionTasks.find((t) => t.taskId === selectedTaskId) ?? null,
    [state.collectionTasks, selectedTaskId],
  );
  const targetPending = targetTask?.taskStatus === "pending";

  const targetTaskStops = useMemo(
    () => (targetTask ? state.taskStops.filter((s) => s.taskId === targetTask.taskId) : []),
    [state.taskStops, targetTask],
  );
  const targetLoad = useMemo(() => sumExpectedLoads(targetTaskStops), [targetTaskStops]);
  const targetReportLinks = useMemo(
    () => (targetTask ? state.taskReportLinks.filter((l) => l.taskId === targetTask.taskId) : []),
    [state.taskReportLinks, targetTask],
  );

  const assignableTrucks = useMemo(
    () =>
      state.trucks.filter(
        (t) =>
          t.availabilityStatus === "available" &&
          !["maintenance", "out_of_service"].includes(t.operationalStatus) &&
          isTruckFreeForTask(state, t.truckId),
      ),
    [state],
  );

  const filteredAssignableTrucks = useMemo(() => {
    const min = capacityMin === "all" ? null : Number(capacityMin);
    return assignableTrucks.filter((t) => {
      if (truckTypeFilter !== "all" && t.vehicleType !== truckTypeFilter) return false;
      if (min !== null) {
        if (t.capacityValue === null || t.capacityUnit !== "m3" || t.capacityValue < min) return false;
      }
      return true;
    });
  }, [assignableTrucks, truckTypeFilter, capacityMin]);

  const eligibleDrivers = useMemo(() => {
    if (!targetTask?.scheduledFor) return [];
    return state.driverProfiles.filter(
      (d) =>
        d.employmentStatus === "active" &&
        d.availabilityStatus === "available" &&
        isDriverFree(state, d.driverId) &&
        driverHasShiftCovering(state, d.driverId, targetTask.scheduledFor as string),
    );
  }, [state, targetTask]);

  const recommendedDriver = eligibleDrivers[0] ?? null;

  const recommendedTruck = useMemo(() => {
    if (assignableTrucks.length === 0) return null;
    const knownLoadM3 = targetLoad.missingCount === 0 && !targetLoad.mixedUnits && targetLoad.unit === "m3" ? targetLoad.value : null;
    const fits = (t: (typeof assignableTrucks)[number]) => {
      if (knownLoadM3 === null) return true;
      return t.capacityValue !== null && t.capacityUnit === "m3" && t.capacityValue >= knownLoadM3;
    };
    if (recommendedDriver) {
      const current = getCurrentTruckForDriver(state, recommendedDriver.driverId);
      if (current && assignableTrucks.some((t) => t.truckId === current.truckId) && fits(current)) return current;
    }
    return assignableTrucks.find(fits) ?? assignableTrucks[0] ?? null;
  }, [state, assignableTrucks, recommendedDriver, targetLoad]);

  const effectiveTruckId = useMemo(() => {
    if (assignTruckId && filteredAssignableTrucks.some((t) => t.truckId === assignTruckId)) return assignTruckId;
    if (recommendedTruck && filteredAssignableTrucks.some((t) => t.truckId === recommendedTruck.truckId)) {
      return recommendedTruck.truckId;
    }
    return filteredAssignableTrucks[0]?.truckId ?? null;
  }, [assignTruckId, filteredAssignableTrucks, recommendedTruck]);

  const effectiveDriverId = useMemo(() => {
    if (assignDriverId && eligibleDrivers.some((d) => d.driverId === assignDriverId)) return assignDriverId;
    return eligibleDrivers[0]?.driverId ?? null;
  }, [assignDriverId, eligibleDrivers]);

  const selectedTruck = state.trucks.find((t) => t.truckId === effectiveTruckId) ?? null;
  const selectedDriver = state.driverProfiles.find((d) => d.driverId === effectiveDriverId) ?? null;
  const selectedDriverShift = targetTask && selectedDriver ? getTaskShift(state, targetTask, selectedDriver.driverId) : undefined;
  const selectedTruckOwner = selectedTruck ? getTruckOwnerType(selectedTruck, state) : null;
  const selectedTruckZone = selectedTruck ? getZone(state, selectedTruck.deployedZoneId) : null;

  const targetZone = targetTask ? zoneById.get(getTaskArea(state, targetTask)?.zoneId ?? "") ?? null : null;
  const targetArea = targetTask ? getTaskArea(state, targetTask) : null;

  const capacityNote = useMemo<{ tone: "emerald" | "amber" | "red" | "slate"; text: string } | null>(() => {
    if (!targetTask || !targetPending) return null;
    if (targetTaskStops.length === 0) {
      return { tone: "amber", text: "This task has no stops, so load and capacity cannot be checked." };
    }
    if (targetLoad.missingCount > 0) {
      return {
        tone: "amber",
        text: `Capacity data missing / check required — expected load is missing for ${targetLoad.missingCount} of ${targetTaskStops.length} stops. Route Optimization will not assume a safe load.`,
      };
    }
    if (!selectedTruck) {
      return { tone: "slate", text: "Choose an available truck to compare the known planned load with its recorded payload capacity." };
    }
    if (selectedTruck.capacityValue === null || selectedTruck.capacityUnit === null) {
      return {
        tone: "amber",
        text: `Capacity data missing / check required — ${selectedTruck.vehicleCode} has no recorded truck payload capacity. Do not copy skip, trolley or wheel-bin container sizes.`,
      };
    }
    if (targetLoad.mixedUnits || (targetLoad.unit && targetLoad.unit !== selectedTruck.capacityUnit)) {
      return {
        tone: "amber",
        text: "Capacity data missing / check required — stop load units and truck capacity units do not match. Route confirmation will be blocked.",
      };
    }
    if (targetLoad.value > selectedTruck.capacityValue) {
      return {
        tone: "red",
        text: `Known load ${targetLoad.value} ${unitLabels[selectedTruck.capacityUnit]} exceeds ${selectedTruck.vehicleCode} capacity ${selectedTruck.capacityValue} ${unitLabels[selectedTruck.capacityUnit]} by ${Math.round((targetLoad.value - selectedTruck.capacityValue) * 100) / 100}. Route Optimization will block confirmation.`,
      };
    }
    return {
      tone: "emerald",
      text: `Known load ${targetLoad.value} ${unitLabels[selectedTruck.capacityUnit]} fits ${selectedTruck.vehicleCode} capacity ${selectedTruck.capacityValue} ${unitLabels[selectedTruck.capacityUnit]} (${Math.round((targetLoad.value / selectedTruck.capacityValue) * 100)}% utilized). Final check happens on route confirmation.`,
    };
  }, [targetTask, targetPending, targetTaskStops.length, targetLoad, selectedTruck]);

  const capacityToneClass: Record<string, string> = {
    emerald: "border-emerald-200 bg-emerald-50/70 text-emerald-900",
    amber: "border-amber-200 bg-amber-50/70 text-amber-900",
    red: "border-red-200 bg-red-50/70 text-red-900",
    slate: "border-slate-200 bg-slate-50 text-slate-600",
  };

  const selectQueueTask = (taskId: string) => {
    setSelectedTaskId(taskId);
    setAssignTruckId(null);
    setAssignDriverId(null);
    setAssignError(null);
  };

  const handleAssign = () => {
    if (!canPlan) {
      toast.error("Supervisor role required", "Only a supervisor or administrator can allocate trucks and drivers in this demo.");
      return;
    }
    if (!targetTask || !targetPending) {
      setAssignError("Only a pending task can receive a new truck and driver assignment.");
      return;
    }
    if (!effectiveTruckId || !effectiveDriverId) {
      setAssignError(
        !effectiveTruckId
          ? "Choose an available truck that matches the filter. If none appear, clear the type or capacity filter."
          : "Choose an available driver with a scheduled or active shift that covers this task time. Allocate a shift in Driver Management if needed.",
      );
      return;
    }
    try {
      assignTask(targetTask.taskId, effectiveTruckId, effectiveDriverId);
      const truck = state.trucks.find((t) => t.truckId === effectiveTruckId);
      const driver = state.driverProfiles.find((d) => d.driverId === effectiveDriverId);
      setAssignError(null);
      setAssignTruckId(null);
      setAssignDriverId(null);
      toast.success(
        "Task assigned — status Assigned",
        `${targetTask.taskReference}: ${truck?.vehicleCode ?? "truck"} + ${driver ? getDriverName(state, driver.driverId) : "driver"}. Next, plan and confirm the route in Route Optimization before the driver can start.`,
      );
    } catch (error) {
      setAssignError(error instanceof Error ? error.message : "Could not assign the task.");
      toast.error("Assignment blocked", error instanceof Error ? error.message : "Check truck and driver availability.");
    }
  };

  /* ------------------------------- Queue data ------------------------------- */

  const queueStatusRank: Record<string, number> = {
    in_progress: 0,
    assigned: 1,
    pending: 2,
    completed: 3,
    partially_completed: 4,
    cancelled: 5,
  };

  const queueCounts = useMemo(() => {
    const tasks = state.collectionTasks;
    return {
      all: tasks.length,
      pending: tasks.filter((t) => t.taskStatus === "pending").length,
      active: tasks.filter((t) => ["assigned", "in_progress"].includes(t.taskStatus)).length,
      closed: tasks.filter((t) => ["completed", "partially_completed", "cancelled"].includes(t.taskStatus)).length,
    };
  }, [state.collectionTasks]);

  const queueTasks = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return state.collectionTasks
      .filter((task) => {
        if (queueFilter === "pending" && task.taskStatus !== "pending") return false;
        if (queueFilter === "active" && !["assigned", "in_progress"].includes(task.taskStatus)) return false;
        if (queueFilter === "closed" && !["completed", "partially_completed", "cancelled"].includes(task.taskStatus)) return false;
        if (!q) return true;
        const area = getTaskArea(state, task);
        const zone = zoneById.get(area?.zoneId ?? "");
        const hay = `${task.taskReference} ${task.taskTitle} ${area?.name ?? ""} ${zone?.name ?? ""} ${taskStatusLabels[task.taskStatus]} ${task.notes ?? ""}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const rankDiff = (queueStatusRank[a.taskStatus] ?? 9) - (queueStatusRank[b.taskStatus] ?? 9);
        if (rankDiff !== 0) return rankDiff;
        return new Date(a.scheduledFor ?? 0).getTime() - new Date(b.scheduledFor ?? 0).getTime();
      });
  }, [state, queueFilter, queueSearch, zoneById]);

  const queueFilterOptions: Array<{ value: QueueFilter; label: string; count: number }> = [
    { value: "all", label: "All", count: queueCounts.all },
    { value: "pending", label: "Pending", count: queueCounts.pending },
    { value: "active", label: "Active", count: queueCounts.active },
    { value: "closed", label: "Closed", count: queueCounts.closed },
  ];

  const resetQueueFilters = () => {
    setQueueFilter("all");
    setQueueSearch("");
  };

  const openTaskAction = (task: CollectionTask) => {
    if (task.taskStatus === "pending") {
      selectQueueTask(task.taskId);
      return;
    }
    if (["assigned", "in_progress"].includes(task.taskStatus)) {
      selectQueueTask(task.taskId);
      navigate(`/route-optimization?taskId=${encodeURIComponent(task.taskId)}`);
      return;
    }
    selectQueueTask(task.taskId);
  };

  const activeTaskOptions = state.driverProfiles.filter((d) => d.employmentStatus === "active");

  return (
    <>
      <PageHeader
        moduleNo="10"
        title="Task Assignment"
        description="Three-stage dispatch board: select priority points and verified reports, create a scheduled task, then allocate an available truck and driver. Unverified reports never appear as priority inputs."
        meta={
          <>
            <DemoBadge />
            <Badge tone="slate" dot>PENDING → ASSIGNED → IN PROGRESS</Badge>
          </>
        }
        actions={
          <Button variant="secondary" icon={RotateCcw} onClick={() => { resetDraft(); setAssignError(null); }}>
            Reset draft
          </Button>
        }
      />

      {!canPlan ? (
        <RoleNotice>
          <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            You are viewing as {roleLabels[currentUser?.role ?? "resident"]}. The dispatch board is read-only for this role:
            creating tasks and allocating trucks or drivers needs a supervisor or administrator. Results come from driver stop
            outcomes in Collection Monitoring.
          </span>
        </RoleNotice>
      ) : null}

      {/* Three-stage dispatch board */}
      <section id="dispatch-board" className="card mb-4 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] text-slate-500">
            <span className="inline-flex items-center gap-1 font-bold text-ink-950"><ListChecks size={13} className="text-brand-600" aria-hidden="true" />Dispatch board</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span>Select suggestions from verified reports and simulated priorities. The supervisor makes the final selection.</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="amber" dot className="!text-[9.5px]">SIMULATED PRIORITY INPUT</Badge>
            <Badge tone="slate" dot className="!text-[9.5px]">CREATED TASKS START PENDING</Badge>
          </div>
        </div>

        <div className="grid divide-y divide-slate-100 lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {/* Stage 1 */}
          <fieldset disabled={!canPlan} className="m-0 min-w-0 border-0 p-4">
            <div className="flex items-start gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-brand-600 font-display text-[11px] font-extrabold text-white">1</span>
              <div>
                <h2 className="text-sm font-extrabold text-ink-950">Select points &amp; reports</h2>
                <p className="mt-0.5 text-[10.5px] leading-4 text-slate-500">Priority points sorted High → Low. Only verified reports can be linked.</p>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Priority points</span>
              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-bold text-brand-700 ring-1 ring-brand-100">{selectedPointIds.length} selected</span>
            </div>
            <div className="scroll-thin mt-1.5 max-h-[204px] space-y-1 overflow-y-auto pr-1">
              {priorityPointOrder.map((point) => {
                const assessment = getAssessmentForPoint(state, point.pointId);
                const zone = getPointZone(state, point);
                const area = point.areaId ? state.areas.find((a) => a.areaId === point.areaId) : null;
                const checked = selectedPointIds.includes(point.pointId);
                const load = suggestedLoadByPoint.get(point.pointId);
                return (
                  <label
                    key={point.pointId}
                    className={cn(
                      "flex cursor-pointer items-start gap-2 rounded-xl border px-2 py-1.5 transition",
                      checked ? "border-brand-300 bg-brand-50/60" : "border-slate-200 bg-white hover:border-brand-200 hover:bg-slate-50/60",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePoint(point.pointId)}
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-brand-600"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-1.5">
                        <span className="truncate text-[11px] font-bold text-ink-950">{point.name}</span>
                        {assessment ? (
                          <Badge tone={priorityTones[assessment.priorityLevel]} className="!shrink-0 !px-1.5 !py-0.5 !text-[9px]">
                            {priorityLabels[assessment.priorityLevel]}{assessment.priorityScore !== null ? ` ${Math.round(assessment.priorityScore)}` : ""}
                          </Badge>
                        ) : (
                          <Badge tone="slate" className="!shrink-0 !px-1.5 !py-0.5 !text-[9px]">Not assessed</Badge>
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-[9.5px] text-slate-500">
                        {area?.name ?? "Unassigned area"} · {zone?.name ?? "No zone"} · {load ? `${load.value} ${unitLabels[load.unit]} est.` : "load unknown"}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="mt-1.5 text-[9.5px] leading-4 text-slate-400">
              Expected loads are reused from earlier demo task stops where known. Missing loads stay blank and are flagged in Route Optimization.
            </p>

            <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Verified reports</span>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-100">{selectedReportIds.length} linked</span>
            </div>
            {selectedPointIds.length === 0 ? (
              <p className="mt-1.5 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-2.5 py-2.5 text-[10.5px] leading-4 text-slate-500">
                Select a point first. Verified reports matched to selected points appear here for optional linking.
              </p>
            ) : eligibleReports.length === 0 ? (
              <p className="mt-1.5 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-2.5 py-2.5 text-[10.5px] leading-4 text-slate-500">
                No verified reports are matched to the selected point{selectedPointIds.length === 1 ? "" : "s"}. A report list is optional.
              </p>
            ) : (
              <div className="scroll-thin mt-1.5 max-h-[120px] space-y-1 overflow-y-auto pr-1">
                {eligibleReports.map((report) => {
                  const checked = selectedReportIds.includes(report.reportId);
                  const point = state.collectionPoints.find((p) => p.pointId === report.pointId);
                  return (
                    <label
                      key={report.reportId}
                      className={cn(
                        "flex cursor-pointer items-start gap-2 rounded-xl border px-2 py-1.5 transition",
                        checked ? "border-emerald-300 bg-emerald-50/60" : "border-slate-200 bg-white hover:border-emerald-200 hover:bg-slate-50/60",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleReport(report.reportId)}
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-emerald-600"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[10.5px] font-bold text-ink-950">{point?.name ?? "Point"} · {report.reportType.replace(/_/g, " ")}</span>
                        <span className="mt-0.5 line-clamp-1 text-[9.5px] leading-3.5 text-slate-500">{report.description}</span>
                      </span>
                      <Badge tone="emerald" dot className="!shrink-0 !px-1.5 !py-0.5 !text-[9px]">Verified</Badge>
                    </label>
                  );
                })}
              </div>
            )}
            <p className="mt-1.5 flex items-start gap-1.5 text-[9.5px] leading-4 text-slate-500">
              <Info size={11} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span>
                A report is not a task: several verified reports can be linked to one task. {hiddenNonVerifiedCount} non-verified
                report{hiddenNonVerifiedCount === 1 ? "" : "s"} (awaiting, flagged or rejected) are hidden from linking.
              </span>
            </p>
          </fieldset>

          {/* Stage 2 */}
          <fieldset disabled={!canPlan} className="m-0 min-w-0 border-0 p-4">
            <div className="flex items-start gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-brand-600 font-display text-[11px] font-extrabold text-white">2</span>
              <div>
                <h2 className="text-sm font-extrabold text-ink-950">Create task &amp; schedule</h2>
                <p className="mt-0.5 text-[10.5px] leading-4 text-slate-500">New tasks start Pending until a truck and driver are allocated.</p>
              </div>
            </div>

            <form
              className="mt-3 space-y-2.5"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateTask();
              }}
            >
              <FormError message={draftError ?? undefined} />

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor="task-title" className="label !mb-0">Task title <span className="text-red-500" aria-hidden="true">*</span></label>
                  {suggestedTitle && taskTitle.trim().length === 0 ? (
                    <button
                      type="button"
                      onClick={() => { setTaskTitle(suggestedTitle); setDraftError(null); }}
                      className="text-[9.5px] font-bold text-brand-700 transition hover:text-brand-800 hover:underline"
                    >
                      Use suggestion
                    </button>
                  ) : null}
                </div>
                <input
                  id="task-title"
                  value={taskTitle}
                  onChange={(e) => { setTaskTitle(e.target.value); setDraftError(null); }}
                  className="input h-9 text-xs"
                  placeholder={suggestedTitle || "e.g. Blue Area & F-sector afternoon clearance"}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="task-date" className="label">Task date <span className="text-red-500" aria-hidden="true">*</span></label>
                  <input
                    id="task-date"
                    type="date"
                    value={taskDate}
                    onChange={(e) => { setTaskDate(e.target.value); setDraftError(null); }}
                    className="input h-9 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="task-shift" className="label">Shift <span className="text-red-500" aria-hidden="true">*</span></label>
                  <select
                    id="task-shift"
                    value={taskShift}
                    onChange={(e) => { setTaskShift(e.target.value as ShiftChoice); setDraftError(null); }}
                    className="select h-9 text-xs"
                  >
                    <option value="morning">Morning · starts 07:00</option>
                    <option value="afternoon">Afternoon · starts 13:00</option>
                  </select>
                </div>
              </div>
              <p className="-mt-1 text-[9.5px] leading-4 text-slate-400">
                Demo driver shifts exist for 26 Dec 2026. Stage 3 checks that a driver&apos;s scheduled or active shift covers the task window.
              </p>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="task-area" className="label">Zone / area grouping</label>
                  <select
                    id="task-area"
                    value={areaId}
                    onChange={(e) => { setAreaId(e.target.value); setDraftError(null); }}
                    className="select h-9 text-xs"
                  >
                    <option value="">No area grouping</option>
                    {state.zones.map((zone) => {
                      const zoneAreas = state.areas.filter((a) => a.zoneId === zone.zoneId);
                      if (zoneAreas.length === 0) return null;
                      return (
                        <optgroup key={zone.zoneId} label={zone.name}>
                          {zoneAreas.map((area) => (
                            <option key={area.areaId} value={area.areaId}>{area.name}</option>
                          ))}
                        </optgroup>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label htmlFor="task-priority" className="label">Priority level <span className="text-red-500" aria-hidden="true">*</span></label>
                  <select
                    id="task-priority"
                    value={priorityLevel}
                    onChange={(e) => { setPriorityLevel(e.target.value as PriorityChoice); setPriorityTouched(true); setDraftError(null); }}
                    className="select h-9 text-xs"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl bg-slate-50 px-2.5 py-1.5 text-[9.5px] leading-4 text-slate-500">
                <span>Suggested from selected point priorities: <strong className="font-bold text-ink-950">{priorityLabels[suggestedPriority]}</strong></span>
                {priorityLevel !== suggestedPriority ? (
                  <button type="button" onClick={() => { setPriorityLevel(suggestedPriority); setPriorityTouched(true); }} className="font-bold text-brand-700 hover:underline">
                    Apply suggestion
                  </button>
                ) : (
                  <span className="font-semibold text-brand-700">In use</span>
                )}
              </div>

              <div>
                <label htmlFor="task-notes" className="label">Instructions / notes <span className="font-normal text-slate-400">(optional)</span></label>
                <textarea
                  id="task-notes"
                  rows={2}
                  value={taskNotes}
                  onChange={(e) => setTaskNotes(e.target.value)}
                  className="input resize-none text-xs"
                  placeholder="Access notes, inspector request, fixed rotation or follow-up context…"
                />
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-[10px] leading-4 text-slate-600">
                <p className="font-bold text-ink-950">Task preview</p>
                <p className="mt-0.5">
                  {selectedPointIds.length} point{selectedPointIds.length === 1 ? "" : "s"} · {selectedReportIds.length} verified report{selectedReportIds.length === 1 ? "" : "s"} linked ·{" "}
                  {taskDate ? formatShortDate(`${taskDate}T12:00:00+05:00`) : "No date"} at {SHIFT_START[taskShift]} ·{" "}
                  {priorityLabels[priorityLevel]} priority · created as <strong className="font-semibold text-ink-950">Pending</strong>
                </p>
              </div>

              <Button type="submit" variant="primary" icon={Plus} fullWidth disabled={!canPlan}>
                Create pending task
              </Button>
              <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1}>Create</button>
            </form>
          </fieldset>

          {/* Stage 3 */}
          <fieldset disabled={!canPlan} className="m-0 min-w-0 border-0 p-4">
            <div className="flex items-start gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-brand-600 font-display text-[11px] font-extrabold text-white">3</span>
              <div className="min-w-0">
                <h2 className="text-sm font-extrabold text-ink-950">Allocate truck &amp; driver</h2>
                <p className="mt-0.5 text-[10.5px] leading-4 text-slate-500">
                  Selected task: <strong className="font-bold text-ink-950">{targetTask ? targetTask.taskReference : "none"}</strong> from the queue or Stage 2.
                </p>
              </div>
            </div>

            {!targetTask ? (
              <div className="mt-3">
                <EmptyState
                  icon={Truck}
                  title="No task selected"
                  text="Create a pending task in Stage 2 or choose a queue row to allocate an available truck and driver."
                  compact
                />
              </div>
            ) : !targetPending ? (
              <div className="mt-3 space-y-3">
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="teal" dot>{targetTask.taskReference}</Badge>
                    <Badge tone={taskStatusTones[targetTask.taskStatus]} dot>{taskStatusLabels[targetTask.taskStatus]}</Badge>
                    {targetTask.priorityLevel ? (
                      <Badge tone={priorityTones[targetTask.priorityLevel]}>{priorityLabels[targetTask.priorityLevel]} priority</Badge>
                    ) : null}
                  </div>
                  <h3 className="mt-2 text-[12.5px] font-extrabold leading-snug text-ink-950">{targetTask.taskTitle}</h3>
                  <p className="mt-1 text-[10.5px] leading-4 text-slate-500">
                    {targetTask.scheduledFor
                      ? `${formatDateTime(targetTask.scheduledFor)} · ${shiftChoiceOf(targetTask.scheduledFor) === "morning" ? "Morning" : "Afternoon"} shift`
                      : "Not scheduled"}{" "}
                    · {targetZone?.name ?? "No zone"} · {targetArea?.name ?? "No area grouping"}
                  </p>
                </div>
                <div className="rounded-2xl border border-sky-200 bg-sky-50/70 px-3 py-2.5 text-[11px] leading-5 text-sky-900">
                  <p className="flex items-start gap-2">
                    <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span>
                      {targetTask.taskStatus === "assigned"
                        ? "This task is Assigned: truck and driver are recorded. The route is not confirmed yet. Plan and confirm the route in Route Optimization before the driver can record stop outcomes."
                        : targetTask.taskStatus === "in_progress"
                          ? "This task is In Progress. The driver records stop outcomes in Collection Monitoring; the supervisor follows progress on the same page."
                          : "This task is closed. Its final status comes from the driver's stop outcomes and landfill confirmation. Only a Pending task can receive a new truck and driver assignment."}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {["assigned", "in_progress"].includes(targetTask.taskStatus) ? (
                    <Button variant="primary" icon={Route} onClick={() => navigate(`/route-optimization?taskId=${encodeURIComponent(targetTask.taskId)}`)}>
                      Open Route Optimization
                    </Button>
                  ) : null}
                  <Button variant="secondary" icon={MapPin} onClick={() => navigate("/collection-monitoring")}>
                    Open Collection Monitoring
                  </Button>
                </div>
                <p className="text-[10px] leading-4 text-slate-500">
                  Select a Pending row in the task queue below, or create a new task in Stages 1–2, to allocate a truck and driver.
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-2.5">
                <FormError message={assignError ?? undefined} />

                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="teal" dot>{targetTask.taskReference}</Badge>
                    <Badge tone={taskStatusTones[targetTask.taskStatus]} dot>{taskStatusLabels[targetTask.taskStatus]}</Badge>
                    {targetTask.priorityLevel ? (
                      <Badge tone={priorityTones[targetTask.priorityLevel]}>{priorityLabels[targetTask.priorityLevel]} priority</Badge>
                    ) : null}
                  </div>
                  <h3 className="mt-1.5 line-clamp-1 text-[12px] font-extrabold text-ink-950" title={targetTask.taskTitle}>{targetTask.taskTitle}</h3>
                  <p className="mt-0.5 text-[10px] leading-4 text-slate-500">
                    {targetTask.scheduledFor ? `${formatDateTime(targetTask.scheduledFor)}` : "Not scheduled"} · {targetZone?.name ?? "No zone"} · {targetArea?.name ?? "No area"}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-600">
                    <span><strong className="font-bold text-ink-950">{targetTaskStops.length}</strong> stop{targetTaskStops.length === 1 ? "" : "s"}</span>
                    <span><strong className="font-bold text-ink-950">{targetReportLinks.length}</strong> verified report{targetReportLinks.length === 1 ? "" : "s"} linked</span>
                    <span>
                      Planned load:{" "}
                      {targetLoad.missingCount > 0 || targetLoad.value === 0 ? (
                        <strong className="font-bold text-amber-800">{targetLoad.value > 0 ? `${targetLoad.value} ${targetLoad.unit ? unitLabels[targetLoad.unit] : ""} + ` : ""}{targetLoad.missingCount} missing</strong>
                      ) : (
                        <strong className="font-bold text-ink-950">{targetLoad.value} {targetLoad.unit ? unitLabels[targetLoad.unit] : ""}{targetLoad.mixedUnits ? " (mixed units)" : ""}</strong>
                      )}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="assign-type-filter" className="label !text-[10px]">Vehicle type filter</label>
                    <select
                      id="assign-type-filter"
                      value={truckTypeFilter}
                      onChange={(e) => { setTruckTypeFilter(e.target.value as "all" | VehicleType); setAssignError(null); }}
                      className="select h-8 text-[10.5px]"
                    >
                      <option value="all">All types</option>
                      {VEHICLE_TYPES.map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="assign-cap-filter" className="label !text-[10px]">Minimum truck capacity</label>
                    <select
                      id="assign-cap-filter"
                      value={capacityMin}
                      onChange={(e) => { setCapacityMin(e.target.value as "all" | "5" | "10" | "14"); setAssignError(null); }}
                      className="select h-8 text-[10.5px]"
                    >
                      <option value="all">Any capacity (show unknown)</option>
                      <option value="5">At least 5 m³</option>
                      <option value="10">At least 10 m³</option>
                      <option value="14">At least 14 m³</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="assign-truck" className="label">Available truck <span className="font-normal text-slate-400">({filteredAssignableTrucks.length} shown)</span></label>
                  <select
                    id="assign-truck"
                    value={effectiveTruckId ?? ""}
                    onChange={(e) => { setAssignTruckId(e.target.value || null); setAssignError(null); }}
                    className="select h-9 text-xs"
                    disabled={filteredAssignableTrucks.length === 0}
                  >
                    {filteredAssignableTrucks.length === 0 ? (
                      <option value="">No available truck matches the filters</option>
                    ) : (
                      filteredAssignableTrucks.map((t) => {
                        const cap = t.capacityValue !== null && t.capacityUnit ? `${t.capacityValue} ${unitLabels[t.capacityUnit]}` : "capacity missing";
                        const owner = ownerLabels[getTruckOwnerType(t, state)];
                        return (
                          <option key={t.truckId} value={t.truckId}>
                            {t.vehicleCode} · {vehicleTypeLabels[t.vehicleType]} · {cap} · {owner}{t.isSpare ? " · Spare" : ""}
                          </option>
                        );
                      })
                    )}
                  </select>
                  <p className="mt-1 text-[9.5px] leading-4 text-slate-400">
                    Only available trucks with no open assignment are listed. Unknown-capacity trucks are hidden when a minimum capacity is set.
                  </p>
                </div>

                <div>
                  <label htmlFor="assign-driver" className="label">Available driver <span className="font-normal text-slate-400">({eligibleDrivers.length} eligible)</span></label>
                  <select
                    id="assign-driver"
                    value={effectiveDriverId ?? ""}
                    onChange={(e) => { setAssignDriverId(e.target.value || null); setAssignError(null); }}
                    className="select h-9 text-xs"
                    disabled={eligibleDrivers.length === 0}
                  >
                    {eligibleDrivers.length === 0 ? (
                      <option value="">No available driver with a covering shift</option>
                    ) : (
                      eligibleDrivers.map((d) => {
                        const shift = targetTask.scheduledFor ? getTaskShift(state, targetTask, d.driverId) : undefined;
                        return (
                          <option key={d.driverId} value={d.driverId}>
                            {getDriverName(state, d.driverId)} · {d.employeeCode ?? "No code"}{shift ? ` · shift ${formatTime(shift.startTime)}–${formatTime(shift.endTime)}` : ""}
                          </option>
                        );
                      })
                    )}
                  </select>
                  <p className="mt-1 text-[9.5px] leading-4 text-slate-400">
                    Only active, available drivers with no open task and a scheduled/active shift that covers this task window are listed. {activeTaskOptions.length} active driver profiles exist in total.
                  </p>
                </div>

                {filteredAssignableTrucks.length === 0 ? (
                  <p className="flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-[10px] leading-4 text-amber-900">
                    <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                    No available truck matches the type and capacity filters. Clear a filter or update the fleet in Truck Management.
                  </p>
                ) : null}

                {eligibleDrivers.length === 0 ? (
                  <p className="flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-[10px] leading-4 text-amber-900">
                    <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                    No available driver has a shift covering this task time. Allocate a shift in Driver Management or choose another task date/shift.
                  </p>
                ) : null}

                {capacityNote ? (
                  <p className={`flex items-start gap-1.5 rounded-xl border px-2.5 py-2 text-[10px] leading-4 ${capacityToneClass[capacityNote.tone]}`}>
                    {capacityNote.tone === "emerald" ? (
                      <CheckCircle2 size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{capacityNote.text}</span>
                  </p>
                ) : null}

                <div className="rounded-2xl border border-slate-200 bg-white p-2.5">
                  <p className="text-[9.5px] font-bold uppercase tracking-wide text-slate-400">Assignment summary</p>
                  <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-2 text-[10.5px]">
                    <div>
                      <dt className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Task</dt>
                      <dd className="mt-0.5 font-bold text-ink-950">{targetTask.taskReference} · Pending</dd>
                      <dd className="text-[9.5px] text-slate-500">{targetTaskStops.length} stops · {targetReportLinks.length} reports linked</dd>
                    </div>
                    <div>
                      <dt className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">After assignment</dt>
                      <dd className="mt-0.5 flex flex-wrap items-center gap-1 font-bold text-ink-950">
                        <Badge tone="blue" dot className="!px-1.5 !py-0.5 !text-[9px]">Assigned</Badge>
                        <ChevronRight size={10} className="text-slate-300" aria-hidden="true" />
                        <Badge tone="teal" dot className="!px-1.5 !py-0.5 !text-[9px]">In Progress</Badge>
                        <span className="text-[9px] font-normal text-slate-500">on driver start</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Truck</dt>
                      <dd className="mt-0.5 font-bold text-ink-950">
                        {selectedTruck ? `${selectedTruck.vehicleCode} · ${vehicleTypeLabels[selectedTruck.vehicleType]}` : "Not selected"}
                      </dd>
                      <dd className="text-[9.5px] leading-4 text-slate-500">
                        {selectedTruck
                          ? `${selectedTruckOwner ? ownerLabels[selectedTruckOwner] : "Owner unknown"}${selectedTruck.isSpare ? " · Registered spare" : ""} · ${selectedTruck.capacityValue !== null && selectedTruck.capacityUnit ? `${selectedTruck.capacityValue} ${unitLabels[selectedTruck.capacityUnit]} payload` : "payload capacity missing"}`
                          : "Choose an available truck above"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Driver</dt>
                      <dd className="mt-0.5 font-bold text-ink-950">
                        {selectedDriver ? getDriverName(state, selectedDriver.driverId) : "Not selected"}
                      </dd>
                      <dd className="text-[9.5px] leading-4 text-slate-500">
                        {selectedDriver
                          ? `${selectedDriver.employeeCode ?? "No code"}${selectedDriverShift ? ` · shift ${formatTime(selectedDriverShift.startTime)}–${formatTime(selectedDriverShift.endTime)}` : " · no covering shift"}`
                          : "Choose an available driver above"}
                      </dd>
                    </div>
                  </dl>
                  {selectedTruck ? (
                    <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t border-slate-100 pt-2 text-[9.5px] leading-4 text-slate-500">
                      {targetZone && selectedTruckZone && targetZone.zoneId !== selectedTruckZone.zoneId ? (
                        <Badge tone="blue" dot className="!px-1.5 !py-0.5 !text-[9px]">Cross-zone</Badge>
                      ) : (
                        <Badge tone="slate" dot className="!px-1.5 !py-0.5 !text-[9px]">Zone check</Badge>
                      )}
                      <span>
                        {selectedTruck.vehicleCode} is deployed to <strong className="font-semibold text-slate-700">{selectedTruckZone?.name ?? "no zone"}</strong>; task zone is{" "}
                        <strong className="font-semibold text-slate-700">{targetZone?.name ?? "not grouped"}</strong>. Cross-zone allocation is allowed — trucks are not locked to one zone.
                      </span>
                    </p>
                  ) : null}
                </div>

                <Button
                  variant="primary"
                  icon={CheckCircle2}
                  onClick={handleAssign}
                  disabled={!canPlan || !effectiveTruckId || !effectiveDriverId || filteredAssignableTrucks.length === 0}
                  fullWidth
                >
                  Assign truck &amp; driver
                </Button>
                <p className="flex items-start gap-1.5 text-[9.5px] leading-4 text-slate-500">
                  <Clock size={11} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                  Assignment moves the task to Assigned and notifies the driver in the demo. Route planning and confirmation come next; a task starts only after the route is confirmed.
                </p>
              </div>
            )}
          </fieldset>
        </div>
      </section>

      {/* Task queue */}
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
          <div>
            <h2 className="text-sm font-extrabold text-ink-950">Task queue</h2>
            <p className="mt-0.5 text-[10.5px] text-slate-500">
              Select a row to load it in Stage 3. Task status flow: Pending → Assigned → In Progress → Completed / Partially Completed from stop outcomes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                value={queueSearch}
                onChange={(e) => setQueueSearch(e.target.value)}
                aria-label="Search tasks"
                placeholder="Search reference, title, area…"
                className="input h-8 w-[210px] pl-7 text-[10.5px]"
              />
            </div>
            <Segmented options={queueFilterOptions} value={queueFilter} onChange={setQueueFilter} size="sm" ariaLabel="Filter task queue by status" />
          </div>
        </div>

        {queueTasks.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={ListChecks}
              title="No tasks match this queue view"
              text="Clear the status filter or search text. New tasks created in Stage 2 appear here as Pending."
              compact
              action={
                queueFilter !== "all" || queueSearch.trim() !== "" ? (
                  <Button variant="secondary" size="sm" icon={RotateCcw} onClick={resetQueueFilters}>Clear queue filters</Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="scroll-thin max-h-[264px] overflow-auto">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
                <tr className="table-head">
                  <th scope="col" className="px-4 py-2">Task reference &amp; title</th>
                  <th scope="col" className="px-3 py-2">Date / shift</th>
                  <th scope="col" className="px-3 py-2">Zone / area</th>
                  <th scope="col" className="px-3 py-2">Stops &amp; reports</th>
                  <th scope="col" className="px-3 py-2">Priority</th>
                  <th scope="col" className="px-3 py-2">Truck &amp; driver</th>
                  <th scope="col" className="px-3 py-2">Status</th>
                  <th scope="col" className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {queueTasks.map((task) => {
                  const assignment = getActiveAssignment(state, task.taskId) ?? getLatestAssignment(state, task.taskId);
                  const truck = assignment ? state.trucks.find((t) => t.truckId === assignment.truckId) : undefined;
                  const stopsCount = state.taskStops.filter((s) => s.taskId === task.taskId).length;
                  const linksCount = state.taskReportLinks.filter((l) => l.taskId === task.taskId).length;
                  const area = getTaskArea(state, task);
                  const zone = area ? zoneById.get(area.zoneId ?? "") ?? null : null;
                  const selected = task.taskId === selectedTaskId;
                  const isPending = task.taskStatus === "pending";
                  const isActive = ["assigned", "in_progress"].includes(task.taskStatus);
                  return (
                    <tr
                      key={task.taskId}
                      onClick={() => selectQueueTask(task.taskId)}
                      className={cn(
                        "cursor-pointer align-middle text-[11px] transition-colors",
                        selected ? "bg-brand-50/70" : "hover:bg-slate-50/70",
                      )}
                    >
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-2">
                          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", selected ? "bg-brand-600" : "bg-transparent")} aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="font-mono text-[10px] font-bold text-brand-700">{task.taskReference}</p>
                            <p className="mt-0.5 max-w-[240px] truncate text-[11.5px] font-bold text-ink-950" title={task.taskTitle}>{task.taskTitle}</p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <p className="font-semibold text-slate-700">
                          {task.scheduledFor ? formatShortDate(task.scheduledFor) : "—"}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-[9.5px] text-slate-500">
                          <CalendarDays size={10} aria-hidden="true" />
                          {task.scheduledFor ? `${formatTime(task.scheduledFor)} · ${shiftChoiceOf(task.scheduledFor) === "morning" ? "Morning" : "Afternoon"}` : "Not scheduled"}
                        </p>
                      </td>
                      <td className="px-3 py-2">
                        <p className="max-w-[130px] truncate font-semibold text-slate-700">{area?.name ?? "No area grouping"}</p>
                        <p className="mt-0.5 max-w-[130px] truncate text-[9.5px] text-slate-500">{zone?.name ?? "Zone not set"}</p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-[10.5px] text-slate-600">
                        <span className="font-bold text-ink-950">{stopsCount}</span> stop{stopsCount === 1 ? "" : "s"} ·{" "}
                        <span className="font-bold text-ink-950">{linksCount}</span> report{linksCount === 1 ? "" : "s"}
                      </td>
                      <td className="px-3 py-2">
                        {task.priorityLevel ? (
                          <Badge tone={priorityTones[task.priorityLevel]} className="!px-1.5 !py-0.5 !text-[9.5px]">{priorityLabels[task.priorityLevel]}</Badge>
                        ) : (
                          <span className="text-[10px] text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {truck || assignment ? (
                          <>
                            <p className="whitespace-nowrap font-semibold text-slate-700">
                              {truck ? truck.vehicleCode : "No truck"}{truck ? ` · ${vehicleTypeLabels[truck.vehicleType]}` : ""}
                            </p>
                            <p className="mt-0.5 flex items-center gap-1 whitespace-nowrap text-[9.5px] text-slate-500">
                              <UserRound size={10} aria-hidden="true" />
                              {assignment ? getDriverName(state, assignment.driverId) : "Unassigned"}
                            </p>
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-amber-700">
                            <AlertTriangle size={11} aria-hidden="true" /> Unassigned
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={taskStatusTones[task.taskStatus]} dot className="!px-1.5 !py-0.5 !text-[9.5px]">
                          {taskStatusLabels[task.taskStatus]}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          variant={isPending ? "primary" : "secondary"}
                          size="sm"
                          icon={isActive ? Route : ChevronRight}
                          onClick={(e) => {
                            e.stopPropagation();
                            openTaskAction(task);
                          }}
                        >
                          {isPending ? "Allocate" : isActive ? "Plan route" : "View"}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t border-slate-100 bg-slate-50/60 px-4 py-2 text-[9.5px] leading-4 text-slate-500">
          Showing {queueTasks.length} of {queueCounts.all} demo tasks. Final status is derived from driver stop outcomes and landfill
          confirmation, never set directly here. Scores and priorities come from the simulated demo heuristic.
        </p>
      </section>
    </>
  );
}
