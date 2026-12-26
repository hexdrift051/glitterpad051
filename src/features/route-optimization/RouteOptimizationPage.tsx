import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Gauge,
  Info,
  Landmark,
  MapPin,
  RefreshCw,
  RotateCcw,
  Route,
  ShieldCheck,
  Truck,
  UserRound,
  XCircle,
} from "lucide-react";
import type { CollectionTask, LoadUnit } from "../../types/domain";
import { confirmRoute, useDemoState } from "../../services/store";
import {
  buildRoutePreview,
  type RouteStopInput,
} from "../../services/route-demo";
import {
  driverHasShiftCovering,
  getActiveAssignment,
  getAssessmentForPoint,
  getCurrentUser,
  getDriverName,
  getLatestAssignment,
  getRoutePlanForTask,
  getRouteStops,
  getTaskArea,
  getTaskShift,
  getZone,
  isDriverFree,
  isTruckFreeForTask,
  sumExpectedLoads,
} from "../../services/derived";
import { PageHeader, RoleNotice } from "../../components/layout/PageHeader";
import { Button } from "../../components/ui/Button";
import { Badge, DemoBadge, DemoTelemetryBadge } from "../../components/ui/Badge";
import { EmptyState, ProgressBar, StatCard } from "../../components/ui/Basic";
import { FormError } from "../../components/ui/Form";
import { OperationalMap, type MapMarker, type MapPinVariant, type MapPolyline } from "../../components/maps/OperationalMap";
import { useToast } from "../../components/feedback/Toast";
import {
  priorityLabels,
  roleLabels,
  taskStatusLabels,
  taskStatusTones,
  unitLabels,
  vehicleTypeLabels,
} from "../../utils/status";
import { formatDateTime, formatTime } from "../../utils/format";
import { cn } from "../../utils/cn";

function formatDuration(minutes: number | null): string {
  if (minutes === null) return "—";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

function priorityVariant(level: string | null | undefined): MapPinVariant {
  if (level === "high") return "high";
  if (level === "medium") return "medium";
  if (level === "low") return "low";
  return "insufficient";
}

const TASK_STATUS_RANK: Record<string, number> = {
  pending: 0,
  assigned: 1,
  in_progress: 2,
  completed: 3,
  partially_completed: 4,
  cancelled: 5,
};

const ROUTE_LEGEND: Array<{ label: string; dotClass: string; ring?: boolean }> = [
  { label: "Start (truck base)", dotClass: "bg-white", ring: true },
  { label: "High priority stop", dotClass: "bg-red-500" },
  { label: "Medium priority stop", dotClass: "bg-amber-500" },
  { label: "Low priority stop", dotClass: "bg-sky-500" },
  { label: "Insufficient data", dotClass: "bg-slate-400" },
  { label: "Landfill (final)", dotClass: "bg-amber-400" },
];

const CAPACITY_CLASS: Record<string, string> = {
  pass: "border-emerald-200 bg-emerald-50/70 text-emerald-900",
  fail: "border-red-200 bg-red-50/70 text-red-900",
  unknown: "border-amber-200 bg-amber-50/70 text-amber-900",
};

export default function RouteOptimizationPage() {
  const state = useDemoState();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentUser = getCurrentUser(state);
  const canPlan = Boolean(currentUser && ["supervisor", "admin"].includes(currentUser.role));

  const queryTaskId = searchParams.get("taskId");

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(() => {
    const preferred =
      state.collectionTasks.find((t) => t.taskReference === "TSK-2026-0143") ??
      state.collectionTasks.find((t) => ["pending", "assigned"].includes(t.taskStatus)) ??
      state.collectionTasks[0];
    return preferred?.taskId ?? null;
  });

  const taskId =
    queryTaskId && state.collectionTasks.some((t) => t.taskId === queryTaskId)
      ? queryTaskId
      : selectedTaskId;

  const [variant, setVariant] = useState(0);
  const [manualOrder, setManualOrder] = useState<string[] | null>(null);
  const [selectedStopKey, setSelectedStopKey] = useState<string | null>(null);
  const [truckChoiceId, setTruckChoiceId] = useState<string | null>(null);
  const [driverChoiceId, setDriverChoiceId] = useState<string | null>(null);
  const [destinationId, setDestinationId] = useState("");
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const task: CollectionTask | null = state.collectionTasks.find((t) => t.taskId === taskId) ?? null;

  const taskStops = useMemo(
    () =>
      task
        ? state.taskStops
            .filter((s) => s.taskId === task.taskId)
            .sort((a, b) => (a.stopSequence ?? 999) - (b.stopSequence ?? 999))
        : [],
    [state.taskStops, task],
  );

  const assignment = task
    ? getActiveAssignment(state, task.taskId) ?? getLatestAssignment(state, task.taskId)
    : undefined;
  const assignedTruck = assignment ? state.trucks.find((t) => t.truckId === assignment.truckId) : undefined;
  const assignedDriver = assignment ? state.driverProfiles.find((d) => d.driverId === assignment.driverId) : undefined;

  const routePlan = task ? getRoutePlanForTask(state, task.taskId) : undefined;
  const routeStops = getRouteStops(state, routePlan?.routePlanId);
  const storedOrder = useMemo(
    () =>
      routeStops
        .filter((rs) => rs.stopType === "collection" && rs.taskStopId)
        .sort((a, b) => a.sequenceNumber - b.sequenceNumber)
        .map((rs) => rs.taskStopId as string),
    [routeStops],
  );

  const editableStatus = Boolean(task && ["pending", "assigned"].includes(task.taskStatus));
  const canConfirmRoute = Boolean(canPlan && task && editableStatus && !routePlan);

  const landfills = useMemo(() => state.facilities.filter((f) => f.facilityType === "landfill"), [state.facilities]);
  const destination = landfills.find((f) => f.facilityId === destinationId) ?? landfills[0] ?? null;

  const taskArea = task ? getTaskArea(state, task) : null;
  const taskZone = taskArea ? getZone(state, taskArea.zoneId) : null;

  /* Pending tasks can pick a truck/driver here; assigned tasks use their assignment. */
  const eligibleTrucks = useMemo(
    () =>
      state.trucks.filter(
        (t) =>
          t.availabilityStatus === "available" &&
          !["maintenance", "out_of_service"].includes(t.operationalStatus) &&
          isTruckFreeForTask(state, t.truckId),
      ),
    [state],
  );

  const recommendedTruck = useMemo(() => {
    if (eligibleTrucks.length === 0) return null;
    const load = sumExpectedLoads(taskStops);
    const knownLoadM3 = load.missingCount === 0 && !load.mixedUnits && load.unit === "m3" ? load.value : null;
    if (knownLoadM3 !== null) {
      const fitting = eligibleTrucks
        .filter((t) => t.capacityValue !== null && t.capacityUnit === "m3" && t.capacityValue >= knownLoadM3)
        .sort((a, b) => (a.capacityValue as number) - (b.capacityValue as number));
      if (fitting.length > 0) return fitting[0];
    }
    return eligibleTrucks[0];
  }, [eligibleTrucks, taskStops]);

  const eligibleDrivers = useMemo(() => {
    if (!task?.scheduledFor) return [];
    return state.driverProfiles.filter(
      (d) =>
        d.employmentStatus === "active" &&
        d.availabilityStatus === "available" &&
        isDriverFree(state, d.driverId) &&
        driverHasShiftCovering(state, d.driverId, task.scheduledFor as string),
    );
  }, [state, task]);

  const effectiveTruckId = assignedTruck
    ? assignedTruck.truckId
    : truckChoiceId && eligibleTrucks.some((t) => t.truckId === truckChoiceId)
      ? truckChoiceId
      : recommendedTruck?.truckId ?? null;
  const effectiveDriverId = assignedDriver
    ? assignedDriver.driverId
    : driverChoiceId && eligibleDrivers.some((d) => d.driverId === driverChoiceId)
      ? driverChoiceId
      : eligibleDrivers[0]?.driverId ?? null;

  const selectedTruck = state.trucks.find((t) => t.truckId === effectiveTruckId) ?? null;
  const selectedDriver = state.driverProfiles.find((d) => d.driverId === effectiveDriverId) ?? null;

  const preview = useMemo(() => {
    if (!task || !destination) return null;
    const inputs: RouteStopInput[] = [];
    taskStops.forEach((ts) => {
      const point = state.collectionPoints.find((p) => p.pointId === ts.pointId);
      if (!point) return;
      const area = point.areaId ? state.areas.find((a) => a.areaId === point.areaId) : undefined;
      inputs.push({
        taskStopId: ts.taskStopId,
        pointId: ts.pointId,
        name: point.name,
        areaName: area?.name ?? null,
        address: point.addressOrLandmark,
        priorityLevel: getAssessmentForPoint(state, point.pointId)?.priorityLevel,
        expectedLoadValue: ts.expectedLoadValue,
        expectedLoadUnit: ts.expectedLoadUnit,
        outcome: ts.stopStatus,
        latitude: point.latitude,
        longitude: point.longitude,
      });
    });
    const order = manualOrder ?? (storedOrder.length > 0 ? storedOrder : undefined);
    return buildRoutePreview({
      start: selectedTruck
        ? { label: selectedTruck.startLocationLabel, latitude: selectedTruck.startLatitude, longitude: selectedTruck.startLongitude }
        : { label: null, latitude: null, longitude: null },
      stops: inputs,
      destination: {
        facilityId: destination.facilityId,
        name: destination.name,
        latitude: destination.latitude,
        longitude: destination.longitude,
      },
      truckCapacityValue: selectedTruck?.capacityValue ?? null,
      truckCapacityUnit: selectedTruck?.capacityUnit ?? null,
      order,
      variant,
    });
  }, [state, task, taskStops, selectedTruck, destination, manualOrder, storedOrder, variant]);

  const collectionPreviewStops = useMemo(
    () => (preview ? preview.stops.filter((s) => s.stopType === "collection") : []),
    [preview],
  );
  const landfillPreviewStop = preview?.stops.find((s) => s.stopType === "landfill") ?? null;
  const selectedPreviewStop = preview?.stops.find((s) => s.key === selectedStopKey) ?? null;
  const baseOrder = preview?.collectionOrder ?? [];

  /* Map data */
  const mapMarkers = useMemo<MapMarker[]>(() => {
    const markers: MapMarker[] = [];
    if (selectedTruck && selectedTruck.startLatitude !== null && selectedTruck.startLongitude !== null) {
      markers.push({
        id: "route-start",
        latitude: selectedTruck.startLatitude,
        longitude: selectedTruck.startLongitude,
        label: "Start",
        title: selectedTruck.startLocationLabel ?? "Truck start location",
        sublabel: `${selectedTruck.vehicleCode} assigned start location`,
        variant: "start",
        kind: "start",
      });
    }
    collectionPreviewStops.forEach((ps) => {
      if (ps.latitude === null || ps.longitude === null) return;
      const level = ps.priorityLevel ?? "insufficient_data";
      const loadText =
        ps.expectedLoadValue !== null && ps.expectedLoadUnit
          ? `${ps.expectedLoadValue} ${unitLabels[ps.expectedLoadUnit]}`
          : "load unknown";
      markers.push({
        id: `route-${ps.key}`,
        latitude: ps.latitude,
        longitude: ps.longitude,
        label: priorityLabels[level],
        title: `${ps.sequenceNumber}. ${ps.name}`,
        sublabel: `${priorityLabels[level]} priority · est. ${loadText} · leg ${ps.legDistanceKm} km`,
        variant: priorityVariant(ps.priorityLevel),
        number: ps.sequenceNumber,
        selected: selectedStopKey === ps.key,
        kind: "stop",
      });
    });
    if (landfillPreviewStop && landfillPreviewStop.latitude !== null && landfillPreviewStop.longitude !== null) {
      markers.push({
        id: "route-landfill",
        latitude: landfillPreviewStop.latitude,
        longitude: landfillPreviewStop.longitude,
        label: "Landfill · final stop",
        title: landfillPreviewStop.name,
        sublabel: `Final destination · facility type: landfill · leg ${landfillPreviewStop.legDistanceKm} km`,
        variant: "landfill",
        kind: "landfill",
        selected: selectedStopKey === "landfill",
      });
    }
    return markers;
  }, [selectedTruck, collectionPreviewStops, landfillPreviewStop, selectedStopKey]);

  const mapPolylines = useMemo<MapPolyline[]>(() => {
    const points: [number, number][] = [];
    if (selectedTruck && selectedTruck.startLatitude !== null && selectedTruck.startLongitude !== null) {
      points.push([selectedTruck.startLatitude, selectedTruck.startLongitude]);
    }
    if (preview) {
      preview.stops.forEach((ps) => {
        if (ps.latitude !== null && ps.longitude !== null) points.push([ps.latitude, ps.longitude]);
      });
    }
    if (points.length < 2) return [];
    return [{ id: "route-preview", points, color: "#0d9488", weight: 4, opacity: 0.88 }];
  }, [selectedTruck, preview]);

  const mapFitKey = `route|${taskId ?? "none"}|${selectedTruck?.truckId ?? "none"}|${destination?.facilityId ?? "none"}|${baseOrder.join("-")}|${variant}`;

  /* Handlers */
  const changeTask = (nextId: string) => {
    setSelectedTaskId(nextId);
    setSearchParams({ taskId: nextId }, { replace: true });
    setVariant(0);
    setManualOrder(null);
    setSelectedStopKey(null);
    setTruckChoiceId(null);
    setDriverChoiceId(null);
    setDestinationId("");
    setConfirmError(null);
  };

  const moveStop = (stopId: string, direction: -1 | 1) => {
    if (!canConfirmRoute) return;
    const current = manualOrder ?? baseOrder;
    const index = current.indexOf(stopId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= current.length) return;
    const next = [...current];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setManualOrder(next);
    setSelectedStopKey(stopId);
    setConfirmError(null);
  };

  const regenerate = () => {
    if (!canConfirmRoute) return;
    setManualOrder(null);
    setVariant((v) => (v + 1) % 3);
    setSelectedStopKey(null);
    setConfirmError(null);
  };

  const resetDraft = () => {
    setVariant(0);
    setManualOrder(null);
    setSelectedStopKey(null);
    setTruckChoiceId(null);
    setDriverChoiceId(null);
    setDestinationId("");
    setConfirmError(null);
  };

  const previewStopsReady = Boolean(
    preview &&
      preview.stops.length > 1 &&
      !preview.missingStart &&
      !preview.startMissingCoordinates &&
      preview.missingCoordinatesCount === 0 &&
      preview.distanceKm !== null,
  );

  const confirmBlockedReason = (() => {
    if (routePlan) return "This task already has a confirmed route.";
    if (!task) return "Select a task.";
    if (!canPlan) return "Only a supervisor or administrator can confirm a route in this demo.";
    if (!editableStatus) return "Only a pending or assigned task can receive a confirmed route.";
    if (!destination) return "No facility typed landfill is configured. The route cannot be confirmed.";
    if (taskStops.length === 0) return "This task has no collection stops.";
    if (!selectedTruck) return "Select an available truck for the route.";
    if (!selectedDriver) return "Select an available driver with a covering shift for the route.";
    if (!preview) return "Route preview is not available.";
    if (preview.capacityStatus === "fail") return "Capacity check failed. Reduce the planned load or choose a larger truck before confirming.";
    if (preview.capacityStatus === "unknown") return "Capacity data is missing or mismatched. Fix the data before confirming.";
    if (preview.missingStart || preview.startMissingCoordinates) return "The truck's start location has no map coordinates. Update it in Truck Management.";
    if (preview.missingCoordinatesCount > 0) return "One or more stops have no map coordinates. Update the collection point first.";
    if (preview.distanceKm === null) return "Route distance cannot be calculated.";
    if (preview.stops[preview.stops.length - 1]?.stopType !== "landfill") return "The final route stop must be the landfill facility.";
    return null;
  })();
  const canConfirm = canConfirmRoute && confirmBlockedReason === null;

  const handleConfirm = () => {
    if (!task || !preview || !destination) return;
    if (!canConfirmRoute) {
      setConfirmError(confirmBlockedReason ?? "Route confirmation is not available for this task.");
      return;
    }
    if (!selectedTruck || !selectedDriver) {
      setConfirmError(confirmBlockedReason ?? "Select an available truck and driver.");
      return;
    }
    if (confirmBlockedReason) {
      setConfirmError(confirmBlockedReason);
      return;
    }
    try {
      const result = confirmRoute({
        taskId: task.taskId,
        truckId: selectedTruck.truckId,
        driverId: selectedDriver.driverId,
        destinationFacilityId: destination.facilityId,
        orderedTaskStopIds: preview.collectionOrder,
      });
      setConfirmError(null);
      setManualOrder(null);
      setSelectedStopKey(null);
      toast.success(
        "Route confirmed & sent to driver",
        `${task.taskReference}: ${preview.collectionOrder.length} collection stop${preview.collectionOrder.length === 1 ? "" : "s"}, then ${destination.name}. Plan ${result.routePlanId.slice(-6)} is saved and the driver demo view can start.`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not confirm the route.";
      setConfirmError(message);
      toast.error("Route confirmation blocked", message);
    }
  };

  const sortedTasks = useMemo(
    () =>
      [...state.collectionTasks].sort((a, b) => {
        const diff = (TASK_STATUS_RANK[a.taskStatus] ?? 9) - (TASK_STATUS_RANK[b.taskStatus] ?? 9);
        if (diff !== 0) return diff;
        return new Date(a.scheduledFor ?? 0).getTime() - new Date(b.scheduledFor ?? 0).getTime();
      }),
    [state.collectionTasks],
  );

  const selectedDriverShift = task && selectedDriver ? getTaskShift(state, task, selectedDriver.driverId) : undefined;

  /* Summary values */
  const taskLoadSum = useMemo(() => sumExpectedLoads(taskStops), [taskStops]);
  const loadTone = preview?.capacityStatus === "pass" ? "emerald" : preview?.capacityStatus === "fail" ? "red" : "amber";
  const cardLoadValue = preview ? preview.knownLoadValue ?? preview.knownPartialLoadValue : null;
  const cardLoadUnit: LoadUnit | null = preview?.knownLoadUnit ?? taskLoadSum.unit;
  const loadCardHint = !preview || collectionPreviewStops.length === 0
    ? "No stop loads recorded"
    : preview.missingLoadCount > 0
      ? `${preview.missingLoadCount} stop load missing — capacity unknown`
      : preview.capacityStatus === "fail"
        ? "Planned load exceeds truck capacity"
        : `${collectionPreviewStops.length} stop load${collectionPreviewStops.length === 1 ? "" : "s"} · demo estimate`;
  const stopsHint = `${collectionPreviewStops.length} collection + landfill final${preview && preview.missingCoordinatesCount > 0 ? " · coordinates missing" : ""}`;
  const utilTone = preview?.capacityStatus === "fail" ? "red" : preview?.isHighUtilization ? "amber" : "emerald";

  const truckLabel = (t: (typeof state.trucks)[number]) => {
    const cap = t.capacityValue !== null && t.capacityUnit ? `${t.capacityValue} ${unitLabels[t.capacityUnit]}` : "capacity missing";
    return `${t.vehicleCode} · ${vehicleTypeLabels[t.vehicleType]} · ${cap}`;
  };

  const routeConfirmedLabel = routePlan
    ? routePlan.routeStatus === "assigned"
      ? "Confirmed & sent to driver"
      : routePlan.routeStatus === "in_progress"
        ? "In progress"
        : routePlan.routeStatus === "completed"
          ? "Completed"
          : routePlan.routeStatus.replace(/_/g, " ")
    : null;

  const resetDisabled =
    variant === 0 && manualOrder === null && selectedStopKey === null && truckChoiceId === null && driverChoiceId === null && destinationId === "";

  return (
    <>
      <PageHeader
        moduleNo="11"
        title="Route Optimization"
        description="Stop Assistant: sequence the selected collection stops from the truck's assigned start location, check the truck payload capacity against the known demo load, and end the route at a facility typed landfill."
        meta={
          <>
            <DemoBadge />
            <Badge tone="amber" dot>ILLUSTRATIVE FRONTEND ROUTE / DEMO OPTIMIZATION</Badge>
          </>
        }
        actions={
          <Button variant="secondary" icon={RotateCcw} onClick={resetDraft} disabled={resetDisabled}>
            Reset draft
          </Button>
        }
      />

      {!canPlan ? (
        <RoleNotice>
          <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            You are viewing as {roleLabels[currentUser?.role ?? "resident"]}. Route planning and confirmation are read-only for this role:
            only a supervisor or administrator can confirm a route and send it to the driver. Drivers see and update their assigned route in
            Collection Monitoring.
          </span>
        </RoleNotice>
      ) : null}

      {/* Route settings */}
      <section className="card mb-3 p-3.5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="text-sm font-extrabold text-ink-950">Route settings</h2>
            <Badge tone="slate" dot>STOP ASSISTANT</Badge>
            <Badge tone="blue" dot>DEMO SEQUENCE · {preview?.variantLabel ?? "—"}</Badge>
            {manualOrder ? <Badge tone="amber" dot>MANUAL ORDER</Badge> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" icon={RefreshCw} onClick={regenerate} disabled={!canConfirmRoute}>
              Regenerate sequence
            </Button>
            <Button variant="ghost" size="sm" icon={RotateCcw} onClick={resetDraft} disabled={resetDisabled}>
              Reset
            </Button>
          </div>
        </div>
        <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-4">
          <div className="min-w-0">
            <label htmlFor="route-task" className="label !text-[10px]">Task</label>
            <select
              id="route-task"
              value={taskId ?? ""}
              onChange={(e) => changeTask(e.target.value)}
              className="select h-9 text-[11.5px]"
            >
              {sortedTasks.map((t) => (
                <option key={t.taskId} value={t.taskId}>
                  {t.taskReference} · {taskStatusLabels[t.taskStatus]} · {t.taskTitle}
                </option>
              ))}
            </select>
            <p className="mt-1 truncate text-[9.5px] text-slate-500">
              {task ? `${task.scheduledFor ? formatDateTime(task.scheduledFor) : "Not scheduled"} · ${taskArea?.name ?? "No area"} · ${taskZone?.name ?? "No zone"}` : "No task selected"}
            </p>
          </div>
          <div className="min-w-0">
            <label htmlFor="route-truck" className="label !text-[10px]">
              Truck {assignedTruck ? <span className="font-normal text-slate-400">— from assignment</span> : null}
            </label>
            {assignedTruck ? (
              <select id="route-truck" value={assignedTruck.truckId} disabled className="select h-9 text-[11.5px]">
                <option value={assignedTruck.truckId}>{truckLabel(assignedTruck)}</option>
              </select>
            ) : (
              <select
                id="route-truck"
                value={effectiveTruckId ?? ""}
                onChange={(e) => { setTruckChoiceId(e.target.value || null); setConfirmError(null); }}
                disabled={eligibleTrucks.length === 0 || !canConfirmRoute}
                className="select h-9 text-[11.5px]"
              >
                {eligibleTrucks.length === 0 ? (
                  <option value="">No available truck</option>
                ) : (
                  eligibleTrucks.map((t) => (
                    <option key={t.truckId} value={t.truckId}>{truckLabel(t)}</option>
                  ))
                )}
              </select>
            )}
            <p className="mt-1 truncate text-[9.5px] text-slate-500">
              {assignedTruck
                ? `Start: ${assignedTruck.startLocationLabel ?? "not set"} · payload ${assignedTruck.capacityValue !== null && assignedTruck.capacityUnit ? `${assignedTruck.capacityValue} ${unitLabels[assignedTruck.capacityUnit]}` : "missing"}`
                : "Truck payload and start location come from Truck Management."}
            </p>
          </div>
          <div className="min-w-0">
            <label htmlFor="route-driver" className="label !text-[10px]">
              Driver {assignedDriver ? <span className="font-normal text-slate-400">— from assignment</span> : null}
            </label>
            {assignedDriver ? (
              <select id="route-driver" value={assignedDriver.driverId} disabled className="select h-9 text-[11.5px]">
                <option value={assignedDriver.driverId}>{getDriverName(state, assignedDriver.driverId)} · {assignedDriver.employeeCode ?? "No code"}</option>
              </select>
            ) : (
              <select
                id="route-driver"
                value={effectiveDriverId ?? ""}
                onChange={(e) => { setDriverChoiceId(e.target.value || null); setConfirmError(null); }}
                disabled={eligibleDrivers.length === 0 || !canConfirmRoute}
                className="select h-9 text-[11.5px]"
              >
                {eligibleDrivers.length === 0 ? (
                  <option value="">No eligible driver</option>
                ) : (
                  eligibleDrivers.map((d) => (
                    <option key={d.driverId} value={d.driverId}>
                      {getDriverName(state, d.driverId)} · {d.employeeCode ?? "No code"}
                    </option>
                  ))
                )}
              </select>
            )}
            <p className="mt-1 truncate text-[9.5px] text-slate-500">
              {selectedDriver
                ? selectedDriverShift
                  ? `Shift ${formatTime(selectedDriverShift.startTime)}–${formatTime(selectedDriverShift.endTime)} · ${selectedDriver.employeeCode ?? "No code"}`
                  : "No covering shift found for this task time"
                : "Only active, available drivers with a covering shift are listed."}
            </p>
          </div>
          <div className="min-w-0">
            <label htmlFor="route-destination" className="label !text-[10px]">Final destination <span className="font-normal text-slate-400">— landfill only</span></label>
            {destination ? (
              <select
                id="route-destination"
                value={destination.facilityId}
                onChange={(e) => { setDestinationId(e.target.value); setConfirmError(null); }}
                disabled={landfills.length <= 1 || Boolean(routePlan) || !canPlan}
                className="select h-9 text-[11.5px]"
              >
                {landfills.map((f) => (
                  <option key={f.facilityId} value={f.facilityId}>{f.name} · landfill</option>
                ))}
              </select>
            ) : (
              <div className="input flex h-9 items-center text-[11px] font-semibold text-red-600">No landfill facility configured</div>
            )}
            <p className="mt-1 truncate text-[9.5px] text-slate-500">
              Facility type: landfill · CDA interview reference, confirm destination details.
            </p>
          </div>
        </div>
      </section>

      {/* Summary cards */}
      <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="Estimated distance"
          value={<>{preview?.distanceKm !== null && preview ? preview.distanceKm : "—"}<span className="text-xs font-bold text-slate-400"> km</span></>}
          hint="Demo estimate · road factor 1.18"
          icon={Route}
          tone="blue"
        />
        <StatCard
          label="Estimated time"
          value={formatDuration(preview?.durationMinutes ?? null)}
          hint="Demo ETA · 22 km/h + stop time"
          icon={Clock}
          tone="teal"
        />
        <StatCard
          label="Stops"
          value={<>{collectionPreviewStops.length}<span className="text-xs font-bold text-slate-400"> + landfill</span></>}
          hint={stopsHint}
          icon={MapPin}
          tone="slate"
        />
        <StatCard
          label="Expected load"
          value={
            cardLoadValue !== null ? (
              <>{cardLoadValue}<span className="text-xs font-bold text-slate-400"> {cardLoadUnit ? unitLabels[cardLoadUnit] : ""}</span></>
            ) : (
              "—"
            )
          }
          hint={loadCardHint}
          icon={Gauge}
          tone={loadTone}
        />
        <StatCard
          label="Truck capacity"
          value={
            selectedTruck ? (
              selectedTruck.capacityValue !== null && selectedTruck.capacityUnit ? (
                <>{selectedTruck.capacityValue}<span className="text-xs font-bold text-slate-400"> {unitLabels[selectedTruck.capacityUnit]}</span></>
              ) : (
                "Missing"
              )
            ) : (
              "—"
            )
          }
          hint={selectedTruck ? `${selectedTruck.vehicleCode} payload · separate from container sizes` : "No truck selected"}
          icon={Truck}
          tone={!selectedTruck || selectedTruck.capacityValue === null ? "amber" : "slate"}
        />
        <StatCard
          label="Utilization"
          value={
            preview?.utilizationPct !== null && preview?.utilizationPct !== undefined ? (
              <>{preview.utilizationPct}<span className="text-xs font-bold text-slate-400">%</span></>
            ) : (
              "—"
            )
          }
          hint={preview?.capacityStatus === "fail" ? "Over capacity · confirmation blocked" : preview?.isHighUtilization ? "High utilization (≥ 90%)" : "Known load ÷ truck payload"}
          icon={ShieldCheck}
          tone={preview?.utilizationPct === null || preview?.utilizationPct === undefined ? "amber" : utilTone}
        />
      </div>

      {/* Map + ordered stop list */}
      <div className="mb-3 grid items-stretch gap-4 xl:grid-cols-[1.08fr_0.92fr]">
        <section className="card flex min-w-0 flex-col overflow-hidden">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-ink-950">Route map</h2>
              <p className="mt-0.5 truncate text-[10.5px] text-slate-500">
                Start at {selectedTruck?.startLocationLabel ?? "truck start"} → {collectionPreviewStops.length} stops → {destination?.name ?? "landfill"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Badge tone="slate" dot className="!text-[9.5px]">OSM MAP · DEMO PIN POSITIONS</Badge>
              <DemoTelemetryBadge />
            </div>
          </div>
          <div className="p-2.5">
            <OperationalMap
              markers={mapMarkers}
              polylines={mapPolylines}
              height={252}
              fitKey={mapFitKey}
              fitToMarkers={mapMarkers.length > 0}
              selectedMarkerId={selectedStopKey ? `route-${selectedStopKey}` : null}
              onMarkerClick={(markerId) => {
                if (markerId.startsWith("route-") && markerId !== "route-start") {
                  setSelectedStopKey(markerId.slice("route-".length));
                }
              }}
              emptyMessage={
                <div className="w-[270px] rounded-2xl border border-slate-200 bg-white px-4 py-3 text-center shadow-sm">
                  <MapPin size={18} className="mx-auto text-slate-400" aria-hidden="true" />
                  <p className="mt-1.5 text-xs font-bold text-ink-950">No route points to show</p>
                  <p className="mt-1 text-[10.5px] leading-4 text-slate-500">Select a task with collection stops and a truck with a start location.</p>
                </div>
              }
            />
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 px-4 py-2">
            {ROUTE_LEGEND.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5 text-[9.5px] font-medium text-slate-600">
                <span className={cn("h-2 w-2 rounded-full", item.dotClass, item.ring && "ring-1 ring-slate-400")} aria-hidden="true" />
                {item.label}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5 text-[9.5px] font-medium text-slate-600">
              <span className="h-0.5 w-4 rounded bg-teal-600" aria-hidden="true" />
              Route line
            </span>
          </div>
          <div className="mt-auto flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-100 bg-slate-50/60 px-4 py-2 text-[10.5px]">
            {selectedPreviewStop ? (
              <>
                <Badge tone={selectedPreviewStop.stopType === "landfill" ? "amber" : selectedPreviewStop.priorityLevel ? "blue" : "slate"} dot className="!text-[9.5px]">
                  {selectedPreviewStop.stopType === "landfill" ? "Landfill · final stop" : `Stop ${selectedPreviewStop.sequenceNumber}`}
                </Badge>
                <span className="min-w-0 truncate font-bold text-ink-950">{selectedPreviewStop.name}</span>
                <span className="truncate text-slate-500">
                  {selectedPreviewStop.stopType === "landfill"
                    ? `Final destination after the last collection stop · leg ${selectedPreviewStop.legDistanceKm} km`
                    : `${selectedPreviewStop.priorityLevel ? `${priorityLabels[selectedPreviewStop.priorityLevel]} priority` : "Not assessed"} · est. ${selectedPreviewStop.expectedLoadValue !== null && selectedPreviewStop.expectedLoadUnit ? `${selectedPreviewStop.expectedLoadValue} ${unitLabels[selectedPreviewStop.expectedLoadUnit]}` : "load unknown"} · leg ${selectedPreviewStop.legDistanceKm} km`}
                </span>
              </>
            ) : (
              <span className="text-slate-500">Select a stop pin or a row in the ordered list to highlight it and see its details.</span>
            )}
          </div>
        </section>

        <section className="card flex min-w-0 flex-col overflow-hidden">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
            <div>
              <h2 className="text-sm font-extrabold text-ink-950">Ordered route stops</h2>
              <p className="mt-0.5 text-[10.5px] text-slate-500">
                {canConfirmRoute ? "Use the arrows to reorder collection stops. The landfill always stays last." : "Sequence is read-only for this task."}
              </p>
            </div>
            <Badge tone="slate" dot>{preview ? preview.stops.length : 0} stops</Badge>
          </div>

          {!preview || preview.stops.length === 0 ? (
            <div className="p-4">
              <EmptyState icon={Route} title="No route stops" text="This task has no collection stops to sequence yet." compact />
            </div>
          ) : (
            <div className="scroll-thin max-h-[252px] space-y-1.5 overflow-y-auto p-2.5">
              {preview.stops.map((ps) => {
                const isLandfill = ps.stopType === "landfill";
                const index = baseOrder.indexOf(ps.key);
                const selected = selectedStopKey === ps.key;
                const canMove = canConfirmRoute && !isLandfill && index >= 0;
                return (
                  <div
                    key={ps.key}
                    className={cn(
                      "flex items-stretch gap-1.5 rounded-xl border transition",
                      selected
                        ? "border-brand-500 bg-brand-50/60 ring-1 ring-brand-500"
                        : "border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50/60",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedStopKey(ps.key)}
                      aria-pressed={selected}
                      className="flex min-w-0 flex-1 items-start gap-2.5 rounded-xl px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                    >
                      <span
                        className={cn(
                          "mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[10.5px] font-extrabold",
                          isLandfill
                            ? "bg-amber-100 text-amber-800"
                            : selected
                              ? "bg-brand-600 text-white"
                              : "bg-slate-100 text-slate-600",
                        )}
                      >
                        {ps.sequenceNumber}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                          <span className="truncate text-[11.5px] font-extrabold text-ink-950">{ps.name}</span>
                          {isLandfill ? (
                            <Badge tone="amber" dot className="!shrink-0 !px-1.5 !py-0.5 !text-[9px]">Landfill · final</Badge>
                          ) : ps.priorityLevel ? (
                            <Badge tone={ps.priorityLevel === "high" ? "red" : ps.priorityLevel === "medium" ? "amber" : ps.priorityLevel === "low" ? "blue" : "slate"} className="!shrink-0 !px-1.5 !py-0.5 !text-[9px]">
                              {priorityLabels[ps.priorityLevel]}
                            </Badge>
                          ) : (
                            <Badge tone="slate" className="!shrink-0 !px-1.5 !py-0.5 !text-[9px]">Not assessed</Badge>
                          )}
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] leading-4 text-slate-500">
                          {isLandfill ? (
                            <span>Final destination · facility type: landfill</span>
                          ) : (
                            <>
                              <span className="truncate">{ps.areaName ?? "Unassigned area"}</span>
                              <span>
                                {ps.expectedLoadValue !== null && ps.expectedLoadUnit
                                  ? `${ps.expectedLoadValue} ${unitLabels[ps.expectedLoadUnit]}`
                                  : "Load missing — check required"}
                              </span>
                            </>
                          )}
                          <span>· leg {ps.legDistanceKm} km</span>
                        </span>
                      </span>
                    </button>
                    {!isLandfill ? (
                      <div className="flex shrink-0 flex-col justify-center gap-1 pr-1.5">
                        <button
                          type="button"
                          onClick={() => moveStop(ps.key, -1)}
                          disabled={!canMove || index <= 0}
                          aria-label={`Move ${ps.name} up`}
                          title="Move stop earlier"
                          className="inline-flex h-5 w-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition hover:border-brand-300 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ArrowUp size={11} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveStop(ps.key, 1)}
                          disabled={!canMove || index >= baseOrder.length - 1}
                          aria-label={`Move ${ps.name} down`}
                          title="Move stop later"
                          className="inline-flex h-5 w-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition hover:border-brand-300 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ArrowDown size={11} aria-hidden="true" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
          <p className="mt-auto shrink-0 border-t border-slate-100 bg-slate-50/60 px-4 py-2 text-[9.5px] leading-4 text-slate-500">
            Sequence uses a transparent frontend demo heuristic ({preview?.algorithmLabel ?? "frontend-demo-heuristic"}). It is illustrative only — not
            an OR-Tools result and not live traffic-aware optimization. Estimated loads are demo values, never smart-bin sensor readings.
          </p>
        </section>
      </div>

      {/* Capacity review, confirmation and destination */}
      <section className="card p-4">
        <div className="grid gap-4 xl:grid-cols-[1.42fr_0.58fr]">
          <div className="min-w-0">
            {routePlan ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="emerald" icon={CheckCircle2}>ROUTE CONFIRMED — {routeConfirmedLabel?.toUpperCase()}</Badge>
                  <Badge tone="slate" dot>VERSION {routePlan.versionNumber}</Badge>
                  <Badge tone="blue" dot>DEMO ROUTE</Badge>
                </div>
                <h2 className="font-display text-base font-extrabold leading-tight text-ink-950">Route confirmed &amp; sent to the driver demo view</h2>
                <p className="text-[11.5px] leading-5 text-slate-600">
                  <strong className="font-bold text-ink-950">{task?.taskReference}</strong> route version {routePlan.versionNumber} was saved on{" "}
                  {formatDateTime(routePlan.approvedAt ?? routePlan.generatedAt)} with the sequence shown above. Approval locked this version for the assigned{" "}
                  driver and truck; the route ends at <strong className="font-bold text-ink-950">{destination?.name ?? "the landfill"}</strong> after the last collection stop.
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-[10.5px] text-slate-600">
                  <span>Capacity check: <strong className={cn("font-bold", routePlan.capacityCheckStatus === "pass" ? "text-emerald-700" : routePlan.capacityCheckStatus === "fail" ? "text-red-700" : "text-amber-800")}>{routePlan.capacityCheckStatus.toUpperCase()}</strong></span>
                  <span>
                    Known load:{" "}
                    <strong className="font-bold text-ink-950">
                      {routePlan.knownLoadValue !== null && routePlan.knownLoadUnit ? `${routePlan.knownLoadValue} ${unitLabels[routePlan.knownLoadUnit]}` : "not recorded"}
                    </strong>
                  </span>
                  <span>Truck capacity snapshot: <strong className="font-bold text-ink-950">{routePlan.truckCapacitySnapshot !== null ? `${routePlan.truckCapacitySnapshot}${routePlan.knownLoadUnit ? ` ${unitLabels[routePlan.knownLoadUnit]}` : ""}` : "not recorded"}</strong></span>
                  <span className="text-slate-500">{routePlan.algorithmLabel}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" icon={MapPin} onClick={() => navigate("/collection-monitoring")}>
                    Open Collection Monitoring
                  </Button>
                  <span className="text-[10px] leading-4 text-slate-500">
                    The assigned driver sees the route in the driver demo view and records Completed, Incomplete or Missed outcomes there. Final task status comes from those outcomes and landfill delivery confirmation.
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ShieldCheck size={15} className="text-brand-600" aria-hidden="true" />
                    <h2 className="text-sm font-extrabold text-ink-950">Capacity check &amp; route confirmation</h2>
                    {preview ? (
                      <Badge
                        tone={preview.capacityStatus === "pass" ? "emerald" : preview.capacityStatus === "fail" ? "red" : "amber"}
                        dot
                        className="!text-[9.5px]"
                      >
                        CAPACITY CHECK: {preview.capacityStatus.toUpperCase()}
                      </Badge>
                    ) : null}
                  </div>
                  <span className="text-[9.5px] text-slate-400">{preview?.algorithmLabel ?? "frontend-demo-heuristic"}</span>
                </div>

                <FormError message={confirmError ?? undefined} />

                {preview ? (
                  <div className={cn("flex items-start gap-2 rounded-2xl border px-3 py-2.5 text-[11.5px] leading-5", CAPACITY_CLASS[preview.capacityStatus])}>
                    {preview.capacityStatus === "pass" ? (
                      <CheckCircle2 size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                    ) : preview.capacityStatus === "fail" ? (
                      <XCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      <strong className="font-bold">
                        {preview.capacityStatus === "pass" ? "Capacity check passed. " : preview.capacityStatus === "fail" ? "Hard capacity failure — confirmation blocked. " : "Capacity data missing / check required. "}
                      </strong>
                      {preview.capacityMessage}
                      {preview.missingStart || preview.startMissingCoordinates
                        ? " The truck start location has no coordinates."
                        : ""}
                      {preview.missingCoordinatesCount > 0
                        ? ` ${preview.missingCoordinatesCount} stop${preview.missingCoordinatesCount === 1 ? "" : "s"} have no map coordinates.`
                        : ""}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-[11.5px] leading-5 text-amber-900">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span>Select a task, truck, driver and landfill facility to build a route preview and run the capacity check.</span>
                  </div>
                )}

                {preview?.utilizationPct !== null && preview?.utilizationPct !== undefined ? (
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[10px] text-slate-500">
                      <span>Truck payload utilization (known demo load ÷ recorded truck capacity)</span>
                      <strong className={cn("font-extrabold", preview.capacityStatus === "fail" ? "text-red-700" : preview.isHighUtilization ? "text-amber-800" : "text-emerald-700")}>
                        {preview.utilizationPct}%
                      </strong>
                    </div>
                    <ProgressBar
                      value={Math.min(100, preview.utilizationPct)}
                      tone={preview.capacityStatus === "fail" ? "red" : preview.isHighUtilization ? "amber" : "emerald"}
                      label="Truck payload utilization"
                    />
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    icon={CheckCircle2}
                    onClick={handleConfirm}
                    disabled={!canConfirm}
                  >
                    {task?.taskStatus === "pending" ? "Confirm route, assign & send to driver" : "Confirm route & send to driver"}
                  </Button>
                  <span className={cn("max-w-[460px] text-[10px] leading-4", canConfirm ? "text-slate-500" : "font-medium text-amber-800")}>
                    {canConfirm
                      ? `Starts at ${selectedTruck?.startLocationLabel ?? "the truck start location"} and ends at ${destination?.name ?? "the landfill"}. Confirming saves this version and notifies the driver in the demo.`
                      : confirmBlockedReason ?? "Route confirmation is not available yet."}
                  </span>
                </div>
                <p className="flex items-start gap-1.5 text-[9.5px] leading-4 text-slate-500">
                  <Info size={11} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                  <span>
                    Container sizes (Skip 8 m³, Trolley 1.1 m³, Wheel Bin 240 L) are never used as truck payload capacity. Loads and ETAs are demo
                    estimates; there is no OR-Tools service and no live traffic data.
                    {task?.taskStatus === "pending" && canConfirm ? " Confirming a pending task also records the truck and driver assignment." : ""}
                  </span>
                </p>
              </div>
            )}
          </div>

          <aside className="rounded-2xl border border-amber-200/70 bg-amber-50/40 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-amber-900">
                <Landmark size={14} aria-hidden="true" />
                Final destination
              </h3>
              {routePlan ? (
                <Badge tone="emerald" dot className="!text-[9px] !px-1.5 !py-0.5">CONFIRMED V{routePlan.versionNumber}</Badge>
              ) : (
                <Badge tone="amber" dot className="!text-[9px] !px-1.5 !py-0.5">FINAL ROUTE STOP</Badge>
              )}
            </div>
            {destination ? (
              <>
                <p className="mt-2 flex items-start gap-1.5 font-display text-[15px] font-extrabold leading-snug text-ink-950">
                  <MapPin size={15} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
                  {destination.name}
                </p>
                <p className="mt-1 text-[10.5px] leading-4 text-slate-600">
                  {destination.addressOrReference ?? "Landfill reference from the CDA interview"}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge tone="amber" className="!text-[9px] !px-1.5 !py-0.5">Facility type: landfill</Badge>
                  <Badge tone="slate" className="!text-[9px] !px-1.5 !py-0.5">Last stop in sequence</Badge>
                </div>
                <p className="mt-2 text-[9.5px] leading-4 text-amber-900/80">
                  CDA interview reference — confirm destination details. The landfill is never an ordinary collection point; operations inside the
                  landfill are outside project scope.
                </p>
              </>
            ) : (
              <p className="mt-2 text-[11px] leading-5 text-red-700">
                No facility with type <strong className="font-bold">landfill</strong> exists. Route confirmation is blocked until a landfill facility is
                configured.
              </p>
            )}
            <div className="mt-3 space-y-1.5 border-t border-amber-200/70 pt-2.5 text-[10.5px] text-slate-600">
              <p className="flex items-start gap-1.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-ink-950">Route start:</strong> {selectedTruck ? `${selectedTruck.startLocationLabel ?? "Not recorded"} (${selectedTruck.vehicleCode})` : "No truck selected"}
                </span>
              </p>
              <p className="flex items-start gap-1.5">
                <UserRound size={12} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-ink-950">Driver:</strong>{" "}
                  {selectedDriver
                    ? `${getDriverName(state, selectedDriver.driverId)}${selectedDriverShift ? ` · shift ${formatTime(selectedDriverShift.startTime)}–${formatTime(selectedDriverShift.endTime)}` : ""}`
                    : "No eligible driver selected"}
                </span>
              </p>
              <p className="flex items-start gap-1.5">
                <CheckCircle2 size={12} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-ink-950">Send to:</strong> driver demo view in Collection Monitoring after confirmation.
                </span>
              </p>
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}
