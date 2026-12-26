import { useRef, useState } from "react";
import { Camera, RefreshCw, Upload, X } from "lucide-react";
import type {
  CollectionPoint,
  CollectionRecord,
  CollectionTask,
  DemoState,
  RouteStop,
  StopOutcome,
  TaskStop,
} from "../../types/domain";
import {
  getActiveAssignment,
  getLatestAssignment,
  getRoutePlanForTask,
  getRouteStops,
  getTaskDestination,
  getTaskStops,
  getTruckTelemetry,
} from "../../services/derived";
import { stopStatusLabels, stopStatusTones, type Tone } from "../../utils/status";
import { formatTime } from "../../utils/format";
import {
  type MapMarker,
  type MapPolyline,
  type MapPinVariant,
} from "../../components/maps/OperationalMap";
import { cn } from "../../utils/cn";

export type StopStatus = StopOutcome | "in_progress";

export function stopStatusText(status: StopStatus): string {
  if (status === "in_progress") return "In progress";
  return stopStatusLabels[status] ?? status;
}

export function stopStatusTone(status: StopStatus): Tone {
  if (status === "in_progress") return "amber";
  return stopStatusTones[status] ?? "slate";
}

export function karachiHour(iso: string): number {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 0;
  return Number(
    new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Karachi" }).format(d),
  );
}

export interface StopRow {
  stop: TaskStop;
  routeStop: RouteStop | undefined;
  point: CollectionPoint | undefined;
  seq: number;
  status: StopStatus;
  updatedAt: string | null;
  records: CollectionRecord[];
}

/** Collection stop rows for a task, ordered by route sequence when a route exists. */
export function buildStopRows(state: DemoState, taskId: string): StopRow[] {
  const routePlan = getRoutePlanForTask(state, taskId);
  const routeStops = getRouteStops(state, routePlan?.routePlanId).filter((rs) => rs.stopType === "collection");
  const rsByTaskStop = new Map<string, RouteStop>();
  routeStops.forEach((rs) => {
    if (rs.taskStopId) rsByTaskStop.set(rs.taskStopId, rs);
  });
  const stops = getTaskStops(state, taskId)
    .slice()
    .sort((a, b) => (a.stopSequence ?? 999) - (b.stopSequence ?? 999));
  return stops
    .map((stop, index) => {
      const routeStop = rsByTaskStop.get(stop.taskStopId);
      const records = state.collectionRecords
        .filter((r) => r.taskStopId === stop.taskStopId)
        .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
      return {
        stop,
        routeStop,
        point: state.collectionPoints.find((p) => p.pointId === stop.pointId),
        seq: routeStop?.sequenceNumber ?? stop.stopSequence ?? index + 1,
        status: (routeStop?.stopStatus ?? stop.stopStatus) as StopStatus,
        updatedAt: routeStop?.actualDeparture ?? records[0]?.recordedAt ?? null,
        records,
      };
    })
    .sort((a, b) => a.seq - b.seq);
}

export interface RouteMapData {
  markers: MapMarker[];
  polylines: MapPolyline[];
  fitKey: string;
}

export const EMPTY_MAP_DATA: RouteMapData = { markers: [], polylines: [], fitKey: "none" };

interface GeomStop {
  key: string;
  taskStopId: string | null;
  seq: number;
  stopType: "collection" | "transfer_station" | "landfill";
  status: StopStatus;
  delayFlag: boolean;
  name: string;
  lat: number | null;
  lng: number | null;
}

/**
 * Builds map markers and the route polyline for one selected task.
 * Every stop marker carries its status as text in the label and popup.
 * Truck markers across truckTasks are sample "DEMO TELEMETRY" positions.
 */
export function buildRouteMap(
  state: DemoState,
  selectedTask: CollectionTask,
  selectedStopId: string | null,
  truckTasks: CollectionTask[],
): RouteMapData {
  const taskStops = getTaskStops(state, selectedTask.taskId);
  const assignment =
    getActiveAssignment(state, selectedTask.taskId) ?? getLatestAssignment(state, selectedTask.taskId);
  const selectedTruck = assignment ? state.trucks.find((t) => t.truckId === assignment.truckId) : undefined;
  const routePlan = getRoutePlanForTask(state, selectedTask.taskId);
  const routeStops = getRouteStops(state, routePlan?.routePlanId);
  const destination = getTaskDestination(state, routePlan) ?? state.facilities.find((f) => f.facilityType === "landfill");

  let geom: GeomStop[] = [];
  if (routeStops.length > 0) {
    geom = routeStops.map((rs) => {
      const ts = rs.taskStopId ? taskStops.find((s) => s.taskStopId === rs.taskStopId) : undefined;
      const point = ts ? state.collectionPoints.find((p) => p.pointId === ts.pointId) : undefined;
      return {
        key: rs.routeStopId,
        taskStopId: rs.taskStopId,
        seq: rs.sequenceNumber,
        stopType: rs.stopType,
        status: rs.stopStatus,
        delayFlag: ts?.delayFlag ?? false,
        name: rs.name || point?.name || "Stop",
        lat: rs.latitude ?? point?.latitude ?? null,
        lng: rs.longitude ?? point?.longitude ?? null,
      };
    });
  } else {
    const sorted = taskStops.slice().sort((a, b) => (a.stopSequence ?? 999) - (b.stopSequence ?? 999));
    geom = sorted.map((ts, index) => {
      const point = state.collectionPoints.find((p) => p.pointId === ts.pointId);
      return {
        key: `ts-${ts.taskStopId}`,
        taskStopId: ts.taskStopId,
        seq: ts.stopSequence ?? index + 1,
        stopType: "collection" as const,
        status: ts.stopStatus,
        delayFlag: ts.delayFlag,
        name: point?.name ?? "Collection point",
        lat: point?.latitude ?? null,
        lng: point?.longitude ?? null,
      };
    });
    if (destination) {
      geom.push({
        key: `fac-${destination.facilityId}`,
        taskStopId: null,
        seq: sorted.length + 1,
        stopType: "landfill",
        status: "pending",
        delayFlag: false,
        name: destination.name,
        lat: destination.latitude,
        lng: destination.longitude,
      });
    }
  }

  const markers: MapMarker[] = [];

  truckTasks.forEach((task) => {
    const asg = getActiveAssignment(state, task.taskId) ?? getLatestAssignment(state, task.taskId);
    const truck = asg ? state.trucks.find((t) => t.truckId === asg.truckId) : undefined;
    if (!truck) return;
    const telemetry = getTruckTelemetry(state, truck.truckId);
    const lat = telemetry?.latitude ?? truck.latitude;
    const lng = telemetry?.longitude ?? truck.longitude;
    if (lat === null || lng === null) return;
    markers.push({
      id: `truck-${task.taskId}`,
      latitude: lat,
      longitude: lng,
      label: `${truck.vehicleCode} · DEMO`,
      title: `${truck.vehicleCode} · ${task.taskReference}`,
      sublabel: telemetry
        ? `DEMO TELEMETRY · ${telemetry.speedKmh ?? 0} km/h · ${formatTime(telemetry.recordedAt)}`
        : "DEMO position · no telemetry ping",
      variant: "truck",
      selected: task.taskId === selectedTask.taskId,
      kind: "truck",
    });
  });

  const startLat = routePlan?.startLatitude ?? selectedTruck?.startLatitude ?? null;
  const startLng = routePlan?.startLongitude ?? selectedTruck?.startLongitude ?? null;
  if (startLat !== null && startLng !== null) {
    markers.push({
      id: `start-${selectedTask.taskId}`,
      latitude: startLat,
      longitude: startLng,
      label: "Start",
      title: routePlan?.startLocationLabel ?? selectedTruck?.startLocationLabel ?? "Truck start location",
      sublabel: "Route starts at the truck's assigned start location",
      variant: "start",
      kind: "start",
    });
  }

  geom.forEach((gs) => {
    if (gs.lat === null || gs.lng === null) return;
    if (gs.stopType === "landfill") {
      markers.push({
        id: `landfill-${gs.key}`,
        latitude: gs.lat,
        longitude: gs.lng,
        label: "Landfill · final stop",
        title: `${gs.name} · final destination`,
        sublabel: "Facility type: landfill · final route stop",
        variant: "landfill",
        kind: "landfill",
      });
      return;
    }
    if (gs.stopType === "transfer_station") {
      markers.push({
        id: `transfer-${gs.key}`,
        latitude: gs.lat,
        longitude: gs.lng,
        label: "Transfer station",
        title: gs.name,
        sublabel: "Optional intermediate facility",
        variant: "point",
        kind: "point",
      });
      return;
    }
    const isDelayed = gs.delayFlag && (gs.status === "pending" || gs.status === "in_progress");
    const base: MapPinVariant =
      gs.status === "in_progress" ? "pending" : gs.status;
    const variant: MapPinVariant = isDelayed ? "delayed" : base;
    const text = stopStatusText(gs.status);
    markers.push({
      id: gs.taskStopId ? `stop-${gs.taskStopId}` : `stoprow-${gs.key}`,
      latitude: gs.lat,
      longitude: gs.lng,
      label: `${gs.seq} · ${text}${gs.delayFlag ? " · Delayed" : ""}`,
      title: `${gs.seq}. ${gs.name}`,
      sublabel: `${text}${gs.delayFlag ? " · Delay flag set (not a success outcome by itself)" : ""}`,
      variant,
      kind: "stop",
      selected: gs.taskStopId !== null && gs.taskStopId === selectedStopId,
    });
  });

  const points: [number, number][] = [];
  if (startLat !== null && startLng !== null) points.push([startLat, startLng]);
  geom.forEach((gs) => {
    if (gs.lat !== null && gs.lng !== null) points.push([gs.lat, gs.lng]);
  });
  const polylines: MapPolyline[] =
    points.length >= 2
      ? [{ id: `route-${selectedTask.taskId}`, points, color: "#0d9488", weight: 4, opacity: 0.88 }]
      : [];

  const fitKey = `${selectedTask.taskId}|${routePlan?.routePlanId ?? "no-plan"}|${markers
    .map((m) => `${m.id}:${m.latitude.toFixed(4)}:${m.longitude.toFixed(4)}`)
    .join(",")}`;

  return { markers, polylines, fitKey };
}

/* ------------------------------ Proof picker ------------------------------ */

const PROOF_DEMOS: Array<{ label: string; url: string }> = [
  { label: "Overflow skip", url: "/demo/overflow-skip.svg" },
  { label: "Blocked access", url: "/demo/blocked-access.svg" },
  { label: "Wheel bins", url: "/demo/wheel-bins.svg" },
];

const MAX_PROOF_BYTES = 700_000;

export function ProofPicker({
  value,
  onChange,
  label = "Proof photo (optional)",
}: {
  value: string | null;
  onChange: (next: string | null) => void;
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFile = (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file (PNG, JPG, WebP or SVG).");
      return;
    }
    if (file.size > MAX_PROOF_BYTES) {
      setError("Image must be 700 KB or smaller so the local demo proof fits in browser storage.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setError(null);
        onChange(reader.result);
      }
    };
    reader.onerror = () => setError("Could not read this file. Try another image.");
    reader.readAsDataURL(file);
  };

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="label !mb-0">{label}</span>
        {value ? (
          <button
            type="button"
            onClick={() => {
              onChange(null);
              setError(null);
              if (inputRef.current) inputRef.current.value = "";
            }}
            className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 transition hover:text-red-600"
          >
            <X size={11} aria-hidden="true" />
            Remove photo
          </button>
        ) : null}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.currentTarget.value = "";
        }}
      />
      {value ? (
        <div className="relative h-[92px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
          <img src={value} alt="Proof photo preview" className="h-full w-full object-cover" />
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-ink-950/85 to-ink-950/0 px-2.5 pb-1.5 pt-5">
            <span className="text-[9.5px] font-semibold text-white/90">Local demo preview only</span>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg bg-white/95 px-2 py-1 text-[10px] font-bold text-ink-900 shadow-sm transition hover:bg-white"
            >
              <RefreshCw size={10} aria-hidden="true" />
              Replace
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-3 py-2.5">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10.5px] font-bold text-ink-900 shadow-sm transition hover:border-brand-300 hover:bg-brand-50/40"
          >
            <Upload size={11} aria-hidden="true" />
            Choose photo
          </button>
          <span className="inline-flex items-center gap-1 text-[9.5px] text-slate-400">
            <Camera size={11} aria-hidden="true" />
            or pick a demo proof:
          </span>
          {PROOF_DEMOS.map((demo) => (
            <button
              key={demo.url}
              type="button"
              onClick={() => {
                setError(null);
                onChange(demo.url);
              }}
              className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[9.5px] font-semibold text-slate-500 transition hover:border-brand-300 hover:text-brand-700"
            >
              {demo.label}
            </button>
          ))}
        </div>
      )}
      <p className={cn("mt-1 text-[9.5px] leading-4", error ? "font-medium text-red-600" : "text-slate-400")}>
        {error ?? "Proof photo stays in this browser for the demo. No storage upload. Max 700 KB."}
      </p>
    </div>
  );
}
