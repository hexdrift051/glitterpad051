import type {
  CollectionPoint,
  Coordinates,
  LoadUnit,
  PriorityLevel,
  StopOutcome,
  WasteContainer,
} from "../types/domain";
import { clamp, round } from "../utils/validation";

export interface LoadEstimate {
  value: number | null;
  unit: LoadUnit | null;
  note: string;
}

/**
 * Demo expected-load estimate for a stop.
 * These are sample frontend estimates — not smart-bin sensor readings.
 */
export function estimateExpectedLoad(
  point: Pick<CollectionPoint, "pointType">,
  containers: Pick<WasteContainer, "containerType" | "containerStatus">[],
): LoadEstimate {
  const active = containers.filter((c) => c.containerStatus !== "removed");
  const trolleys = active.filter((c) => c.containerType === "trolley").length;
  const wheelBins = active.filter((c) => c.containerType === "wheel_bin").length;
  switch (point.pointType) {
    case "skip":
      return { value: 4.5, unit: "m3", note: "Demo estimate: 4.5 m³ (sample fill assumption)" };
    case "trolley":
      return {
        value: round(0.7 * Math.max(1, trolleys), 2),
        unit: "m3",
        note: "Demo estimate: 0.7 m³ per trolley (sample fill assumption)",
      };
    case "wheel_bin":
      return {
        value: round(0.15 * Math.max(1, wheelBins), 2),
        unit: "m3",
        note: "Demo estimate: 0.15 m³ per wheel bin (sample fill assumption)",
      };
    case "green_waste":
      return { value: 1.8, unit: "m3", note: "Demo estimate: 1.8 m³ of green waste" };
    case "open_dumping":
      return { value: 3.2, unit: "m3", note: "Demo estimate: 3.2 m³ from an open-dumping pile" };
    case "door_to_door":
    case "other":
    default:
      return {
        value: null,
        unit: null,
        note: "No reliable load estimate — field check required",
      };
  }
}

export function haversineKm(a: Coordinates, b: Coordinates): number | null {
  if (
    a.latitude === null ||
    a.longitude === null ||
    b.latitude === null ||
    b.longitude === null
  ) {
    return null;
  }
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const PRIORITY_FACTOR: Record<PriorityLevel, number> = {
  high: 0.58,
  medium: 0.78,
  low: 0.96,
  insufficient_data: 1.05,
};

const PRIORITY_RANK: Record<PriorityLevel, number> = {
  high: 0,
  medium: 1,
  low: 2,
  insufficient_data: 3,
};

export interface RouteStopInput extends Coordinates {
  taskStopId: string;
  pointId: string;
  name: string;
  areaName?: string | null;
  address?: string | null;
  priorityLevel?: PriorityLevel;
  expectedLoadValue: number | null;
  expectedLoadUnit: LoadUnit | null;
  /** Optional existing outcome for route display. */
  outcome?: StopOutcome;
}

export interface RouteStart {
  label: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface RouteDestination extends Coordinates {
  facilityId: string;
  name: string;
}

export interface RouteBuildInput {
  start: RouteStart;
  stops: RouteStopInput[];
  destination: RouteDestination;
  truckCapacityValue: number | null;
  truckCapacityUnit: LoadUnit | null;
  /** Optional explicit stop order (taskStopIds). */
  order?: string[];
  /** 0 = priority-weighted nearest, 1 = nearest distance, 2 = priority-first. */
  variant?: number;
}

export interface RoutePreviewStop extends Coordinates {
  key: string;
  taskStopId: string | null;
  pointId: string | null;
  facilityId: string | null;
  sequenceNumber: number;
  stopType: "collection" | "landfill";
  name: string;
  areaName: string | null;
  address: string | null;
  priorityLevel: PriorityLevel | null;
  expectedLoadValue: number | null;
  expectedLoadUnit: LoadUnit | null;
  legDistanceKm: number;
  outcome: StopOutcome | null;
}

export interface RoutePreview {
  stops: RoutePreviewStop[];
  collectionOrder: string[];
  distanceKm: number | null;
  durationMinutes: number | null;
  knownLoadValue: number | null;
  knownLoadUnit: LoadUnit | null;
  knownPartialLoadValue: number | null;
  missingLoadCount: number;
  missingCoordinatesCount: number;
  startMissingCoordinates: boolean;
  missingStart: boolean;
  capacityStatus: "pass" | "fail" | "unknown";
  capacityMessage: string;
  utilizationPct: number | null;
  algorithmLabel: string;
  isDemoRoute: true;
  destinationFacilityId: string;
  isHighUtilization: boolean;
  /** Variant B of ordering, used by the Regenerate control. */
  variantLabel: string;
}

export function orderRouteStops(stops: RouteStopInput[], start: Coordinates, variant = 0): RouteStopInput[] {
  const remaining = [...stops];
  const ordered: RouteStopInput[] = [];
  let current: Coordinates = start;
  while (remaining.length > 0) {
    let bestIndex = 0;
    let bestCost = Number.POSITIVE_INFINITY;
    remaining.forEach((candidate, index) => {
      const dist = haversineKm(current, candidate) ?? 999;
      const level = candidate.priorityLevel ?? "insufficient_data";
      let cost: number;
      if (variant % 3 === 1) {
        cost = dist;
      } else if (variant % 3 === 2) {
        cost = PRIORITY_RANK[level] * 3 + dist * 0.05;
      } else {
        cost = dist * PRIORITY_FACTOR[level];
      }
      if (cost < bestCost) {
        bestCost = cost;
        bestIndex = index;
      }
    });
    const [next] = remaining.splice(bestIndex, 1);
    ordered.push(next);
    if (next.latitude !== null && next.longitude !== null) {
      current = { latitude: next.latitude, longitude: next.longitude };
    }
  }
  return ordered;
}

const ROAD_FACTOR = 1.18;
const AVG_SPEED_KMH = 22;
const SERVICE_MIN_PER_STOP = 5;
const LANDFILL_HANDLING_MIN = 6;

export function buildRoutePreview(input: RouteBuildInput): RoutePreview {
  const variant = input.variant ?? 0;
  let ordered: RouteStopInput[];
  if (input.order && input.order.length > 0) {
    const byId = new Map(input.stops.map((s) => [s.taskStopId, s]));
    const chosen = input.order
      .map((id) => byId.get(id))
      .filter((s): s is RouteStopInput => Boolean(s));
    const chosenIds = new Set(chosen.map((s) => s.taskStopId));
    ordered = [...chosen, ...input.stops.filter((s) => !chosenIds.has(s.taskStopId))];
  } else {
    ordered = orderRouteStops(
      input.stops,
      { latitude: input.start.latitude, longitude: input.start.longitude },
      variant,
    );
  }

  const startMissing =
    input.start.latitude === null ||
    input.start.longitude === null ||
    !Number.isFinite(input.start.latitude) ||
    !Number.isFinite(input.start.longitude);

  let previous: Coordinates = {
    latitude: input.start.latitude,
    longitude: input.start.longitude,
  };
  let rawDistance = 0;
  let distanceCalculable = !startMissing;
  let missingCoordinatesCount = 0;
  const previewStops: RoutePreviewStop[] = [];

  ordered.forEach((stop, index) => {
    if (stop.latitude === null || stop.longitude === null) missingCoordinatesCount += 1;
    const leg = haversineKm(previous, stop);
    if (leg === null) {
      distanceCalculable = false;
    } else {
      rawDistance += leg;
    }
    previewStops.push({
      key: stop.taskStopId,
      taskStopId: stop.taskStopId,
      pointId: stop.pointId,
      facilityId: null,
      sequenceNumber: index + 1,
      stopType: "collection",
      name: stop.name,
      areaName: stop.areaName ?? null,
      address: stop.address ?? null,
      priorityLevel: stop.priorityLevel ?? null,
      expectedLoadValue: stop.expectedLoadValue,
      expectedLoadUnit: stop.expectedLoadUnit,
      legDistanceKm: round((leg ?? 0) * ROAD_FACTOR, 1),
      outcome: stop.outcome ?? null,
      latitude: stop.latitude,
      longitude: stop.longitude,
    });
    if (stop.latitude !== null && stop.longitude !== null) {
      previous = { latitude: stop.latitude, longitude: stop.longitude };
    }
  });

  const landfillLeg = haversineKm(previous, input.destination);
  if (landfillLeg === null) {
    distanceCalculable = false;
  } else {
    rawDistance += landfillLeg;
  }
  previewStops.push({
    key: "landfill",
    taskStopId: null,
    pointId: null,
    facilityId: input.destination.facilityId,
    sequenceNumber: ordered.length + 1,
    stopType: "landfill",
    name: input.destination.name,
    areaName: null,
    address: null,
    priorityLevel: null,
    expectedLoadValue: null,
    expectedLoadUnit: null,
    legDistanceKm: round((landfillLeg ?? 0) * ROAD_FACTOR, 1),
    outcome: null,
    latitude: input.destination.latitude,
    longitude: input.destination.longitude,
  });

  const distanceKm = distanceCalculable ? round(rawDistance * ROAD_FACTOR, 1) : null;
  const durationMinutes =
    distanceKm === null
      ? null
      : Math.round((distanceKm / AVG_SPEED_KMH) * 60 + ordered.length * SERVICE_MIN_PER_STOP + LANDFILL_HANDLING_MIN);

  const missingLoadCount = ordered.filter((s) => s.expectedLoadValue === null).length;
  const units = new Set(ordered.map((s) => s.expectedLoadUnit).filter(Boolean));
  const allLoadUnits = ordered.filter((s) => s.expectedLoadValue !== null).map((s) => s.expectedLoadUnit);
  const knownPartialLoadValue = round(
    ordered.reduce((sum, s) => sum + (s.expectedLoadValue ?? 0), 0),
    2,
  );

  const hasValidCapacity =
    input.truckCapacityValue !== null &&
    input.truckCapacityUnit !== null &&
    Number.isFinite(input.truckCapacityValue) &&
    input.truckCapacityValue > 0;

  let capacityStatus: "pass" | "fail" | "unknown" = "unknown";
  let capacityMessage = "";
  let knownLoadValue: number | null = null;
  let knownLoadUnit: LoadUnit | null = input.truckCapacityUnit;

  if (!hasValidCapacity) {
    capacityStatus = "unknown";
    capacityMessage =
      "Capacity data missing / check required — the truck payload capacity is not recorded.";
  } else if (ordered.length === 0) {
    capacityStatus = "unknown";
    capacityMessage = "Capacity data missing / check required — the task has no collection stops.";
  } else if (missingLoadCount > 0) {
    capacityStatus = "unknown";
    knownLoadUnit = input.truckCapacityUnit;
    capacityMessage = `Capacity data missing / check required — expected load is missing for ${missingLoadCount} stop${missingLoadCount === 1 ? "" : "s"}.`;
  } else if (
    units.size > 1 ||
    allLoadUnits.some((u) => u !== input.truckCapacityUnit)
  ) {
    capacityStatus = "unknown";
    knownLoadUnit = input.truckCapacityUnit;
    capacityMessage =
      "Capacity data missing / check required — stop loads and truck capacity use different units.";
  } else {
    knownLoadValue = knownPartialLoadValue;
    knownLoadUnit = input.truckCapacityUnit;
    if (knownLoadValue > (input.truckCapacityValue as number)) {
      capacityStatus = "fail";
      const capValue = input.truckCapacityValue as number;
      capacityMessage = `Planned load ${knownLoadValue} ${unitText(input.truckCapacityUnit)} exceeds truck capacity ${capValue} ${unitText(input.truckCapacityUnit)} by ${round(knownLoadValue - capValue, 2)} ${unitText(input.truckCapacityUnit)}. Route confirmation is blocked.`;
    } else {
      capacityStatus = "pass";
      capacityMessage = `Planned load ${knownLoadValue} ${unitText(input.truckCapacityUnit)} is within the truck capacity of ${input.truckCapacityValue as number} ${unitText(input.truckCapacityUnit)}.`;
    }
  }

  const utilizationPct =
    knownLoadValue !== null && hasValidCapacity
      ? Math.round((knownLoadValue / (input.truckCapacityValue as number)) * 100)
      : null;

  const labels = [
    "frontend-demo-heuristic · priority-weighted nearest",
    "frontend-demo-heuristic · nearest distance",
    "frontend-demo-heuristic · priority-first",
  ];

  return {
    stops: previewStops,
    collectionOrder: ordered.map((s) => s.taskStopId),
    distanceKm,
    durationMinutes,
    knownLoadValue,
    knownLoadUnit,
    knownPartialLoadValue,
    missingLoadCount,
    missingCoordinatesCount,
    startMissingCoordinates: startMissing,
    missingStart: startMissing,
    capacityStatus,
    capacityMessage,
    utilizationPct,
    algorithmLabel: labels[variant % 3],
    isDemoRoute: true,
    destinationFacilityId: input.destination.facilityId,
    isHighUtilization: utilizationPct !== null && utilizationPct >= 90 && capacityStatus === "pass",
    variantLabel: ["A · Priority-weighted nearest", "B · Nearest distance", "C · Priority-first"][variant % 3],
  };
}

function unitText(unit: LoadUnit | null): string {
  if (unit === "m3") return "m³";
  if (unit === "tonne") return "tonne";
  return "units";
}

export function clampWeight(v: number): number {
  return clamp(v, 0, 100);
}
