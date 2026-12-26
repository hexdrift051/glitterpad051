import type {
  AccountStatus,
  CollectionOutcome,
  LoadUnit,
  PointType,
  PriorityLevel,
  ReportStatus,
  ReportType,
  StopOutcome,
  TaskStatus,
  UserRole,
  VehicleType,
} from "../types/domain";

export type Tone = "navy" | "teal" | "emerald" | "amber" | "red" | "blue" | "slate" | "violet";

export const roleLabels: Record<UserRole, string> = {
  resident: "Resident",
  driver: "Driver",
  supervisor: "Supervisor",
  municipal_officer: "Municipal Officer",
  admin: "Administrator",
};

export const reportStatusLabels: Record<ReportStatus, string> = {
  submitted: "Awaiting Verification",
  under_review: "Under Review",
  verified: "Verified",
  rejected: "Rejected",
  needs_manual_review: "Manual Review",
  withdrawn: "Withdrawn",
};

export const reportStatusTones: Record<ReportStatus, Tone> = {
  submitted: "amber",
  under_review: "blue",
  verified: "emerald",
  rejected: "red",
  needs_manual_review: "violet",
  withdrawn: "slate",
};

export const reportTypeLabels: Record<ReportType, string> = {
  overflow: "Overflowing Skip / Bin",
  open_dumping: "Open Dumping",
  missed_collection: "Missed Collection",
  damaged_container: "Damaged Container",
  blocked_access: "Blocked Access",
  green_waste: "Green Waste",
  other: "Other",
};

export const pointTypeLabels: Record<PointType, string> = {
  skip: "Skip",
  trolley: "Garbage Trolley",
  wheel_bin: "Wheel Bin",
  door_to_door: "Door-to-Door Service Area",
  green_waste: "Green-Waste Point",
  open_dumping: "Open-Dumping Hotspot",
  other: "Other",
};

export const pointTypeShortLabels: Record<PointType, string> = {
  skip: "Skip",
  trolley: "Trolley",
  wheel_bin: "Wheel Bin",
  door_to_door: "Door-to-Door",
  green_waste: "Green Waste",
  open_dumping: "Open Dumping",
  other: "Other",
};

export const stopStatusLabels: Record<StopOutcome, string> = {
  pending: "Pending",
  completed: "Completed",
  incomplete: "Incomplete",
  missed: "Missed",
};

export const stopStatusTones: Record<StopOutcome, Tone> = {
  pending: "amber",
  completed: "emerald",
  incomplete: "blue",
  missed: "red",
};

export const collectionOutcomeLabels: Record<CollectionOutcome, string> = {
  completed: "Completed",
  incomplete: "Incomplete",
  missed: "Missed",
  problem: "Issue reported",
};

export const collectionOutcomeTones: Record<CollectionOutcome, Tone> = {
  completed: "emerald",
  incomplete: "blue",
  missed: "red",
  problem: "amber",
};

export const priorityLabels: Record<PriorityLevel, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
  insufficient_data: "Insufficient data",
};

export const priorityTones: Record<PriorityLevel, Tone> = {
  high: "red",
  medium: "amber",
  low: "blue",
  insufficient_data: "slate",
};

export const taskStatusLabels: Record<TaskStatus, string> = {
  pending: "Pending",
  assigned: "Assigned",
  in_progress: "In Progress",
  completed: "Completed",
  partially_completed: "Partially Completed",
  cancelled: "Cancelled",
};

export const taskStatusTones: Record<TaskStatus, Tone> = {
  pending: "amber",
  assigned: "blue",
  in_progress: "teal",
  completed: "emerald",
  partially_completed: "violet",
  cancelled: "slate",
};

export const vehicleTypeLabels: Record<VehicleType, string> = {
  garbage_compactor: "Garbage Compactor",
  skip_lifter: "Skip Lifter",
  dumper: "Dumper",
  basket_bucket_truck: "Basket / Bucket Truck",
  mini_dumper: "Mini Dumper",
  mechanical_sweeper: "Mechanical Sweeper",
  other: "Other",
};

export const ownerLabels: Record<"cda" | "contractor" | "joint_venture", string> = {
  cda: "CDA-operated",
  contractor: "Contractor-operated",
  joint_venture: "JV / partner-operated",
};

export const availabilityLabels: Record<string, string> = {
  available: "Available",
  assigned: "On assignment",
  unavailable: "Unavailable",
  maintenance: "Maintenance",
  off_duty: "Off duty",
  on_leave: "On leave",
  inactive: "Inactive",
  idle: "Idle",
  out_of_service: "Out of service",
  active: "Active",
};

export const availabilityTones: Record<string, Tone> = {
  available: "emerald",
  assigned: "teal",
  unavailable: "slate",
  maintenance: "amber",
  off_duty: "slate",
  on_leave: "violet",
  inactive: "slate",
  idle: "blue",
  out_of_service: "red",
  active: "emerald",
};

export const containerTypeLabels: Record<string, string> = {
  skip: "Garbage Skip",
  trolley: "Garbage Trolley",
  wheel_bin: "Wheel Bin",
  other: "Other container",
};

export const containerCapacityLabels: Record<string, string> = {
  skip: "8 m³",
  trolley: "1.1 m³",
  wheel_bin: "240 L",
  other: "Custom",
};

export const sensorLabels: Record<string, string> = {
  not_installed: "Not installed",
  planned: "Planned",
  connected: "Connected",
};

export const sensorTones: Record<string, Tone> = {
  not_installed: "slate",
  planned: "amber",
  connected: "teal",
};

export const unitLabels: Record<LoadUnit, string> = {
  m3: "m³",
  tonne: "tonne",
  other: "units",
};

export const areaTypeLabels: Record<string, string> = {
  sector: "Sector",
  markaz: "Markaz",
  neighbourhood: "Neighbourhood",
  rural_area: "Rural area",
  other: "Other",
};

export const facilityTypeLabels: Record<string, string> = {
  depot: "Depot",
  transfer_station: "Transfer station",
  landfill: "Landfill",
  other: "Other facility",
};

export const accountStatusLabels: Record<AccountStatus, string> = {
  active: "Active",
  pending_verification: "Pending verification",
  suspended: "Suspended",
  inactive: "Inactive",
};

export const decisionLabels: Record<string, string> = {
  approved: "Approved",
  rejected: "Rejected",
  manual_review: "Flagged for manual review",
  revoked: "Approval revoked",
};

export const zoneBadgeTone = "teal" as Tone;
