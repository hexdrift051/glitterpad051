import { useSyncExternalStore } from "react";
import type {
  AuditLog,
  CitizenReport,
  CollectionPoint,
  CollectionRecord,
  CollectionTask,
  DemoPolicies,
  DemoState,
  DriverProfile,
  DriverShift,
  Facility,
  LoadUnit,
  Notification,
  PointType,
  PriorityLevel,
  ReportStatus,
  ReportType,
  RoutePlan,
  RouteStop,
  ScoringWeights,
  StopOutcome,
  TaskAssignment,
  TaskStop,
  Truck,
  User,
  UserRole,
  VehicleType,
  WasteContainer,
} from "../types/domain";
import { createSeedState } from "../data/seed";
import { DEMO_SCHEMA_VERSION, DEMO_STORAGE_KEY } from "../data/constants";
import { newId } from "../utils/id";
import {
  isValidEmail,
  isValidPhone,
  round,
  timeToMinutes,
  validCoordinates,
} from "../utils/validation";
import { assessAllPoints, assessPoint } from "./priority-demo";
import { buildRoutePreview, type RouteStopInput } from "./route-demo";
import { roleLabels } from "../utils/status";

/* ------------------------------------------------------------------ */
/* Store core                                                          */
/* ------------------------------------------------------------------ */

function loadInitialState(): DemoState {
  if (typeof window === "undefined") return createSeedState();
  try {
    const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return createSeedState();
    const parsed = JSON.parse(raw) as DemoState;
    if (
      !parsed ||
      parsed.meta?.schemaVersion !== DEMO_SCHEMA_VERSION ||
      !Array.isArray(parsed.users) ||
      !Array.isArray(parsed.collectionPoints) ||
      !Array.isArray(parsed.collectionTasks)
    ) {
      return createSeedState();
    }
    return parsed;
  } catch {
    return createSeedState();
  }
}

let state: DemoState = loadInitialState();
const listeners = new Set<() => void>();

function persist() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Demo storage can be full if a large local photo is attached; the app keeps working in memory.
  }
}

export function getDemoState(): DemoState {
  return state;
}

export function subscribeDemoState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDemoState(): DemoState {
  return useSyncExternalStore(subscribeDemoState, getDemoState, getDemoState);
}

function mutate<T>(recipe: (draft: DemoState) => T): T {
  const draft = structuredClone(state);
  const result = recipe(draft);
  draft.meta.schemaVersion = DEMO_SCHEMA_VERSION;
  state = draft;
  persist();
  listeners.forEach((l) => l());
  return result;
}

export function resetDemoData(): void {
  state = createSeedState();
  persist();
  listeners.forEach((l) => l());
}

function nowIso(): string {
  return new Date().toISOString();
}

function actorOf(draft: DemoState): User {
  const user = draft.users.find((u) => u.userId === draft.session.userId);
  if (!user) throw new Error("Sign in with a demo account to continue.");
  if (user.accountStatus !== "active") throw new Error("This demo account is not active.");
  return user;
}

function requireRole(draft: DemoState, roles: UserRole[], message: string): User {
  const actor = actorOf(draft);
  if (!roles.includes(actor.role)) throw new Error(message);
  return actor;
}

function addAudit(
  draft: DemoState,
  actorUserId: string,
  entityType: string,
  entityId: string,
  action: string,
  details: Record<string, unknown> = {},
): void {
  const entry: AuditLog = {
    auditId: newId("audit"),
    actorUserId,
    entityType,
    entityId,
    action,
    details,
    createdAt: nowIso(),
  };
  draft.auditLogs.push(entry);
}

function addNotification(
  draft: DemoState,
  userId: string,
  title: string,
  message: string,
  notificationType: string,
): void {
  const n: Notification = {
    notificationId: newId("notif"),
    userId,
    title,
    message,
    notificationType,
    readAt: null,
    createdAt: nowIso(),
  };
  draft.notifications.push(n);
}

function notifyRole(
  draft: DemoState,
  role: UserRole,
  title: string,
  message: string,
  notificationType: string,
): void {
  draft.users
    .filter((u) => u.role === role && u.accountStatus === "active")
    .forEach((u) => addNotification(draft, u.userId, title, message, notificationType));
}

function userByRole(draft: DemoState, role: UserRole): User | undefined {
  return draft.users.find((u) => u.role === role && u.accountStatus === "active");
}

function pushUnique<T>(arr: T[], value: T): void {
  if (!arr.includes(value)) arr.push(value);
}

/* ------------------------------------------------------------------ */
/* Auth                                                               */
/* ------------------------------------------------------------------ */

export const DEMO_ROLE_MESSAGES = {
  verify: "Only municipal officers or administrators can verify reports.",
  manageNetwork: "Only administrators or supervisors can manage the network registry.",
  plan: "Only supervisors or administrators can plan tasks and routes.",
  policy: "Only authorised municipal staff can change demo policies.",
  priority: "Only supervisors or administrators can run or configure priority estimates.",
};

export function signInDemoUser(userId: string): User {
  return mutate((draft) => {
    const user = draft.users.find((u) => u.userId === userId);
    if (!user) throw new Error("Demo account not found.");
    if (user.accountStatus !== "active") throw new Error("This demo account is not active.");
    draft.session.userId = user.userId;
    addAudit(draft, user.userId, "user", user.userId, "demo.session.started", {
      role: user.role,
      demo: true,
    });
    return user;
  });
}

export function signOutDemo(): void {
  mutate((draft) => {
    draft.session.userId = null;
  });
}

export interface RegisterResidentInput {
  fullName: string;
  email: string;
  phone: string;
}

export function registerResident(input: RegisterResidentInput): string {
  return mutate((draft) => {
    const fullName = input.fullName.trim();
    const email = input.email.trim().toLowerCase();
    const phone = input.phone.trim();
    if (fullName.length < 3) throw new Error("Enter your full name.");
    if (!isValidEmail(email)) throw new Error("Enter a valid email address.");
    if (phone && !isValidPhone(phone)) throw new Error("Enter a valid phone number.");
    if (draft.users.some((u) => u.email.toLowerCase() === email)) {
      throw new Error("An account with this email already exists in the demo.");
    }
    const now = nowIso();
    const userId = newId("user");
    const user: User = {
      userId,
      fullName,
      email,
      phone: phone || null,
      role: "resident",
      accountStatus: "active",
      createdAt: now,
      updatedAt: now,
      demoTitle: "Resident reporter (demo sign-up)",
    };
    draft.users.push(user);
    addAudit(draft, userId, "user", userId, "demo.account.created", { role: "resident" });
    return userId;
  });
}

/* ------------------------------------------------------------------ */
/* Collection points                                                  */
/* ------------------------------------------------------------------ */

export interface ContainerInput {
  containerId?: string;
  containerType: WasteContainer["containerType"];
  capacityValue: number;
  capacityUnit: WasteContainer["capacityUnit"];
  sensorStatus: WasteContainer["sensorStatus"];
  containerStatus: WasteContainer["containerStatus"];
  notes: string | null;
}

export interface CollectionPointInput {
  pointId?: string;
  pointCode: string;
  name: string;
  pointType: PointType;
  areaId: string | null;
  latitude: number | null;
  longitude: number | null;
  addressOrLandmark: string;
  operationalStatus: CollectionPoint["operationalStatus"];
  notes: string;
  containers: ContainerInput[];
}

export function saveCollectionPoint(input: CollectionPointInput): string {
  return mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.manageNetwork);
    const now = nowIso();
    const code = input.pointCode.trim().toUpperCase();
    const name = input.name.trim();
    if (!code) throw new Error("Point code is required.");
    if (name.length < 3) throw new Error("Enter a collection point name.");
    if (draft.collectionPoints.some((p) => p.pointCode.toUpperCase() === code && p.pointId !== input.pointId)) {
      throw new Error(`Point code ${code} is already in use.`);
    }
    if (input.areaId && !draft.areas.some((a) => a.areaId === input.areaId)) {
      throw new Error("Select a valid area.");
    }
    const hasLat = input.latitude !== null && input.latitude !== undefined;
    const hasLng = input.longitude !== null && input.longitude !== undefined;
    if (hasLat !== hasLng) throw new Error("Enter both latitude and longitude, or leave both blank.");
    if (hasLat && !validCoordinates(input.latitude, input.longitude)) {
      throw new Error("Coordinates must be valid latitude (-90 to 90) and longitude (-180 to 180).");
    }
    if (!input.addressOrLandmark.trim()) throw new Error("Add an address or landmark.");
    input.containers.forEach((c, index) => {
      if (!c.containerType) throw new Error(`Container ${index + 1}: choose a container type.`);
      if (!Number.isFinite(c.capacityValue) || c.capacityValue <= 0) {
        throw new Error(`Container ${index + 1}: capacity must be greater than zero.`);
      }
    });

    let pointId = input.pointId ?? "";
    if (pointId) {
      const existing = draft.collectionPoints.find((p) => p.pointId === pointId);
      if (!existing) throw new Error("Collection point not found.");
      existing.pointCode = code;
      existing.name = name;
      existing.pointType = input.pointType;
      existing.areaId = input.areaId;
      existing.latitude = hasLat ? input.latitude : null;
      existing.longitude = hasLng ? input.longitude : null;
      existing.addressOrLandmark = input.addressOrLandmark.trim();
      existing.operationalStatus = input.operationalStatus;
      existing.notes = input.notes.trim() || null;
      existing.updatedAt = now;
    } else {
      pointId = newId("point");
      const point: CollectionPoint = {
        pointId,
        areaId: input.areaId,
        pointCode: code,
        name,
        pointType: input.pointType,
        latitude: hasLat ? input.latitude : null,
        longitude: hasLng ? input.longitude : null,
        addressOrLandmark: input.addressOrLandmark.trim(),
        operationalStatus: input.operationalStatus,
        lastCollectedAt: null,
        notes: input.notes.trim() || null,
        createdAt: now,
        updatedAt: now,
        isDemo: true,
      };
      draft.collectionPoints.push(point);
    }

    draft.wasteContainers = draft.wasteContainers.filter((c) => c.pointId !== pointId);
    input.containers.forEach((c) => {
      draft.wasteContainers.push({
        containerId: c.containerId ?? newId("container"),
        pointId,
        containerType: c.containerType,
        capacityValue: c.capacityValue,
        capacityUnit: c.capacityUnit,
        sensorStatus: c.sensorStatus,
        containerStatus: c.containerStatus,
        notes: c.notes ?? null,
      });
    });

    const point = draft.collectionPoints.find((p) => p.pointId === pointId) as CollectionPoint;
    draft.priorityAssessments = draft.priorityAssessments.filter((a) => a.pointId !== pointId);
    if (point.operationalStatus !== "inactive") {
      draft.priorityAssessments.push(assessPoint(draft, point, { nowIso: now, weights: draft.scoringWeights }));
    }

    addAudit(draft, actor.userId, "collection_point", pointId, input.pointId ? "point.updated" : "point.created", {
      code,
      pointType: input.pointType,
      containerCount: input.containers.length,
    });
    return pointId;
  });
}

export function archiveCollectionPoint(pointId: string): void {
  mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.manageNetwork);
    const point = draft.collectionPoints.find((p) => p.pointId === pointId);
    if (!point) throw new Error("Collection point not found.");
    if (point.operationalStatus === "inactive") throw new Error("This point is already inactive.");
    const openTaskIds = new Set(
      draft.collectionTasks
        .filter((t) => ["pending", "assigned", "in_progress"].includes(t.taskStatus))
        .map((t) => t.taskId),
    );
    const usedByOpenTask = draft.taskStops.some(
      (s) => s.pointId === pointId && openTaskIds.has(s.taskId),
    );
    if (usedByOpenTask) {
      throw new Error("This point is used by an open task. Remove it from the task before archiving.");
    }
    point.operationalStatus = "inactive";
    point.updatedAt = nowIso();
    draft.priorityAssessments = draft.priorityAssessments.filter((a) => a.pointId !== pointId);
    addAudit(draft, actor.userId, "collection_point", pointId, "point.archived", { code: point.pointCode });
  });
}

/* ------------------------------------------------------------------ */
/* Areas and zones                                                    */
/* ------------------------------------------------------------------ */

export interface ZoneInput {
  zoneId?: string;
  zoneCode: string;
  name: string;
  description: string;
  displayColor: string;
  isActive: boolean;
}

export function saveZone(input: ZoneInput): string {
  return mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.manageNetwork);
    const code = input.zoneCode.trim().toUpperCase();
    const name = input.name.trim();
    if (!code) throw new Error("Zone code is required.");
    if (name.length < 2) throw new Error("Zone name is required.");
    if (draft.zones.some((z) => z.zoneCode.toUpperCase() === code && z.zoneId !== input.zoneId)) {
      throw new Error(`Zone code ${code} is already in use.`);
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(input.displayColor)) throw new Error("Choose a valid UI colour.");
    let zoneId = input.zoneId ?? "";
    if (zoneId) {
      const existing = draft.zones.find((z) => z.zoneId === zoneId);
      if (!existing) throw new Error("Zone not found.");
      existing.zoneCode = code;
      existing.name = name;
      existing.description = input.description.trim() || null;
      existing.displayColor = input.displayColor;
      existing.isActive = input.isActive;
    } else {
      zoneId = newId("zone");
      draft.zones.push({
        zoneId,
        zoneCode: code,
        name,
        description: input.description.trim() || null,
        displayColor: input.displayColor,
        isActive: input.isActive,
      });
    }
    addAudit(draft, actor.userId, "zone", zoneId, input.zoneId ? "zone.updated" : "zone.created", { code, name });
    return zoneId;
  });
}

export interface AreaInput {
  areaId?: string;
  areaCode: string;
  name: string;
  areaType: "sector" | "markaz" | "neighbourhood" | "rural_area" | "other";
  zoneId: string | null;
  notes: string;
  isActive: boolean;
  /** When provided, moves the checked points into this area and detaches unchecked ones. */
  attachPointIds?: string[];
}

export function saveArea(input: AreaInput): string {
  return mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.manageNetwork);
    const now = nowIso();
    const name = input.name.trim();
    if (name.length < 2) throw new Error("Area name is required.");
    if (!input.areaType) throw new Error("Choose an area type.");
    if (input.zoneId && !draft.zones.some((z) => z.zoneId === input.zoneId)) {
      throw new Error("Select a valid zone, or leave the zone unassigned.");
    }
    let areaId = input.areaId ?? "";
    if (areaId) {
      const existing = draft.areas.find((a) => a.areaId === areaId);
      if (!existing) throw new Error("Area not found.");
      existing.areaCode = input.areaCode.trim() || null;
      existing.name = name;
      existing.areaType = input.areaType;
      existing.zoneId = input.zoneId;
      existing.notes = input.notes.trim() || null;
      existing.isActive = input.isActive;
      existing.zoneMappingDemo = true;
    } else {
      areaId = newId("area");
      draft.areas.push({
        areaId,
        zoneId: input.zoneId,
        areaCode: input.areaCode.trim() || null,
        name,
        areaType: input.areaType,
        notes: input.notes.trim() || null,
        isActive: input.isActive,
        zoneMappingDemo: true,
      });
    }

    if (input.attachPointIds) {
      const attach = new Set(input.attachPointIds);
      draft.collectionPoints.forEach((point) => {
        if (point.areaId === areaId && !attach.has(point.pointId)) {
          point.areaId = null;
          point.updatedAt = now;
        }
      });
      draft.collectionPoints.forEach((point) => {
        if (attach.has(point.pointId)) {
          point.areaId = areaId;
          point.updatedAt = now;
        }
      });
    }

    addAudit(draft, actor.userId, "area", areaId, input.areaId ? "area.updated" : "area.created", {
      name,
      zoneId: input.zoneId,
      movedPoints: input.attachPointIds?.length ?? 0,
      mapping: "demo",
    });
    return areaId;
  });
}

export function deployTruckToZone(truckId: string, zoneId: string | null): void {
  mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.manageNetwork);
    const truck = draft.trucks.find((t) => t.truckId === truckId);
    if (!truck) throw new Error("Truck not found.");
    if (zoneId && !draft.zones.some((z) => z.zoneId === zoneId)) throw new Error("Zone not found.");
    const oldZone = draft.zones.find((z) => z.zoneId === truck.deployedZoneId);
    const newZone = draft.zones.find((z) => z.zoneId === zoneId);
    truck.deployedZoneId = zoneId;
    truck.updatedAt = nowIso();
    addAudit(draft, actor.userId, "truck", truckId, "truck.zone_deployment_changed", {
      vehicleCode: truck.vehicleCode,
      from: oldZone?.name ?? "Unassigned pool",
      to: newZone?.name ?? "Unassigned pool",
      note: "Dynamic cross-zone deployment; vehicles are not locked to one zone.",
    });
  });
}

/* ------------------------------------------------------------------ */
/* Trucks                                                             */
/* ------------------------------------------------------------------ */

export interface TruckInput {
  truckId?: string;
  vehicleCode: string;
  registrationNumber: string;
  vehicleType: VehicleType;
  contractorId: string | null;
  capacityValue: number | null;
  capacityUnit: LoadUnit | null;
  isSpare: boolean;
  startLocationLabel: string;
  startLatitude: number | null;
  startLongitude: number | null;
  maintenanceNotes: string;
  deployedZoneId: string | null;
  initialAvailability?: "available" | "maintenance" | "unavailable";
}

function truckHasOpenAssignment(draft: DemoState, truckId: string): boolean {
  return draft.taskAssignments.some(
    (a) => a.truckId === truckId && ["assigned", "active"].includes(a.assignmentStatus),
  );
}

function driverHasOpenAssignment(draft: DemoState, driverId: string): boolean {
  return draft.taskAssignments.some(
    (a) => a.driverId === driverId && ["assigned", "active"].includes(a.assignmentStatus),
  );
}

export function saveTruck(input: TruckInput): string {
  return mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.manageNetwork);
    const now = nowIso();
    const code = input.vehicleCode.trim().toUpperCase();
    if (!code) throw new Error("Vehicle code is required.");
    if (draft.trucks.some((t) => t.vehicleCode.toUpperCase() === code && t.truckId !== input.truckId)) {
      throw new Error(`Vehicle code ${code} is already in use.`);
    }
    if (!input.vehicleType) throw new Error("Choose a vehicle type.");
    if (input.contractorId && !draft.contractors.some((c) => c.contractorId === input.contractorId)) {
      throw new Error("Select a valid contractor / JV partner.");
    }
    const hasCapacity = input.capacityValue !== null && input.capacityValue !== undefined;
    if (hasCapacity) {
      if (!Number.isFinite(input.capacityValue) || (input.capacityValue as number) <= 0) {
        throw new Error("Truck capacity must be greater than zero, or left blank if unknown.");
      }
      if (!input.capacityUnit) throw new Error("Select a capacity unit for the truck payload.");
    } else if (input.capacityUnit) {
      throw new Error("Enter a capacity value, or clear the unit.");
    }
    const hasLat = input.startLatitude !== null && input.startLatitude !== undefined;
    const hasLng = input.startLongitude !== null && input.startLongitude !== undefined;
    if (hasLat !== hasLng) throw new Error("Enter both start latitude and longitude, or leave both blank.");
    if (hasLat && !validCoordinates(input.startLatitude, input.startLongitude)) {
      throw new Error("Start location coordinates are outside the valid range.");
    }
    if (input.deployedZoneId && !draft.zones.some((z) => z.zoneId === input.deployedZoneId)) {
      throw new Error("Select a valid deployment zone.");
    }
    const startLabel = input.startLocationLabel.trim();
    if (!startLabel) throw new Error("Enter the truck's starting location label.");

    let truckId = input.truckId ?? "";
    if (truckId) {
      const existing = draft.trucks.find((t) => t.truckId === truckId);
      if (!existing) throw new Error("Truck not found.");
      existing.vehicleCode = code;
      existing.registrationNumber = input.registrationNumber.trim() || null;
      existing.vehicleType = input.vehicleType;
      existing.contractorId = input.contractorId;
      existing.capacityValue = hasCapacity ? input.capacityValue : null;
      existing.capacityUnit = hasCapacity ? input.capacityUnit : null;
      existing.isSpare = input.isSpare;
      existing.startLocationLabel = startLabel;
      existing.startLatitude = hasLat ? input.startLatitude : null;
      existing.startLongitude = hasLng ? input.startLongitude : null;
      existing.maintenanceNotes = input.maintenanceNotes.trim() || null;
      existing.deployedZoneId = input.deployedZoneId;
      existing.updatedAt = now;
    } else {
      truckId = newId("truck");
      const initialAvailability = input.initialAvailability ?? "available";
      const operationalStatus =
        initialAvailability === "maintenance"
          ? "maintenance"
          : initialAvailability === "unavailable"
            ? "out_of_service"
            : "idle";
      const truck: Truck = {
        truckId,
        contractorId: input.contractorId,
        vehicleCode: code,
        registrationNumber: input.registrationNumber.trim() || null,
        vehicleType: input.vehicleType,
        capacityValue: hasCapacity ? input.capacityValue : null,
        capacityUnit: hasCapacity ? input.capacityUnit : null,
        availabilityStatus: initialAvailability,
        operationalStatus,
        isSpare: input.isSpare,
        startLocationLabel: startLabel,
        startLatitude: hasLat ? input.startLatitude : null,
        startLongitude: hasLng ? input.startLongitude : null,
        latitude: hasLat ? input.startLatitude : null,
        longitude: hasLng ? input.startLongitude : null,
        maintenanceNotes: input.maintenanceNotes.trim() || null,
        deployedZoneId: input.deployedZoneId,
        createdAt: now,
        updatedAt: now,
        isDemo: true,
      };
      draft.trucks.push(truck);
    }
    addAudit(draft, actor.userId, "truck", truckId, input.truckId ? "truck.updated" : "truck.created", {
      vehicleCode: code,
      capacityValue: input.capacityValue,
      capacityUnit: input.capacityUnit,
      isSpare: input.isSpare,
    });
    return truckId;
  });
}

export function setTruckAvailability(truckId: string, target: "available" | "maintenance" | "unavailable"): void {
  mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.manageNetwork);
    const truck = draft.trucks.find((t) => t.truckId === truckId);
    if (!truck) throw new Error("Truck not found.");
    if (truckHasOpenAssignment(draft, truckId)) {
      throw new Error(
        `${truck.vehicleCode} is allocated to an assigned or active task. Complete or reassign that task first.`,
      );
    }
    if (target === "available") {
      truck.availabilityStatus = "available";
      truck.operationalStatus = "idle";
    } else if (target === "maintenance") {
      truck.availabilityStatus = "maintenance";
      truck.operationalStatus = "maintenance";
    } else {
      truck.availabilityStatus = "unavailable";
      truck.operationalStatus = "out_of_service";
    }
    truck.updatedAt = nowIso();
    addAudit(draft, actor.userId, "truck", truckId, "truck.status_changed", {
      vehicleCode: truck.vehicleCode,
      availability: truck.availabilityStatus,
    });
  });
}

export function setTruckSpare(truckId: string, isSpare: boolean): void {
  mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.manageNetwork);
    const truck = draft.trucks.find((t) => t.truckId === truckId);
    if (!truck) throw new Error("Truck not found.");
    truck.isSpare = isSpare;
    truck.updatedAt = nowIso();
    addAudit(draft, actor.userId, "truck", truckId, "truck.spare_flag_changed", {
      vehicleCode: truck.vehicleCode,
      isSpare,
    });
  });
}

/* ------------------------------------------------------------------ */
/* Drivers                                                            */
/* ------------------------------------------------------------------ */

export interface DriverInput {
  driverId?: string;
  fullName: string;
  email: string;
  phone: string;
  employeeCode: string;
  contractorId: string | null;
  licenseReference: string;
  availabilityStatus?: DriverProfile["availabilityStatus"];
  notes: string;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "") || "driver";
}

function nextDriverEmail(draft: DemoState, fullName: string): string {
  const base = `${slugify(fullName)}@demo.swiftsort.pk`;
  if (!draft.users.some((u) => u.email.toLowerCase() === base)) return base;
  let n = 2;
  while (draft.users.some((u) => u.email.toLowerCase() === `${slugify(fullName)}${n}@demo.swiftsort.pk`)) {
    n += 1;
  }
  return `${slugify(fullName)}${n}@demo.swiftsort.pk`;
}

export function saveDriver(input: DriverInput): string {
  return mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.manageNetwork);
    const now = nowIso();
    const fullName = input.fullName.trim();
    if (fullName.length < 3) throw new Error("Enter the driver's full name.");
    const phone = input.phone.trim();
    if (phone && !isValidPhone(phone)) throw new Error("Enter a valid phone number.");
    if (input.contractorId && !draft.contractors.some((c) => c.contractorId === input.contractorId)) {
      throw new Error("Select a valid contractor / JV affiliation.");
    }
    const code = input.employeeCode.trim();
    if (draft.driverProfiles.some((d) => d.employeeCode && d.employeeCode.toLowerCase() === code.toLowerCase() && d.driverId !== input.driverId)) {
      throw new Error(`Employee code ${code} is already in use.`);
    }

    if (input.driverId) {
      const profile = draft.driverProfiles.find((d) => d.driverId === input.driverId);
      if (!profile) throw new Error("Driver not found.");
      const user = draft.users.find((u) => u.userId === profile.userId);
      if (!user) throw new Error("Linked user account not found.");
      if (input.email.trim()) {
        const email = input.email.trim().toLowerCase();
        if (!isValidEmail(email)) throw new Error("Enter a valid email address.");
        if (draft.users.some((u) => u.email.toLowerCase() === email && u.userId !== user.userId)) {
          throw new Error("This email is already used by another demo account.");
        }
        user.email = email;
      }
      user.fullName = fullName;
      user.phone = phone || null;
      user.updatedAt = now;
      profile.employeeCode = code || null;
      profile.contractorId = input.contractorId;
      profile.licenseReference = input.licenseReference.trim() || null;
      profile.notes = input.notes.trim() || null;
      if (input.availabilityStatus && input.availabilityStatus !== profile.availabilityStatus) {
        if (profile.employmentStatus !== "active") throw new Error("Activate the driver before changing availability.");
        if (driverHasOpenAssignment(draft, profile.driverId)) {
          throw new Error("This driver has an assigned or active task. Reassign or complete it first.");
        }
        if (!["available", "off_duty", "on_leave"].includes(input.availabilityStatus)) {
          throw new Error("Choose Available, Off duty or On leave.");
        }
        profile.availabilityStatus = input.availabilityStatus;
      }
      addAudit(draft, actor.userId, "driver_profile", profile.driverId, "driver.updated", {
        name: fullName,
        employeeCode: code || null,
      });
      return profile.driverId;
    }

    let email = input.email.trim().toLowerCase();
    if (!email) email = nextDriverEmail(draft, fullName);
    if (!isValidEmail(email)) throw new Error("Enter a valid email address for the linked user.");
    if (draft.users.some((u) => u.email.toLowerCase() === email)) {
      throw new Error("This email is already used by another demo account.");
    }
    const availability = input.availabilityStatus ?? "available";
    if (!["available", "off_duty", "on_leave"].includes(availability)) {
      throw new Error("New drivers must start as Available, Off duty or On leave.");
    }
    const userId = newId("user");
    const driverId = newId("driver");
    const user: User = {
      userId,
      fullName,
      email,
      phone: phone || null,
      role: "driver",
      accountStatus: "active",
      createdAt: now,
      updatedAt: now,
      demoTitle: "Driver (demo)",
    };
    const profile: DriverProfile = {
      driverId,
      userId,
      contractorId: input.contractorId,
      employeeCode: code || null,
      licenseReference: input.licenseReference.trim() || null,
      availabilityStatus: availability,
      employmentStatus: "active",
      notes: input.notes.trim() || null,
    };
    draft.users.push(user);
    draft.driverProfiles.push(profile);
    addAudit(draft, actor.userId, "driver_profile", driverId, "driver.created", {
      name: fullName,
      affiliation: input.contractorId ?? "cda",
    });
    return driverId;
  });
}

export function setDriverAvailability(
  driverId: string,
  status: "available" | "off_duty" | "on_leave",
): void {
  mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.manageNetwork);
    const profile = draft.driverProfiles.find((d) => d.driverId === driverId);
    if (!profile) throw new Error("Driver not found.");
    if (profile.employmentStatus !== "active") throw new Error("Activate the driver before changing availability.");
    if (driverHasOpenAssignment(draft, driverId)) {
      throw new Error("This driver has an assigned or active task. Reassign or complete it first.");
    }
    profile.availabilityStatus = status;
    addAudit(draft, actor.userId, "driver_profile", driverId, "driver.availability_changed", { status });
  });
}

export function setDriverActive(driverId: string, active: boolean): void {
  mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.manageNetwork);
    const profile = draft.driverProfiles.find((d) => d.driverId === driverId);
    if (!profile) throw new Error("Driver not found.");
    if (!active && driverHasOpenAssignment(draft, driverId)) {
      throw new Error("This driver has an assigned or active task. Reassign or complete it first.");
    }
    const user = draft.users.find((u) => u.userId === profile.userId);
    const now = nowIso();
    if (active) {
      profile.employmentStatus = "active";
      profile.availabilityStatus = "available";
      if (user) {
        user.accountStatus = "active";
        user.updatedAt = now;
      }
    } else {
      if (profile.employmentStatus !== "inactive") {
        draft.truckDriverAssignments.forEach((link) => {
          if (link.driverId === driverId && link.isCurrent) {
            link.isCurrent = false;
            link.assignedUntil = now;
          }
        });
      }
      profile.employmentStatus = "inactive";
      profile.availabilityStatus = "inactive";
      if (user) {
        user.accountStatus = "inactive";
        user.updatedAt = now;
      }
    }
    addAudit(draft, actor.userId, "driver_profile", driverId, active ? "driver.activated" : "driver.deactivated", {});
  });
}

function linkTruckDriverInternal(
  draft: DemoState,
  truckId: string,
  driverId: string,
  actorId: string,
  now: string,
): void {
  const existingPair = draft.truckDriverAssignments.find(
    (l) => l.isCurrent && l.truckId === truckId && l.driverId === driverId,
  );
  if (existingPair) return;

  const affectedDrivers = new Set<string>();
  draft.truckDriverAssignments.forEach((link) => {
    if (!link.isCurrent) return;
    if (link.truckId === truckId || link.driverId === driverId) {
      link.isCurrent = false;
      link.assignedUntil = now;
      affectedDrivers.add(link.driverId);
    }
  });
  // Release old drivers only if they have no open task keeping them assigned.
  affectedDrivers.forEach((oldDriverId) => {
    if (oldDriverId === driverId) return;
    const profile = draft.driverProfiles.find((d) => d.driverId === oldDriverId);
    if (
      profile &&
      profile.employmentStatus === "active" &&
      profile.availabilityStatus === "assigned" &&
      !driverHasOpenAssignment(draft, oldDriverId)
    ) {
      profile.availabilityStatus = "available";
    }
  });
  draft.truckDriverAssignments.push({
    truckDriverAssignmentId: newId("tda"),
    truckId,
    driverId,
    assignedFrom: now,
    assignedUntil: null,
    isCurrent: true,
    assignedBy: actorId,
  });
}

export function assignTruckToDriver(driverId: string, truckId: string): void {
  mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.manageNetwork);
    const now = nowIso();
    const profile = draft.driverProfiles.find((d) => d.driverId === driverId);
    if (!profile) throw new Error("Driver not found.");
    if (profile.employmentStatus !== "active") throw new Error("Inactive drivers cannot be assigned a truck.");
    if (["inactive", "on_leave"].includes(profile.availabilityStatus)) {
      throw new Error("This driver is not available for a truck assignment.");
    }
    const truck = draft.trucks.find((t) => t.truckId === truckId);
    if (!truck) throw new Error("Truck not found.");
    if (["maintenance", "unavailable"].includes(truck.availabilityStatus) || ["maintenance", "out_of_service"].includes(truck.operationalStatus)) {
      throw new Error(`${truck.vehicleCode} is not available for assignment (${truck.availabilityStatus}).`);
    }
    const current = draft.truckDriverAssignments.find((l) => l.isCurrent && l.driverId === driverId);
    if (current?.truckId === truckId) throw new Error("This driver is already linked to that truck.");
    if (truckHasOpenAssignment(draft, truckId)) {
      throw new Error(`${truck.vehicleCode} is allocated to an assigned or active task. Complete or reassign it first.`);
    }
    const currentTruckLink = draft.truckDriverAssignments.find((l) => l.isCurrent && l.truckId === truckId);
    if (currentTruckLink) {
      const other = draft.driverProfiles.find((d) => d.driverId === currentTruckLink.driverId);
      if (other && driverHasOpenAssignment(draft, other.driverId)) {
        throw new Error("The truck's current driver has an open task. Complete or reassign that task first.");
      }
    }
    linkTruckDriverInternal(draft, truckId, driverId, actor.userId, now);
    addAudit(draft, actor.userId, "truck_driver_assignment", truckId, "truck_driver.linked", {
      truck: truck.vehicleCode,
      driverId,
      previousDriver: currentTruckLink?.driverId ?? null,
      historyPreserved: true,
    });
  });
}

export interface ShiftInput {
  driverId: string;
  shiftDate: string;
  startTime: string;
  endTime: string;
  notes: string;
}

export function allocateDriverShift(input: ShiftInput): string {
  return mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.manageNetwork);
    const profile = draft.driverProfiles.find((d) => d.driverId === input.driverId);
    if (!profile) throw new Error("Driver not found.");
    if (profile.employmentStatus !== "active") throw new Error("Inactive drivers cannot receive shifts.");
    if (!input.shiftDate) throw new Error("Choose a shift date.");
    const startMin = timeToMinutes(input.startTime);
    const endMin = timeToMinutes(input.endTime);
    if (endMin <= startMin) throw new Error("Shift end time must be after the start time.");
    const hours = round((endMin - startMin) / 60, 2);
    if (hours > draft.policies.maxShiftHours) {
      throw new Error(
        `This shift is ${hours} h and exceeds the configured ${draft.policies.maxShiftHours} h limit (CDA interview note — pending confirmation, editable in policy settings).`,
      );
    }
    const startIso = `${input.shiftDate}T${input.startTime}:00+05:00`;
    const endIso = `${input.shiftDate}T${input.endTime}:00+05:00`;
    const startMs = new Date(startIso).getTime();
    const endMs = new Date(endIso).getTime();
    const overlap = draft.driverShifts.find((s) => {
      if (s.driverId !== input.driverId || s.shiftDate !== input.shiftDate) return false;
      if (!["scheduled", "active"].includes(s.shiftStatus)) return false;
      return startMs < new Date(s.endTime).getTime() && endMs > new Date(s.startTime).getTime();
    });
    if (overlap) {
      throw new Error("This driver already has an overlapping scheduled or active shift. Choose a different time.");
    }
    const shiftId = newId("shift");
    const shift: DriverShift = {
      shiftId,
      driverId: input.driverId,
      shiftDate: input.shiftDate,
      startTime: startIso,
      endTime: endIso,
      plannedHours: hours,
      shiftStatus: "scheduled",
      notes: input.notes.trim() || null,
    };
    draft.driverShifts.push(shift);
    addAudit(draft, actor.userId, "driver_shift", shiftId, "shift.allocated", {
      driverId: input.driverId,
      shiftDate: input.shiftDate,
      hours,
    });
    return shiftId;
  });
}

/* ------------------------------------------------------------------ */
/* Citizen reports and verification                                   */
/* ------------------------------------------------------------------ */

export interface ReportInput {
  reportType: ReportType;
  description: string;
  photoUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  addressOrLandmark: string;
  pointId: string | null;
}

export function submitCitizenReport(input: ReportInput): string {
  return mutate((draft) => {
    const actor = requireRole(draft, ["resident"], "Only residents can submit citizen reports in this demo.");
    const now = nowIso();
    if (!input.photoUrl) throw new Error("Add a photo of the waste issue.");
    if (input.description.trim().length < 10) {
      throw new Error("Add a short description (at least 10 characters).");
    }
    if (input.description.trim().length > 400) throw new Error("Keep the description under 400 characters.");
    if (!validCoordinates(input.latitude, input.longitude)) {
      throw new Error("Place a map pin for the waste location.");
    }
    if (!input.addressOrLandmark.trim()) throw new Error("Add an address or landmark.");
    if (input.pointId && !draft.collectionPoints.some((p) => p.pointId === input.pointId)) {
      throw new Error("The matched collection point was not found.");
    }
    const duplicateFlag = draft.citizenReports.some((r) => {
      if (r.reportStatus === "rejected" || r.reportStatus === "withdrawn") return false;
      if (r.pointId !== input.pointId || !input.pointId) return false;
      return nowMs(now) - new Date(r.submittedAt).getTime() < 48 * 3_600_000;
    });
    const reportId = newId("report");
    const report: CitizenReport = {
      reportId,
      residentId: actor.userId,
      pointId: input.pointId,
      reportType: input.reportType,
      description: input.description.trim(),
      photoUrl: input.photoUrl,
      latitude: input.latitude,
      longitude: input.longitude,
      addressOrLandmark: input.addressOrLandmark.trim(),
      reportStatus: "submitted",
      duplicateFlag,
      imageReuseFlag: false,
      submittedAt: now,
      updatedAt: now,
      isDemo: true,
    };
    draft.citizenReports.push(report);

    notifyRole(
      draft,
      "municipal_officer",
      "New report awaiting verification",
      `${actor.fullName} submitted a ${input.reportType.replace(/_/g, " ")} report. It earns 0 points until approved.`,
      "verification",
    );
    addAudit(draft, actor.userId, "citizen_report", reportId, "report.submitted", {
      reportType: report.reportType,
      pointId: report.pointId,
      duplicateFlag,
      pointsAwarded: 0,
    });
    return reportId;
  });
}

function nowMs(iso: string): number {
  return new Date(iso).getTime();
}

export function reviewReport(
  reportId: string,
  decision: "approved" | "rejected" | "manual_review",
  reason: string,
): { ledgerDelta: number } {
  return mutate((draft) => {
    const actor = requireRole(draft, ["municipal_officer", "admin"], DEMO_ROLE_MESSAGES.verify);
    const report = draft.citizenReports.find((r) => r.reportId === reportId);
    if (!report) throw new Error("Report not found.");
    if (report.reportStatus === "verified") {
      throw new Error("This report is already verified. Use 'Revoke approval' to record a reversal instead.");
    }
    if (report.reportStatus === "rejected" || report.reportStatus === "withdrawn") {
      throw new Error("This report is closed and cannot receive a new verification decision.");
    }
    const now = nowIso();
    const trimmedReason = reason.trim();
    if (decision === "rejected" && trimmedReason.length < 5) {
      throw new Error("A rejection reason is required.");
    }
    if (decision === "manual_review" && trimmedReason.length < 5) {
      throw new Error("Add a note explaining why manual review is needed.");
    }
    if (report.reportStatus === "needs_manual_review" && decision === "approved") {
      // Allowed once the officer has completed a field check.
    }

    let ledgerDelta = 0;
    if (decision === "approved") {
      report.reportStatus = "verified";
      const finalReason = trimmedReason || "Verified by municipal officer after photo and location review.";
      draft.reportVerifications.push({
        verificationId: newId("ver"),
        reportId,
        reviewerUserId: actor.userId,
        decision: "approved",
        reason: finalReason,
        imageOldOrReusedFlag: report.imageReuseFlag,
        reviewedAt: now,
      });
      const hasAward = draft.pointsLedger.some(
        (e) => e.reportId === reportId && e.entryType === "award",
      );
      if (!hasAward) {
        const award = draft.policies.pointsPerVerifiedReport;
        ledgerDelta = award;
        draft.pointsLedger.push({
          ledgerEntryId: newId("ledger"),
          residentId: report.residentId,
          reportId,
          entryType: "award",
          pointsDelta: award,
          reason: `Verified report award — ${report.reportType.replace(/_/g, " ")} (sample value: ${award} points).`,
          createdBy: actor.userId,
          createdAt: now,
        });
        addNotification(
          draft,
          report.residentId,
          `Report verified — +${award} sample points`,
          "Your report was approved. Points were added to the ledger once. Sample award value — not an official CDA amount.",
          "points",
        );
      }
      addAudit(draft, actor.userId, "citizen_report", reportId, "report.approved", {
        pointsAwarded: ledgerDelta,
        sampleValue: true,
        reportType: report.reportType,
      });
    } else if (decision === "rejected") {
      report.reportStatus = "rejected";
      draft.reportVerifications.push({
        verificationId: newId("ver"),
        reportId,
        reviewerUserId: actor.userId,
        decision: "rejected",
        reason: trimmedReason,
        imageOldOrReusedFlag: report.imageReuseFlag,
        reviewedAt: now,
      });
      addNotification(
        draft,
        report.residentId,
        "Report rejected — no points awarded",
        `Reason: ${trimmedReason}`,
        "verification",
      );
      addAudit(draft, actor.userId, "citizen_report", reportId, "report.rejected", {
        reason: trimmedReason,
        pointsAwarded: 0,
      });
    } else {
      report.reportStatus = "needs_manual_review";
      draft.reportVerifications.push({
        verificationId: newId("ver"),
        reportId,
        reviewerUserId: actor.userId,
        decision: "manual_review",
        reason: trimmedReason,
        imageOldOrReusedFlag: report.imageReuseFlag,
        reviewedAt: now,
      });
      addAudit(draft, actor.userId, "citizen_report", reportId, "report.flagged_manual_review", {
        reason: trimmedReason,
        imageOldOrReusedFlag: report.imageReuseFlag,
      });
    }
    report.updatedAt = now;
    return { ledgerDelta };
  });
}

export function revokeVerifiedReport(reportId: string, reason: string): { reversalDelta: number } {
  return mutate((draft) => {
    const actor = requireRole(draft, ["municipal_officer", "admin"], DEMO_ROLE_MESSAGES.verify);
    const report = draft.citizenReports.find((r) => r.reportId === reportId);
    if (!report) throw new Error("Report not found.");
    if (report.reportStatus !== "verified") {
      throw new Error("Only a currently verified report can be revoked.");
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5) throw new Error("A revocation reason is required.");
    const now = nowIso();
    const awards = draft.pointsLedger.filter(
      (e) => e.reportId === reportId && e.entryType === "award",
    );
    const awarded = awards.reduce((sum, e) => sum + e.pointsDelta, 0);
    const reversed = draft.pointsLedger
      .filter((e) => e.reportId === reportId && e.entryType === "reversal")
      .reduce((sum, e) => sum + Math.abs(e.pointsDelta), 0);
    const reversalAmount = Math.max(0, awarded - reversed);
    report.reportStatus = "rejected";
    report.updatedAt = now;
    draft.reportVerifications.push({
      verificationId: newId("ver"),
      reportId,
      reviewerUserId: actor.userId,
      decision: "revoked",
      reason: trimmedReason,
      imageOldOrReusedFlag: report.imageReuseFlag,
      reviewedAt: now,
    });
    if (reversalAmount > 0) {
      draft.pointsLedger.push({
        ledgerEntryId: newId("ledger"),
        residentId: report.residentId,
        reportId,
        entryType: "reversal",
        pointsDelta: -reversalAmount,
        reason: `Approval revoked: ${trimmedReason} Original award kept; this negative entry reverses the balance.`,
        createdBy: actor.userId,
        createdAt: now,
      });
    }
    addNotification(
      draft,
      report.residentId,
      `Approval revoked — ${reversalAmount > 0 ? `${reversalAmount} sample points reversed` : "no points to reverse"}`,
      `Reason: ${trimmedReason} The original award stays in the ledger.`,
      "points",
    );
    addAudit(draft, actor.userId, "citizen_report", reportId, "report.revoked", {
      reversalPoints: -reversalAmount,
      reason: trimmedReason,
      originalAwardKept: true,
    });
    return { reversalDelta: -reversalAmount };
  });
}

/* ------------------------------------------------------------------ */
/* Priority estimates                                                 */
/* ------------------------------------------------------------------ */

export function assessAllPriorities(): number {
  return mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.priority);
    const now = nowIso();
    const assessments = assessAllPoints(draft, { nowIso: now, weights: draft.scoringWeights });
    draft.priorityAssessments = assessments;
    const byPoint = new Map(assessments.map((a) => [a.pointId, a.assessmentId]));
    draft.taskStops.forEach((s) => {
      if (byPoint.has(s.pointId)) s.priorityAssessmentId = byPoint.get(s.pointId) ?? null;
    });
    addAudit(draft, actor.userId, "priority_assessment", "all", "priority.assessed", {
      model: "simulated-demo-heuristic",
      count: assessments.length,
      weights: draft.scoringWeights,
      liveAi: false,
    });
    return assessments.length;
  });
}

export function saveScoringWeights(weights: ScoringWeights): number {
  return mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.priority);
    const entries = Object.values(weights);
    if (entries.some((v) => !Number.isFinite(v) || v < 0 || v > 100)) {
      throw new Error("Each weight must be between 0 and 100.");
    }
    if (entries.reduce((sum, v) => sum + v, 0) <= 0) {
      throw new Error("At least one weight must be greater than zero.");
    }
    const clean: ScoringWeights = {
      time: Math.round(weights.time),
      history: Math.round(weights.history),
      reports: Math.round(weights.reports),
      context: Math.round(weights.context),
    };
    draft.scoringWeights = clean;
    const now = nowIso();
    const assessments = assessAllPoints(draft, { nowIso: now, weights: clean });
    draft.priorityAssessments = assessments;
    const byPoint = new Map(assessments.map((a) => [a.pointId, a.assessmentId]));
    draft.taskStops.forEach((s) => {
      if (byPoint.has(s.pointId)) s.priorityAssessmentId = byPoint.get(s.pointId) ?? null;
    });
    addAudit(draft, actor.userId, "priority_assessment", "all", "priority.weights_updated", {
      weights: clean,
      model: "simulated-demo-heuristic",
      count: assessments.length,
    });
    return assessments.length;
  });
}

/* ------------------------------------------------------------------ */
/* Policies                                                           */
/* ------------------------------------------------------------------ */

export function updatePolicies(patch: Partial<DemoPolicies>): void {
  mutate((draft) => {
    const actor = requireRole(
      draft,
      ["admin", "supervisor", "municipal_officer"],
      DEMO_ROLE_MESSAGES.policy,
    );
    const next: DemoPolicies = { ...draft.policies, ...patch };
    if (!Number.isFinite(next.maxShiftHours) || next.maxShiftHours < 1 || next.maxShiftHours > 24) {
      throw new Error("Shift cap must be between 1 and 24 hours.");
    }
    if (!Number.isFinite(next.targetSkipRunsPerDay) || next.targetSkipRunsPerDay < 1 || next.targetSkipRunsPerDay > 20) {
      throw new Error("Daily run target must be between 1 and 20.");
    }
    if (!Number.isFinite(next.pointsPerVerifiedReport) || next.pointsPerVerifiedReport < 1 || next.pointsPerVerifiedReport > 1000) {
      throw new Error("Points per verified report must be between 1 and 1000.");
    }
    const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!timeRe.test(next.operationalDayStart) || !timeRe.test(next.eveningDispatchTime)) {
      throw new Error("Use HH:MM for operational times.");
    }
    next.maxShiftHours = Math.round(next.maxShiftHours * 100) / 100;
    next.targetSkipRunsPerDay = Math.round(next.targetSkipRunsPerDay);
    next.pointsPerVerifiedReport = Math.round(next.pointsPerVerifiedReport);
    draft.policies = next;
    addAudit(draft, actor.userId, "policy", "demo_policies", "policy.updated", { ...next });
  });
}

/* ------------------------------------------------------------------ */
/* Tasks, assignments, and routes                                     */
/* ------------------------------------------------------------------ */

export interface TaskStopInput {
  pointId: string;
  expectedLoadValue: number | null;
  expectedLoadUnit: LoadUnit | null;
  notes: string;
}

export interface CreateTaskInput {
  title: string;
  scheduledFor: string;
  priorityLevel: PriorityLevel;
  areaId: string | null;
  notes: string;
  stops: TaskStopInput[];
  reportIds: string[];
}

function nextTaskReference(draft: DemoState, scheduledFor: string): string {
  const year = new Date(scheduledFor).getFullYear();
  const max = draft.collectionTasks.reduce((highest, t) => {
    const match = /TSK-\d{4}-(\d+)/.exec(t.taskReference);
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, 140);
  return `TSK-${year}-${String(max + 1).padStart(4, "0")}`;
}

export function createTask(input: CreateTaskInput): string {
  return mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.plan);
    const title = input.title.trim();
    if (title.length < 5) throw new Error("Enter a task title (at least 5 characters).");
    if (!input.scheduledFor || Number.isNaN(new Date(input.scheduledFor).getTime())) {
      throw new Error("Choose a valid task date and time.");
    }
    if (!["high", "medium", "low"].includes(input.priorityLevel)) {
      throw new Error("Choose a priority level.");
    }
    if (input.areaId && !draft.areas.some((a) => a.areaId === input.areaId)) {
      throw new Error("Select a valid area.");
    }
    if (input.stops.length === 0) throw new Error("Select at least one priority collection point.");
    const pointIds = new Set<string>();
    input.stops.forEach((s) => {
      if (pointIds.has(s.pointId)) throw new Error("A collection point can appear only once in a task.");
      pointIds.add(s.pointId);
      const point = draft.collectionPoints.find((p) => p.pointId === s.pointId);
      if (!point) throw new Error("A selected collection point no longer exists.");
      if (s.expectedLoadValue !== null) {
        if (!Number.isFinite(s.expectedLoadValue) || s.expectedLoadValue <= 0) {
          throw new Error(`${point.name}: expected load must be greater than zero, or left blank.`);
        }
        if (!s.expectedLoadUnit) throw new Error(`${point.name}: choose a load unit.`);
      }
    });
    const uniqueReportIds = Array.from(new Set(input.reportIds));
    uniqueReportIds.forEach((rid) => {
      const report = draft.citizenReports.find((r) => r.reportId === rid);
      if (!report) throw new Error("A linked report no longer exists.");
      if (report.reportStatus !== "verified") {
        throw new Error("Only verified reports can be linked to a collection task.");
      }
      if (!report.pointId || !pointIds.has(report.pointId)) {
        throw new Error("Every linked report must belong to a selected task stop.");
      }
    });

    const now = nowIso();
    const taskId = newId("task");
    const reference = nextTaskReference(draft, input.scheduledFor);
    const task: CollectionTask = {
      taskId,
      createdBy: actor.userId,
      areaId: input.areaId,
      taskReference: reference,
      taskTitle: title,
      scheduledFor: input.scheduledFor,
      taskStatus: "pending",
      priorityLevel: input.priorityLevel === "insufficient_data" ? null : input.priorityLevel,
      notes: input.notes.trim() || null,
      createdAt: now,
      updatedAt: now,
      isDemo: true,
    };
    draft.collectionTasks.push(task);
    const assessmentByPoint = new Map(draft.priorityAssessments.map((a) => [a.pointId, a.assessmentId]));
    input.stops.forEach((s) => {
      const stop: TaskStop = {
        taskStopId: newId("stop"),
        taskId,
        pointId: s.pointId,
        stopSequence: null,
        priorityAssessmentId: assessmentByPoint.get(s.pointId) ?? null,
        stopStatus: "pending",
        expectedLoadValue: s.expectedLoadValue,
        expectedLoadUnit: s.expectedLoadValue !== null ? s.expectedLoadUnit : null,
        delayFlag: false,
        issueType: null,
        notes: s.notes.trim() || null,
      };
      draft.taskStops.push(stop);
    });
    uniqueReportIds.forEach((rid) => {
      draft.taskReportLinks.push({
        taskReportLinkId: newId("trl"),
        taskId,
        reportId: rid,
        createdAt: now,
      });
    });
    addAudit(draft, actor.userId, "collection_task", taskId, "task.created", {
      reference,
      stops: input.stops.length,
      linkedReports: uniqueReportIds.length,
      status: "pending",
    });
    return taskId;
  });
}

function taskWindow(task: CollectionTask, policies: DemoPolicies): { startMs: number; endMs: number } | null {
  if (!task.scheduledFor) return null;
  const startMs = new Date(task.scheduledFor).getTime();
  return { startMs, endMs: startMs + policies.maxShiftHours * 3_600_000 };
}

function matchingShiftForTask(
  draft: DemoState,
  driverId: string,
  task: CollectionTask,
): DriverShift | undefined {
  const window = taskWindow(task, draft.policies);
  if (!window) return undefined;
  return draft.driverShifts.find((shift) => {
    if (shift.driverId !== driverId) return false;
    if (!["scheduled", "active"].includes(shift.shiftStatus)) return false;
    const s = new Date(shift.startTime).getTime();
    const e = new Date(shift.endTime).getTime();
    return s < window.endMs && e > window.startMs;
  });
}

function assignTaskInternal(
  draft: DemoState,
  actorId: string,
  taskId: string,
  truckId: string,
  driverId: string,
  now: string,
): TaskAssignment {
  const task = draft.collectionTasks.find((t) => t.taskId === taskId);
  if (!task) throw new Error("Task not found.");
  if (task.taskStatus !== "pending") {
    throw new Error("Only a pending task can receive a new assignment.");
  }
  const truck = draft.trucks.find((t) => t.truckId === truckId);
  if (!truck) throw new Error("Select a truck.");
  if (
    truck.availabilityStatus !== "available" ||
    ["maintenance", "out_of_service"].includes(truck.operationalStatus)
  ) {
    throw new Error(`${truck.vehicleCode} is not available for dispatch (${truck.availabilityStatus.replace(/_/g, " ")}).`);
  }
  const profile = draft.driverProfiles.find((d) => d.driverId === driverId);
  if (!profile) throw new Error("Select a driver.");
  if (profile.employmentStatus !== "active" || profile.availabilityStatus !== "available") {
    throw new Error("The selected driver is not available. Choose an active, available driver.");
  }
  if (driverHasOpenAssignment(draft, driverId)) {
    throw new Error("This driver already has an assigned or active task.");
  }
  if (truckHasOpenAssignment(draft, truckId)) {
    throw new Error(`${truck.vehicleCode} is already allocated to another assigned or active task.`);
  }
  const shift = matchingShiftForTask(draft, driverId, task);
  if (task.scheduledFor && !shift) {
    throw new Error(
      "The driver has no scheduled or active shift that covers this task time. Allocate a shift in Driver Management first.",
    );
  }

  linkTruckDriverInternal(draft, truckId, driverId, actorId, now);
  const assignment: TaskAssignment = {
    assignmentId: newId("assignment"),
    taskId,
    truckId,
    driverId,
    assignedBy: actorId,
    shiftId: shift?.shiftId ?? null,
    assignmentStatus: "assigned",
    assignedAt: now,
    releasedAt: null,
  };
  draft.taskAssignments.push(assignment);
  task.taskStatus = "assigned";
  task.updatedAt = now;
  truck.availabilityStatus = "assigned";
  truck.operationalStatus = "active";
  truck.updatedAt = now;
  profile.availabilityStatus = "assigned";
  const driverUser = draft.users.find((u) => u.userId === profile.userId);
  addAudit(draft, actorId, "collection_task", taskId, "task.assigned", {
    reference: task.taskReference,
    truck: truck.vehicleCode,
    driver: driverUser?.fullName ?? driverId,
    shiftId: shift?.shiftId ?? null,
  });
  if (driverUser) {
    addNotification(
      draft,
      driverUser.userId,
      `Task assigned — ${task.taskReference}`,
      `${task.taskTitle}. Open Collection Monitoring after the route is confirmed.`,
      "task",
    );
  }
  return assignment;
}

export function assignTask(taskId: string, truckId: string, driverId: string): string {
  return mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.plan);
    const assignment = assignTaskInternal(draft, actor.userId, taskId, truckId, driverId, nowIso());
    return assignment.assignmentId;
  });
}

export interface ConfirmRouteInput {
  taskId: string;
  truckId: string;
  driverId: string;
  destinationFacilityId: string;
  orderedTaskStopIds: string[];
}

export interface ConfirmRouteResult {
  routePlanId: string;
  assignmentId: string;
}

function latestRouteForAssignment(draft: DemoState, assignmentId: string): RoutePlan | undefined {
  return draft.routePlans
    .filter((rp) => rp.assignmentId === assignmentId && rp.routeStatus !== "cancelled")
    .sort((a, b) => {
      if (b.versionNumber !== a.versionNumber) return b.versionNumber - a.versionNumber;
      return new Date(b.generatedAt).getTime() - new Date(a.generatedAt).getTime();
    })[0];
}

export function confirmRoute(input: ConfirmRouteInput): ConfirmRouteResult {
  return mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.plan);
    const now = nowIso();
    const task = draft.collectionTasks.find((t) => t.taskId === input.taskId);
    if (!task) throw new Error("Task not found.");
    if (!["pending", "assigned"].includes(task.taskStatus)) {
      throw new Error("Only a pending or assigned task can receive a confirmed route.");
    }
    const destination = draft.facilities.find((f) => f.facilityId === input.destinationFacilityId);
    if (!destination) throw new Error("Choose a landfill destination.");
    if (destination.facilityType !== "landfill") {
      throw new Error("The final route destination must be a facility typed 'landfill'.");
    }
    const stops = draft.taskStops.filter((s) => s.taskId === task.taskId);
    if (stops.length === 0) throw new Error("The task has no collection stops.");
    const stopIds = stops.map((s) => s.taskStopId);
    const orderedIds = Array.from(new Set(input.orderedTaskStopIds)).filter((id) => stopIds.includes(id));
    stopIds.forEach((id) => pushUnique(orderedIds, id));
    if (orderedIds.length !== stopIds.length) throw new Error("The route stop list is incomplete.");

    const truck = draft.trucks.find((t) => t.truckId === input.truckId);
    if (!truck) throw new Error("Select a truck for the route.");
    const profile = draft.driverProfiles.find((d) => d.driverId === input.driverId);
    if (!profile) throw new Error("Select a driver for the route.");

    let assignment = draft.taskAssignments.find(
      (a) => a.taskId === task.taskId && ["assigned", "active"].includes(a.assignmentStatus),
    );
    if (task.taskStatus === "pending") {
      assignment = assignTaskInternal(draft, actor.userId, task.taskId, input.truckId, input.driverId, now);
      task.taskStatus = "assigned";
    } else if (!assignment) {
      throw new Error("This task is marked assigned but has no active assignment record.");
    } else if (assignment.truckId !== input.truckId || assignment.driverId !== input.driverId) {
      throw new Error(
        "This task is already assigned to a different truck or driver. Reassign it from Task Assignment before route confirmation.",
      );
    }
    const existingRoute = latestRouteForAssignment(draft, assignment.assignmentId);
    if (existingRoute) {
      throw new Error(
        `This task already has a confirmed route (version ${existingRoute.versionNumber}, status ${existingRoute.routeStatus.replace(/_/g, " ")}).`,
      );
    }

    const pointById = new Map(draft.collectionPoints.map((p) => [p.pointId, p]));
    const areaById = new Map(draft.areas.map((a) => [a.areaId, a]));
    const assessmentByPoint = new Map(draft.priorityAssessments.map((a) => [a.pointId, a]));
    const stopById = new Map(stops.map((s) => [s.taskStopId, s]));
    const inputs: RouteStopInput[] = orderedIds.map((stopId) => {
      const stop = stopById.get(stopId) as TaskStop;
      const point = pointById.get(stop.pointId) as CollectionPoint;
      const area = point.areaId ? areaById.get(point.areaId) : undefined;
      return {
        taskStopId: stop.taskStopId,
        pointId: stop.pointId,
        name: point.name,
        areaName: area?.name ?? null,
        address: point.addressOrLandmark,
        priorityLevel: assessmentByPoint.get(point.pointId)?.priorityLevel,
        expectedLoadValue: stop.expectedLoadValue,
        expectedLoadUnit: stop.expectedLoadUnit,
        outcome: stop.stopStatus,
        latitude: point.latitude,
        longitude: point.longitude,
      };
    });
    const preview = buildRoutePreview({
      start: {
        label: truck.startLocationLabel,
        latitude: truck.startLatitude,
        longitude: truck.startLongitude,
      },
      stops: inputs,
      destination: {
        facilityId: destination.facilityId,
        name: destination.name,
        latitude: destination.latitude,
        longitude: destination.longitude,
      },
      truckCapacityValue: truck.capacityValue,
      truckCapacityUnit: truck.capacityUnit,
      order: orderedIds,
    });
    if (preview.capacityStatus === "fail") throw new Error(preview.capacityMessage);
    if (preview.capacityStatus === "unknown") throw new Error(preview.capacityMessage);
    if (preview.distanceKm === null || preview.missingCoordinatesCount > 0 || preview.startMissingCoordinates) {
      throw new Error(
        "Add valid map coordinates for the truck start location and every stop before confirming the route.",
      );
    }
    if (preview.stops[preview.stops.length - 1]?.stopType !== "landfill") {
      throw new Error("The final ordered route stop must be the landfill facility.");
    }

    const routePlanId = newId("route");
    const previousVersions = draft.routePlans.filter((rp) => rp.assignmentId === assignment!.assignmentId);
    const versionNumber = previousVersions.reduce((m, rp) => Math.max(m, rp.versionNumber), 0) + 1;
    const routePlan: RoutePlan = {
      routePlanId,
      assignmentId: assignment.assignmentId,
      versionNumber,
      destinationFacilityId: destination.facilityId,
      startLocationLabel: truck.startLocationLabel,
      startLatitude: truck.startLatitude,
      startLongitude: truck.startLongitude,
      estimatedDistanceKm: preview.distanceKm,
      estimatedDurationMinutes: preview.durationMinutes,
      knownLoadValue: preview.knownLoadValue,
      knownLoadUnit: preview.knownLoadUnit,
      truckCapacitySnapshot: truck.capacityValue,
      capacityCheckStatus: preview.capacityStatus,
      routeStatus: "assigned",
      algorithmLabel: preview.algorithmLabel,
      isDemoRoute: true,
      generatedAt: now,
      approvedAt: now,
    };
    draft.routePlans.push(routePlan);
    preview.stops.forEach((ps) => {
      const routeStop: RouteStop = {
        routeStopId: newId("route-stop"),
        routePlanId,
        taskStopId: ps.taskStopId,
        facilityId: ps.facilityId,
        sequenceNumber: ps.sequenceNumber,
        stopType: ps.stopType,
        name: ps.name,
        latitude: ps.latitude,
        longitude: ps.longitude,
        plannedArrival: null,
        actualArrival: null,
        actualDeparture: null,
        stopStatus: "pending",
      };
      draft.routeStops.push(routeStop);
      if (ps.stopType === "collection" && ps.taskStopId) {
        const stop = stopById.get(ps.taskStopId);
        if (stop) stop.stopSequence = ps.sequenceNumber;
      }
    });
    task.updatedAt = now;
    addAudit(draft, actor.userId, "route_plan", routePlanId, "route.confirmed", {
      task: task.taskReference,
      version: versionNumber,
      destination: destination.name,
      destinationFacilityType: destination.facilityType,
      capacityCheck: preview.capacityStatus,
      distanceKm: preview.distanceKm,
      isDemoRoute: true,
      algorithm: preview.algorithmLabel,
    });
    const driverUser = draft.users.find((u) => u.userId === profile.userId);
    if (driverUser) {
      addNotification(
        draft,
        driverUser.userId,
        `Route confirmed — ${task.taskReference}`,
        `${preview.stops.length - 1} collection stops, then ${destination.name}. Open Collection Monitoring to start.`,
        "route",
      );
    }
    return { routePlanId, assignmentId: assignment.assignmentId };
  });
}

/* ------------------------------------------------------------------ */
/* Driver stop outcomes                                               */
/* ------------------------------------------------------------------ */

function driverContext(draft: DemoState, actor: User, taskId: string): {
  profile: DriverProfile;
  assignment: TaskAssignment;
  task: CollectionTask;
} {
  const profile = draft.driverProfiles.find((p) => p.userId === actor.userId);
  if (!profile) throw new Error("Only the assigned driver can record stop outcomes.");
  const task = draft.collectionTasks.find((t) => t.taskId === taskId);
  if (!task) throw new Error("Task not found.");
  const assignment = draft.taskAssignments.find(
    (a) => a.taskId === taskId && ["assigned", "active"].includes(a.assignmentStatus),
  );
  if (!assignment) throw new Error("This task has no active assignment.");
  if (assignment.driverId !== profile.driverId) {
    throw new Error("Only the driver assigned to this route can update its stops.");
  }
  return { profile, assignment, task };
}

function recomputeTaskStatus(draft: DemoState, task: CollectionTask, now: string): void {
  const stops = draft.taskStops.filter((s) => s.taskId === task.taskId);
  const hasPending = stops.some((s) => s.stopStatus === "pending");
  const allCompleted = stops.length > 0 && stops.every((s) => s.stopStatus === "completed");
  if (allCompleted) task.taskStatus = "completed";
  else if (hasPending) task.taskStatus = "in_progress";
  else task.taskStatus = "partially_completed";
  task.updatedAt = now;
}

function recordOutcomeInternal(
  draft: DemoState,
  actor: User,
  taskId: string,
  taskStopId: string,
  outcome: "completed" | "incomplete" | "missed",
  input: { note: string; proofPhoto?: string | null; collectedLoadValue?: number | null; issueTypeOverride?: string | null },
  now: string,
): string {
  const { profile, assignment, task } = driverContext(draft, actor, taskId);
  if (["completed", "partially_completed", "cancelled"].includes(task.taskStatus)) {
    throw new Error("This task is already closed. No more stop outcomes can be recorded.");
  }
  const stop = draft.taskStops.find((s) => s.taskStopId === taskStopId && s.taskId === taskId);
  if (!stop) throw new Error("Task stop not found.");
  const note = input.note.trim();
  if (outcome !== "completed" && note.length < 3) {
    throw new Error("Add a short note explaining why the stop was not completed.");
  }
  const routePlan = latestRouteForAssignment(draft, assignment.assignmentId);
  if (!routePlan) throw new Error("Confirm and send the route before recording stop outcomes.");
  if (!["assigned", "in_progress"].includes(routePlan.routeStatus)) {
    throw new Error("This route is not open for stop updates.");
  }
  const point = draft.collectionPoints.find((p) => p.pointId === stop.pointId);
  if (!point) throw new Error("Collection point not found.");

  let collectedLoad: number | null = null;
  if (outcome !== "missed" && input.collectedLoadValue !== null && input.collectedLoadValue !== undefined) {
    if (!Number.isFinite(input.collectedLoadValue) || input.collectedLoadValue < 0) {
      throw new Error("Collected load must be zero or greater.");
    }
    collectedLoad = round(input.collectedLoadValue, 2);
  }
  const issueType =
    outcome === "missed"
      ? input.issueTypeOverride ?? stop.issueType ?? "Collection not possible"
      : outcome === "incomplete"
        ? input.issueTypeOverride ?? stop.issueType ?? "Partial collection"
        : null;

  const recordId = newId("record");
  const record: CollectionRecord = {
    collectionRecordId: recordId,
    taskStopId: stop.taskStopId,
    driverId: profile.driverId,
    truckId: assignment.truckId,
    outcome,
    collectedLoadValue: collectedLoad,
    collectedLoadUnit: collectedLoad !== null ? stop.expectedLoadUnit ?? "m3" : null,
    issueType,
    notes: note || null,
    proofPhoto: input.proofPhoto ?? null,
    actualLatitude: point.latitude,
    actualLongitude: point.longitude,
    recordedAt: now,
  };
  draft.collectionRecords.push(record);

  stop.stopStatus = outcome;
  stop.issueType = issueType;
  if (note) stop.notes = note;
  // A delay flag stays visible even if the stop is later completed — delay is not the same as success.
  if (outcome === "completed") {
    point.lastCollectedAt = now;
    point.updatedAt = now;
  }

  const routeStop = draft.routeStops.find(
    (rs) => rs.routePlanId === routePlan.routePlanId && rs.taskStopId === stop.taskStopId,
  );
  if (routeStop) {
    routeStop.stopStatus = outcome;
    routeStop.actualArrival = routeStop.actualArrival ?? now;
    routeStop.actualDeparture = now;
  } else {
    // Keep route data coherent if a route stop row is missing in a modified demo.
    draft.routeStops.push({
      routeStopId: newId("route-stop"),
      routePlanId: routePlan.routePlanId,
      taskStopId: stop.taskStopId,
      facilityId: null,
      sequenceNumber: stop.stopSequence ?? draft.routeStops.filter((rs) => rs.routePlanId === routePlan.routePlanId).length,
      stopType: "collection",
      name: point.name,
      latitude: point.latitude,
      longitude: point.longitude,
      plannedArrival: null,
      actualArrival: now,
      actualDeparture: now,
      stopStatus: outcome,
    });
  }

  if (assignment.assignmentStatus === "assigned") assignment.assignmentStatus = "active";
  if (routePlan.routeStatus === "assigned") routePlan.routeStatus = "in_progress";
  recomputeTaskStatus(draft, task, now);

  const driverUser = draft.users.find((u) => u.userId === profile.userId);
  const driverName = driverUser?.fullName ?? "Driver";
  const label = outcome === "completed" ? "Stop completed" : outcome === "incomplete" ? "Incomplete collection" : "Missed collection";
  notifyRole(
    draft,
    "supervisor",
    `${label} — ${point.name}`,
    `${task.taskReference} · ${driverName}: ${note || `${outcome} recorded.`}`,
    outcome === "completed" ? "update" : "exception",
  );
  addAudit(draft, actor.userId, "task_stop", taskStopId, `stop.${outcome}`, {
    task: task.taskReference,
    point: point.name,
    note: note || null,
    collectedLoad: collectedLoad !== null ? `${collectedLoad} ${stop.expectedLoadUnit ?? "m3"}` : null,
    delayFlag: stop.delayFlag,
  });
  return recordId;
}

export function updateStopOutcome(
  taskId: string,
  taskStopId: string,
  outcome: "completed" | "incomplete" | "missed",
  input: { note: string; proofPhoto?: string | null; collectedLoadValue?: number | null },
): string {
  return mutate((draft) => {
    const actor = requireRole(draft, ["driver"], "Only the assigned driver can record collection outcomes.");
    return recordOutcomeInternal(draft, actor, taskId, taskStopId, outcome, input, nowIso());
  });
}

export function reportStopIssue(
  taskId: string,
  taskStopId: string,
  input: { issueType: string; note: string; proofPhoto?: string | null; markMissed: boolean },
): string {
  return mutate((draft) => {
    const actor = requireRole(draft, ["driver"], "Only the assigned driver can report a stop issue.");
    const now = nowIso();
    const issueType = input.issueType.trim();
    const note = input.note.trim();
    if (!issueType) throw new Error("Choose an issue type.");
    if (note.length < 5) throw new Error("Add a short note about the issue (at least 5 characters).");
    if (input.markMissed) {
      return recordOutcomeInternal(
        draft,
        actor,
        taskId,
        taskStopId,
        "missed",
        { note, proofPhoto: input.proofPhoto ?? null, issueTypeOverride: issueType },
        now,
      );
    }
    const { profile, assignment, task } = driverContext(draft, actor, taskId);
    if (["completed", "partially_completed", "cancelled"].includes(task.taskStatus)) {
      throw new Error("This task is already closed.");
    }
    const stop = draft.taskStops.find((s) => s.taskStopId === taskStopId && s.taskId === taskId);
    if (!stop) throw new Error("Task stop not found.");
    if (stop.stopStatus !== "pending") throw new Error("This stop already has a recorded outcome.");
    const routePlan = latestRouteForAssignment(draft, assignment.assignmentId);
    if (!routePlan) throw new Error("Confirm and send the route before reporting stop issues.");
    if (!["assigned", "in_progress"].includes(routePlan.routeStatus)) {
      throw new Error("This route is not open for stop updates.");
    }
    const point = draft.collectionPoints.find((p) => p.pointId === stop.pointId);
    if (!point) throw new Error("Collection point not found.");
    stop.delayFlag = true;
    stop.issueType = issueType;
    stop.notes = note;
    const recordId = newId("record");
    draft.collectionRecords.push({
      collectionRecordId: recordId,
      taskStopId: stop.taskStopId,
      driverId: profile.driverId,
      truckId: assignment.truckId,
      outcome: "problem",
      collectedLoadValue: null,
      collectedLoadUnit: null,
      issueType,
      notes: note,
      proofPhoto: input.proofPhoto ?? null,
      actualLatitude: point.latitude,
      actualLongitude: point.longitude,
      recordedAt: now,
    });
    if (assignment.assignmentStatus === "assigned") assignment.assignmentStatus = "active";
    if (routePlan.routeStatus === "assigned") routePlan.routeStatus = "in_progress";
    recomputeTaskStatus(draft, task, now);
    notifyRole(
      draft,
      "supervisor",
      `Issue reported — ${point.name}`,
      `${task.taskReference}: ${issueType}. ${note} Stop remains Pending and is flagged as delayed.`,
      "exception",
    );
    addAudit(draft, actor.userId, "task_stop", taskStopId, "stop.issue_reported", {
      task: task.taskReference,
      point: point.name,
      issueType,
      note,
      stopStatus: "pending",
      delayFlag: true,
    });
    return recordId;
  });
}

export function confirmLandfillDelivery(taskId: string): void {
  mutate((draft) => {
    const actor = requireRole(draft, ["driver"], "Only the assigned driver can confirm landfill delivery.");
    const { profile, assignment, task } = driverContext(draft, actor, taskId);
    const now = nowIso();
    const routePlan = latestRouteForAssignment(draft, assignment.assignmentId);
    if (!routePlan) throw new Error("No confirmed route was found for this task.");
    if (!["assigned", "in_progress"].includes(routePlan.routeStatus)) {
      throw new Error("This route is not open for landfill confirmation.");
    }
    const routeStops = draft.routeStops.filter((rs) => rs.routePlanId === routePlan.routePlanId);
    const collectionRouteStops = routeStops.filter((rs) => rs.stopType === "collection");
    const unresolved = collectionRouteStops.filter((rs) => rs.stopStatus === "pending" || rs.stopStatus === "in_progress");
    if (unresolved.length > 0) {
      throw new Error(
        `Record an outcome for every collection stop first (${unresolved.length} still pending).`,
      );
    }
    const landfillStop = routeStops.find((rs) => rs.stopType === "landfill");
    if (!landfillStop) throw new Error("The route has no landfill destination stop.");
    if (landfillStop.stopStatus === "completed") throw new Error("Landfill delivery is already confirmed.");
    landfillStop.stopStatus = "completed";
    landfillStop.actualArrival = landfillStop.actualArrival ?? now;
    landfillStop.actualDeparture = now;
    routePlan.routeStatus = "completed";
    assignment.assignmentStatus = "completed";
    assignment.releasedAt = null;
    recomputeTaskStatus(draft, task, now);

    const truck = draft.trucks.find((t) => t.truckId === assignment.truckId);
    if (truck && !truckHasOpenAssignment(draft, truck.truckId)) {
      truck.availabilityStatus = "available";
      truck.operationalStatus = "idle";
      truck.updatedAt = now;
    }
    if (!driverHasOpenAssignment(draft, profile.driverId) && profile.employmentStatus === "active") {
      profile.availabilityStatus = "available";
    }
    const driverUser = draft.users.find((u) => u.userId === profile.userId);
    notifyRole(
      draft,
      "supervisor",
      `Landfill delivery confirmed — ${task.taskReference}`,
      `${driverUser?.fullName ?? "Driver"} completed the route at the landfill. Task status: ${task.taskStatus.replace(/_/g, " ")}.`,
      "route",
    );
    addAudit(draft, actor.userId, "route_plan", routePlan.routePlanId, "route.landfill_confirmed", {
      task: task.taskReference,
      taskStatus: task.taskStatus,
      landfillStop: landfillStop.name,
    });
  });
}

export function clearStopDelay(taskId: string, taskStopId: string): void {
  mutate((draft) => {
    const actor = requireRole(draft, ["admin", "supervisor"], DEMO_ROLE_MESSAGES.plan);
    const stop = draft.taskStops.find((s) => s.taskStopId === taskStopId && s.taskId === taskId);
    if (!stop) throw new Error("Task stop not found.");
    stop.delayFlag = false;
    addAudit(draft, actor.userId, "task_stop", taskStopId, "stop.delay_flag_cleared", {
      task: taskId,
      stopStatus: stop.stopStatus,
    });
  });
}

/* ------------------------------------------------------------------ */
/* Notifications                                                      */
/* ------------------------------------------------------------------ */

export function markNotificationRead(notificationId: string): void {
  mutate((draft) => {
    const actor = actorOf(draft);
    const n = draft.notifications.find((x) => x.notificationId === notificationId);
    if (!n || n.userId !== actor.userId) return;
    n.readAt = n.readAt ?? nowIso();
  });
}

export function markAllNotificationsRead(): void {
  mutate((draft) => {
    const actor = actorOf(draft);
    const now = nowIso();
    draft.notifications.forEach((n) => {
      if (n.userId === actor.userId && !n.readAt) n.readAt = now;
    });
  });
}

/* Re-exported for page convenience. */
export type { CitizenReport, CollectionTask, Facility, ReportStatus, StopOutcome, User };
