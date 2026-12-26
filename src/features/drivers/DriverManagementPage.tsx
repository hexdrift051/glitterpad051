import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarDays,
  CheckCircle2,
  Clock,
  History,
  Info,
  Mail,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Truck as TruckIcon,
  UserRound,
  Users,
} from "lucide-react";
import type { DriverProfile } from "../../types/domain";
import {
  allocateDriverShift,
  assignTruckToDriver,
  saveDriver,
  setDriverActive,
  setDriverAvailability,
  updatePolicies,
  useDemoState,
  type DriverInput,
} from "../../services/store";
import {
  getContractorName,
  getCurrentTruckForDriver,
  getCurrentUser,
  getDriverName,
  getDriverTodayRuns,
  getDriverUser,
  getShiftsForDriverOnDate,
  getUser,
  isTruckFreeForTask,
} from "../../services/derived";
import { DEMO_DATE } from "../../data/constants";
import { PageHeader, RoleNotice } from "../../components/layout/PageHeader";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { Avatar, EmptyState, ProgressBar, StatCard, Switch } from "../../components/ui/Basic";
import { Drawer, Modal } from "../../components/ui/Overlay";
import { Field, FormError, FormInfo } from "../../components/ui/Form";
import { useToast } from "../../components/feedback/Toast";
import {
  availabilityLabels,
  availabilityTones,
  roleLabels,
  unitLabels,
  vehicleTypeLabels,
} from "../../utils/status";
import { formatDateTime, formatTime, maskLicense } from "../../utils/format";
import { isValidEmail, isValidPhone, timeToMinutes } from "../../utils/validation";
import { cn } from "../../utils/cn";

const SHIFT_STATUS_LABELS: Record<string, string> = {
  scheduled: "Scheduled",
  active: "Active",
  completed: "Completed",
  cancelled: "Cancelled",
  leave: "On leave",
};

function shiftTone(status: string): "blue" | "teal" | "emerald" | "slate" | "violet" {
  if (status === "active") return "teal";
  if (status === "completed") return "emerald";
  if (status === "leave") return "violet";
  if (status === "scheduled") return "blue";
  return "slate";
}

const SHIFT_DATES: Array<{ value: string; label: string }> = [
  { value: "2026-12-24", label: "Thu 24 Dec 2026" },
  { value: "2026-12-25", label: "Fri 25 Dec 2026" },
  { value: "2026-12-26", label: "Sat 26 Dec 2026 — today (demo date)" },
  { value: "2026-12-27", label: "Sun 27 Dec 2026 — next-day roster" },
  { value: "2026-12-28", label: "Mon 28 Dec 2026" },
];

type AvailabilityFilter = "all" | "available" | "assigned" | "off_duty" | "on_leave" | "inactive" | "leave";

interface DriverFormState {
  driverId?: string;
  fullName: string;
  email: string;
  phone: string;
  employeeCode: string;
  affiliation: string; // "__cda__" or contractorId
  licenseReference: string;
  availabilityStatus: DriverProfile["availabilityStatus"];
  notes: string;
}

interface ShiftFormState {
  driverId: string;
  shiftDate: string;
  startTime: string;
  endTime: string;
  notes: string;
}

interface PolicyFormState {
  maxShiftHours: string;
  targetSkipRunsPerDay: string;
  operationalDayStart: string;
  eveningDispatchTime: string;
}

function emptyDriverForm(): DriverFormState {
  return {
    fullName: "",
    email: "",
    phone: "",
    employeeCode: "",
    affiliation: "__cda__",
    licenseReference: "",
    availabilityStatus: "available",
    notes: "",
  };
}

export default function DriverManagementPage() {
  const state = useDemoState();
  const toast = useToast();
  const currentUser = getCurrentUser(state);
  const canManage = Boolean(currentUser && ["admin", "supervisor"].includes(currentUser.role));

  const [search, setSearch] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>("all");
  const [affiliationFilter, setAffiliationFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"name" | "code" | "runs">("name");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<DriverFormState>(() => emptyDriverForm());
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignDriverId, setAssignDriverId] = useState("");
  const [assignTruckId, setAssignTruckId] = useState("");

  const [shiftOpen, setShiftOpen] = useState(false);
  const [shiftForm, setShiftForm] = useState<ShiftFormState>({
    driverId: "",
    shiftDate: DEMO_DATE,
    startTime: "07:00",
    endTime: "15:00",
    notes: "",
  });
  const [shiftError, setShiftError] = useState<string | null>(null);

  const [policyOpen, setPolicyOpen] = useState(false);
  const [policyForm, setPolicyForm] = useState<PolicyFormState>({
    maxShiftHours: String(state.policies.maxShiftHours),
    targetSkipRunsPerDay: String(state.policies.targetSkipRunsPerDay),
    operationalDayStart: state.policies.operationalDayStart,
    eveningDispatchTime: state.policies.eveningDispatchTime,
  });
  const [policyErrors, setPolicyErrors] = useState<Record<string, string>>({});

  const openAssignmentByDriver = useMemo(() => {
    const map = new Map<string, { taskId: string; status: string; truckId: string }>();
    state.taskAssignments
      .filter((a) => ["assigned", "active"].includes(a.assignmentStatus))
      .forEach((a) => map.set(a.driverId, { taskId: a.taskId, status: a.assignmentStatus, truckId: a.truckId }));
    return map;
  }, [state.taskAssignments]);

  const runsByDriver = useMemo(() => {
    const map = new Map<string, number>();
    state.driverProfiles.forEach((d) => map.set(d.driverId, getDriverTodayRuns(state, d.driverId)));
    return map;
  }, [state]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = state.driverProfiles.filter((profile) => {
      const user = getUser(state, profile.userId);
      const truck = getCurrentTruckForDriver(state, profile.driverId);
      if (availabilityFilter === "leave") {
        if (!["off_duty", "on_leave"].includes(profile.availabilityStatus)) return false;
      } else if (availabilityFilter === "inactive") {
        if (profile.employmentStatus === "active") return false;
      } else if (availabilityFilter !== "all" && profile.availabilityStatus !== availabilityFilter) {
        return false;
      }
      if (affiliationFilter !== "all") {
        const key = profile.contractorId ?? "__cda__";
        if (key !== affiliationFilter) return false;
      }
      if (q) {
        const hay = `${user?.fullName ?? ""} ${user?.email ?? ""} ${user?.phone ?? ""} ${profile.employeeCode ?? ""} ${profile.licenseReference ?? ""} ${profile.contractorId ? getContractorName(state, profile.contractorId) : "cda direct"} ${truck?.vehicleCode ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const an = getDriverName(state, a.driverId);
      const bn = getDriverName(state, b.driverId);
      if (sortBy === "runs") {
        const diff = (runsByDriver.get(b.driverId) ?? 0) - (runsByDriver.get(a.driverId) ?? 0);
        return diff !== 0 ? diff : an.localeCompare(bn);
      }
      if (sortBy === "code") return (a.employeeCode ?? "zzz").localeCompare(b.employeeCode ?? "zzz");
      return an.localeCompare(bn);
    });
  }, [state, search, availabilityFilter, affiliationFilter, sortBy, runsByDriver]);

  const kpis = useMemo(() => {
    const total = state.driverProfiles.length;
    const available = state.driverProfiles.filter((d) => d.availabilityStatus === "available").length;
    const assigned = state.driverProfiles.filter((d) => d.availabilityStatus === "assigned").length;
    const leave = state.driverProfiles.filter((d) => ["off_duty", "on_leave"].includes(d.availabilityStatus)).length;
    return { total, available, assigned, leave };
  }, [state.driverProfiles]);

  const selectedDriver = useMemo(
    () => (selectedId ? state.driverProfiles.find((d) => d.driverId === selectedId) ?? null : null),
    [state.driverProfiles, selectedId],
  );

  const resetFilters = () => {
    setSearch("");
    setAvailabilityFilter("all");
    setAffiliationFilter("all");
    setSortBy("name");
  };

  const openDriver = (driverId: string) => {
    setSelectedId(driverId);
    setDrawerOpen(true);
  };

  const openAdd = () => {
    if (!canManage) return;
    setEditingId(null);
    setForm(emptyDriverForm());
    setFormErrors({});
    setFormOpen(true);
  };

  const openEdit = (profile: DriverProfile) => {
    if (!canManage) return;
    const user = getUser(state, profile.userId);
    setEditingId(profile.driverId);
    setForm({
      driverId: profile.driverId,
      fullName: user?.fullName ?? "",
      email: user?.email ?? "",
      phone: user?.phone ?? "",
      employeeCode: profile.employeeCode ?? "",
      affiliation: profile.contractorId ?? "__cda__",
      licenseReference: profile.licenseReference ?? "",
      availabilityStatus: profile.availabilityStatus,
      notes: profile.notes ?? "",
    });
    setFormErrors({});
    setFormOpen(true);
  };

  const editingProfile = editingId ? state.driverProfiles.find((d) => d.driverId === editingId) ?? null : null;
  const editingStatusLocked = Boolean(
    editingProfile &&
      (openAssignmentByDriver.has(editingProfile.driverId) ||
        editingProfile.employmentStatus !== "active" ||
        editingProfile.availabilityStatus === "assigned" ||
        editingProfile.availabilityStatus === "inactive"),
  );

  const handleSaveDriver = () => {
    const errors: Record<string, string> = {};
    if (form.fullName.trim().length < 3) errors.fullName = "Enter the driver's full name.";
    if (form.phone.trim() && !isValidPhone(form.phone)) errors.phone = "Enter a valid phone number (10–15 digits).";
    if (form.email.trim() && !isValidEmail(form.email)) errors.email = "Enter a valid email address.";
    if (!form.employeeCode.trim()) errors.employeeCode = "Employee code is required.";
    if (form.affiliation !== "__cda__" && !state.contractors.some((c) => c.contractorId === form.affiliation)) {
      errors.affiliation = "Choose a valid contractor / JV affiliation.";
    }
    if (!form.driverId && !["available", "off_duty", "on_leave"].includes(form.availabilityStatus)) {
      errors.availabilityStatus = "New drivers must start as Available, Off duty or On leave.";
    }
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const payload: DriverInput = {
      driverId: form.driverId,
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      employeeCode: form.employeeCode.trim(),
      contractorId: form.affiliation === "__cda__" ? null : form.affiliation,
      licenseReference: form.licenseReference.trim(),
      availabilityStatus: form.availabilityStatus,
      notes: form.notes.trim(),
    };
    try {
      const id = saveDriver(payload);
      setFormOpen(false);
      setSelectedId(id);
      setDrawerOpen(true);
      toast.success(
        editingId ? "Driver profile updated" : "Driver created",
        `${payload.fullName}${payload.email ? ` · ${payload.email}` : " · demo email generated"}. No password is stored for demo drivers.`,
      );
    } catch (error) {
      setFormErrors({ form: error instanceof Error ? error.message : "Could not save the driver." });
    }
  };

  const handleAvailability = (driverId: string, status: "available" | "off_duty" | "on_leave") => {
    try {
      setDriverAvailability(driverId, status);
      const name = getDriverName(state, driverId);
      toast.success("Driver availability updated", `${name} is now ${availabilityLabels[status]}.`);
    } catch (error) {
      toast.error("Availability change blocked", error instanceof Error ? error.message : "Try again.");
    }
  };

  const handleActiveToggle = (profile: DriverProfile, active: boolean) => {
    try {
      setDriverActive(profile.driverId, active);
      toast.success(
        active ? "Driver activated" : "Driver deactivated",
        active
          ? `${getDriverName(state, profile.driverId)} can receive shifts and vehicle links again.`
          : `${getDriverName(state, profile.driverId)} is inactive. Current truck links are released and kept as history.`,
      );
    } catch (error) {
      toast.error("Account status change blocked", error instanceof Error ? error.message : "Try again.");
    }
  };

  const openAssignTruck = (driverId: string) => {
    if (!canManage) return;
    const profile = state.driverProfiles.find((d) => d.driverId === driverId);
    if (!profile) return;
    const current = getCurrentTruckForDriver(state, driverId);
    const firstEligible = state.trucks.find(
      (t) =>
        t.truckId !== current?.truckId &&
        !["maintenance", "unavailable"].includes(t.availabilityStatus) &&
        !["maintenance", "out_of_service"].includes(t.operationalStatus) &&
        isTruckFreeForTask(state, t.truckId),
    );
    setAssignDriverId(driverId);
    setAssignTruckId(firstEligible?.truckId ?? "");
    setAssignOpen(true);
  };

  const handleAssignTruck = () => {
    if (!assignTruckId) {
      toast.error("Choose a truck", "Only available, suitable trucks without an open task can be linked.");
      return;
    }
    try {
      assignTruckToDriver(assignDriverId, assignTruckId);
      const truck = state.trucks.find((t) => t.truckId === assignTruckId);
      const profile = state.driverProfiles.find((d) => d.driverId === assignDriverId);
      const user = profile ? getUser(state, profile.userId) : null;
      setAssignOpen(false);
      toast.success(
        "Truck link updated",
        `${user?.fullName ?? "Driver"} linked to ${truck?.vehicleCode ?? "truck"}. Previous links are kept as history.`,
      );
    } catch (error) {
      toast.error("Truck assignment blocked", error instanceof Error ? error.message : "Try again.");
    }
  };

  const openShiftModal = (driverId?: string, shiftDate?: string) => {
    if (!canManage) return;
    const activeDrivers = state.driverProfiles.filter((d) => d.employmentStatus === "active");
    const wanted = driverId ? activeDrivers.find((d) => d.driverId === driverId) : activeDrivers[0];
    setShiftForm({
      driverId: wanted?.driverId ?? "",
      shiftDate: shiftDate ?? DEMO_DATE,
      startTime: "07:00",
      endTime: "15:00",
      notes: "",
    });
    setShiftError(null);
    setShiftOpen(true);
  };

  const shiftDuration = useMemo(() => {
    const mins = timeToMinutes(shiftForm.endTime) - timeToMinutes(shiftForm.startTime);
    if (!Number.isFinite(mins) || mins <= 0) return null;
    return Math.round((mins / 60) * 100) / 100;
  }, [shiftForm.startTime, shiftForm.endTime]);

  const handleSaveShift = () => {
    setShiftError(null);
    if (!shiftForm.driverId) {
      setShiftError("Choose an active driver for the shift.");
      return;
    }
    if (shiftDuration === null) {
      setShiftError("Shift end time must be after the start time.");
      return;
    }
    if (shiftDuration > state.policies.maxShiftHours) {
      setShiftError(
        `This shift is ${shiftDuration} h and exceeds the configured ${state.policies.maxShiftHours} h limit (CDA interview note — pending confirmation, editable in policy settings).`,
      );
      return;
    }
    try {
      allocateDriverShift({
        driverId: shiftForm.driverId,
        shiftDate: shiftForm.shiftDate,
        startTime: shiftForm.startTime,
        endTime: shiftForm.endTime,
        notes: shiftForm.notes.trim(),
      });
      const driver = state.driverProfiles.find((d) => d.driverId === shiftForm.driverId);
      const dateLabel = SHIFT_DATES.find((d) => d.value === shiftForm.shiftDate)?.label ?? shiftForm.shiftDate;
      setShiftOpen(false);
      toast.success(
        "Shift allocated",
        `${driver ? getDriverName(state, driver.driverId) : "Driver"} · ${dateLabel} · ${shiftForm.startTime}–${shiftForm.endTime} (${shiftDuration} h). Overlap checks passed.`,
      );
    } catch (error) {
      setShiftError(error instanceof Error ? error.message : "Could not allocate the shift.");
    }
  };

  const openPolicyModal = () => {
    if (!canManage) return;
    setPolicyForm({
      maxShiftHours: String(state.policies.maxShiftHours),
      targetSkipRunsPerDay: String(state.policies.targetSkipRunsPerDay),
      operationalDayStart: state.policies.operationalDayStart,
      eveningDispatchTime: state.policies.eveningDispatchTime,
    });
    setPolicyErrors({});
    setPolicyOpen(true);
  };

  const handleSavePolicy = () => {
    const errors: Record<string, string> = {};
    const maxHours = Number(policyForm.maxShiftHours);
    const targetRuns = Number(policyForm.targetSkipRunsPerDay);
    if (!Number.isFinite(maxHours) || maxHours < 1 || maxHours > 24) errors.maxShiftHours = "Shift cap must be between 1 and 24 hours.";
    if (!Number.isFinite(targetRuns) || targetRuns < 1 || targetRuns > 20 || !Number.isInteger(targetRuns)) errors.targetSkipRunsPerDay = "Run target must be a whole number from 1 to 20.";
    const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!timeRe.test(policyForm.operationalDayStart)) errors.operationalDayStart = "Use HH:MM.";
    else if (policyForm.operationalDayStart < "06:00" || policyForm.operationalDayStart > "07:00") {
      errors.operationalDayStart = "CDA noted a start around 06:00–07:00. Keep the demo start within that window.";
    }
    if (!timeRe.test(policyForm.eveningDispatchTime)) errors.eveningDispatchTime = "Use HH:MM (24-hour).";
    setPolicyErrors(errors);
    if (Object.keys(errors).length > 0) return;
    try {
      updatePolicies({
        maxShiftHours: maxHours,
        targetSkipRunsPerDay: targetRuns,
        operationalDayStart: policyForm.operationalDayStart,
        eveningDispatchTime: policyForm.eveningDispatchTime,
      });
      setPolicyOpen(false);
      toast.success(
        "Operational policy updated",
        `Shift cap ${maxHours} h · run target ${targetRuns} per day · day start ${policyForm.operationalDayStart}. These remain configurable demo settings, not legal rules.`,
      );
    } catch (error) {
      setPolicyErrors({ form: error instanceof Error ? error.message : "Could not update policy." });
    }
  };

  const selectedUser = selectedDriver ? getUser(state, selectedDriver.userId) : null;
  const affiliationOptions = state.contractors.map((c) => ({
    value: c.contractorId,
    label: `${c.name} · ${c.operatingType === "joint_venture" ? "Joint venture" : c.operatingType}`,
  }));

  const availabilityOptions: AvailabilityFilter[] = [
    "available",
    "assigned",
    "off_duty",
    "on_leave",
    "leave",
    "inactive",
  ];

  return (
    <>
      <PageHeader
        moduleNo="05"
        title="Driver Management"
        description="Manage driver profiles, current truck links, availability, shifts, run progress and task history with cross-zone allocation."
        meta={<Badge tone="amber" dot>POLICY NOTES PENDING CONFIRMATION</Badge>}
        actions={
          <>
            <Button variant="secondary" icon={CalendarDays} onClick={() => openShiftModal(undefined, "2026-12-27")} disabled={!canManage}>
              Next-day roster
            </Button>
            <Button variant="primary" icon={Plus} onClick={openAdd} disabled={!canManage}>
              Add Driver
            </Button>
          </>
        }
      />

      {!canManage ? (
        <RoleNotice>
          <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            You are viewing as {roleLabels[currentUser?.role ?? "resident"]}. The driver roster is read-only for this
            role — driver records, shifts, truck links and policy settings need an administrator or supervisor.
          </span>
        </RoleNotice>
      ) : null}

      <div className="mb-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Total drivers" value={kpis.total} hint="Demo driver profiles" icon={Users} tone="teal" onClick={resetFilters} />
        <StatCard label="Available" value={kpis.available} hint="Active and ready for dispatch" icon={CheckCircle2} tone="emerald" onClick={() => setAvailabilityFilter("available")} />
        <StatCard label="On assignment" value={kpis.assigned} hint="Linked to active tasks" icon={TruckIcon} tone="blue" onClick={() => setAvailabilityFilter("assigned")} />
        <StatCard label="Off duty / leave" value={kpis.leave} hint="Not available for dispatch" icon={CalendarDays} tone="amber" onClick={() => setAvailabilityFilter("leave")} />
      </div>

      {/* Policy strip */}
      <section className="card mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
            <Clock size={14} aria-hidden="true" />
          </span>
          <div>
            <p className="text-[11px] font-extrabold text-ink-950">Configurable operational policy</p>
            <p className="text-[9.5px] font-semibold uppercase tracking-wide text-amber-700">CDA interview notes · pending formal confirmation</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
          <span><strong className="font-extrabold text-ink-950">{state.policies.maxShiftHours} h</strong> shift cap</span>
          <span className="hidden h-3 w-px bg-slate-200 sm:block" aria-hidden="true" />
          <span><strong className="font-extrabold text-ink-950">{state.policies.targetSkipRunsPerDay} runs/day</strong> skip target</span>
          <span className="hidden h-3 w-px bg-slate-200 sm:block" aria-hidden="true" />
          <span>Day start <strong className="font-extrabold text-ink-950">{state.policies.operationalDayStart}</strong></span>
          <span className="hidden h-3 w-px bg-slate-200 sm:block" aria-hidden="true" />
          <span>Evening roster <strong className="font-extrabold text-ink-950">{state.policies.eveningDispatchTime}</strong></span>
        </div>
        <Button variant="ghost" size="sm" icon={Settings2} onClick={openPolicyModal} disabled={!canManage} className="ml-auto">
          Edit policy
        </Button>
      </section>

      {/* Filters */}
      <div className="card mb-4 flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-[190px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, code, phone, affiliation or truck…"
            aria-label="Search drivers"
            className="input input-sm h-9 pl-9"
          />
        </div>
        <select
          value={availabilityFilter}
          onChange={(e) => setAvailabilityFilter(e.target.value as AvailabilityFilter)}
          aria-label="Filter by availability"
          className="select select-sm h-9 w-auto min-w-[135px] font-medium"
        >
          <option value="all">All availability</option>
          {availabilityOptions.map((value) => (
            <option key={value} value={value}>
              {value === "leave" ? "Off duty or on leave" : availabilityLabels[value] ?? value}
            </option>
          ))}
        </select>
        <select
          value={affiliationFilter}
          onChange={(e) => setAffiliationFilter(e.target.value)}
          aria-label="Filter by affiliation"
          className="select select-sm h-9 w-auto min-w-[160px] font-medium"
        >
          <option value="all">All affiliations</option>
          <option value="__cda__">CDA direct</option>
          {state.contractors.map((c) => (
            <option key={c.contractorId} value={c.contractorId}>{c.name}</option>
          ))}
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as "name" | "code" | "runs")}
          aria-label="Sort drivers"
          className="select select-sm h-9 w-auto font-medium"
        >
          <option value="name">Sort: Name A–Z</option>
          <option value="code">Sort: Employee code</option>
          <option value="runs">Sort: Runs today</option>
        </select>
        <Button variant="ghost" size="sm" icon={RotateCcw} onClick={resetFilters}>
          Reset
        </Button>
      </div>

      {rows.length === 0 ? (
        <div className="card p-5">
          <EmptyState
            icon={Users}
            title="No drivers match these filters"
            text="Try a different availability, affiliation or search term, or reset the filters."
            action={<Button variant="secondary" size="sm" icon={RotateCcw} onClick={resetFilters}>Reset filters</Button>}
          />
        </div>
      ) : (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <h2 className="text-sm font-extrabold text-ink-950">Driver roster</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Showing <span className="font-semibold text-slate-700">{rows.length}</span> of {state.driverProfiles.length} demo drivers
                · skip-run target is shown as a configurable indicator for all profiles
              </p>
            </div>
            <Badge tone="slate" dot>Demo date: 26 Dec 2026</Badge>
          </div>
          <div className="scroll-thin max-h-[520px] overflow-auto">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
                <tr className="table-head">
                  <th scope="col" className="px-4 py-2.5">Driver</th>
                  <th scope="col" className="px-4 py-2.5">Affiliation</th>
                  <th scope="col" className="px-4 py-2.5">Current truck</th>
                  <th scope="col" className="px-4 py-2.5">Status</th>
                  <th scope="col" className="px-4 py-2.5">Today&apos;s shift</th>
                  <th scope="col" className="px-4 py-2.5">Runs today</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((profile) => {
                  const user = getUser(state, profile.userId);
                  const truck = getCurrentTruckForDriver(state, profile.driverId);
                  const todayShifts = getShiftsForDriverOnDate(state, profile.driverId, DEMO_DATE);
                  const mainShift = todayShifts.find((s) => ["active", "scheduled"].includes(s.shiftStatus)) ?? todayShifts[0];
                  const runs = runsByDriver.get(profile.driverId) ?? 0;
                  const pct = Math.min(100, Math.round((runs / Math.max(1, state.policies.targetSkipRunsPerDay)) * 100));
                  const active = profile.employmentStatus === "active";
                  return (
                    <tr
                      key={profile.driverId}
                      onClick={() => openDriver(profile.driverId)}
                      className={cn("table-row-hover cursor-pointer", selectedId === profile.driverId && "bg-brand-50/50")}
                    >
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openDriver(profile.driverId);
                          }}
                          className="flex items-center gap-2.5 text-left"
                        >
                          <Avatar name={user?.fullName ?? "Driver"} size="sm" />
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-extrabold text-ink-950">{user?.fullName ?? "Driver"}</span>
                            <span className="mt-0.5 block truncate text-[10px] font-medium text-slate-500">
                              {profile.employeeCode ?? "No code"} · {user?.phone ?? "No phone"}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="block text-[11.5px] font-semibold text-slate-700">
                          {profile.contractorId ? getContractorName(state, profile.contractorId) : "CDA direct"}
                        </span>
                        <span className="mt-0.5 block text-[10px] text-slate-400">
                          {profile.contractorId ? "Outsourced / JV" : "Municipal employee"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        {truck ? (
                          <>
                            <span className="flex items-center gap-1.5 text-[11.5px] font-bold text-ink-950">
                              <TruckIcon size={12} className="text-slate-400" aria-hidden="true" />
                              {truck.vehicleCode}
                            </span>
                            <span className="mt-0.5 block text-[10px] text-slate-500">{vehicleTypeLabels[truck.vehicleType]}</span>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400">No current truck</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={availabilityTones[profile.availabilityStatus] ?? "slate"} dot className="!text-[10px]">
                          {availabilityLabels[profile.availabilityStatus] ?? profile.availabilityStatus}
                        </Badge>
                        {!active ? (
                          <span className="mt-1 block text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Account inactive</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5">
                        {mainShift ? (
                          <>
                            <span className="block text-[11.5px] font-semibold text-slate-700">
                              {mainShift.shiftStatus === "leave" ? "Approved leave" : `${formatTime(mainShift.startTime)} – ${formatTime(mainShift.endTime)}`}
                            </span>
                            <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500">
                              <Badge tone={shiftTone(mainShift.shiftStatus)} dot className="!px-1.5 !py-0.5 !text-[9px]">
                                {SHIFT_STATUS_LABELS[mainShift.shiftStatus] ?? mainShift.shiftStatus}
                              </Badge>
                              {mainShift.plannedHours !== null ? `${mainShift.plannedHours} h` : ""}
                            </span>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400">No shift today</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="w-[92px]">
                          <p className="text-[11.5px] font-bold text-ink-950">
                            {runs} <span className="font-medium text-slate-400">/ {state.policies.targetSkipRunsPerDay} runs</span>
                          </p>
                          <ProgressBar value={pct} tone={runs >= state.policies.targetSkipRunsPerDay ? "emerald" : "teal"} className="mt-1.5" label={`Runs today for ${user?.fullName ?? "driver"}`} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Driver drawer */}
      <Drawer
        open={drawerOpen && Boolean(selectedDriver)}
        onClose={() => setDrawerOpen(false)}
        title={selectedUser?.fullName ?? "Driver profile"}
        subtitle={selectedDriver ? `${selectedDriver.employeeCode ?? "No employee code"} · ${selectedDriver.contractorId ? getContractorName(state, selectedDriver.contractorId) : "CDA direct"}` : undefined}
        icon={<UserRound size={18} aria-hidden="true" />}
        footer={
          selectedDriver ? (
            <>
              <Button variant="secondary" onClick={() => setDrawerOpen(false)}>Close</Button>
              <Button variant="primary" icon={Pencil} onClick={() => openEdit(selectedDriver)} disabled={!canManage}>
                Edit profile
              </Button>
            </>
          ) : null
        }
      >
        {selectedDriver && selectedUser ? (() => {
          const truck = getCurrentTruckForDriver(state, selectedDriver.driverId);
          const openAssignment = openAssignmentByDriver.get(selectedDriver.driverId);
          const openTask = openAssignment ? state.collectionTasks.find((t) => t.taskId === openAssignment.taskId) : null;
          const active = selectedDriver.employmentStatus === "active";
          const statusLocked = Boolean(openAssignment) || !active || !canManage;
          const truckAssignLocked = Boolean(openAssignment) || !active || selectedDriver.availabilityStatus === "on_leave" || !canManage;
          const runs = runsByDriver.get(selectedDriver.driverId) ?? 0;
          const target = state.policies.targetSkipRunsPerDay;
          const pct = Math.min(100, Math.round((runs / Math.max(1, target)) * 100));
          const todayShifts = getShiftsForDriverOnDate(state, selectedDriver.driverId, DEMO_DATE);
          const allShifts = state.driverShifts
            .filter((s) => s.driverId === selectedDriver.driverId)
            .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
          const links = state.truckDriverAssignments
            .filter((l) => l.driverId === selectedDriver.driverId)
            .sort((a, b) => new Date(b.assignedFrom).getTime() - new Date(a.assignedFrom).getTime());
          const taskHistory = state.taskAssignments
            .filter((a) => a.driverId === selectedDriver.driverId)
            .sort((a, b) => new Date(b.assignedAt).getTime() - new Date(a.assignedAt).getTime());
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={availabilityTones[selectedDriver.availabilityStatus] ?? "slate"} dot>
                  {availabilityLabels[selectedDriver.availabilityStatus] ?? selectedDriver.availabilityStatus}
                </Badge>
                <Badge tone={active ? "emerald" : "slate"} dot>{active ? "Employment: active" : "Employment: inactive"}</Badge>
                {openTask ? <Badge tone="blue" dot>Task: {openTask.taskReference}</Badge> : null}
              </div>

              <section className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5">
                <h3 className="mb-2.5 text-xs font-extrabold uppercase tracking-wide text-slate-500">Contact &amp; employment</h3>
                <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div className="flex items-start gap-2">
                    <Phone size={13} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Phone</dt>
                      <dd className="mt-0.5 font-semibold text-ink-950">{selectedUser.phone ?? "No phone on file"}</dd>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Mail size={13} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Email (demo sign-in identity)</dt>
                      <dd className="mt-0.5 truncate font-semibold text-ink-950">{selectedUser.email}</dd>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <ShieldCheck size={13} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Licence reference (masked)</dt>
                      <dd className="mt-0.5 font-semibold text-ink-950">{maskLicense(selectedDriver.licenseReference)}</dd>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Info size={13} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Affiliation</dt>
                      <dd className="mt-0.5 font-semibold text-ink-950">
                        {selectedDriver.contractorId ? getContractorName(state, selectedDriver.contractorId) : "CDA direct"}
                      </dd>
                    </div>
                  </div>
                </dl>
                {selectedDriver.notes ? (
                  <p className="mt-3 rounded-xl bg-white px-3 py-2 text-[11px] leading-4 text-slate-600 ring-1 ring-slate-200/70">{selectedDriver.notes}</p>
                ) : null}
              </section>

              {/* Truck link */}
              <section className="rounded-2xl border border-slate-200 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">Current truck link</h3>
                    {truck ? (
                      <>
                        <p className="mt-1.5 flex items-center gap-1.5 text-sm font-extrabold text-ink-950">
                          <TruckIcon size={15} className="text-slate-400" aria-hidden="true" />
                          {truck.vehicleCode} · {vehicleTypeLabels[truck.vehicleType]}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          Payload capacity:{" "}
                          {truck.capacityValue !== null && truck.capacityUnit
                            ? `${truck.capacityValue} ${unitLabels[truck.capacityUnit]}`
                            : "capacity missing / check required"}
                        </p>
                      </>
                    ) : (
                      <p className="mt-1.5 text-xs text-slate-500">No current truck link. Link an available truck from the roster below.</p>
                    )}
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={ArrowRightLeft}
                    onClick={() => openAssignTruck(selectedDriver.driverId)}
                    disabled={truckAssignLocked}
                  >
                    {truck ? "Reassign truck" : "Assign truck"}
                  </Button>
                </div>
                {!active ? (
                  <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-4 text-slate-500">
                    <Info size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                    Inactive drivers cannot receive a truck link or shift. Activate the profile first.
                  </p>
                ) : openAssignment ? (
                  <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-2 text-[10.5px] leading-4 text-amber-900">
                    <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                    An open task uses this driver and truck link. Complete or reassign the task before changing the link.
                  </p>
                ) : selectedDriver.availabilityStatus === "on_leave" ? (
                  <p className="mt-2 text-[10.5px] leading-4 text-slate-500">On leave: set availability to Available or Off duty before linking a truck.</p>
                ) : (
                  <p className="mt-2 text-[10.5px] leading-4 text-slate-500">
                    Reassigning releases the old link but keeps it in history. The old truck&apos;s previous driver is released
                    unless an open task holds them.
                  </p>
                )}
              </section>

              {/* Runs & shifts */}
              <section className="rounded-2xl border border-brand-200/70 bg-brand-50/40 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-brand-800">Runs today &amp; shift</h3>
                  <Badge tone="amber" dot className="!text-[10px]">CDA note · pending confirmation</Badge>
                </div>
                <div className="mt-3 flex items-end justify-between gap-2">
                  <p className="font-display text-2xl font-extrabold leading-none text-ink-950">
                    {runs} <span className="text-xs font-semibold text-slate-500">/ {target} runs target</span>
                  </p>
                  <span className="text-[10px] font-semibold text-slate-500">{pct}% of target</span>
                </div>
                <ProgressBar value={pct} tone={runs >= target ? "emerald" : "teal"} className="mt-2" label="Runs completed today against target" />
                <p className="mt-2 text-[10px] leading-4 text-slate-500">
                  Demo count of recorded <strong>Completed</strong> stop outcomes today. The 5-run target was described for
                  relevant compactor / skip-lifter work and is configurable in policy settings.
                </p>

                <div className="mt-3 rounded-xl bg-white px-3 py-2.5 ring-1 ring-brand-100">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Today · {DEMO_DATE}</p>
                  {todayShifts.length === 0 ? (
                    <p className="mt-1 text-[11px] text-slate-500">No shift allocated for today.</p>
                  ) : (
                    <ul className="mt-1.5 space-y-1.5">
                      {todayShifts.map((s) => (
                        <li key={s.shiftId} className="flex items-start justify-between gap-2 text-[11px]">
                          <span>
                            <span className="font-bold text-ink-950">
                              {s.shiftStatus === "leave" ? "Approved leave" : `${formatTime(s.startTime)} – ${formatTime(s.endTime)}`}
                            </span>
                            {s.plannedHours !== null ? <span className="text-slate-500"> · {s.plannedHours} h</span> : null}
                            {s.notes ? <span className="block text-[10px] text-slate-500">{s.notes}</span> : null}
                          </span>
                          <Badge tone={shiftTone(s.shiftStatus)} dot className="!text-[9.5px]">
                            {SHIFT_STATUS_LABELS[s.shiftStatus] ?? s.shiftStatus}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={CalendarDays}
                    onClick={() => openShiftModal(selectedDriver.driverId, DEMO_DATE)}
                    disabled={!canManage || !active}
                  >
                    Allocate shift
                  </Button>
                  <span className="text-[10px] text-slate-500">
                    Cap: {state.policies.maxShiftHours} h · overlapping scheduled shifts are blocked.
                  </span>
                </div>
              </section>

              {/* Task assignment history */}
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                    <History size={13} aria-hidden="true" />
                    Task history
                  </h3>
                  <span className="text-[10px] text-slate-400">{taskHistory.length} record{taskHistory.length === 1 ? "" : "s"}</span>
                </div>
                {taskHistory.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-xs text-slate-500">
                    No task assignments recorded for this driver yet. Create one in Task Assignment.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {taskHistory.slice(0, 5).map((a) => {
                      const task = state.collectionTasks.find((t) => t.taskId === a.taskId);
                      const at = state.trucks.find((t) => t.truckId === a.truckId);
                      return (
                        <li key={a.assignmentId} className="rounded-xl border border-slate-200 px-3 py-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[11.5px] font-bold text-ink-950">
                                {task ? `${task.taskReference} · ${task.taskTitle}` : "Removed task"}
                              </p>
                              <p className="mt-0.5 text-[10px] text-slate-500">
                                {at?.vehicleCode ?? "No truck"} · Assigned {formatDateTime(a.assignedAt)}
                                {a.releasedAt ? ` · Released ${formatDateTime(a.releasedAt)}` : ""}
                              </p>
                            </div>
                            <Badge tone={a.assignmentStatus === "active" ? "teal" : a.assignmentStatus === "assigned" ? "blue" : "slate"} dot className="!text-[9.5px]">
                              {a.assignmentStatus === "active" ? "Active" : a.assignmentStatus === "assigned" ? "Assigned" : a.assignmentStatus === "completed" ? "Completed" : a.assignmentStatus === "cancelled" ? "Cancelled" : "Reassigned"}
                            </Badge>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* Recent shifts */}
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">Recent &amp; upcoming shifts</h3>
                  <span className="text-[10px] text-slate-400">{allShifts.length} record{allShifts.length === 1 ? "" : "s"}</span>
                </div>
                {allShifts.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-xs text-slate-500">No shifts allocated.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {allShifts.slice(0, 5).map((s) => (
                      <li key={s.shiftId} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2">
                        <div className="min-w-0 text-[11px]">
                          <p className="font-bold text-ink-950">
                            {s.shiftDate} · {s.shiftStatus === "leave" ? "Leave" : `${formatTime(s.startTime)}–${formatTime(s.endTime)}`}
                            <span className="font-medium text-slate-500"> · {s.plannedHours ?? "—"} h</span>
                          </p>
                          {s.notes ? <p className="mt-0.5 truncate text-[10px] text-slate-500">{s.notes}</p> : null}
                        </div>
                        <Badge tone={shiftTone(s.shiftStatus)} dot className="!text-[9.5px]">
                          {SHIFT_STATUS_LABELS[s.shiftStatus] ?? s.shiftStatus}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Availability & active controls */}
              <section>
                <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-500">Availability &amp; account controls</h3>
                {!canManage ? (
                  <div className="mb-2 flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] leading-4 text-slate-500">
                    <Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                    View only. Availability, truck links, shifts and account state need an administrator or supervisor.
                  </div>
                ) : openAssignment ? (
                  <div className="mb-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-[11px] leading-4 text-amber-900">
                    <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                    This driver has an assigned or active task. Availability and account state are locked until the task is
                    completed or reassigned.
                  </div>
                ) : !active ? (
                  <div className="mb-2 flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] leading-4 text-slate-500">
                    <Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                    This profile is inactive. Activate it to allow shifts, truck links and dispatch.
                  </div>
                ) : null}
                <div className="grid grid-cols-3 gap-2">
                  <Button
                    variant={selectedDriver.availabilityStatus === "available" ? "primary" : "secondary"}
                    size="sm"
                    icon={CheckCircle2}
                    disabled={statusLocked || selectedDriver.availabilityStatus === "available"}
                    onClick={() => handleAvailability(selectedDriver.driverId, "available")}
                  >
                    Available
                  </Button>
                  <Button
                    variant={selectedDriver.availabilityStatus === "off_duty" ? "amber" : "secondary"}
                    size="sm"
                    disabled={statusLocked || selectedDriver.availabilityStatus === "off_duty"}
                    onClick={() => handleAvailability(selectedDriver.driverId, "off_duty")}
                  >
                    Off duty
                  </Button>
                  <Button
                    variant={selectedDriver.availabilityStatus === "on_leave" ? "primary" : "secondary"}
                    size="sm"
                    disabled={statusLocked || selectedDriver.availabilityStatus === "on_leave"}
                    onClick={() => handleAvailability(selectedDriver.driverId, "on_leave")}
                  >
                    On leave
                  </Button>
                </div>
                <label className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs font-semibold text-slate-600">
                  <span>Driver account active</span>
                  <Switch
                    checked={active}
                    onChange={(next) => handleActiveToggle(selectedDriver, next)}
                    label="Driver account active"
                    disabled={!canManage || Boolean(openAssignment)}
                  />
                </label>
                <p className="mt-1.5 text-[10px] leading-4 text-slate-500">
                  Deactivating releases current truck links (kept as history) and marks the demo sign-in account inactive.
                  No passwords or OTPs are stored.
                </p>
              </section>

              {/* Truck link history */}
              <section>
                <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-500">Truck link history</h3>
                {links.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-xs text-slate-500">No truck links yet.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {links.slice(0, 5).map((l) => {
                      const at = state.trucks.find((t) => t.truckId === l.truckId);
                      return (
                        <li key={l.truckDriverAssignmentId} className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
                          <div className="min-w-0">
                            <p className="text-[11.5px] font-bold text-ink-950">{at?.vehicleCode ?? "Truck"} · {at ? vehicleTypeLabels[at.vehicleType] : ""}</p>
                            <p className="mt-0.5 text-[10px] text-slate-500">
                              From {formatDateTime(l.assignedFrom)}
                              {l.assignedUntil ? ` · to ${formatDateTime(l.assignedUntil)}` : ""}
                            </p>
                          </div>
                          <Badge tone={l.isCurrent ? "teal" : "slate"} dot className="!text-[9.5px]">
                            {l.isCurrent ? "Current" : "History"}
                          </Badge>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          );
        })() : null}
      </Drawer>

      {/* Add / edit driver modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? "Edit driver profile" : "Add driver"}
        description="Creates a demo driver profile and linked demo user identity. No password or OTP is saved."
        size="lg"
        icon={<UserRound size={18} aria-hidden="true" />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button variant="primary" icon={UserRound} onClick={handleSaveDriver}>{editingId ? "Save changes" : "Add driver"}</Button>
          </>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            handleSaveDriver();
          }}
        >
          <FormError message={formErrors.form} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Full name" htmlFor="driver-name" error={formErrors.fullName} required>
              <input
                id="driver-name"
                value={form.fullName}
                onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
                className={cn("input", formErrors.fullName && "input-error")}
                placeholder="e.g. Kamran Hussain"
              />
            </Field>
            <Field label="Employee code" htmlFor="driver-code" error={formErrors.employeeCode} required>
              <input
                id="driver-code"
                value={form.employeeCode}
                onChange={(e) => setForm((p) => ({ ...p, employeeCode: e.target.value }))}
                className={cn("input uppercase", formErrors.employeeCode && "input-error")}
                placeholder="CDA-D-041"
              />
            </Field>
            <Field
              label="Email (linked demo user)"
              htmlFor="driver-email"
              error={formErrors.email}
              hint={editingId ? "Changing this email changes the demo sign-in identity." : "Optional — leave blank to generate a demo email."}
            >
              <input
                id="driver-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                className={cn("input", formErrors.email && "input-error")}
                placeholder="name@demo.swiftsort.pk"
              />
            </Field>
            <Field label="Phone" htmlFor="driver-phone" error={formErrors.phone}>
              <input
                id="driver-phone"
                value={form.phone}
                onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                className={cn("input", formErrors.phone && "input-error")}
                placeholder="+92 300 5550199"
              />
            </Field>
            <Field label="Affiliation" htmlFor="driver-affiliation" error={formErrors.affiliation} required>
              <select
                id="driver-affiliation"
                value={form.affiliation}
                onChange={(e) => setForm((p) => ({ ...p, affiliation: e.target.value }))}
                className={cn("select", formErrors.affiliation && "input-error")}
              >
                <option value="__cda__">CDA direct (municipal employee)</option>
                {affiliationOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Licence reference" htmlFor="driver-licence" hint="Masked in the drawer; store only reference text, not a document scan.">
              <input
                id="driver-licence"
                value={form.licenseReference}
                onChange={(e) => setForm((p) => ({ ...p, licenseReference: e.target.value }))}
                className="input"
                placeholder="ICT-DL-1234-5678"
              />
            </Field>
            <Field
              label="Availability"
              htmlFor="driver-availability"
              error={formErrors.availabilityStatus}
              hint={
                editingStatusLocked
                  ? "Locked while the driver has an open task, is on assignment, or is inactive. Use the drawer controls when eligible."
                  : "On assignment is set automatically by dispatch tasks, never chosen by hand."
              }
            >
              <select
                id="driver-availability"
                value={form.availabilityStatus}
                disabled={editingStatusLocked}
                onChange={(e) => setForm((p) => ({ ...p, availabilityStatus: e.target.value as DriverProfile["availabilityStatus"] }))}
                className={cn("select", formErrors.availabilityStatus && "input-error")}
              >
                {["available", "off_duty", "on_leave"].map((value) => (
                  <option key={value} value={value}>{availabilityLabels[value] ?? value}</option>
                ))}
                {["assigned", "inactive"].includes(form.availabilityStatus) ? (
                  <option value={form.availabilityStatus}>
                    {availabilityLabels[form.availabilityStatus] ?? form.availabilityStatus} (set by task / account state)
                  </option>
                ) : null}
              </select>
            </Field>
            <div className="hidden sm:block" />
          </div>
          <Field label="Notes" htmlFor="driver-notes">
            <textarea
              id="driver-notes"
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              className="input resize-none"
              placeholder="Roster notes, leave context, licence confirmation…"
            />
          </Field>
          <FormInfo tone="amber">
            Truck and shift allocation happen from the driver drawer after the profile is saved. Overlapping shifts are
            blocked, and the {state.policies.maxShiftHours} h cap is a configurable CDA interview note — not a legal rule.
          </FormInfo>
          <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1}>Save</button>
        </form>
      </Modal>

      {/* Assign truck modal */}
      <Modal
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        title="Assign or reassign truck"
        description="A new link releases the old links, but every previous truck–driver link is kept as history."
        size="lg"
        icon={<TruckIcon size={18} aria-hidden="true" />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAssignOpen(false)}>Cancel</Button>
            <Button variant="primary" icon={ArrowRightLeft} onClick={handleAssignTruck} disabled={!assignTruckId}>
              Link truck
            </Button>
          </>
        }
      >
        {(() => {
          const driver = state.driverProfiles.find((d) => d.driverId === assignDriverId);
          const user = driver ? getUser(state, driver.userId) : null;
          const current = driver ? getCurrentTruckForDriver(state, driver.driverId) : null;
          const profile = driver;
          const canPick = Boolean(profile && profile.employmentStatus === "active" && !openAssignmentByDriver.has(profile.driverId) && profile.availabilityStatus !== "on_leave");
          return (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11.5px] text-slate-600">
                <p className="font-bold text-ink-950">{user?.fullName ?? "Driver"} · {driver?.employeeCode ?? "No code"}</p>
                <p className="mt-0.5">
                  Current truck: {current ? `${current.vehicleCode} (${vehicleTypeLabels[current.vehicleType]})` : "none"} · Availability:{" "}
                  {driver ? availabilityLabels[driver.availabilityStatus] ?? driver.availabilityStatus : "—"}
                </p>
              </div>
              {!canPick ? (
                <FormError message="This driver cannot receive a truck link right now. Check availability, leave status and open tasks." />
              ) : null}
              <div className="scroll-thin max-h-[290px] space-y-1.5 overflow-y-auto pr-1">
                {state.trucks.map((truck) => {
                  const isCurrent = current?.truckId === truck.truckId;
                  const openTask = state.taskAssignments.find((a) => a.truckId === truck.truckId && ["assigned", "active"].includes(a.assignmentStatus));
                  const unavailable = ["maintenance", "unavailable"].includes(truck.availabilityStatus) || ["maintenance", "out_of_service"].includes(truck.operationalStatus);
                  const free = isTruckFreeForTask(state, truck.truckId);
                  const disabled = !canPick || isCurrent || unavailable || !free;
                  const reason = isCurrent
                    ? "Already linked to this driver"
                    : unavailable
                      ? `Not available (${availabilityLabels[truck.availabilityStatus] ?? truck.availabilityStatus})`
                      : !free
                        ? `On an open task (${openTask ? state.collectionTasks.find((t) => t.taskId === openTask.taskId)?.taskReference ?? "task" : "assigned"})`
                        : null;
                  const otherDriverLink = state.truckDriverAssignments.find((l) => l.isCurrent && l.truckId === truck.truckId);
                  const selected = assignTruckId === truck.truckId;
                  return (
                    <button
                      key={truck.truckId}
                      type="button"
                      disabled={disabled}
                      onClick={() => setAssignTruckId(truck.truckId)}
                      aria-pressed={selected}
                      className={cn(
                        "flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                        selected ? "border-brand-500 bg-brand-50/60 ring-1 ring-brand-500" : "border-slate-200 bg-white hover:border-brand-200",
                        disabled && "cursor-not-allowed opacity-55",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                          selected ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 bg-white",
                        )}
                        aria-hidden="true"
                      >
                        {selected ? <CheckCircle2 size={10} /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-extrabold text-ink-950">{truck.vehicleCode}</span>
                          <span className="text-[11px] font-medium text-slate-600">{vehicleTypeLabels[truck.vehicleType]}</span>
                          {truck.isSpare ? <Badge tone="amber" className="!px-1.5 !py-0.5 !text-[9px]">SPARE</Badge> : null}
                          {truck.capacityValue === null ? <Badge tone="amber" className="!px-1.5 !py-0.5 !text-[9px]">CAPACITY MISSING</Badge> : null}
                        </span>
                        <span className="mt-0.5 block text-[10.5px] text-slate-500">
                          {truck.capacityValue !== null && truck.capacityUnit ? `${truck.capacityValue} ${unitLabels[truck.capacityUnit]} payload` : "Payload unknown"} ·{" "}
                          {availabilityLabels[truck.availabilityStatus] ?? truck.availabilityStatus} ·{" "}
                          {otherDriverLink ? `Current driver: ${getDriverName(state, otherDriverLink.driverId)}` : "No current driver"}
                        </span>
                        {reason ? <span className="mt-0.5 block text-[10px] font-semibold text-amber-700">{reason}</span> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
              <FormInfo>
                Linking to a truck that has another current driver reassigns that truck: the old truck–driver link is closed
                and kept as history. You can allocate cross-zone work; vehicles are not locked to a home zone.
              </FormInfo>
            </div>
          );
        })()}
      </Modal>

      {/* Shift allocation modal */}
      <Modal
        open={shiftOpen}
        onClose={() => setShiftOpen(false)}
        title="Allocate driver shift"
        description="Roster work is prepared after evening supervisor / site-inspector requests. This demo does not send WhatsApp messages."
        size="md"
        icon={<CalendarDays size={18} aria-hidden="true" />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setShiftOpen(false)}>Cancel</Button>
            <Button variant="primary" icon={CalendarDays} onClick={handleSaveShift}>Allocate shift</Button>
          </>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            handleSaveShift();
          }}
        >
          <FormError message={shiftError} />
          <Field label="Driver" htmlFor="shift-driver" required>
            <select
              id="shift-driver"
              value={shiftForm.driverId}
              onChange={(e) => setShiftForm((p) => ({ ...p, driverId: e.target.value }))}
              className="select"
            >
              <option value="">Choose an active driver…</option>
              {state.driverProfiles.filter((d) => d.employmentStatus === "active").map((d) => (
                <option key={d.driverId} value={d.driverId}>
                  {getDriverName(state, d.driverId)} · {d.employeeCode ?? "No code"} · {availabilityLabels[d.availabilityStatus] ?? d.availabilityStatus}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Shift date" htmlFor="shift-date" required>
            <select
              id="shift-date"
              value={shiftForm.shiftDate}
              onChange={(e) => setShiftForm((p) => ({ ...p, shiftDate: e.target.value }))}
              className="select"
            >
              {SHIFT_DATES.map((d) => (
                <option key={d.value} value={d.value}>{d.label}</option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start time" htmlFor="shift-start" required>
              <input
                id="shift-start"
                type="time"
                value={shiftForm.startTime}
                onChange={(e) => setShiftForm((p) => ({ ...p, startTime: e.target.value }))}
                className="input"
              />
            </Field>
            <Field label="End time" htmlFor="shift-end" required>
              <input
                id="shift-end"
                type="time"
                value={shiftForm.endTime}
                onChange={(e) => setShiftForm((p) => ({ ...p, endTime: e.target.value }))}
                className="input"
              />
            </Field>
          </div>
          <div
            className={cn(
              "flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-[11.5px]",
              shiftDuration === null
                ? "border-red-200 bg-red-50/60 text-red-700"
                : shiftDuration > state.policies.maxShiftHours
                  ? "border-red-200 bg-red-50/60 text-red-700"
                  : "border-brand-200 bg-brand-50/60 text-brand-800",
            )}
          >
            <span className="flex items-center gap-1.5">
              <Clock size={13} aria-hidden="true" />
              {shiftDuration === null ? "End time must be after start time." : `Planned duration: ${shiftDuration} h`}
            </span>
            <span className="text-[10px] font-semibold">Configured cap: {state.policies.maxShiftHours} h</span>
          </div>
          <Field label="Roster note" htmlFor="shift-notes">
            <input
              id="shift-notes"
              value={shiftForm.notes}
              onChange={(e) => setShiftForm((p) => ({ ...p, notes: e.target.value }))}
              className="input"
              placeholder="e.g. Next-day F-8 skip rotation — site-inspector request (demo)"
            />
          </Field>
          <FormInfo tone="amber">
            The 8-hour shift note and 5-run target are CDA interview notes pending formal confirmation. Change them in Edit
            policy. A driver cannot receive an overlapping scheduled or active shift.
          </FormInfo>
          <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1}>Allocate</button>
        </form>
      </Modal>

      {/* Policy modal */}
      <Modal
        open={policyOpen}
        onClose={() => setPolicyOpen(false)}
        title="Operational policy settings"
        description="These CDA interview notes are configurable demo settings. They are not legal determinations."
        size="md"
        icon={<Settings2 size={18} aria-hidden="true" />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPolicyOpen(false)}>Cancel</Button>
            <Button variant="primary" icon={Settings2} onClick={handleSavePolicy}>Save policy</Button>
          </>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            handleSavePolicy();
          }}
        >
          <FormError message={policyErrors.form} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Maximum shift length (hours)" htmlFor="policy-hours" error={policyErrors.maxShiftHours} hint="CDA described standard shifts capped at 8 hours." required>
              <input
                id="policy-hours"
                type="number"
                min={1}
                max={24}
                step="0.25"
                value={policyForm.maxShiftHours}
                onChange={(e) => setPolicyForm((p) => ({ ...p, maxShiftHours: e.target.value }))}
                className={cn("input", policyErrors.maxShiftHours && "input-error")}
              />
            </Field>
            <Field label="Daily skip-run target" htmlFor="policy-runs" error={policyErrors.targetSkipRunsPerDay} hint="Described for relevant compactor / skip-lifter work." required>
              <input
                id="policy-runs"
                type="number"
                min={1}
                max={20}
                step={1}
                value={policyForm.targetSkipRunsPerDay}
                onChange={(e) => setPolicyForm((p) => ({ ...p, targetSkipRunsPerDay: e.target.value }))}
                className={cn("input", policyErrors.targetSkipRunsPerDay && "input-error")}
              />
            </Field>
            <Field label="Operational day start" htmlFor="policy-start" error={policyErrors.operationalDayStart} hint="CDA daily monitoring reports start around 06:00–07:00." required>
              <input
                id="policy-start"
                type="time"
                min="06:00"
                max="07:00"
                value={policyForm.operationalDayStart}
                onChange={(e) => setPolicyForm((p) => ({ ...p, operationalDayStart: e.target.value }))}
                className={cn("input", policyErrors.operationalDayStart && "input-error")}
              />
            </Field>
            <Field label="Evening roster issue time" htmlFor="policy-evening" error={policyErrors.eveningDispatchTime} hint="Next-day schedules are issued each evening in the interview context." required>
              <input
                id="policy-evening"
                type="time"
                value={policyForm.eveningDispatchTime}
                onChange={(e) => setPolicyForm((p) => ({ ...p, eveningDispatchTime: e.target.value }))}
                className={cn("input", policyErrors.eveningDispatchTime && "input-error")}
              />
            </Field>
          </div>
          <FormInfo tone="amber">
            The evening dispatch process can inspire a next-day roster here, but no WhatsApp integration exists. Unclear
            interview shorthand (for example 60% contract / 40% direct) is not used as a policy value.
          </FormInfo>
          <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1}>Save</button>
        </form>
      </Modal>
    </>
  );
}
