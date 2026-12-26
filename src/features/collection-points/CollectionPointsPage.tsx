import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowUpDown,
  Boxes,
  ChevronDown,
  ChevronUp,
  Clock,
  History,
  Info,
  MapPin,
  MapPinOff,
  Pencil,
  Plus,
  RotateCcw,
  Search,
} from "lucide-react";
import type { CollectionPoint, PointType, WasteContainer } from "../../types/domain";
import {
  archiveCollectionPoint,
  saveCollectionPoint,
  useDemoState,
  type CollectionPointInput,
  type ContainerInput,
} from "../../services/store";
import {
  containerSummary,
  getArea,
  getAssessmentForPoint,
  getCurrentUser,
  getPointContainers,
  getPointHistory,
  getPointVerifiedReports,
  getZone,
} from "../../services/derived";
import { useUi } from "../../app/ui-context";
import { PageHeader, RoleNotice } from "../../components/layout/PageHeader";
import { Button } from "../../components/ui/Button";
import { Badge, DemoBadge } from "../../components/ui/Badge";
import { EmptyState, IconButton, Segmented, StatCard } from "../../components/ui/Basic";
import { Drawer, Modal } from "../../components/ui/Overlay";
import { Field, FormError, FormInfo } from "../../components/ui/Form";
import { OperationalMap, LocationPicker, type MapMarker } from "../../components/maps/OperationalMap";
import { useToast } from "../../components/feedback/Toast";
import {
  containerCapacityLabels,
  containerTypeLabels,
  pointTypeLabels,
  pointTypeShortLabels,
  priorityLabels,
  reportStatusLabels,
  reportStatusTones,
  sensorLabels,
  stopStatusLabels,
  stopStatusTones,
  collectionOutcomeLabels,
  collectionOutcomeTones,
  roleLabels,
} from "../../utils/status";
import { formatDateTime, formatShortDate, formatTime } from "../../utils/format";
import { cn } from "../../utils/cn";
import { round } from "../../utils/validation";

type StatusFilter = "all" | CollectionPoint["operationalStatus"];
type SortKey = "pointCode" | "name" | "area" | "lastCollectedAt" | "operationalStatus";
type ViewMode = "split" | "list" | "map";

interface ContainerDraft {
  containerId?: string;
  containerType: WasteContainer["containerType"];
  capacityValue: number;
  capacityUnit: WasteContainer["capacityUnit"];
  sensorStatus: WasteContainer["sensorStatus"];
  containerStatus: WasteContainer["containerStatus"];
  notes: string | null;
}

interface PointForm {
  pointId?: string;
  pointCode: string;
  name: string;
  pointType: PointType;
  areaId: string;
  latitude: string;
  longitude: string;
  addressOrLandmark: string;
  operationalStatus: CollectionPoint["operationalStatus"];
  notes: string;
  containers: ContainerDraft[];
}

function defaultContainer(type: WasteContainer["containerType"], existing?: ContainerDraft): ContainerDraft {
  if (type === "skip") {
    return { containerType: type, capacityValue: 8, capacityUnit: "m3", sensorStatus: existing?.sensorStatus ?? "not_installed", containerStatus: existing?.containerStatus ?? "active", notes: existing?.notes ?? null };
  }
  if (type === "trolley") {
    return { containerType: type, capacityValue: 1.1, capacityUnit: "m3", sensorStatus: existing?.sensorStatus ?? "not_installed", containerStatus: existing?.containerStatus ?? "active", notes: existing?.notes ?? null };
  }
  if (type === "wheel_bin") {
    return { containerType: type, capacityValue: 240, capacityUnit: "litre", sensorStatus: existing?.sensorStatus ?? "not_installed", containerStatus: existing?.containerStatus ?? "active", notes: existing?.notes ?? null };
  }
  return { containerType: "other", capacityValue: 1, capacityUnit: "other", sensorStatus: existing?.sensorStatus ?? "not_installed", containerStatus: existing?.containerStatus ?? "active", notes: existing?.notes ?? null };
}

function emptyForm(points: CollectionPoint[]): PointForm {
  return {
    pointCode: `CP-NEW-${String(points.length + 1).padStart(2, "0")}`,
    name: "",
    pointType: "skip",
    areaId: "",
    latitude: "",
    longitude: "",
    addressOrLandmark: "",
    operationalStatus: "active",
    notes: "",
    containers: [defaultContainer("skip")],
  };
}

function statusTone(status: CollectionPoint["operationalStatus"]): "emerald" | "amber" | "red" | "slate" | "violet" | "blue" {
  if (status === "active") return "emerald";
  if (status === "needs_attention") return "amber";
  if (status === "under_review") return "violet";
  if (status === "inactive") return "slate";
  return "blue";
}

function statusLabel(status: CollectionPoint["operationalStatus"]): string {
  if (status === "needs_attention") return "Needs attention";
  if (status === "under_review") return "Under review";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function nextReviewLabel(point: CollectionPoint, priority: string | undefined): string {
  if (point.operationalStatus === "inactive") return "No review scheduled";
  if (!priority) return "Not assessed yet";
  if (priority === "high") return "Review now — high priority";
  if (priority === "medium") return "Review this shift";
  if (priority === "low") return "Routine review";
  return "Data required";
}

export default function CollectionPointsPage() {
  const state = useDemoState();
  const { zoneFilter, setZoneFilter } = useUi();
  const toast = useToast();
  const currentUser = getCurrentUser(state);
  const canManage = Boolean(currentUser && ["admin", "supervisor"].includes(currentUser.role));

  const [search, setSearch] = useState("");
  const [zoneId, setZoneId] = useState("all");
  const [areaId, setAreaId] = useState("all");
  const [typeFilter, setTypeFilter] = useState<"all" | PointType>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("pointCode");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PointForm>(() => emptyForm(state.collectionPoints));
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [archiveId, setArchiveId] = useState<string | null>(null);

  useEffect(() => {
    if (zoneFilter !== zoneId) setZoneId(zoneFilter);
    // Sync the local zone filter when the top-bar zone selector changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneFilter]);

  const changeZone = (value: string) => {
    setZoneId(value);
    setZoneFilter(value);
    setAreaId("all");
  };

  const resetFilters = () => {
    setSearch("");
    setAreaId("all");
    setTypeFilter("all");
    setStatusFilter("all");
    changeZone("all");
  };

  const areaOptions = useMemo(() => {
    return state.areas.filter((a) => zoneId === "all" || a.zoneId === zoneId);
  }, [state.areas, zoneId]);

  const enriched = useMemo(() => {
    return state.collectionPoints.map((point) => {
      const area = getArea(state, point.areaId);
      const zone = area ? getZone(state, area.zoneId) : null;
      const containers = getPointContainers(state, point.pointId);
      const assessment = getAssessmentForPoint(state, point.pointId);
      return { point, area, zone, containers, assessment };
    });
  }, [state]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enriched.filter(({ point, area, zone }) => {
      if (zoneId !== "all" && area?.zoneId !== zoneId) return false;
      if (areaId !== "all" && point.areaId !== areaId) return false;
      if (typeFilter !== "all" && point.pointType !== typeFilter) return false;
      if (statusFilter !== "all" && point.operationalStatus !== statusFilter) return false;
      if (q) {
        const haystack = `${point.name} ${point.pointCode} ${point.addressOrLandmark ?? ""} ${point.notes ?? ""} ${area?.name ?? ""} ${zone?.name ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    const dir = sortDir === "asc" ? 1 : -1;
    const value = (row: (typeof enriched)[number]): string | number => {
      if (sortKey === "pointCode") return row.point.pointCode.toLowerCase();
      if (sortKey === "name") return row.point.name.toLowerCase();
      if (sortKey === "area") return (row.area?.name ?? "zzz").toLowerCase();
      if (sortKey === "operationalStatus") return row.point.operationalStatus;
      return row.point.lastCollectedAt ? new Date(row.point.lastCollectedAt).getTime() : -1;
    };
    return [...list].sort((a, b) => {
      const av = value(a);
      const bv = value(b);
      if (sortKey === "lastCollectedAt") {
        const aNull = a.point.lastCollectedAt === null;
        const bNull = b.point.lastCollectedAt === null;
        if (aNull && bNull) return a.point.name.localeCompare(b.point.name);
        if (aNull) return 1;
        if (bNull) return -1;
      }
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return a.point.name.localeCompare(b.point.name);
    });
  }, [enriched, search, zoneId, areaId, typeFilter, statusFilter, sortKey, sortDir]);

  const kpis = useMemo(() => {
    const total = state.collectionPoints.length;
    const active = state.collectionPoints.filter((p) => p.operationalStatus === "active").length;
    const attention = state.collectionPoints.filter((p) => p.operationalStatus === "needs_attention").length;
    const inactive = state.collectionPoints.filter((p) => p.operationalStatus === "inactive").length;
    return { total, active, attention, inactive };
  }, [state.collectionPoints]);

  const selected = useMemo(
    () => (selectedId ? enriched.find((e) => e.point.pointId === selectedId) ?? null : null),
    [enriched, selectedId],
  );

  const markers = useMemo<MapMarker[]>(
    () =>
      filtered
        .filter(({ point }) => point.latitude !== null && point.longitude !== null)
        .map(({ point, area, zone, containers }) => ({
          id: point.pointId,
          latitude: point.latitude as number,
          longitude: point.longitude as number,
          label: point.pointCode.replace(/^CP-/, ""),
          title: point.name,
          sublabel: `${point.pointCode} · ${area?.name ?? "Unassigned area"} · ${containers.length} container${containers.length === 1 ? "" : "s"}`,
          variant: "point",
          color: point.operationalStatus === "inactive" ? "#94a3b8" : zone?.displayColor ?? "#0d9488",
          kind: "point",
          selected: point.pointId === selectedId,
        })),
    [filtered, selectedId],
  );
  const filteredSignature = markers.map((m) => `${m.id}:${m.latitude}:${m.longitude}`).join("|") + `|${zoneId}|${areaId}`;

  const openPoint = (id: string) => {
    setSelectedId(id);
    setDrawerOpen(true);
  };

  const openAdd = () => {
    if (!canManage) return;
    setEditingId(null);
    setForm(emptyForm(state.collectionPoints));
    setFormErrors({});
    setFormOpen(true);
  };

  const openEdit = (point: CollectionPoint) => {
    if (!canManage) return;
    const containers = getPointContainers(state, point.pointId);
    setEditingId(point.pointId);
    setForm({
      pointId: point.pointId,
      pointCode: point.pointCode,
      name: point.name,
      pointType: point.pointType,
      areaId: point.areaId ?? "",
      latitude: point.latitude !== null ? String(point.latitude) : "",
      longitude: point.longitude !== null ? String(point.longitude) : "",
      addressOrLandmark: point.addressOrLandmark ?? "",
      operationalStatus: point.operationalStatus,
      notes: point.notes ?? "",
      containers: containers.map((c) => ({
        containerId: c.containerId,
        containerType: c.containerType,
        capacityValue: c.capacityValue,
        capacityUnit: c.capacityUnit,
        sensorStatus: c.sensorStatus,
        containerStatus: c.containerStatus,
        notes: c.notes,
      })),
    });
    setFormErrors({});
    setFormOpen(true);
  };

  const handleSave = () => {
    const errors: Record<string, string> = {};
    if (!form.pointCode.trim()) errors.pointCode = "Point code is required.";
    if (form.name.trim().length < 3) errors.name = "Enter a collection point name.";
    if (!form.areaId) errors.areaId = "Assign an area.";
    if (!form.addressOrLandmark.trim()) errors.addressOrLandmark = "Add an address or landmark.";
    const lat = form.latitude.trim() === "" ? null : Number(form.latitude);
    const lng = form.longitude.trim() === "" ? null : Number(form.longitude);
    if ((lat === null) !== (lng === null)) errors.coordinates = "Enter both latitude and longitude, or leave both blank.";
    else if (lat !== null && lng !== null) {
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) errors.coordinates = "Latitude must be between -90 and 90.";
      else if (!Number.isFinite(lng) || lng < -180 || lng > 180) errors.coordinates = "Longitude must be between -180 and 180.";
    }
    form.containers.forEach((c, i) => {
      if (!Number.isFinite(c.capacityValue) || c.capacityValue <= 0) {
        errors[`container-${i}`] = "Capacity must be greater than zero.";
      }
    });
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const payload: CollectionPointInput = {
      pointId: form.pointId,
      pointCode: form.pointCode.trim().toUpperCase(),
      name: form.name.trim(),
      pointType: form.pointType,
      areaId: form.areaId || null,
      latitude: lat,
      longitude: lng,
      addressOrLandmark: form.addressOrLandmark.trim(),
      operationalStatus: form.operationalStatus,
      notes: form.notes.trim(),
      containers: form.containers.map<ContainerInput>((c) => ({
        containerId: c.containerId,
        containerType: c.containerType,
        capacityValue: round(c.capacityValue, 3),
        capacityUnit: c.capacityUnit,
        sensorStatus: c.sensorStatus,
        containerStatus: c.containerStatus,
        notes: c.notes,
      })),
    };
    try {
      const id = saveCollectionPoint(payload);
      setFormOpen(false);
      setSelectedId(id);
      setDrawerOpen(true);
      toast.success(editingId ? "Collection point updated" : "Collection point added", `${payload.pointCode} · ${payload.name} saved to local demo storage.`);
    } catch (error) {
      setFormErrors({ form: error instanceof Error ? error.message : "Could not save the collection point." });
    }
  };

  const handleArchive = () => {
    if (!archiveId) return;
    try {
      archiveCollectionPoint(archiveId);
      toast.success("Collection point archived", "Status set to Inactive. History is kept and the point is excluded from priority estimates.");
      setArchiveId(null);
      if (selectedId === archiveId) setSelectedId(null);
    } catch (error) {
      toast.error("Cannot archive point", error instanceof Error ? error.message : "Try again.");
    }
  };

  const updateContainer = (index: number, patch: Partial<ContainerDraft>) => {
    setForm((prev) => ({
      ...prev,
      containers: prev.containers.map((c, i) => (i === index ? { ...c, ...patch } : c)),
    }));
  };

  const changeContainerType = (index: number, type: WasteContainer["containerType"]) => {
    setForm((prev) => ({
      ...prev,
      containers: prev.containers.map((c, i) => (i === index ? { ...defaultContainer(type, { ...c, containerType: type }) } : c)),
    }));
  };

  const typeOptions = Object.entries(pointTypeLabels) as Array<[PointType, string]>;
  const statusOptions: Array<[StatusFilter, string]> = [
    ["all", "All statuses"],
    ["active", "Active"],
    ["needs_attention", "Needs attention"],
    ["under_review", "Under review"],
    ["inactive", "Inactive"],
  ];

  const sortHeader = (key: SortKey, label: string, className?: string) => (
    <th scope="col" className={cn("table-head px-3 py-2.5 text-left", className)}>
      <button
        type="button"
        onClick={() => {
          if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
          else {
            setSortKey(key);
            setSortDir(key === "lastCollectedAt" ? "desc" : "asc");
          }
        }}
        className="inline-flex items-center gap-1 rounded text-[10px] font-semibold uppercase tracking-[0.07em] text-slate-500 transition hover:text-ink-900"
        aria-label={`Sort by ${label}`}
      >
        {label}
        {sortKey === key ? (
          sortDir === "asc" ? (
            <ChevronUp size={12} aria-hidden="true" />
          ) : (
            <ChevronDown size={12} aria-hidden="true" />
          )
        ) : (
          <ArrowUpDown size={11} className="text-slate-300" aria-hidden="true" />
        )}
      </button>
    </th>
  );

  const filtersActive =
    search.trim() !== "" || zoneId !== "all" || areaId !== "all" || typeFilter !== "all" || statusFilter !== "all";
  const tabsForView: Array<{ value: ViewMode; label: string }> = [
    { value: "split", label: "Split" },
    { value: "list", label: "List" },
    { value: "map", label: "Map" },
  ];

  return (
    <>
      <PageHeader
        moduleNo="02"
        title="Collection Points"
        description="Register collection points, inspect container details, review history and place demo pins for Islamabad operations."
        meta={<DemoBadge />}
        actions={
          <>
            <Button variant="secondary" icon={RotateCcw} onClick={resetFilters} disabled={!filtersActive}>
              Reset filters
            </Button>
            <Button variant="primary" icon={Plus} onClick={openAdd} disabled={!canManage} title={!canManage ? "Only administrators and supervisors can add points" : undefined}>
              Add Collection Point
            </Button>
          </>
        }
      />

      {!canManage ? (
        <RoleNotice>
          <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            You are viewing as {roleLabels[currentUser?.role ?? "resident"]}. The registry is read-only for this role —
            adding, editing and archiving need an administrator or supervisor.
          </span>
        </RoleNotice>
      ) : null}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Total points" value={kpis.total} hint="Demo registry · sample coordinates" icon={MapPin} tone="teal" onClick={() => { setStatusFilter("all"); setZoneFilter("all"); setZoneId("all"); }} />
        <StatCard label="Active" value={kpis.active} hint="Open for collection" icon={Boxes} tone="emerald" onClick={() => setStatusFilter("active")} />
        <StatCard label="Needs attention" value={kpis.attention} hint="Overflow, dumping or access issues" icon={AlertTriangle} tone="amber" onClick={() => setStatusFilter("needs_attention")} />
        <StatCard label="Inactive" value={kpis.inactive} hint="Removed or archived from service" icon={Archive} tone="slate" onClick={() => setStatusFilter("inactive")} />
      </div>

      {/* Filter toolbar */}
      <div className="card mb-4 flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-[190px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search point, code, area or landmark…"
            aria-label="Search collection points"
            className="input input-sm h-9 pl-9"
          />
        </div>
        <select value={zoneId} onChange={(e) => changeZone(e.target.value)} aria-label="Filter by zone" className="select select-sm h-9 w-auto min-w-[122px] font-medium">
          <option value="all">All zones</option>
          {state.zones.map((z) => (
            <option key={z.zoneId} value={z.zoneId}>{z.name}</option>
          ))}
        </select>
        <select value={areaId} onChange={(e) => setAreaId(e.target.value)} aria-label="Filter by area" className="select select-sm h-9 w-auto min-w-[118px] font-medium">
          <option value="all">All areas</option>
          {areaOptions.map((a) => (
            <option key={a.areaId} value={a.areaId}>{a.name}</option>
          ))}
        </select>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as "all" | PointType)} aria-label="Filter by point type" className="select select-sm h-9 w-auto min-w-[134px] font-medium">
          <option value="all">All point types</option>
          {typeOptions.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} aria-label="Filter by status" className="select select-sm h-9 w-auto min-w-[128px] font-medium">
          {statusOptions.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>

      <div className={cn("grid gap-4", viewMode === "split" && "xl:grid-cols-[1.18fr_0.82fr]")}>
        {viewMode !== "map" ? (
          <section className={cn("card flex flex-col overflow-hidden", viewMode === "split" ? "h-[530px]" : "max-h-[660px]")}>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div>
                <h2 className="text-sm font-extrabold text-ink-950">Registry list</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Showing <span className="font-semibold text-slate-700">{filtered.length}</span> of {state.collectionPoints.length} demo points
                </p>
              </div>
              <Segmented options={tabsForView} value={viewMode} onChange={setViewMode} size="sm" ariaLabel="Collection point view" />
            </div>
            {filtered.length === 0 ? (
              <div className="flex flex-1 items-center justify-center p-5">
                <EmptyState
                  icon={MapPinOff}
                  title="No collection points match these filters"
                  text="Clear one or more filters to see the demo registry again."
                  action={<Button variant="secondary" size="sm" icon={RotateCcw} onClick={resetFilters}>Reset filters</Button>}
                />
              </div>
            ) : (
              <div className="scroll-thin min-h-0 flex-1 overflow-auto">
                <table className="w-full border-collapse text-left">
                  <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
                    <tr>
                      {sortHeader("name", "Collection point")}
                      {sortHeader("area", "Area")}
                      <th scope="col" className="table-head px-3 py-2.5 text-left">Type</th>
                      {sortHeader("lastCollectedAt", "Last pickup")}
                      {sortHeader("operationalStatus", "Status")}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map(({ point, area, zone, containers }) => {
                      const isSelected = point.pointId === selectedId;
                      return (
                        <tr
                          key={point.pointId}
                          onClick={() => openPoint(point.pointId)}
                          className={cn(
                            "table-row-hover cursor-pointer",
                            isSelected && "bg-brand-50/50 hover:bg-brand-50/70",
                          )}
                        >
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openPoint(point.pointId);
                              }}
                              className="block max-w-full text-left"
                            >
                              <span className="block truncate text-xs font-bold text-ink-950 hover:text-brand-700">{point.name}</span>
                              <span className="mt-0.5 flex items-center gap-1.5 text-[10px] font-medium text-slate-500">
                                <span className="font-mono">{point.pointCode}</span>
                                <span className="text-slate-300">·</span>
                                <span className="truncate">{containerSummary(point, containers)}</span>
                              </span>
                            </button>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="block truncate text-[11.5px] font-semibold text-slate-700">{area?.name ?? "Unassigned"}</span>
                            <span className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-500">
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: zone?.displayColor ?? "#94a3b8" }} aria-hidden="true" />
                              <span className="truncate">{zone?.name ?? "No zone"}</span>
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="text-[11.5px] font-medium text-slate-600">{pointTypeShortLabels[point.pointType]}</span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5">
                            {point.lastCollectedAt ? (
                              <>
                                <span className="block text-[11.5px] font-semibold text-slate-700">{formatShortDate(point.lastCollectedAt)}</span>
                                <span className="mt-0.5 block text-[10px] text-slate-500">{formatTime(point.lastCollectedAt)}</span>
                              </>
                            ) : (
                              <span className="text-[11px] font-medium text-amber-700">No record</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge tone={statusTone(point.operationalStatus)} dot className="!px-2 !py-0.5 !text-[10px]">
                              {statusLabel(point.operationalStatus)}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-[11px] text-slate-500">
              <span>Click a row or map pin to open point details.</span>
              <span className="hidden sm:inline">Sorted by {sortKey === "lastCollectedAt" ? "last pickup" : sortKey.replace(/([A-Z])/g, " $1").toLowerCase()} · {sortDir === "asc" ? "ascending" : "descending"}</span>
            </div>
          </section>
        ) : null}

        {viewMode !== "list" ? (
          <section className={cn("card flex flex-col overflow-hidden", viewMode === "split" ? "h-[530px]" : "h-[600px]")}>
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div>
                <h2 className="text-sm font-extrabold text-ink-950">Point map</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">OpenStreetMap base · pins are demo positions</p>
              </div>
              <Badge tone="amber" dot className="!text-[10px]">DEMO PINS</Badge>
            </div>
            <div className="relative min-h-0 flex-1 p-3">
              <OperationalMap
                markers={markers}
                height="100%"
                fitKey={filteredSignature}
                selectedMarkerId={selectedId}
                onMarkerClick={(id) => openPoint(id)}
                emptyMessage={
                  <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4 text-center shadow-sm">
                    <MapPinOff size={20} className="mx-auto text-slate-400" aria-hidden="true" />
                    <p className="mt-2 text-xs font-bold text-ink-950">No mapped points for this filter</p>
                    <p className="mt-1 text-[11px] text-slate-500">Reset filters or add a point with a demo pin.</p>
                  </div>
                }
              />
              <div className="pointer-events-none absolute left-6 top-6 z-[500] max-w-[210px] rounded-xl border border-slate-200/80 bg-white/90 px-2.5 py-1.5 text-[10px] leading-4 text-slate-600 shadow-sm backdrop-blur-sm">
                <span className="font-bold text-ink-900">{markers.length}</span> mapped of {filtered.length} filtered points
                {filtered.length - markers.length > 0 ? ` · ${filtered.length - markers.length} without coordinates` : ""}
              </div>
            </div>
          </section>
        ) : null}
      </div>

      {/* Selected point details drawer */}
      <Drawer
        open={drawerOpen && Boolean(selected)}
        onClose={() => setDrawerOpen(false)}
        title={selected?.point.name ?? "Collection point"}
        subtitle={selected ? `${selected.point.pointCode} · ${selected.area?.name ?? "Unassigned area"} · ${selected.zone?.name ?? "No zone"}` : undefined}
        icon={<MapPin size={18} aria-hidden="true" />}
        footer={
          selected ? (
            <>
              {canManage && selected.point.operationalStatus !== "inactive" ? (
                <Button variant="outlineDanger" icon={Archive} onClick={() => setArchiveId(selected.point.pointId)}>
                  Archive
                </Button>
              ) : null}
              <Button variant="secondary" onClick={() => setDrawerOpen(false)}>Close</Button>
              <Button variant="primary" icon={Pencil} onClick={() => openEdit(selected.point)} disabled={!canManage}>
                Edit point
              </Button>
            </>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={statusTone(selected.point.operationalStatus)} dot>{statusLabel(selected.point.operationalStatus)}</Badge>
              <Badge tone="teal">{pointTypeLabels[selected.point.pointType]}</Badge>
              {selected.assessment ? (
                <Badge tone={selected.assessment.priorityLevel === "high" ? "red" : selected.assessment.priorityLevel === "medium" ? "amber" : selected.assessment.priorityLevel === "low" ? "blue" : "slate"} icon={AlertTriangle}>
                  {priorityLabels[selected.assessment.priorityLevel]} priority
                </Badge>
              ) : null}
            </div>

            <div className="relative overflow-hidden rounded-2xl border border-slate-200">
              <OperationalMap
                markers={[
                  {
                    id: selected.point.pointId,
                    latitude: selected.point.latitude ?? 0,
                    longitude: selected.point.longitude ?? 0,
                    label: selected.point.pointCode.replace(/^CP-/, ""),
                    title: selected.point.name,
                    variant: "point",
                    color: selected.zone?.displayColor ?? "#0d9488",
                    selected: true,
                  },
                ]}
                height={180}
                center={
                  selected.point.latitude !== null && selected.point.longitude !== null
                    ? [selected.point.latitude, selected.point.longitude]
                    : [33.6844, 73.0479]
                }
                zoom={selected.point.latitude !== null ? 14 : 11}
                fitToMarkers={selected.point.latitude !== null && selected.point.longitude !== null}
                fitKey={selected.point.pointId}
              />
              <span className="pointer-events-none absolute left-2.5 top-2.5 z-[500] rounded-full bg-ink-950/75 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide text-white">
                Demo pin
              </span>
            </div>
            {selected.point.latitude === null || selected.point.longitude === null ? (
              <FormInfo tone="amber">
                Coordinates pending. Exact coordinates were requested from CDA and were not supplied with the project documents.
              </FormInfo>
            ) : (
              <p className="-mt-1 text-[10px] text-slate-400">
                Demo coordinates: {selected.point.latitude.toFixed(4)}, {selected.point.longitude.toFixed(4)} — not an official CDA record.
              </p>
            )}

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Area &amp; zone</dt>
                <dd className="mt-1 font-semibold text-ink-900">{selected.area?.name ?? "Unassigned"}</dd>
                <dd className="mt-0.5 text-[11px] text-slate-500">{selected.zone?.name ?? "No zone mapping"}</dd>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Next review</dt>
                <dd className="mt-1 font-semibold text-ink-900">{nextReviewLabel(selected.point, selected.assessment?.priorityLevel)}</dd>
                <dd className="mt-0.5 text-[11px] text-slate-500">Derived from demo priority estimate</dd>
              </div>
              <div className="col-span-2 rounded-xl bg-slate-50 px-3 py-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Address / landmark</dt>
                <dd className="mt-1 font-medium text-slate-700">{selected.point.addressOrLandmark ?? "Not recorded"}</dd>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Last collection</dt>
                <dd className="mt-1 font-semibold text-ink-900">{selected.point.lastCollectedAt ? formatDateTime(selected.point.lastCollectedAt) : "No pickup on record"}</dd>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Verified reports</dt>
                <dd className="mt-1 font-semibold text-ink-900">{getPointVerifiedReports(state, selected.point.pointId).length} verified</dd>
                <dd className="mt-0.5 text-[11px] text-slate-500">Only verified reports affect priority</dd>
              </div>
            </dl>

            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                  <Boxes size={13} aria-hidden="true" />
                  Containers
                </h3>
                <span className="text-[10px] text-slate-400">{selected.containers.length} installed</span>
              </div>
              {selected.containers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">
                  No container installed at this point. Load estimates will need a field check.
                </div>
              ) : (
                <ul className="space-y-2">
                  {selected.containers.map((c) => (
                    <li key={c.containerId} className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ink-950">{containerTypeLabels[c.containerType]}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Capacity: <span className="font-semibold text-slate-700">{c.capacityValue} {c.capacityUnit === "m3" ? "m³" : c.capacityUnit === "litre" ? "L" : "units"}</span>
                          {c.containerType !== "other" ? ` · reference ${containerCapacityLabels[c.containerType]}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <Badge tone="slate" dot>Sensor: {sensorLabels[c.sensorStatus]}</Badge>
                        <span className="text-[10px] font-medium capitalize text-slate-500">{c.containerStatus}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-[11px] leading-4 text-amber-900">
                <Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  Container capacities are CDA interview reference values — Skip 8 m³, Trolley 1.1 m³, Wheel Bin 240 L.
                  They are <strong>not</strong> truck payload capacities. Smart sensors are not installed today.
                </span>
              </div>
            </section>

            {selected.point.notes ? (
              <section>
                <h3 className="mb-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-500">Notes</h3>
                <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-600">{selected.point.notes}</p>
              </section>
            ) : null}

            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                <History size={13} aria-hidden="true" />
                Collection history
              </h3>
              {(() => {
                const history = getPointHistory(state, selected.point.pointId);
                if (history.length === 0) {
                  return (
                    <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-xs text-slate-500">
                      No driver collection records for this point yet.
                    </p>
                  );
                }
                return (
                  <ul className="space-y-2">
                    {history.slice(0, 5).map((row) => (
                      <li key={row.record.collectionRecordId} className="rounded-xl border border-slate-200 px-3 py-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[11.5px] font-bold text-ink-950">{row.taskReference} · {row.driverName}</p>
                            <p className="mt-0.5 text-[10.5px] text-slate-500">{formatDateTime(row.recordedAt)} · {row.truckCode}</p>
                          </div>
                          <Badge tone={collectionOutcomeTones[row.outcome]} className="!px-2 !py-0.5 !text-[10px]">
                            {collectionOutcomeLabels[row.outcome]}
                          </Badge>
                        </div>
                        {row.record.notes ? <p className="mt-1.5 text-[11px] leading-4 text-slate-500">{row.record.notes}</p> : null}
                      </li>
                    ))}
                  </ul>
                );
              })()}
            </section>

            {(() => {
              const reports = getPointVerifiedReports(state, selected.point.pointId);
              if (reports.length === 0) return null;
              return (
                <section>
                  <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-500">Verified resident reports</h3>
                  <ul className="space-y-1.5">
                    {reports.slice(0, 4).map((r) => (
                      <li key={r.reportId} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px]">
                        <span className="min-w-0 truncate text-slate-600">{r.description}</span>
                        <Badge tone={reportStatusTones[r.reportStatus]} className="!px-2 !py-0.5 !text-[10px]">{reportStatusLabels[r.reportStatus]}</Badge>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })()}

            {!canManage ? (
              <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] leading-4 text-slate-500">
                <Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                View only. Editing and archiving need an administrator or supervisor role.
              </div>
            ) : null}
          </div>
        ) : null}
      </Drawer>

      {/* Add / edit modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? "Edit collection point" : "Add collection point"}
        description="Changes are saved to local demo storage. Coordinates are demo pins, not official CDA records."
        size="lg"
        icon={<MapPin size={18} aria-hidden="true" />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button variant="primary" icon={MapPin} onClick={handleSave}>
              {editingId ? "Save changes" : "Add point"}
            </Button>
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
            <Field label="Point code" htmlFor="point-code" error={formErrors.pointCode} required>
              <input
                id="point-code"
                value={form.pointCode}
                onChange={(e) => setForm((p) => ({ ...p, pointCode: e.target.value }))}
                className={cn("input", formErrors.pointCode && "input-error")}
                placeholder="CP-F6-01"
              />
            </Field>
            <Field label="Point name" htmlFor="point-name" error={formErrors.name} required>
              <input
                id="point-name"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                className={cn("input", formErrors.name && "input-error")}
                placeholder="e.g. F-6 Markaz Skip Bay"
              />
            </Field>
            <Field label="Point type" htmlFor="point-type" required>
              <select
                id="point-type"
                value={form.pointType}
                onChange={(e) => setForm((p) => ({ ...p, pointType: e.target.value as PointType }))}
                className="select"
              >
                {typeOptions.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </Field>
            <Field label="Operational status" htmlFor="point-status" required>
              <select
                id="point-status"
                value={form.operationalStatus}
                onChange={(e) => setForm((p) => ({ ...p, operationalStatus: e.target.value as CollectionPoint["operationalStatus"] }))}
                className="select"
              >
                <option value="active">Active</option>
                <option value="needs_attention">Needs attention</option>
                <option value="under_review">Under review</option>
                <option value="inactive">Inactive</option>
              </select>
            </Field>
            <Field label="Area / sector" htmlFor="point-area" error={formErrors.areaId} required hint="The zone is derived from the selected area.">
              <select
                id="point-area"
                value={form.areaId}
                onChange={(e) => setForm((p) => ({ ...p, areaId: e.target.value }))}
                className={cn("select", formErrors.areaId && "input-error")}
              >
                <option value="">Select an area…</option>
                {state.areas.map((a) => {
                  const zone = getZone(state, a.zoneId);
                  return (
                    <option key={a.areaId} value={a.areaId}>
                      {a.name} {zone ? `· ${zone.name}` : "· zone unassigned"}
                    </option>
                  );
                })}
              </select>
            </Field>
            <Field label="Address / landmark" htmlFor="point-address" error={formErrors.addressOrLandmark} required>
              <input
                id="point-address"
                value={form.addressOrLandmark}
                onChange={(e) => setForm((p) => ({ ...p, addressOrLandmark: e.target.value }))}
                className={cn("input", formErrors.addressOrLandmark && "input-error")}
                placeholder="Street, market or landmark"
              />
            </Field>
            <Field label="Latitude" htmlFor="point-lat" error={formErrors.coordinates}>
              <input
                id="point-lat"
                inputMode="decimal"
                value={form.latitude}
                onChange={(e) => setForm((p) => ({ ...p, latitude: e.target.value }))}
                className={cn("input", formErrors.coordinates && "input-error")}
                placeholder="33.7295 (optional)"
              />
            </Field>
            <Field label="Longitude" htmlFor="point-lng">
              <input
                id="point-lng"
                inputMode="decimal"
                value={form.longitude}
                onChange={(e) => setForm((p) => ({ ...p, longitude: e.target.value }))}
                className={cn("input", formErrors.coordinates && "input-error")}
                placeholder="73.0785 (optional)"
              />
            </Field>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="label !mb-0">Demo map pin</span>
              {(form.latitude || form.longitude) ? (
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, latitude: "", longitude: "" }))}
                  className="text-[11px] font-semibold text-slate-500 hover:text-ink-900"
                >
                  Clear pin
                </button>
              ) : null}
            </div>
            <LocationPicker
              value={{
                latitude: form.latitude.trim() !== "" && Number.isFinite(Number(form.latitude)) ? Number(form.latitude) : null,
                longitude: form.longitude.trim() !== "" && Number.isFinite(Number(form.longitude)) ? Number(form.longitude) : null,
              }}
              onChange={(value) =>
                setForm((p) => ({
                  ...p,
                  latitude: value.latitude !== null ? String(value.latitude) : "",
                  longitude: value.longitude !== null ? String(value.longitude) : "",
                }))
              }
              height={170}
            />
            <p className="mt-1.5 text-[11px] leading-4 text-slate-500">
              Click the map or drag the pin. Demo coordinates only — exact CDA collection-point coordinates were not supplied.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-ink-950">Containers at this point</p>
                <p className="mt-0.5 text-[11px] text-slate-500">Container capacity is separate from truck payload capacity.</p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                icon={Plus}
                onClick={() => setForm((p) => ({ ...p, containers: [...p.containers, defaultContainer("wheel_bin")] }))}
              >
                Add container
              </Button>
            </div>
            {form.containers.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-white px-3 py-3 text-center text-[11px] text-slate-500">
                No container. This is valid for open-dumping hotspots and door-to-door areas.
              </p>
            ) : (
              <div className="space-y-2.5">
                {form.containers.map((c, i) => (
                  <div key={i} className="rounded-xl border border-slate-200 bg-white p-2.5">
                    <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-12">
                      <div className="col-span-2 sm:col-span-4">
                        <label htmlFor={`container-type-${i}`} className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-400">Type</label>
                        <select
                          id={`container-type-${i}`}
                          value={c.containerType}
                          onChange={(e) => changeContainerType(i, e.target.value as WasteContainer["containerType"])}
                          className="select input-sm w-full"
                        >
                          <option value="skip">Garbage Skip (8 m³)</option>
                          <option value="trolley">Garbage Trolley (1.1 m³)</option>
                          <option value="wheel_bin">Wheel Bin (240 L)</option>
                          <option value="other">Other container</option>
                        </select>
                      </div>
                      <div className="col-span-1 sm:col-span-2">
                        <label htmlFor={`container-cap-${i}`} className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-400">Capacity</label>
                        <input
                          id={`container-cap-${i}`}
                          type="number"
                          min={0}
                          step="any"
                          value={Number.isFinite(c.capacityValue) ? c.capacityValue : ""}
                          onChange={(e) => updateContainer(i, { capacityValue: e.target.value === "" ? 0 : Number(e.target.value) })}
                          className={cn("input input-sm", formErrors[`container-${i}`] && "input-error")}
                        />
                      </div>
                      <div className="col-span-1 sm:col-span-2">
                        <label htmlFor={`container-unit-${i}`} className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-400">Unit</label>
                        <select
                          id={`container-unit-${i}`}
                          value={c.capacityUnit}
                          onChange={(e) => updateContainer(i, { capacityUnit: e.target.value as WasteContainer["capacityUnit"] })}
                          className="select input-sm w-full"
                        >
                          <option value="m3">m³</option>
                          <option value="litre">Litres</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                      <div className="col-span-2 sm:col-span-3">
                        <label htmlFor={`container-sensor-${i}`} className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-400">Sensor state</label>
                        <select
                          id={`container-sensor-${i}`}
                          value={c.sensorStatus}
                          onChange={(e) => updateContainer(i, { sensorStatus: e.target.value as WasteContainer["sensorStatus"] })}
                          className="select input-sm w-full"
                        >
                          <option value="not_installed">Not installed</option>
                          <option value="planned">Planned</option>
                          <option value="connected">Connected (demo only)</option>
                        </select>
                      </div>
                      <div className="col-span-2 flex justify-end sm:col-span-1">
                        <IconButton
                          icon={Archive}
                          label="Remove container"
                          variant="danger"
                          size="sm"
                          className="!h-8 !w-8 border border-slate-200"
                          onClick={() => setForm((p) => ({ ...p, containers: p.containers.filter((_, idx) => idx !== i) }))}
                        />
                      </div>
                    </div>
                    {formErrors[`container-${i}`] ? (
                      <p role="alert" className="mt-1.5 text-[11px] font-medium text-red-600">{formErrors[`container-${i}`]}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
            <p className="mt-2 text-[10px] leading-4 text-slate-500">
              Interview reference values: Skip 8 m³ · Trolley 1.1 m³ · Wheel Bin 240 L. Sensors default to “Not installed” —
              no live bin sensors exist in the current CDA context.
            </p>
          </div>

          <Field label="Notes" htmlFor="point-notes">
            <textarea
              id="point-notes"
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              className="input resize-none"
              placeholder="Access constraints, fill pattern, verification notes…"
            />
          </Field>
          <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1}>Save</button>
        </form>
      </Modal>

      {/* Archive confirm */}
      <Modal
        open={Boolean(archiveId)}
        onClose={() => setArchiveId(null)}
        title="Archive collection point?"
        description="The point is set to Inactive. It stays in history and reports, but is removed from priority estimates and new task suggestions."
        size="sm"
        icon={<AlertTriangle size={18} aria-hidden="true" />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setArchiveId(null)}>Cancel</Button>
            <Button variant="danger" icon={Archive} onClick={handleArchive}>Archive point</Button>
          </>
        }
      >
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-3 text-xs leading-5 text-amber-900">
          Points used by an open pending, assigned or in-progress task cannot be archived. Remove them from the task first.
        </div>
      </Modal>
    </>
  );
}
