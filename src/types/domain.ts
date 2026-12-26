/**
 * Frontend domain model aligned with the proposed logical ERD in the project brief.
 * This is a TypeScript contract for demo repositories only — no database is created.
 */

export type UUID = string;
export type ISODate = string;

export type UserRole =
  | "resident"
  | "driver"
  | "supervisor"
  | "municipal_officer"
  | "admin";

export type AccountStatus = "active" | "pending_verification" | "suspended" | "inactive";

export type ReportStatus =
  | "submitted"
  | "under_review"
  | "verified"
  | "rejected"
  | "needs_manual_review"
  | "withdrawn";

export type ReportType =
  | "overflow"
  | "open_dumping"
  | "missed_collection"
  | "damaged_container"
  | "blocked_access"
  | "green_waste"
  | "other";

export type StopOutcome = "pending" | "completed" | "incomplete" | "missed";
export type CollectionOutcome = "completed" | "incomplete" | "missed" | "problem";
export type PriorityLevel = "high" | "medium" | "low" | "insufficient_data";
export type TaskStatus =
  | "pending"
  | "assigned"
  | "in_progress"
  | "completed"
  | "partially_completed"
  | "cancelled";

export type PointType =
  | "skip"
  | "trolley"
  | "wheel_bin"
  | "door_to_door"
  | "green_waste"
  | "open_dumping"
  | "other";

export type LoadUnit = "m3" | "tonne" | "other";

export interface Coordinates {
  latitude: number | null;
  longitude: number | null;
}

export interface User {
  userId: UUID;
  fullName: string;
  email: string;
  phone: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  createdAt: ISODate;
  updatedAt: ISODate;
  /** Demo-only display metadata. Never stores a password or OTP. */
  demoTitle?: string;
}

export interface Contractor {
  contractorId: UUID;
  name: string;
  operatingType: "outsourced" | "joint_venture" | "other_partner";
  isActive: boolean;
  notes: string | null;
}

export interface DriverProfile {
  driverId: UUID;
  userId: UUID;
  contractorId: UUID | null;
  employeeCode: string | null;
  licenseReference: string | null;
  availabilityStatus: "available" | "assigned" | "off_duty" | "on_leave" | "inactive";
  employmentStatus: "active" | "inactive";
  notes: string | null;
}

export interface Zone {
  zoneId: UUID;
  zoneCode: string;
  name: string;
  description: string | null;
  /** UI-only colour. Not claimed as an official CDA zone colour. */
  displayColor: string;
  isActive: boolean;
}

export interface Area {
  areaId: UUID;
  zoneId: UUID | null;
  areaCode: string | null;
  name: string;
  areaType: "sector" | "markaz" | "neighbourhood" | "rural_area" | "other";
  notes: string | null;
  isActive: boolean;
  /** True until an official sector-to-zone mapping is supplied by CDA. */
  zoneMappingDemo: boolean;
}

export interface Facility extends Coordinates {
  facilityId: UUID;
  areaId: UUID | null;
  name: string;
  facilityType: "depot" | "transfer_station" | "landfill" | "other";
  addressOrReference: string | null;
  locationVerified: boolean;
  notes: string | null;
}

export interface WasteContainer {
  containerId: UUID;
  pointId: UUID;
  containerType: "skip" | "trolley" | "wheel_bin" | "other";
  capacityValue: number;
  capacityUnit: "m3" | "litre" | "other";
  sensorStatus: "not_installed" | "planned" | "connected";
  containerStatus: "active" | "damaged" | "removed" | "unknown";
  notes: string | null;
}

export interface CollectionPoint extends Coordinates {
  pointId: UUID;
  areaId: UUID | null;
  pointCode: string;
  name: string;
  pointType: PointType;
  addressOrLandmark: string | null;
  operationalStatus: "active" | "inactive" | "needs_attention" | "under_review";
  lastCollectedAt: ISODate | null;
  notes: string | null;
  createdAt: ISODate;
  updatedAt: ISODate;
  isDemo: boolean;
}

export type VehicleType =
  | "garbage_compactor"
  | "skip_lifter"
  | "dumper"
  | "basket_bucket_truck"
  | "mini_dumper"
  | "mechanical_sweeper"
  | "other";

export interface Truck extends Coordinates {
  truckId: UUID;
  contractorId: UUID | null;
  vehicleCode: string;
  registrationNumber: string | null;
  vehicleType: VehicleType;
  /** Truck payload capacity from an authorised fleet source. Null means unknown. */
  capacityValue: number | null;
  capacityUnit: LoadUnit | null;
  availabilityStatus: "available" | "assigned" | "unavailable" | "maintenance";
  operationalStatus: "active" | "idle" | "maintenance" | "out_of_service";
  isSpare: boolean;
  startLocationLabel: string | null;
  startLatitude: number | null;
  startLongitude: number | null;
  maintenanceNotes: string | null;
  /** Dynamic deployment only. A vehicle is not locked to one home zone. */
  deployedZoneId: UUID | null;
  createdAt: ISODate;
  updatedAt: ISODate;
  isDemo: boolean;
}

export interface TruckDriverAssignment {
  truckDriverAssignmentId: UUID;
  truckId: UUID;
  driverId: UUID;
  assignedFrom: ISODate;
  assignedUntil: ISODate | null;
  isCurrent: boolean;
  assignedBy: UUID;
}

export interface DriverShift {
  shiftId: UUID;
  driverId: UUID;
  shiftDate: string;
  startTime: ISODate;
  endTime: ISODate;
  plannedHours: number | null;
  shiftStatus: "scheduled" | "active" | "completed" | "cancelled" | "leave";
  notes: string | null;
}

export interface CitizenReport extends Coordinates {
  reportId: UUID;
  residentId: UUID;
  pointId: UUID | null;
  reportType: ReportType;
  description: string;
  photoUrl: string | null;
  addressOrLandmark: string | null;
  reportStatus: ReportStatus;
  duplicateFlag: boolean;
  imageReuseFlag: boolean;
  submittedAt: ISODate;
  updatedAt: ISODate;
  isDemo: boolean;
}

export interface ReportVerification {
  verificationId: UUID;
  reportId: UUID;
  reviewerUserId: UUID;
  decision: "approved" | "rejected" | "manual_review" | "revoked";
  reason: string;
  imageOldOrReusedFlag: boolean;
  reviewedAt: ISODate;
}

export interface PointsLedgerEntry {
  ledgerEntryId: UUID;
  residentId: UUID;
  reportId: UUID | null;
  entryType: "award" | "reversal" | "manual_adjustment";
  pointsDelta: number;
  reason: string;
  createdBy: UUID | null;
  createdAt: ISODate;
}

export interface PriorityFactor {
  key: "time" | "history" | "reports" | "context";
  label: string;
  rawValue: string;
  normalized: number;
  weight: number;
  contribution: number;
}

export interface PriorityAssessment {
  assessmentId: UUID;
  pointId: UUID;
  priorityScore: number | null;
  priorityLevel: PriorityLevel;
  daysSinceLastCollection: number | null;
  collectionFrequencyIndicator: string | null;
  verifiedReportCount: number;
  conditionSummary: string | null;
  explanation: string;
  modelName: string | null;
  modelVersion: string | null;
  isDemoEstimate: boolean;
  assessedAt: ISODate;
  confidence: number;
  dataCompleteness: number;
  factors: PriorityFactor[];
}

export interface CollectionTask {
  taskId: UUID;
  createdBy: UUID;
  areaId: UUID | null;
  taskReference: string;
  taskTitle: string;
  scheduledFor: ISODate | null;
  taskStatus: TaskStatus;
  priorityLevel: "high" | "medium" | "low" | null;
  notes: string | null;
  createdAt: ISODate;
  updatedAt: ISODate;
  isDemo: boolean;
}

export interface TaskStop {
  taskStopId: UUID;
  taskId: UUID;
  pointId: UUID;
  stopSequence: number | null;
  priorityAssessmentId: UUID | null;
  stopStatus: StopOutcome;
  expectedLoadValue: number | null;
  expectedLoadUnit: LoadUnit | null;
  delayFlag: boolean;
  issueType: string | null;
  notes: string | null;
}

export interface TaskReportLink {
  taskReportLinkId: UUID;
  taskId: UUID;
  reportId: UUID;
  createdAt: ISODate;
}

export interface TaskAssignment {
  assignmentId: UUID;
  taskId: UUID;
  truckId: UUID;
  driverId: UUID;
  assignedBy: UUID;
  shiftId: UUID | null;
  assignmentStatus: "assigned" | "active" | "completed" | "cancelled" | "reassigned";
  assignedAt: ISODate;
  releasedAt: ISODate | null;
}

export interface RoutePlan {
  routePlanId: UUID;
  assignmentId: UUID;
  versionNumber: number;
  destinationFacilityId: UUID;
  startLocationLabel: string | null;
  startLatitude: number | null;
  startLongitude: number | null;
  estimatedDistanceKm: number | null;
  estimatedDurationMinutes: number | null;
  knownLoadValue: number | null;
  knownLoadUnit: LoadUnit | null;
  truckCapacitySnapshot: number | null;
  capacityCheckStatus: "pass" | "fail" | "unknown";
  routeStatus: "draft" | "proposed" | "approved" | "assigned" | "in_progress" | "completed" | "cancelled";
  algorithmLabel: string;
  isDemoRoute: boolean;
  generatedAt: ISODate;
  approvedAt: ISODate | null;
}

export interface RouteStop extends Coordinates {
  routeStopId: UUID;
  routePlanId: UUID;
  taskStopId: UUID | null;
  facilityId: UUID | null;
  sequenceNumber: number;
  stopType: "collection" | "transfer_station" | "landfill";
  name: string;
  plannedArrival: ISODate | null;
  actualArrival: ISODate | null;
  actualDeparture: ISODate | null;
  stopStatus: "pending" | "in_progress" | "completed" | "incomplete" | "missed";
}

export interface CollectionRecord {
  collectionRecordId: UUID;
  taskStopId: UUID;
  driverId: UUID;
  truckId: UUID;
  outcome: CollectionOutcome;
  collectedLoadValue: number | null;
  collectedLoadUnit: LoadUnit | null;
  issueType: string | null;
  notes: string | null;
  proofPhoto: string | null;
  actualLatitude: number | null;
  actualLongitude: number | null;
  recordedAt: ISODate;
}

export interface VehicleTelemetry extends Coordinates {
  telemetryId: UUID;
  truckId: UUID;
  speedKmh: number | null;
  odometerKm: number | null;
  source: "demo" | "manual" | "external_telematics";
  isDemo: boolean;
  recordedAt: ISODate;
}

export interface Notification {
  notificationId: UUID;
  userId: UUID;
  title: string;
  message: string;
  notificationType: string;
  readAt: ISODate | null;
  createdAt: ISODate;
}

export interface AuditLog {
  auditId: UUID;
  actorUserId: UUID;
  entityType: string;
  entityId: string;
  action: string;
  details: Record<string, unknown>;
  createdAt: ISODate;
}

export interface DemoPolicies {
  /** CDA interview notes — pending formal confirmation. */
  maxShiftHours: number;
  targetSkipRunsPerDay: number;
  operationalDayStart: string;
  eveningDispatchTime: string;
  /** Sample value only. The documents do not define an official award amount. */
  pointsPerVerifiedReport: number;
}

export interface ScoringWeights {
  time: number;
  history: number;
  reports: number;
  context: number;
}

export interface DemoSession {
  userId: UUID | null;
}

export interface DemoMeta {
  schemaVersion: number;
  seededAt: ISODate;
  demoNowLabel: ISODate;
}

export interface DemoState {
  users: User[];
  contractors: Contractor[];
  driverProfiles: DriverProfile[];
  zones: Zone[];
  areas: Area[];
  facilities: Facility[];
  collectionPoints: CollectionPoint[];
  wasteContainers: WasteContainer[];
  trucks: Truck[];
  truckDriverAssignments: TruckDriverAssignment[];
  driverShifts: DriverShift[];
  citizenReports: CitizenReport[];
  reportVerifications: ReportVerification[];
  pointsLedger: PointsLedgerEntry[];
  priorityAssessments: PriorityAssessment[];
  collectionTasks: CollectionTask[];
  taskStops: TaskStop[];
  taskReportLinks: TaskReportLink[];
  taskAssignments: TaskAssignment[];
  routePlans: RoutePlan[];
  routeStops: RouteStop[];
  collectionRecords: CollectionRecord[];
  vehicleTelemetry: VehicleTelemetry[];
  notifications: Notification[];
  auditLogs: AuditLog[];
  policies: DemoPolicies;
  scoringWeights: ScoringWeights;
  session: DemoSession;
  meta: DemoMeta;
}
