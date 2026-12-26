import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Info,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Truck as TruckIcon,
  Wrench,
} from "lucide-react";
import type { LoadUnit, Truck, VehicleType } from "../../types/domain";
import { saveTruck, setTruckAvailability, setTruckSpare, useDemoState, type TruckInput } from "../../services/store";
import {
  getContractorName,
  getCurrentDriverForTruck,
  getCurrentUser,
  getDriverName,
  getTruckOwnerType,
  getTruckTelemetry,
  getZone,
} from "../../services/derived";
import { useUi } from "../../app/ui-context";
import { PageHeader, RoleNotice } from "../../components/layout/PageHeader";
import { Button } from "../../components/ui/Button";
import { Badge, DemoBadge, DemoTelemetryBadge } from "../../components/ui/Badge";
import { EmptyState, IconButton, Segmented, StatCard, Switch } from "../../components/ui/Basic";
import { Drawer, Modal } from "../../components/ui/Overlay";
import { Field, FormError, FormInfo } from "../../components/ui/Form";
import { OperationalMap, type MapMarker, type MapPolyline } from "../../components/maps/OperationalMap";
import { useToast } from "../../components/feedback/Toast";
import {
  availabilityLabels,
  availabilityTones,
  ownerLabels,
  roleLabels,
  unitLabels,
  vehicleTypeLabels,
} from "../../utils/status";
import { formatDateTime, maskLicense } from "../../utils/format";
import { cn } from "../../utils/cn";

type OwnerType = "cda" | "contractor" | "joint_venture";
type AvailabilityFilter = "all" | "available" | "assigned" | "maintenance" | "unavailable";
type ViewMode = "table" | "cards";

interface TruckFormState {
  truckId?: string;
  vehicleCode: string;
  registrationNumber: string;
  vehicleType: VehicleType;
  ownerType: OwnerType;
  contractorId: string;
  capacityValue: string;
  capacityUnit: LoadUnit | "";
  isSpare: boolean;
  startLocationLabel: string;
  startLatitude: string;
  startLongitude: string;
  maintenanceNotes: string;
  deployedZoneId: string;
  initialAvailability: "available" | "maintenance" | "unavailable";
}

function emptyTruckForm(): TruckFormState {
  return {
    vehicleCode: "",
    registrationNumber: "",
    vehicleType: "garbage_compactor",
    ownerType: "cda",
    contractorId: "",
    capacityValue: "",
    capacityUnit: "",
    isSpare: false,
    startLocationLabel: "F-8 Sector Depot (demo)",
    startLatitude: "33.7095",
    startLongitude: "73.0430",
    maintenanceNotes: "",
    deployedZoneId: "",
    initialAvailability: "available",
  };
}

const VEHICLE_TYPES = Object.entries(vehicleTypeLabels) as Array<[VehicleType, string]>;

export default function TruckManagementPage() {
  const state = useDemoState();
  const { zoneFilter, setZoneFilter } = useUi();
  const toast = useToast();
  const currentUser = getCurrentUser(state);
  const canManage = Boolean(currentUser && ["admin", "supervisor"].includes(currentUser.role));

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | VehicleType>("all");
  const [ownerFilter, setOwnerFilter] = useState<"all" | OwnerType>("all");
  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>("all");
  const [capacityFilter, setCapacityFilter] = useState<"all" | "5" | "10" | "14">("all");
  const [deployFilter, setDeployFilter] = useState(zoneFilter);
  const [spareOnly, setSpareOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"code" | "capacity" | "type">("code");
  const [viewMode, setViewMode] = useState<ViewMode>("table");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TruckFormState>(() => emptyTruckForm());
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setDeployFilter(zoneFilter);
  }, [zoneFilter]);

  const changeDeployFilter = (value: string) => {
    setDeployFilter(value);
    setZoneFilter(value === "__unassigned__" ? "all" : value);
  };

  const resetFilters = () => {
    setSearch("");
    setTypeFilter("all");
    setOwnerFilter("all");
    setAvailabilityFilter("all");
    setCapacityFilter("all");
    setSpareOnly(false);
    setDeployFilter("all");
    setZoneFilter("all");
  };

  const openAssignmentsByTruck = useMemo(() => {
    const map = new Map<string, { taskId: string; status: string }>();
    state.taskAssignments
      .filter((a) => ["assigned", "active"].includes(a.assignmentStatus))
      .forEach((a) => map.set(a.truckId, { taskId: a.taskId, status: a.assignmentStatus }));
    return map;
  }, [state.taskAssignments]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minCap = capacityFilter === "all" ? null : Number(capacityFilter);
    const list = state.trucks.filter((truck) => {
      const owner = getTruckOwnerType(truck, state);
      const driver = getCurrentDriverForTruck(state, truck.truckId);
      const driverName = driver ? getDriverName(state, driver.driverId) : "";
      const zone = getZone(state, truck.deployedZoneId);
      if (typeFilter !== "all" && truck.vehicleType !== typeFilter) return false;
      if (ownerFilter !== "all" && owner !== ownerFilter) return false;
      if (availabilityFilter !== "all" && truck.availabilityStatus !== availabilityFilter) return false;
      if (spareOnly && !truck.isSpare) return false;
      if (minCap !== null) {
        if (truck.capacityValue === null || truck.capacityUnit !== "m3" || truck.capacityValue < minCap) return false;
      }
      if (deployFilter === "__unassigned__" && truck.deployedZoneId !== null) return false;
      if (deployFilter !== "all" && deployFilter !== "__unassigned__" && truck.deployedZoneId !== deployFilter) return false;
      if (q) {
        const hay = `${truck.vehicleCode} ${truck.registrationNumber ?? ""} ${vehicleTypeLabels[truck.vehicleType]} ${getContractorName(state, truck.contractorId)} ${ownerLabels[owner]} ${driverName} ${zone?.name ?? ""} ${truck.startLocationLabel ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === "capacity") {
        if (a.capacityValue === null && b.capacityValue === null) return a.vehicleCode.localeCompare(b.vehicleCode);
        if (a.capacityValue === null) return 1;
        if (b.capacityValue === null) return -1;
        return b.capacityValue - a.capacityValue;
      }
      if (sortBy === "type") {
        const t = vehicleTypeLabels[a.vehicleType].localeCompare(vehicleTypeLabels[b.vehicleType]);
        return t !== 0 ? t : a.vehicleCode.localeCompare(b.vehicleCode);
      }
      return a.vehicleCode.localeCompare(b.vehicleCode);
    });
  }, [state, search, typeFilter, ownerFilter, availabilityFilter, capacityFilter, spareOnly, deployFilter, sortBy]);

  const kpis = useMemo(() => {
    const total = state.trucks.length;
    const available = state.trucks.filter((t) => t.availabilityStatus === "available").length;
    const assigned = state.trucks.filter((t) => t.availabilityStatus === "assigned").length;
    const unavailable = state.trucks.filter((t) => ["maintenance", "unavailable"].includes(t.availabilityStatus)).length;
    const spare = state.trucks.filter((t) => t.isSpare).length;
    return { total, available, assigned, unavailable, spare };
  }, [state.trucks]);

  const selectedTruck = useMemo(
    () => (selectedId ? state.trucks.find((t) => t.truckId === selectedId) ?? null : null),
    [state.trucks, selectedId],
  );

  const openTruck = (id: string) => {
    setSelectedId(id);
    setDrawerOpen(true);
  };

  const openAdd = () => {
    if (!canManage) return;
    setEditingId(null);
    setForm(emptyTruckForm());
    setFormErrors({});
    setFormOpen(true);
  };

  const openEdit = (truck: Truck) => {
    if (!canManage) return;
    const owner = getTruckOwnerType(truck, state);
    setEditingId(truck.truckId);
    setForm({
      truckId: truck.truckId,
      vehicleCode: truck.vehicleCode,
      registrationNumber: truck.registrationNumber ?? "",
      vehicleType: truck.vehicleType,
      ownerType: owner,
      contractorId: truck.contractorId ?? "",
      capacityValue: truck.capacityValue !== null ? String(truck.capacityValue) : "",
      capacityUnit: truck.capacityUnit ?? "",
      isSpare: truck.isSpare,
      startLocationLabel: truck.startLocationLabel ?? "",
      startLatitude: truck.startLatitude !== null ? String(truck.startLatitude) : "",
      startLongitude: truck.startLongitude !== null ? String(truck.startLongitude) : "",
      maintenanceNotes: truck.maintenanceNotes ?? "",
      deployedZoneId: truck.deployedZoneId ?? "",
      initialAvailability: "available",
    });
    setFormErrors({});
    setFormOpen(true);
  };

  const handleOwnerTypeChange = (owner: OwnerType) => {
    if (owner === "cda") {
      setForm((p) => ({ ...p, ownerType: owner, contractorId: "" }));
      return;
    }
    const wanted = owner === "joint_venture" ? "joint_venture" : "outsourced";
    const match = state.contractors.find((c) => c.operatingType === wanted && c.isActive) ?? state.contractors[0];
    setForm((p) => ({ ...p, ownerType: owner, contractorId: match?.contractorId ?? "" }));
  };

  const handleSave = () => {
    const errors: Record<string, string> = {};
    if (!form.vehicleCode.trim()) errors.vehicleCode = "Vehicle code is required.";
    if (!form.vehicleType) errors.vehicleType = "Choose a vehicle type.";
    if (form.ownerType !== "cda" && !form.contractorId) errors.contractorId = "Choose the contractor or JV partner.";
    if (!form.startLocationLabel.trim()) errors.startLocationLabel = "Enter the starting location label.";
    const capRaw = form.capacityValue.trim();
    let capValue: number | null = null;
    if (capRaw !== "") {
      capValue = Number(capRaw);
      if (!Number.isFinite(capValue) || capValue <= 0) errors.capacity = "Enter a capacity greater than zero, or leave it blank if unknown.";
      else if (!form.capacityUnit) errors.capacity = "Select the capacity unit.";
    }
    const latRaw = form.startLatitude.trim();
    const lngRaw = form.startLongitude.trim();
    const lat = latRaw === "" ? null : Number(latRaw);
    const lng = lngRaw === "" ? null : Number(lngRaw);
    if ((lat === null) !== (lng === null)) errors.startCoordinates = "Enter both latitude and longitude, or leave both blank.";
    else if (lat !== null && lng !== null) {
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) errors.startCoordinates = "Latitude must be between -90 and 90.";
      else if (!Number.isFinite(lng) || lng < -180 || lng > 180) errors.startCoordinates = "Longitude must be between -180 and 180.";
    }
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const payload: TruckInput = {
      truckId: form.truckId,
      vehicleCode: form.vehicleCode.trim().toUpperCase(),
      registrationNumber: form.registrationNumber.trim(),
      vehicleType: form.vehicleType,
      contractorId: form.ownerType === "cda" ? null : form.contractorId || null,
      capacityValue: capValue,
      capacityUnit: capValue === null ? null : (form.capacityUnit as LoadUnit),
      isSpare: form.isSpare,
      startLocationLabel: form.startLocationLabel.trim(),
      startLatitude: lat,
      startLongitude: lng,
      maintenanceNotes: form.maintenanceNotes.trim(),
      deployedZoneId: form.deployedZoneId || null,
      initialAvailability: form.truckId ? undefined : form.initialAvailability,
    };
    try {
      const id = saveTruck(payload);
      setFormOpen(false);
      setSelectedId(id);
      setDrawerOpen(true);
      toast.success(editingId ? "Truck updated" : "Truck registered", `${payload.vehicleCode} saved. ${capValue === null ? "Capacity is marked as unknown." : `Payload capacity: ${capValue} ${unitLabels[form.capacityUnit as LoadUnit]}.`}`);
    } catch (error) {
      setFormErrors({ form: error instanceof Error ? error.message : "Could not save the truck." });
    }
  };

  const handleStatus = (target: "available" | "maintenance" | "unavailable") => {
    if (!selectedTruck) return;
    try {
      setTruckAvailability(selectedTruck.truckId, target);
      toast.success("Truck status updated", `${selectedTruck.vehicleCode} is now ${availabilityLabels[target]}.`);
    } catch (error) {
      toast.error("Status change blocked", error instanceof Error ? error.message : "Try again.");
    }
  };

  const handleToggleSpare = (truck: Truck) => {
    try {
      setTruckSpare(truck.truckId, !truck.isSpare);
      toast.success(!truck.isSpare ? "Marked as registered spare" : "Removed from spare pool", `${truck.vehicleCode} spare flag updated. Spare vehicles remain visible to dispatch.`);
    } catch (error) {
      toast.error("Could not update spare flag", error instanceof Error ? error.message : "Try again.");
    }
  };

  const drawerMarkers = useMemo<MapMarker[]>(() => {
    if (!selectedTruck) return [];
    const markers: MapMarker[] = [];
    const hasCurrent = selectedTruck.latitude !== null && selectedTruck.longitude !== null;
    const hasStart = selectedTruck.startLatitude !== null && selectedTruck.startLongitude !== null;
    const same =
      hasCurrent && hasStart &&
      Math.abs((selectedTruck.latitude as number) - (selectedTruck.startLatitude as number)) < 0.0008 &&
      Math.abs((selectedTruck.longitude as number) - (selectedTruck.startLongitude as number)) < 0.0008;
    if (hasCurrent) {
      markers.push({
        id: "truck",
        latitude: selectedTruck.latitude as number,
        longitude: selectedTruck.longitude as number,
        label: `${selectedTruck.vehicleCode} · demo`,
        title: `${selectedTruck.vehicleCode} current demo position`,
        sublabel: "DEMO TELEMETRY position — not a live GPS fix",
        variant: "truck",
        selected: true,
      });
    }
    if (hasStart && !same) {
      markers.push({
        id: "start",
        latitude: selectedTruck.startLatitude as number,
        longitude: selectedTruck.startLongitude as number,
        label: "Start",
        title: selectedTruck.startLocationLabel ?? "Starting location",
        sublabel: "Assigned starting location (demo)",
        variant: "start",
      });
    }
    return markers;
  }, [selectedTruck]);

  const drawerPolylines = useMemo<MapPolyline[]>(() => {
    if (!selectedTruck || drawerMarkers.length < 2) return [];
    if (selectedTruck.latitude === null || selectedTruck.longitude === null || selectedTruck.startLatitude === null || selectedTruck.startLongitude === null) return [];
    return [
      {
        id: "start-to-truck",
        points: [
          [selectedTruck.startLatitude, selectedTruck.startLongitude],
          [selectedTruck.latitude, selectedTruck.longitude],
        ],
        color: "#0f766e",
        dashed: true,
        weight: 2,
        opacity: 0.65,
      },
    ];
  }, [selectedTruck, drawerMarkers.length]);

  const ownerOptions: Array<[OwnerType, string]> = [
    ["cda", ownerLabels.cda],
    ["contractor", ownerLabels.contractor],
    ["joint_venture", ownerLabels.joint_venture],
  ];

  const activeFilters =
    search.trim() !== "" ||
    typeFilter !== "all" ||
    ownerFilter !== "all" ||
    availabilityFilter !== "all" ||
    capacityFilter !== "all" ||
    deployFilter !== "all" ||
    spareOnly;

  const tabsForView: Array<{ value: ViewMode; label: string }> = [
    { value: "table", label: "Table" },
    { value: "cards", label: "Cards" },
  ];

  return (
    <>
      <PageHeader
        moduleNo="04"
        title="Truck Management"
        description="Register the municipal, contractor and JV fleet with separate payload capacities, availability, spare status, starting locations and demo telemetry."
        meta={<DemoBadge />}
        actions={
          <>
            <Button variant="secondary" icon={RotateCcw} onClick={resetFilters} disabled={!activeFilters}>
              Reset filters
            </Button>
            <Button variant="primary" icon={Plus} onClick={openAdd} disabled={!canManage}>
              Register Truck
            </Button>
          </>
        }
      />

      {!canManage ? (
        <RoleNotice>
          <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            You are viewing as {roleLabels[currentUser?.role ?? "resident"]}. The fleet registry is read-only for this
            role — registration, status and spare flags need an administrator or supervisor.
          </span>
        </RoleNotice>
      ) : null}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Total fleet" value={kpis.total} hint="Demo fleet records" icon={TruckIcon} tone="teal" onClick={() => { resetFilters(); }} />
        <StatCard label="Available now" value={kpis.available} hint="Ready for dispatch" icon={CheckCircle2} tone="emerald" onClick={() => { setAvailabilityFilter("available"); setSpareOnly(false); }} />
        <StatCard label="On assignment" value={kpis.assigned} hint="Linked to assigned or active tasks" icon={MapPin} tone="blue" onClick={() => setAvailabilityFilter("assigned")} />
        <StatCard label="Not available" value={kpis.unavailable} hint="Maintenance or out of service" icon={Wrench} tone="amber" />
        <StatCard label="Spare pool" value={kpis.spare} hint="Registered spare vehicles" icon={ShieldCheck} tone="violet" onClick={() => { setSpareOnly(true); setAvailabilityFilter("all"); }} />
      </div>

      {/* Filters */}
      <div className="card mb-4 flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-[180px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search code, type, owner, driver…"
            aria-label="Search trucks"
            className="input input-sm h-9 pl-9"
          />
        </div>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as "all" | VehicleType)} aria-label="Filter by vehicle type" className="select select-sm h-9 w-auto min-w-[142px] font-medium">
          <option value="all">All vehicle types</option>
          {VEHICLE_TYPES.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <select value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value as "all" | OwnerType)} aria-label="Filter by operating owner" className="select select-sm h-9 w-auto min-w-[132px] font-medium">
          <option value="all">All owners</option>
          {ownerOptions.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <select value={availabilityFilter} onChange={(e) => setAvailabilityFilter(e.target.value as AvailabilityFilter)} aria-label="Filter by availability" className="select select-sm h-9 w-auto min-w-[126px] font-medium">
          <option value="all">All statuses</option>
          <option value="available">Available</option>
          <option value="assigned">On assignment</option>
          <option value="maintenance">Maintenance</option>
          <option value="unavailable">Unavailable</option>
        </select>
        <select value={capacityFilter} onChange={(e) => setCapacityFilter(e.target.value as "all" | "5" | "10" | "14")} aria-label="Filter by minimum truck payload capacity in cubic metres" className="select select-sm h-9 w-auto min-w-[122px] font-medium" title="Payload capacity filter (m³ only; trucks with unknown capacity are excluded)">
          <option value="all">Any capacity</option>
          <option value="5">≥ 5 m³ payload</option>
          <option value="10">≥ 10 m³ payload</option>
          <option value="14">≥ 14 m³ payload</option>
        </select>
        <select value={deployFilter} onChange={(e) => changeDeployFilter(e.target.value)} aria-label="Filter by deployment zone" className="select select-sm h-9 w-auto min-w-[140px] font-medium">
          <option value="all">All deployments</option>
          {state.zones.map((z) => (
            <option key={z.zoneId} value={z.zoneId}>{z.name}</option>
          ))}
          <option value="__unassigned__">Unassigned pool</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="card p-5">
          <EmptyState
            icon={TruckIcon}
            title="No trucks match these filters"
            text="Try a wider capacity filter, clear the spare-only toggle or reset all filters."
            action={<Button variant="secondary" size="sm" icon={RotateCcw} onClick={resetFilters}>Reset filters</Button>}
          />
        </div>
      ) : viewMode === "table" ? (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <h2 className="text-sm font-extrabold text-ink-950">Fleet registry</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Showing <span className="font-semibold text-slate-700">{filtered.length}</span> of {state.trucks.length} demo vehicles
                {capacityFilter !== "all" ? " · payload filter applies to m³ trucks only" : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-500">
                <Switch checked={spareOnly} onChange={setSpareOnly} label="Show spare trucks only" />
                Spare only
              </label>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as "code" | "capacity" | "type")} aria-label="Sort trucks" className="select select-sm h-8 w-auto font-medium">
                <option value="code">Sort: Vehicle code</option>
                <option value="capacity">Sort: Capacity high → low</option>
                <option value="type">Sort: Vehicle type</option>
              </select>
              <Segmented options={tabsForView} value={viewMode} onChange={setViewMode} size="sm" ariaLabel="Truck view" />
            </div>
          </div>
          <div className="scroll-thin max-h-[520px] overflow-auto">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
                <tr className="table-head">
                  <th scope="col" className="px-4 py-2.5">Vehicle</th>
                  <th scope="col" className="px-4 py-2.5">Type</th>
                  <th scope="col" className="px-4 py-2.5">Operating owner</th>
                  <th scope="col" className="px-4 py-2.5">Truck payload capacity</th>
                  <th scope="col" className="px-4 py-2.5">Availability</th>
                  <th scope="col" className="px-4 py-2.5">Deployment</th>
                  <th scope="col" className="px-4 py-2.5">Current driver</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((truck) => {
                  const owner = getTruckOwnerType(truck, state);
                  const driver = getCurrentDriverForTruck(state, truck.truckId);
                  const zone = getZone(state, truck.deployedZoneId);
                  const isSelected = truck.truckId === selectedId;
                  return (
                    <tr
                      key={truck.truckId}
                      onClick={() => openTruck(truck.truckId)}
                      className={cn("table-row-hover cursor-pointer", isSelected && "bg-brand-50/50")}
                    >
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openTruck(truck.truckId);
                          }}
                          className="flex items-center gap-2.5 text-left"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-ink-900 text-brand-200">
                            <TruckIcon size={15} aria-hidden="true" />
                          </span>
                          <span>
                            <span className="flex items-center gap-1.5 text-xs font-extrabold text-ink-950">
                              {truck.vehicleCode}
                              {truck.isSpare ? <Badge tone="amber" className="!px-1.5 !py-0.5 !text-[9px]">SPARE</Badge> : null}
                            </span>
                            <span className="mt-0.5 block text-[10px] font-medium text-slate-500">{truck.registrationNumber ?? "No registration"}</span>
                          </span>
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-[11.5px] font-medium text-slate-600">{vehicleTypeLabels[truck.vehicleType]}</td>
                      <td className="px-4 py-2.5">
                        <span className="block text-[11.5px] font-semibold text-slate-700">{ownerLabels[owner]}</span>
                        <span className="mt-0.5 block max-w-[190px] truncate text-[10px] text-slate-500">
                          {truck.contractorId ? getContractorName(state, truck.contractorId) : "Direct CDA fleet"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        {truck.capacityValue !== null && truck.capacityUnit ? (
                          <span className="text-xs font-bold text-ink-950">
                            {truck.capacityValue} {unitLabels[truck.capacityUnit]}
                          </span>
                        ) : (
                          <Badge tone="amber" icon={AlertTriangle} className="!text-[10px]">Missing / check</Badge>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={availabilityTones[truck.availabilityStatus]} dot className="!text-[10px]">
                          {availabilityLabels[truck.availabilityStatus]}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="block text-[11.5px] font-medium text-slate-700">{zone?.name ?? "Unassigned pool"}</span>
                        <span className="mt-0.5 block text-[10px] text-slate-400">Dynamic deployment</span>
                      </td>
                      <td className="px-4 py-2.5">
                        {driver ? (
                          <>
                            <span className="block text-[11.5px] font-semibold text-slate-700">{getDriverName(state, driver.driverId)}</span>
                            <span className="mt-0.5 block text-[10px] text-slate-400">Current truck link</span>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400">No current driver</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">
              Showing <span className="font-semibold text-slate-700">{filtered.length}</span> of {state.trucks.length} demo vehicles
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-500">
                <Switch checked={spareOnly} onChange={setSpareOnly} label="Show spare trucks only" />
                Spare only
              </label>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as "code" | "capacity" | "type")} aria-label="Sort trucks" className="select select-sm h-8 w-auto font-medium">
                <option value="code">Sort: Vehicle code</option>
                <option value="capacity">Sort: Capacity high → low</option>
                <option value="type">Sort: Vehicle type</option>
              </select>
              <Segmented options={tabsForView} value={viewMode} onChange={setViewMode} size="sm" ariaLabel="Truck view" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((truck) => {
              const owner = getTruckOwnerType(truck, state);
              const driver = getCurrentDriverForTruck(state, truck.truckId);
              const zone = getZone(state, truck.deployedZoneId);
              const telemetry = getTruckTelemetry(state, truck.truckId);
              return (
                <button
                  key={truck.truckId}
                  type="button"
                  onClick={() => openTruck(truck.truckId)}
                  className="card p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ink-900 text-brand-200">
                        <TruckIcon size={17} aria-hidden="true" />
                      </span>
                      <div>
                        <p className="flex items-center gap-1.5 text-sm font-extrabold text-ink-950">
                          {truck.vehicleCode}
                          {truck.isSpare ? <Badge tone="amber" className="!px-1.5 !py-0.5 !text-[9px]">SPARE</Badge> : null}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">{truck.registrationNumber ?? "No registration"}</p>
                      </div>
                    </div>
                    <Badge tone={availabilityTones[truck.availabilityStatus]} dot className="!text-[10px]">
                      {availabilityLabels[truck.availabilityStatus]}
                    </Badge>
                  </div>
                  <p className="mt-3 text-xs font-semibold text-slate-700">{vehicleTypeLabels[truck.vehicleType]}</p>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
                    <div>
                      <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Payload capacity</dt>
                      <dd className="mt-0.5 font-bold text-ink-900">
                        {truck.capacityValue !== null && truck.capacityUnit ? `${truck.capacityValue} ${unitLabels[truck.capacityUnit]}` : "Capacity missing"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Owner</dt>
                      <dd className="mt-0.5 font-medium text-slate-700">{ownerLabels[owner]}</dd>
                    </div>
                    <div>
                      <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Deployment</dt>
                      <dd className="mt-0.5 font-medium text-slate-700">{zone?.name ?? "Unassigned pool"}</dd>
                    </div>
                    <div>
                      <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Current driver</dt>
                      <dd className="mt-0.5 font-medium text-slate-700">{driver ? getDriverName(state, driver.driverId) : "None"}</dd>
                    </div>
                  </dl>
                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[10px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Gauge size={11} aria-hidden="true" />
                      {telemetry ? `${telemetry.speedKmh ?? 0} km/h · ${telemetry.odometerKm?.toLocaleString("en-GB") ?? "—"} km` : "No demo telemetry"}
                    </span>
                    <DemoTelemetryBadge className="!px-1.5 !py-0.5 !text-[8.5px]" />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Truck drawer */}
      <Drawer
        open={drawerOpen && Boolean(selectedTruck)}
        onClose={() => setDrawerOpen(false)}
        title={selectedTruck?.vehicleCode ?? "Truck"}
        subtitle={selectedTruck ? `${vehicleTypeLabels[selectedTruck.vehicleType]} · ${selectedTruck.registrationNumber ?? "No registration"}` : undefined}
        icon={<TruckIcon size={18} aria-hidden="true" />}
        footer={
          selectedTruck ? (
            <>
              <Button variant="secondary" onClick={() => setDrawerOpen(false)}>Close</Button>
              <Button variant="primary" icon={Pencil} onClick={() => openEdit(selectedTruck)} disabled={!canManage}>
                Edit truck
              </Button>
            </>
          ) : null
        }
      >
        {selectedTruck ? (() => {
          const owner = getTruckOwnerType(selectedTruck, state);
          const driver = getCurrentDriverForTruck(state, selectedTruck.truckId);
          const driverUser = driver ? state.users.find((u) => u.userId === driver.userId) : null;
          const zone = getZone(state, selectedTruck.deployedZoneId);
          const telemetry = getTruckTelemetry(state, selectedTruck.truckId);
          const openAssignment = openAssignmentsByTruck.get(selectedTruck.truckId);
          const openTask = openAssignment ? state.collectionTasks.find((t) => t.taskId === openAssignment.taskId) : null;
          const links = state.truckDriverAssignments
            .filter((l) => l.truckId === selectedTruck.truckId)
            .sort((a, b) => new Date(b.assignedFrom).getTime() - new Date(a.assignedFrom).getTime());
          const statusLocked = Boolean(openAssignment) || !canManage;
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={availabilityTones[selectedTruck.availabilityStatus]} dot>{availabilityLabels[selectedTruck.availabilityStatus]}</Badge>
                <Badge tone={availabilityTones[selectedTruck.operationalStatus] ?? "slate"}>{availabilityLabels[selectedTruck.operationalStatus] ?? selectedTruck.operationalStatus}</Badge>
                {selectedTruck.isSpare ? <Badge tone="amber" icon={ShieldCheck}>Registered spare</Badge> : null}
                <DemoTelemetryBadge />
              </div>

              <div className="relative overflow-hidden rounded-2xl border border-slate-200">
                <OperationalMap
                  markers={drawerMarkers}
                  polylines={drawerPolylines}
                  height={190}
                  fitKey={`${selectedTruck.truckId}:${selectedTruck.latitude}:${selectedTruck.longitude}`}
                  fitToMarkers={drawerMarkers.length > 0}
                  emptyMessage={
                    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-center text-[11px] text-slate-500 shadow-sm">
                      No demo position or start coordinates recorded for this vehicle.
                    </div>
                  }
                />
                <span className="pointer-events-none absolute right-2.5 top-2.5 z-[500]">
                  <DemoTelemetryBadge className="!bg-white/95" />
                </span>
              </div>
              <p className="-mt-2 text-[10px] leading-4 text-slate-400">
                Demo map position and telemetry below are sample values. The project has no live CDA command-and-control
                or GPS connection.
              </p>

              <section className="rounded-2xl border border-sky-200/70 bg-sky-50/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-sky-900">
                    <Gauge size={13} aria-hidden="true" />
                    Demo telemetry
                  </h3>
                  <span className="text-[10px] font-semibold text-sky-700">No live feed</span>
                </div>
                {telemetry ? (
                  <dl className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                    <div>
                      <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-sky-700/70">Speed</dt>
                      <dd className="mt-0.5 font-display text-base font-extrabold text-ink-950">{telemetry.speedKmh ?? "—"} <span className="text-[10px] font-semibold text-slate-500">km/h</span></dd>
                    </div>
                    <div>
                      <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-sky-700/70">Odometer</dt>
                      <dd className="mt-0.5 font-display text-base font-extrabold text-ink-950">{telemetry.odometerKm !== null ? telemetry.odometerKm.toLocaleString("en-GB") : "—"} <span className="text-[10px] font-semibold text-slate-500">km</span></dd>
                    </div>
                    <div>
                      <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-sky-700/70">Position</dt>
                      <dd className="mt-0.5 text-[11px] font-semibold text-ink-950">
                        {telemetry.latitude !== null ? telemetry.latitude.toFixed(4) : "—"}, {telemetry.longitude !== null ? telemetry.longitude.toFixed(4) : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-sky-700/70">Last demo update</dt>
                      <dd className="mt-0.5 text-[11px] font-semibold text-ink-950">{formatDateTime(telemetry.recordedAt)}</dd>
                    </div>
                  </dl>
                ) : (
                  <p className="mt-2 text-xs text-sky-900/70">No demo telemetry ping is recorded for this vehicle.</p>
                )}
                <p className="mt-2.5 text-[10px] leading-4 text-sky-800/70">
                  Source: {telemetry?.source ?? "demo"} · isDemo = {telemetry ? String(telemetry.isDemo) : "true"}. Raw CDA
                  electronic data needs Assistant Director approval and is not connected here.
                </p>
              </section>

              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Truck payload capacity</dt>
                  <dd className="mt-1 font-bold text-ink-950">
                    {selectedTruck.capacityValue !== null && selectedTruck.capacityUnit
                      ? `${selectedTruck.capacityValue} ${unitLabels[selectedTruck.capacityUnit]}`
                      : "Capacity missing / check required"}
                  </dd>
                  <dd className="mt-0.5 text-[10px] text-slate-500">Separate from container sizes</dd>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Operating owner</dt>
                  <dd className="mt-1 font-bold text-ink-950">{ownerLabels[owner]}</dd>
                  <dd className="mt-0.5 text-[10px] text-slate-500">{selectedTruck.contractorId ? getContractorName(state, selectedTruck.contractorId) : "Direct CDA fleet"}</dd>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Dynamic deployment</dt>
                  <dd className="mt-1 font-bold text-ink-950">{zone?.name ?? "Unassigned pool"}</dd>
                  <dd className="mt-0.5 text-[10px] text-slate-500">Not a permanent home zone</dd>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Starting location</dt>
                  <dd className="mt-1 font-bold text-ink-950">{selectedTruck.startLocationLabel ?? "Not recorded"}</dd>
                  <dd className="mt-0.5 text-[10px] text-slate-500">
                    {selectedTruck.startLatitude !== null && selectedTruck.startLongitude !== null
                      ? `${selectedTruck.startLatitude.toFixed(4)}, ${selectedTruck.startLongitude.toFixed(4)} (demo)`
                      : "No demo coordinates"}
                  </dd>
                </div>
                <div className="col-span-2 rounded-xl bg-slate-50 px-3 py-2.5">
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Current driver link</dt>
                  <dd className="mt-1 font-bold text-ink-950">
                    {driver && driverUser ? `${driverUser.fullName} · ${driver.employeeCode ?? "No employee code"}` : "No current driver linked"}
                  </dd>
                  {driver ? (
                    <dd className="mt-0.5 text-[10px] text-slate-500">
                      {driverUser?.phone ?? "No phone"} · Licence {maskLicense(driver.licenseReference)}
                    </dd>
                  ) : null}
                </div>
                {openTask ? (
                  <div className="col-span-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5">
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">Allocated task</dt>
                    <dd className="mt-1 text-xs font-bold text-ink-950">{openTask.taskReference} · {openTask.taskTitle}</dd>
                    <dd className="mt-0.5 text-[11px] text-amber-900/80">
                      Status: {openTask.taskStatus.replace(/_/g, " ")}. Manual availability changes are locked until the task is released.
                    </dd>
                  </div>
                ) : null}
                {selectedTruck.maintenanceNotes ? (
                  <div className="col-span-2 rounded-xl bg-slate-50 px-3 py-2.5">
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Maintenance / vehicle notes</dt>
                    <dd className="mt-1 text-[11.5px] leading-5 text-slate-600">{selectedTruck.maintenanceNotes}</dd>
                  </div>
                ) : null}
              </dl>

              <section>
                <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-500">Fleet status controls</h3>
                {!canManage ? (
                  <div className="mb-2 flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] leading-4 text-slate-500">
                    <Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                    View only. Status and spare controls need an administrator or supervisor.
                  </div>
                ) : openAssignment ? (
                  <div className="mb-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-[11px] leading-4 text-amber-900">
                    <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                    This truck is linked to an assigned or active task. Complete or reassign the task before changing its
                    fleet status.
                  </div>
                ) : null}
                <div className="grid grid-cols-3 gap-2">
                  <Button
                    variant={selectedTruck.availabilityStatus === "available" ? "primary" : "secondary"}
                    size="sm"
                    icon={CheckCircle2}
                    disabled={statusLocked || selectedTruck.availabilityStatus === "available"}
                    onClick={() => handleStatus("available")}
                  >
                    Available
                  </Button>
                  <Button
                    variant={selectedTruck.availabilityStatus === "maintenance" ? "amber" : "secondary"}
                    size="sm"
                    icon={Wrench}
                    disabled={statusLocked || selectedTruck.availabilityStatus === "maintenance"}
                    onClick={() => handleStatus("maintenance")}
                  >
                    Maintenance
                  </Button>
                  <Button
                    variant={selectedTruck.availabilityStatus === "unavailable" ? "outlineDanger" : "secondary"}
                    size="sm"
                    disabled={statusLocked || selectedTruck.availabilityStatus === "unavailable"}
                    onClick={() => handleStatus("unavailable")}
                  >
                    Unavailable
                  </Button>
                </div>
                <label className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs font-semibold text-slate-600">
                  <span className="flex items-center gap-2">
                    <ShieldCheck size={14} className="text-amber-600" aria-hidden="true" />
                    Registered spare vehicle
                  </span>
                  <Switch
                    checked={selectedTruck.isSpare}
                    onChange={() => handleToggleSpare(selectedTruck)}
                    label="Registered spare vehicle"
                    disabled={!canManage}
                  />
                </label>
                <p className="mt-1.5 text-[10px] leading-4 text-slate-500">
                  Spare and ownership flags support fleet resilience. No automatic contractor fines or payment forfeiture
                  are calculated.
                </p>
              </section>

              <section>
                <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-500">Driver assignment history</h3>
                {links.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-xs text-slate-500">
                    No truck–driver links recorded for this vehicle.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {links.slice(0, 5).map((link) => (
                      <li key={link.truckDriverAssignmentId} className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-[11.5px] font-bold text-ink-950">{getDriverName(state, link.driverId)}</p>
                          <p className="mt-0.5 text-[10px] text-slate-500">
                            From {formatDateTime(link.assignedFrom)}
                            {link.assignedUntil ? ` · to ${formatDateTime(link.assignedUntil)}` : ""}
                          </p>
                        </div>
                        <Badge tone={link.isCurrent ? "teal" : "slate"} dot className="!text-[10px]">
                          {link.isCurrent ? "Current" : "History"}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1.5 text-[10px] leading-4 text-slate-500">
                  Previous links are kept when a driver or truck is reassigned.
                </p>
              </section>
            </div>
          );
        })() : null}
      </Drawer>

      {/* Register / edit modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? "Edit truck" : "Register truck"}
        description="Truck payload capacity is a separate field entered from an authorised fleet source. It is never inferred from container sizes."
        size="lg"
        icon={<TruckIcon size={18} aria-hidden="true" />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button variant="primary" icon={TruckIcon} onClick={handleSave}>{editingId ? "Save changes" : "Register truck"}</Button>
          </>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
        >
          <FormError message={formErrors.form} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Vehicle code" htmlFor="truck-code" error={formErrors.vehicleCode} required>
              <input
                id="truck-code"
                value={form.vehicleCode}
                onChange={(e) => setForm((p) => ({ ...p, vehicleCode: e.target.value }))}
                className={cn("input uppercase", formErrors.vehicleCode && "input-error")}
                placeholder="TRK-11"
              />
            </Field>
            <Field label="Registration number" htmlFor="truck-reg">
              <input
                id="truck-reg"
                value={form.registrationNumber}
                onChange={(e) => setForm((p) => ({ ...p, registrationNumber: e.target.value }))}
                className="input"
                placeholder="ICT-LEA-4111 (demo)"
              />
            </Field>
            <Field label="Vehicle type" htmlFor="truck-type" required hint="Basket / Backet / Bucket wording varies in the CDA transcription; one configurable label is used.">
              <select
                id="truck-type"
                value={form.vehicleType}
                onChange={(e) => setForm((p) => ({ ...p, vehicleType: e.target.value as VehicleType }))}
                className="select"
              >
                {VEHICLE_TYPES.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </Field>
            <Field label="Operating owner" htmlFor="truck-owner" required>
              <select
                id="truck-owner"
                value={form.ownerType}
                onChange={(e) => handleOwnerTypeChange(e.target.value as OwnerType)}
                className="select"
              >
                {ownerOptions.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </Field>
            {form.ownerType !== "cda" ? (
              <Field label="Contractor / JV partner" htmlFor="truck-contractor" error={formErrors.contractorId} required className="sm:col-span-2">
                <select
                  id="truck-contractor"
                  value={form.contractorId}
                  onChange={(e) => setForm((p) => ({ ...p, contractorId: e.target.value }))}
                  className={cn("select", formErrors.contractorId && "input-error")}
                >
                  <option value="">Select a contractor or JV partner…</option>
                  {state.contractors.map((c) => (
                    <option key={c.contractorId} value={c.contractorId}>
                      {c.name} · {c.operatingType === "joint_venture" ? "Joint venture" : c.operatingType}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
            <div className="sm:col-span-2">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_170px_1fr]">
                <Field label="Truck payload capacity" htmlFor="truck-capacity" error={formErrors.capacity} hint="Leave blank if unknown — checks will show 'Capacity data missing'.">
                  <input
                    id="truck-capacity"
                    type="number"
                    min={0}
                    step="any"
                    value={form.capacityValue}
                    onChange={(e) => {
                      const value = e.target.value;
                      setForm((p) => ({ ...p, capacityValue: value, capacityUnit: value === "" ? "" : p.capacityUnit }));
                    }}
                    className={cn("input", formErrors.capacity && "input-error")}
                    placeholder="e.g. 10"
                  />
                </Field>
                <Field label="Capacity unit" htmlFor="truck-capacity-unit">
                  <select
                    id="truck-capacity-unit"
                    value={form.capacityUnit}
                    onChange={(e) => setForm((p) => ({ ...p, capacityUnit: e.target.value as LoadUnit | "" }))}
                    disabled={form.capacityValue.trim() === ""}
                    className="select"
                  >
                    <option value="">Select unit…</option>
                    <option value="m3">m³</option>
                    <option value="tonne">tonne</option>
                    <option value="other">other</option>
                  </select>
                </Field>
                <Field label="E.g. reference" htmlFor="truck-capacity-note">
                  <div id="truck-capacity-note" className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] leading-4 text-amber-900">
                    Do <strong>not</strong> copy container values: Skip 8 m³, Trolley 1.1 m³, Wheel Bin 240 L.
                  </div>
                </Field>
              </div>
            </div>
            <Field label="Starting location label" htmlFor="truck-start-label" error={formErrors.startLocationLabel} required>
              <input
                id="truck-start-label"
                value={form.startLocationLabel}
                onChange={(e) => setForm((p) => ({ ...p, startLocationLabel: e.target.value }))}
                className={cn("input", formErrors.startLocationLabel && "input-error")}
                placeholder="F-8 Sector Depot (demo)"
              />
            </Field>
            <Field label="Dynamic deployment zone" htmlFor="truck-deploy" hint="Vehicles can be shifted across zones; this is not a permanent home zone.">
              <select
                id="truck-deploy"
                value={form.deployedZoneId}
                onChange={(e) => setForm((p) => ({ ...p, deployedZoneId: e.target.value }))}
                className="select"
              >
                <option value="">Unassigned pool</option>
                {state.zones.map((z) => (
                  <option key={z.zoneId} value={z.zoneId}>{z.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Start latitude" htmlFor="truck-lat" error={formErrors.startCoordinates}>
              <input
                id="truck-lat"
                inputMode="decimal"
                value={form.startLatitude}
                onChange={(e) => setForm((p) => ({ ...p, startLatitude: e.target.value }))}
                className={cn("input", formErrors.startCoordinates && "input-error")}
                placeholder="33.7095"
              />
            </Field>
            <Field label="Start longitude" htmlFor="truck-lng">
              <input
                id="truck-lng"
                inputMode="decimal"
                value={form.startLongitude}
                onChange={(e) => setForm((p) => ({ ...p, startLongitude: e.target.value }))}
                className={cn("input", formErrors.startCoordinates && "input-error")}
                placeholder="73.0430"
              />
            </Field>
            {!editingId ? (
              <Field label="Initial status" htmlFor="truck-initial-status" hint="Status can also be changed from the truck drawer.">
                <select
                  id="truck-initial-status"
                  value={form.initialAvailability}
                  onChange={(e) => setForm((p) => ({ ...p, initialAvailability: e.target.value as "available" | "maintenance" | "unavailable" }))}
                  className="select"
                >
                  <option value="available">Available</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="unavailable">Unavailable</option>
                </select>
              </Field>
            ) : null}
            <div className="flex items-end">
              <label className="flex w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-600">
                <input
                  type="checkbox"
                  checked={form.isSpare}
                  onChange={(e) => setForm((p) => ({ ...p, isSpare: e.target.checked }))}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-brand-600"
                />
                Registered spare vehicle
                <span className="ml-auto text-[10px] text-slate-400">Supports fleet backup</span>
              </label>
            </div>
          </div>
          <Field label="Maintenance / vehicle notes" htmlFor="truck-notes">
            <textarea
              id="truck-notes"
              rows={2}
              value={form.maintenanceNotes}
              onChange={(e) => setForm((p) => ({ ...p, maintenanceNotes: e.target.value }))}
              className="input resize-none"
              placeholder="Known faults, label confirmation notes, fleet reference…"
            />
          </Field>
          <FormInfo tone="amber">
            This demo does not implement contractor fines, payment forfeiture or contract billing. The 60% contract / 40%
            direct interview note has unclear coverage and is not used here.
          </FormInfo>
          <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1}>Save</button>
        </form>
      </Modal>
    </>
  );
}
