import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  ChevronRight,
  Info,
  Layers3,
  MapPin,
  Pencil,
  Plus,
  Search,
  Truck,
} from "lucide-react";
import type { Area, Truck as TruckType, Zone } from "../../types/domain";
import { deployTruckToZone, saveArea, saveZone, useDemoState, type AreaInput, type ZoneInput } from "../../services/store";
import {
  getArea,
  getCurrentUser,
  getZone,
  getTruckOwnerType,
} from "../../services/derived";
import { useUi } from "../../app/ui-context";
import { PageHeader, RoleNotice } from "../../components/layout/PageHeader";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { EmptyState, Segmented } from "../../components/ui/Basic";
import { Modal } from "../../components/ui/Overlay";
import { Field, FormError, FormInfo } from "../../components/ui/Form";
import { OperationalMap, type MapMarker, type MapOverlayCircle } from "../../components/maps/OperationalMap";
import { useToast } from "../../components/feedback/Toast";
import { areaTypeLabels, availabilityLabels, availabilityTones, ownerLabels, roleLabels } from "../../utils/status";
import { cn } from "../../utils/cn";

const ZONE_PALETTE = ["#14B8A6", "#F59E0B", "#3B82F6", "#8B5CF6", "#EC4899", "#10B981", "#06B6D4", "#F97316"];

const SOURCE_NOTES: Array<{ note: string; context: string }> = [
  {
    note: "“I-11/1 | Transport Cell → [25] | (650 Tons)”",
    context: "Meaning is not defined in the transcription. Not treated as a verified capacity, fleet count or service level.",
  },
  {
    note: "“JV / Transport Cell G-8 Markaz | 59 08, 14, 18 (or G-8, G-14, G-18)”",
    context: "Grouping and numbers are unclear. Only the existence of G-8 Markaz is used as a demo label.",
  },
  {
    note: "“Pak Altas / Atlas | Transport Cell Tramiri/Tramri → [3-4]”",
    context: "Operator spelling, place spelling and the number range need confirmation. Not used in planning.",
  },
  {
    note: "“18,600 g r v w”",
    context: "Shorthand could not be interpreted. Not displayed on end-user screens and not used in any calculation.",
  },
  {
    note: "“Basket / Backet / Bucket” vehicle naming",
    context: "Kept as one configurable vehicle type: “Basket / Bucket Truck”.",
  },
  {
    note: "“Tramiri / Tramri” and “60% contract / 40% direct”",
    context: "Spelling and coverage of the 60/40 note are unclear. Neither is treated as an official fact.",
  },
];

interface AreaForm {
  areaId?: string;
  name: string;
  areaCode: string;
  areaType: Area["areaType"];
  zoneId: string;
  notes: string;
  isActive: boolean;
}

interface ZoneForm {
  zoneId: string;
  name: string;
  zoneCode: string;
  description: string;
  displayColor: string;
  isActive: boolean;
}

export default function AreaManagementPage() {
  const state = useDemoState();
  const { zoneFilter, setZoneFilter } = useUi();
  const toast = useToast();
  const currentUser = getCurrentUser(state);
  const canManage = Boolean(currentUser && ["admin", "supervisor"].includes(currentUser.role));
  const isAdmin = currentUser?.role === "admin";

  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const [areaModalOpen, setAreaModalOpen] = useState(false);
  const [areaForm, setAreaForm] = useState<AreaForm>({
    name: "",
    areaCode: "",
    areaType: "sector",
    zoneId: "",
    notes: "",
    isActive: true,
  });
  const [areaPointIds, setAreaPointIds] = useState<string[]>([]);
  const [areaErrors, setAreaErrors] = useState<Record<string, string>>({});

  const [zoneModalOpen, setZoneModalOpen] = useState(false);
  const [zoneForm, setZoneForm] = useState<ZoneForm>({
    zoneId: "",
    name: "",
    zoneCode: "",
    description: "",
    displayColor: ZONE_PALETTE[0],
    isActive: true,
  });
  const [zoneErrors, setZoneErrors] = useState<Record<string, string>>({});

  const [deployOpen, setDeployOpen] = useState(false);
  const [deployTruckId, setDeployTruckId] = useState("");
  const [deployZoneId, setDeployZoneId] = useState("");

  const zoneById = useMemo(() => new Map(state.zones.map((z) => [z.zoneId, z])), [state.zones]);
  const areaById = useMemo(() => new Map(state.areas.map((a) => [a.areaId, a])), [state.areas]);

  const pointsByArea = useMemo(() => {
    const map = new Map<string, number>();
    state.collectionPoints.forEach((p) => {
      if (p.areaId) map.set(p.areaId, (map.get(p.areaId) ?? 0) + 1);
    });
    return map;
  }, [state.collectionPoints]);

  const areasByZone = useMemo(() => {
    const map = new Map<string, number>();
    state.areas.forEach((a) => {
      if (a.zoneId) map.set(a.zoneId, (map.get(a.zoneId) ?? 0) + 1);
    });
    return map;
  }, [state.areas]);

  const pointsByZone = useMemo(() => {
    const map = new Map<string, number>();
    state.collectionPoints.forEach((p) => {
      const area = areaById.get(p.areaId ?? "");
      if (area?.zoneId) map.set(area.zoneId, (map.get(area.zoneId) ?? 0) + 1);
    });
    return map;
  }, [state.collectionPoints, areaById]);

  const trucksByZone = useMemo(() => {
    const map = new Map<string, TruckType[]>();
    state.trucks.forEach((t) => {
      const key = t.deployedZoneId ?? "__unassigned__";
      map.set(key, [...(map.get(key) ?? []), t]);
    });
    return map;
  }, [state.trucks]);

  const selectedZone = zoneFilter === "all" ? null : zoneById.get(zoneFilter) ?? null;

  const filteredAreas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.areas
      .filter((a) => zoneFilter === "all" || a.zoneId === zoneFilter)
      .filter((a) => {
        if (!q) return true;
        const zone = zoneById.get(a.zoneId ?? "");
        return `${a.name} ${a.areaCode ?? ""} ${areaTypeLabels[a.areaType]} ${zone?.name ?? ""}`.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const az = zoneById.get(a.zoneId ?? "")?.zoneCode ?? "ZZ";
        const bz = zoneById.get(b.zoneId ?? "")?.zoneCode ?? "ZZ";
        if (az !== bz) return az.localeCompare(bz);
        return a.name.localeCompare(b.name);
      });
  }, [state.areas, zoneFilter, search, zoneById]);

  const selectedArea = useMemo(() => {
    if (!selectedAreaId) return null;
    const area = areaById.get(selectedAreaId);
    if (!area) return null;
    if (zoneFilter !== "all" && area.zoneId !== zoneFilter) return null;
    return area;
  }, [selectedAreaId, areaById, zoneFilter]);

  const zoneAreas = useMemo(() => {
    return state.areas
      .filter((a) => (selectedZone ? a.zoneId === selectedZone.zoneId : true))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [state.areas, selectedZone]);

  const mapPoints = useMemo(() => {
    return state.collectionPoints
      .filter((p) => p.latitude !== null && p.longitude !== null)
      .filter((p) => {
        if (!selectedZone) return true;
        const area = areaById.get(p.areaId ?? "");
        return area?.zoneId === selectedZone.zoneId;
      });
  }, [state.collectionPoints, areaById, selectedZone]);

  const markers = useMemo<MapMarker[]>(
    () =>
      mapPoints.map((p) => {
        const area = areaById.get(p.areaId ?? "");
        const zone = zoneById.get(area?.zoneId ?? "");
        return {
          id: p.pointId,
          latitude: p.latitude as number,
          longitude: p.longitude as number,
          label: p.pointCode.replace(/^CP-/, ""),
          title: p.name,
          sublabel: `${area?.name ?? "Unassigned area"} · ${zone?.name ?? "No zone"}`,
          variant: "point",
          color: zone?.displayColor ?? "#94a3b8",
          selected: Boolean(selectedAreaId && p.areaId === selectedAreaId),
          kind: "point",
        };
      }),
    [mapPoints, areaById, zoneById, selectedAreaId],
  );

  const overlays = useMemo<MapOverlayCircle[]>(() => {
    const groups = new Map<string, { lat: number; lng: number; count: number }>();
    mapPoints.forEach((p) => {
      if (!p.areaId) return;
      const g = groups.get(p.areaId) ?? { lat: 0, lng: 0, count: 0 };
      g.lat += p.latitude as number;
      g.lng += p.longitude as number;
      g.count += 1;
      groups.set(p.areaId, g);
    });
    const out: MapOverlayCircle[] = [];
    groups.forEach((g, areaId) => {
      const area = areaById.get(areaId);
      const zone = zoneById.get(area?.zoneId ?? "");
      if (!area) return;
      const isSelected = area.areaId === selectedAreaId;
      out.push({
        id: `overlay-${areaId}`,
        latitude: g.lat / g.count,
        longitude: g.lng / g.count,
        radiusM: 950 + g.count * 160,
        color: zone?.displayColor ?? "#64748b",
        fillOpacity: isSelected ? 0.22 : 0.085,
        strokeOpacity: isSelected ? 0.65 : 0.22,
      });
    });
    return out;
  }, [mapPoints, areaById, zoneById, selectedAreaId]);

  const fitKey = `${zoneFilter}|${markers.map((m) => `${m.id}:${m.latitude}:${m.longitude}`).join(",")}`;

  const selectZone = (zoneId: string) => {
    setZoneFilter(zoneId);
    setSelectedAreaId(null);
  };

  const openAddArea = () => {
    if (!canManage) return;
    setAreaForm({
      name: "",
      areaCode: "",
      areaType: "sector",
      zoneId: selectedZone?.zoneId ?? "",
      notes: "",
      isActive: true,
    });
    setAreaPointIds([]);
    setAreaErrors({});
    setAreaModalOpen(true);
  };

  const openEditArea = (area: Area) => {
    if (!canManage) return;
    setAreaForm({
      areaId: area.areaId,
      name: area.name,
      areaCode: area.areaCode ?? "",
      areaType: area.areaType,
      zoneId: area.zoneId ?? "",
      notes: area.notes ?? "",
      isActive: area.isActive,
    });
    setAreaPointIds(state.collectionPoints.filter((p) => p.areaId === area.areaId).map((p) => p.pointId));
    setAreaErrors({});
    setAreaModalOpen(true);
  };

  const handleSaveArea = () => {
    const errors: Record<string, string> = {};
    if (areaForm.name.trim().length < 2) errors.name = "Area name is required.";
    if (!areaForm.areaType) errors.areaType = "Choose an area type.";
    setAreaErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const payload: AreaInput = {
      areaId: areaForm.areaId,
      name: areaForm.name.trim(),
      areaCode: areaForm.areaCode.trim(),
      areaType: areaForm.areaType,
      zoneId: areaForm.zoneId || null,
      notes: areaForm.notes.trim(),
      isActive: areaForm.isActive,
      attachPointIds: areaPointIds,
    };
    try {
      const id = saveArea(payload);
      setAreaModalOpen(false);
      setSelectedAreaId(id);
      setZoneFilter(payload.zoneId ?? "all");
      toast.success(areaForm.areaId ? "Area updated" : "Area added", `${payload.name} saved. Zone mapping is marked as a demo grouping.`);
    } catch (error) {
      setAreaErrors({ form: error instanceof Error ? error.message : "Could not save the area." });
    }
  };

  const openEditZone = (zone: Zone) => {
    if (!canManage) return;
    setZoneForm({
      zoneId: zone.zoneId,
      name: zone.name,
      zoneCode: zone.zoneCode,
      description: zone.description ?? "",
      displayColor: zone.displayColor,
      isActive: zone.isActive,
    });
    setZoneErrors({});
    setZoneModalOpen(true);
  };

  const handleSaveZone = () => {
    const errors: Record<string, string> = {};
    if (zoneForm.name.trim().length < 2) errors.name = "Zone name is required.";
    if (!zoneForm.zoneCode.trim()) errors.zoneCode = "Zone code is required.";
    setZoneErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const payload: ZoneInput = {
      zoneId: zoneForm.zoneId,
      name: zoneForm.name.trim(),
      zoneCode: zoneForm.zoneCode.trim().toUpperCase(),
      description: zoneForm.description.trim(),
      displayColor: zoneForm.displayColor,
      isActive: zoneForm.isActive,
    };
    try {
      saveZone(payload);
      setZoneModalOpen(false);
      toast.success("Zone updated", `${payload.name} saved. The display colour is a UI choice only.`);
    } catch (error) {
      setZoneErrors({ form: error instanceof Error ? error.message : "Could not save the zone." });
    }
  };

  const openDeploy = (truckId?: string) => {
    if (!canManage) return;
    const truck = truckId ? state.trucks.find((t) => t.truckId === truckId) : state.trucks[0];
    setDeployTruckId(truck?.truckId ?? "");
    setDeployZoneId(truck?.deployedZoneId ?? (selectedZone?.zoneId ?? ""));
    setDeployOpen(true);
  };

  const handleDeploy = () => {
    if (!deployTruckId) {
      toast.error("Choose a truck", "Select a vehicle to deploy.");
      return;
    }
    try {
      deployTruckToZone(deployTruckId, deployZoneId || null);
      const truck = state.trucks.find((t) => t.truckId === deployTruckId);
      const zone = deployZoneId ? zoneById.get(deployZoneId) : null;
      setDeployOpen(false);
      toast.success(
        "Truck deployment updated",
        `${truck?.vehicleCode ?? "Truck"} moved to ${zone?.name ?? "Unassigned pool"}. Vehicles are not locked to a home zone.`,
      );
    } catch (error) {
      toast.error("Could not deploy truck", error instanceof Error ? error.message : "Try again.");
    }
  };

  const togglePointForArea = (pointId: string) => {
    setAreaPointIds((prev) => (prev.includes(pointId) ? prev.filter((id) => id !== pointId) : [...prev, pointId]));
  };

  const zoneCards = state.zones.map((zone) => ({
    zone,
    areaCount: areasByZone.get(zone.zoneId) ?? 0,
    pointCount: pointsByZone.get(zone.zoneId) ?? 0,
    truckCount: (trucksByZone.get(zone.zoneId) ?? []).length,
  }));

  const deployTruck = state.trucks.find((t) => t.truckId === deployTruckId);
  const selectedAreaZone = selectedArea ? zoneById.get(selectedArea.zoneId ?? "") : null;

  return (
    <>
      <PageHeader
        moduleNo="03"
        title="Area Management"
        description="Group collection points by area and zone, review illustrative overlays and move trucks across zones as field demand changes."
        meta={<Badge tone="amber" dot>DEMO MAPPING</Badge>}
        actions={
          <>
            <Button variant="secondary" icon={Truck} onClick={() => openDeploy()} disabled={!canManage}>
              Deploy truck
            </Button>
            <Button variant="primary" icon={Plus} onClick={openAddArea} disabled={!canManage}>
              Add area
            </Button>
          </>
        }
      />

      {!canManage ? (
        <RoleNotice>
          <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            You are viewing as {roleLabels[currentUser?.role ?? "resident"]}. Zone, area and deployment changes are
            read-only for this role.
          </span>
        </RoleNotice>
      ) : null}

      {/* Zone overview cards */}
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400">
          Five Islamabad zones · click a card to filter
        </p>
        {zoneFilter !== "all" ? (
          <button
            type="button"
            onClick={() => selectZone("all")}
            className="rounded-lg px-2 py-1 text-[11px] font-bold text-brand-700 transition hover:bg-brand-50"
          >
            Show all zones
          </button>
        ) : null}
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {zoneCards.map(({ zone, areaCount, pointCount, truckCount }) => {
          const selected = zoneFilter === zone.zoneId;
          return (
            <button
              key={zone.zoneId}
              type="button"
              onClick={() => selectZone(selected ? "all" : zone.zoneId)}
              aria-pressed={selected}
              className={cn(
                "card relative overflow-hidden p-3.5 text-left transition-all hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2",
                selected && "bg-slate-50/70",
              )}
              style={selected ? { boxShadow: `0 0 0 2px #fff, 0 0 0 4px ${zone.displayColor}` } : undefined}
            >
              <span className="absolute inset-x-0 top-0 h-1" style={{ background: zone.displayColor }} aria-hidden="true" />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-slate-400">{zone.zoneCode}</p>
                  <p className="mt-1 font-display text-[15px] font-extrabold leading-tight text-ink-950">{zone.name}</p>
                </div>
                <span className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white" style={{ background: zone.displayColor }} aria-hidden="true" />
              </div>
              <p className="mt-2.5 text-[11px] font-medium text-slate-600">
                {areaCount} area{areaCount === 1 ? "" : "s"} · {pointCount} point{pointCount === 1 ? "" : "s"}
              </p>
              <p className="mt-0.5 text-[10px] text-slate-400">{truckCount} truck{truckCount === 1 ? "" : "s"} deployed</p>
              {selected ? (
                <span className="absolute right-2.5 top-2.5 flex h-4 w-4 items-center justify-center rounded-full bg-ink-900 text-white" aria-hidden="true">
                  <Check size={10} strokeWidth={3} />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Map + detail panel */}
      <div className="mb-4 grid gap-4 xl:grid-cols-[1.24fr_0.76fr]">
        <section className="card flex flex-col overflow-hidden">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <h2 className="text-sm font-extrabold text-ink-950">
                {selectedZone ? `${selectedZone.name} · map` : "All zones · map"}
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Shaded areas are illustrative UI overlays only — not official CDA boundaries.
              </p>
            </div>
            <Badge tone="amber" dot className="!text-[10px]">DEMO OVERLAYS</Badge>
          </div>
          <div className="p-3">
            <OperationalMap
              markers={markers}
              overlays={overlays}
              height={330}
              fitKey={fitKey}
              onMarkerClick={(pointId) => {
                const point = state.collectionPoints.find((p) => p.pointId === pointId);
                if (point?.areaId) setSelectedAreaId(point.areaId);
              }}
              emptyMessage={
                <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4 text-center shadow-sm">
                  <MapPin size={20} className="mx-auto text-slate-400" aria-hidden="true" />
                  <p className="mt-2 text-xs font-bold text-ink-950">No mapped collection points here</p>
                  <p className="mt-1 text-[11px] text-slate-500">Add a point with a demo pin in Collection Points.</p>
                </div>
              }
            />
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5">
            <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">UI colour legend</span>
            {state.zones.map((z) => (
              <span key={z.zoneId} className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-slate-600">
                <span className="h-2 w-2 rounded-full" style={{ background: z.displayColor }} aria-hidden="true" />
                {z.name}
              </span>
            ))}
          </div>
        </section>

        <section className="card flex h-full min-h-[420px] flex-col overflow-hidden">
          <div className="shrink-0 border-b border-slate-100 px-4 py-3.5">
            {selectedZone ? (
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="mt-0.5 h-9 w-1.5 shrink-0 rounded-full" style={{ background: selectedZone.displayColor }} aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-slate-400">{selectedZone.zoneCode} · Zone detail</p>
                      <h2 className="mt-0.5 font-display text-lg font-extrabold leading-tight text-ink-950">{selectedZone.name}</h2>
                    </div>
                  </div>
                  <Button variant="secondary" size="sm" icon={Pencil} onClick={() => openEditZone(selectedZone)} disabled={!canManage}>
                    Edit zone
                  </Button>
                </div>
                <p className="mt-2 text-[11.5px] leading-4 text-slate-500">{selectedZone.description}</p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <Badge tone="slate">{areasByZone.get(selectedZone.zoneId) ?? 0} areas</Badge>
                  <Badge tone="slate">{pointsByZone.get(selectedZone.zoneId) ?? 0} points</Badge>
                  <Badge tone="teal">{(trucksByZone.get(selectedZone.zoneId) ?? []).length} trucks deployed</Badge>
                </div>
              </div>
            ) : (
              <div>
                <p className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-slate-400">Network overview</p>
                <h2 className="mt-0.5 font-display text-lg font-extrabold leading-tight text-ink-950">All zones &amp; areas</h2>
                <p className="mt-1.5 text-[11.5px] leading-4 text-slate-500">
                  Select a zone card to focus the map. Use the list below to select any area. Zone links are demo
                  groupings until CDA supplies the official sector-to-zone mapping.
                </p>
              </div>
            )}
          </div>

          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
            {selectedArea ? (
              <div className="mb-3 rounded-2xl border border-brand-200 bg-brand-50/60 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-brand-700">Selected area</p>
                    <p className="mt-0.5 text-sm font-extrabold text-ink-950">{selectedArea.name}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {areaTypeLabels[selectedArea.areaType]} · {selectedAreaZone?.name ?? "Zone unassigned"} ·{" "}
                      {pointsByArea.get(selectedArea.areaId) ?? 0} collection points
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" icon={Pencil} onClick={() => openEditArea(selectedArea)} disabled={!canManage}>
                    Edit
                  </Button>
                </div>
                {selectedArea.notes ? (
                  <p className="mt-2 rounded-lg bg-white/70 px-2.5 py-2 text-[10.5px] leading-4 text-slate-600">{selectedArea.notes}</p>
                ) : null}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge tone="amber" dot className="!text-[10px]">Zone mapping: demo</Badge>
                  <Badge tone={selectedArea.isActive ? "emerald" : "slate"} className="!text-[10px]">
                    {selectedArea.isActive ? "Active" : "Inactive"}
                  </Badge>
                  <button
                    type="button"
                    onClick={() => setSelectedAreaId(null)}
                    className="ml-auto text-[10.5px] font-semibold text-brand-700 hover:underline"
                  >
                    Clear selection
                  </button>
                </div>
              </div>
            ) : null}

            <div className="mb-1.5 flex items-center justify-between px-1">
              <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                {selectedZone ? `Areas in ${selectedZone.name}` : "All demo areas"}
              </p>
              <span className="text-[10px] text-slate-400">{zoneAreas.length}</span>
            </div>
            <ul className="space-y-1">
              {zoneAreas.map((area) => {
                const zone = zoneById.get(area.zoneId ?? "");
                const active = area.areaId === selectedArea?.areaId;
                return (
                  <li key={area.areaId}>
                    <button
                      type="button"
                      onClick={() => setSelectedAreaId(area.areaId)}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition",
                        active ? "bg-brand-50 text-ink-950 ring-1 ring-brand-200" : "hover:bg-slate-50",
                      )}
                    >
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: zone?.displayColor ?? "#94a3b8" }} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold text-ink-950">{area.name}</span>
                        <span className="mt-0.5 block truncate text-[10px] text-slate-500">
                          {areaTypeLabels[area.areaType]} · {zone?.name ?? "Zone unassigned"} · {pointsByArea.get(area.areaId) ?? 0} pts
                        </span>
                      </span>
                      <ChevronRight size={13} className="shrink-0 text-slate-300" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="shrink-0 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-[10px] leading-4 text-slate-500">
            Exact official zone colours and sector-to-zone links were not supplied. All mappings here are labelled demo.
          </p>
        </section>
      </div>

      {/* Areas table */}
      <section className="card mb-4 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div>
            <h2 className="text-sm font-extrabold text-ink-950">Areas &amp; sectors</h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {selectedZone ? `Filtered to ${selectedZone.name}` : "All demo areas"} · {filteredAreas.length} shown
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search areas…"
                aria-label="Search areas"
                className="input input-sm h-9 w-[180px] pl-8"
              />
            </div>
            {zoneFilter !== "all" ? (
              <Segmented
                options={[
                  { value: "zone", label: "This zone" },
                  { value: "all", label: "All zones" },
                ]}
                value="zone"
                onChange={(v) => {
                  if (v === "all") selectZone("all");
                }}
                size="sm"
                ariaLabel="Area zone filter"
              />
            ) : null}
          </div>
        </div>
        {filteredAreas.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={Layers3}
              title="No areas match this view"
              text="Clear the search or show all zones. New areas can be added with the Add area button."
              compact
              action={<Button variant="secondary" size="sm" onClick={() => { setSearch(""); selectZone("all"); }}>Show all areas</Button>}
            />
          </div>
        ) : (
          <div className="scroll-thin max-h-[330px] overflow-auto">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
                <tr className="table-head">
                  <th scope="col" className="px-4 py-2.5">Area / sector</th>
                  <th scope="col" className="px-4 py-2.5">Type</th>
                  <th scope="col" className="px-4 py-2.5">Zone</th>
                  <th scope="col" className="px-4 py-2.5">Collection points</th>
                  <th scope="col" className="px-4 py-2.5">Mapping</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAreas.map((area) => {
                  const zone = zoneById.get(area.zoneId ?? "");
                  const count = pointsByArea.get(area.areaId) ?? 0;
                  return (
                    <tr key={area.areaId} className={cn("table-row-hover", selectedArea?.areaId === area.areaId && "bg-brand-50/40")}>
                      <td className="px-4 py-2.5">
                        <button type="button" onClick={() => setSelectedAreaId(area.areaId)} className="text-left">
                          <span className="block text-xs font-bold text-ink-950 hover:text-brand-700">{area.name}</span>
                          <span className="mt-0.5 block font-mono text-[10px] text-slate-400">{area.areaCode ?? "No code"}</span>
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-[11.5px] text-slate-600">{areaTypeLabels[area.areaType]}</td>
                      <td className="px-4 py-2.5">
                        {zone ? (
                          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-700">
                            <span className="h-2 w-2 rounded-full" style={{ background: zone.displayColor }} aria-hidden="true" />
                            {zone.name}
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-amber-700">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-[11.5px] text-slate-600">
                        <span className="font-bold text-ink-900">{count}</span> point{count === 1 ? "" : "s"}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={area.zoneId ? "amber" : "slate"} dot className="!text-[10px]">
                          {area.zoneId ? "Demo assignment" : "Mapping pending"}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Button variant="ghost" size="sm" icon={Pencil} onClick={() => openEditArea(area)} disabled={!canManage}>
                          Edit
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Dynamic fleet deployment */}
      <section className="card mb-4 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-ink-950">
              <ArrowRightLeft size={15} className="text-brand-600" aria-hidden="true" />
              Dynamic fleet deployment across zones
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Vehicles are not locked to one home zone — machinery shifts when waste accumulation changes.
            </p>
          </div>
          <Button variant="secondary" size="sm" icon={Truck} onClick={() => openDeploy()} disabled={!canManage}>
            Deploy truck
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-2.5 p-3 md:grid-cols-3 xl:grid-cols-6">
          {[...state.zones.map((z) => ({ id: z.zoneId, name: z.name, color: z.displayColor })), { id: "__unassigned__", name: "Unassigned pool", color: "#94a3b8" }].map((pool) => {
            const trucks = trucksByZone.get(pool.id) ?? [];
            return (
              <div key={pool.id} className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: pool.color }} aria-hidden="true" />
                  <p className="truncate text-[10.5px] font-bold text-ink-900" title={pool.name}>{pool.name}</p>
                  <span className="ml-auto text-[10px] font-semibold text-slate-400">{trucks.length}</span>
                </div>
                <div className="mt-2 space-y-1">
                  {trucks.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 px-2 py-1.5 text-center text-[9.5px] text-slate-400">
                      No trucks
                    </p>
                  ) : (
                    trucks.map((truck) => {
                      const owner = getTruckOwnerType(truck, state);
                      return (
                        <button
                          key={truck.truckId}
                          type="button"
                          onClick={() => openDeploy(truck.truckId)}
                          disabled={!canManage}
                          title={`${truck.vehicleCode} · ${ownerLabels[owner]} · ${availabilityLabels[truck.availabilityStatus]}${truck.isSpare ? " · Spare" : ""}. Click to move.`}
                          className="flex w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-left shadow-sm transition hover:border-brand-300 hover:bg-brand-50/30 disabled:cursor-default disabled:hover:border-slate-200 disabled:hover:bg-white"
                        >
                          <Truck size={11} className="shrink-0 text-slate-400" aria-hidden="true" />
                          <span className="text-[10px] font-bold text-ink-900">{truck.vehicleCode}</span>
                          {truck.isSpare ? (
                            <span className="ml-auto rounded bg-amber-50 px-1 py-0.5 text-[8.5px] font-bold uppercase tracking-wide text-amber-700">Spare</span>
                          ) : (
                            <span className="ml-auto text-[9px] text-slate-400">{availabilityLabels[truck.availabilityStatus]}</span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <p className="border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-[10px] leading-4 text-slate-500">
          Deployment changes update the truck record and the audit log. No automatic fines, payment forfeiture or contract
          penalties are calculated.
        </p>
      </section>

      {/* Source notes — admin only */}
      {isAdmin ? (
        <details className="card group mb-2 overflow-hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-ink-950">
                <AlertTriangle size={15} className="text-amber-600" aria-hidden="true" />
                Source notes &amp; verification required
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Admin-only panel for unclear CDA interview shorthand. None of these notes is used in scoring, routing or
                capacity checks.
              </p>
            </div>
            <Badge tone="amber" dot>Needs CDA confirmation</Badge>
          </summary>
          <div className="border-t border-slate-100 px-4 py-3">
            <ul className="grid gap-2 md:grid-cols-2">
              {SOURCE_NOTES.map((item) => (
                <li key={item.note} className="rounded-xl border border-amber-200/70 bg-amber-50/50 px-3 py-2.5">
                  <p className="font-mono text-[11px] font-semibold leading-4 text-ink-950">{item.note}</p>
                  <p className="mt-1 text-[11px] leading-4 text-slate-600">{item.context}</p>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[10.5px] leading-4 text-slate-500">
              Do not treat these shorthand notes as verified capacities, fleet sizes, service levels or map locations.
              Confirm them with the CDA officer before adding them to operational data.
            </p>
          </div>
        </details>
      ) : null}

      {/* Area modal */}
      <Modal
        open={areaModalOpen}
        onClose={() => setAreaModalOpen(false)}
        title={areaForm.areaId ? "Edit area" : "Add area"}
        description="Zone links created here are demo groupings, not official CDA geometry or mapping."
        size="lg"
        icon={<Layers3 size={18} aria-hidden="true" />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAreaModalOpen(false)}>Cancel</Button>
            <Button variant="primary" icon={Layers3} onClick={handleSaveArea}>{areaForm.areaId ? "Save area" : "Add area"}</Button>
          </>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            handleSaveArea();
          }}
        >
          <FormError message={areaErrors.form} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Area / sector name" htmlFor="area-name" error={areaErrors.name} required>
              <input
                id="area-name"
                value={areaForm.name}
                onChange={(e) => setAreaForm((p) => ({ ...p, name: e.target.value }))}
                className={cn("input", areaErrors.name && "input-error")}
                placeholder="e.g. F-8"
              />
            </Field>
            <Field label="Area code" htmlFor="area-code" hint="Short reference used in labels.">
              <input
                id="area-code"
                value={areaForm.areaCode}
                onChange={(e) => setAreaForm((p) => ({ ...p, areaCode: e.target.value }))}
                className="input"
                placeholder="e.g. F-8"
              />
            </Field>
            <Field label="Area type" htmlFor="area-type" required>
              <select
                id="area-type"
                value={areaForm.areaType}
                onChange={(e) => setAreaForm((p) => ({ ...p, areaType: e.target.value as Area["areaType"] }))}
                className="select"
              >
                {(Object.entries(areaTypeLabels) as Array<[Area["areaType"], string]>).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </Field>
            <Field label="Zone" htmlFor="area-zone" hint="Leave unassigned until the official mapping is confirmed.">
              <select
                id="area-zone"
                value={areaForm.zoneId}
                onChange={(e) => setAreaForm((p) => ({ ...p, zoneId: e.target.value }))}
                className="select"
              >
                <option value="">Unassigned — mapping pending</option>
                {state.zones.map((z) => (
                  <option key={z.zoneId} value={z.zoneId}>{z.name}</option>
                ))}
              </select>
            </Field>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-ink-950">Attach collection points to this area</p>
                <p className="mt-0.5 text-[11px] leading-4 text-slate-500">
                  Checked points move into this area. Existing points in this area that are unchecked are detached
                  (area becomes unassigned).
                </p>
              </div>
              <span className="rounded-full bg-white px-2 py-1 text-[10px] font-bold text-slate-500 ring-1 ring-slate-200">
                {areaPointIds.length} selected
              </span>
            </div>
            <div className="scroll-thin mt-2.5 max-h-[190px] space-y-1 overflow-y-auto pr-1">
              {state.collectionPoints.map((point) => {
                const currentArea = getArea(state, point.areaId);
                const checked = areaPointIds.includes(point.pointId);
                const inThisArea = areaForm.areaId && point.areaId === areaForm.areaId;
                return (
                  <label
                    key={point.pointId}
                    className={cn(
                      "flex cursor-pointer items-start gap-2.5 rounded-xl border px-2.5 py-2 transition",
                      checked ? "border-brand-200 bg-white" : "border-transparent bg-white/60 hover:bg-white",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePointForArea(point.pointId)}
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-brand-600"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11.5px] font-bold text-ink-950">{point.name}</span>
                      <span className="mt-0.5 block truncate text-[10px] text-slate-500">
                        {point.pointCode} · currently {currentArea?.name ?? "Unassigned"}
                        {inThisArea ? " (this area)" : ""}
                      </span>
                    </span>
                    {checked ? <Check size={13} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" /> : null}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field label="Notes" htmlFor="area-notes">
              <input
                id="area-notes"
                value={areaForm.notes}
                onChange={(e) => setAreaForm((p) => ({ ...p, notes: e.target.value }))}
                className="input"
                placeholder="Mapping source, spelling confirmation, field notes…"
              />
            </Field>
            <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                checked={areaForm.isActive}
                onChange={(e) => setAreaForm((p) => ({ ...p, isActive: e.target.checked }))}
                className="h-3.5 w-3.5 rounded border-slate-300 accent-brand-600"
              />
              Area active
            </label>
          </div>
          <FormInfo tone="amber">
            Do not assume an official sector-to-zone link. “Tramiri / Tramri” spelling and similar place-name notes are
            kept for confirmation, not presented as audited facts.
          </FormInfo>
          <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1}>Save</button>
        </form>
      </Modal>

      {/* Zone edit modal */}
      <Modal
        open={zoneModalOpen}
        onClose={() => setZoneModalOpen(false)}
        title="Edit zone"
        description="Zone names follow the five-zone structure from the CDA interview. The display colour is a UI choice only."
        size="md"
        icon={<Layers3 size={18} aria-hidden="true" />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setZoneModalOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSaveZone}>Save zone</Button>
          </>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            handleSaveZone();
          }}
        >
          <FormError message={zoneErrors.form} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Zone name" htmlFor="zone-name" error={zoneErrors.name} required>
              <input
                id="zone-name"
                value={zoneForm.name}
                onChange={(e) => setZoneForm((p) => ({ ...p, name: e.target.value }))}
                className={cn("input", zoneErrors.name && "input-error")}
              />
            </Field>
            <Field label="Zone code" htmlFor="zone-code" error={zoneErrors.zoneCode} required>
              <input
                id="zone-code"
                value={zoneForm.zoneCode}
                onChange={(e) => setZoneForm((p) => ({ ...p, zoneCode: e.target.value }))}
                className={cn("input font-mono", zoneErrors.zoneCode && "input-error")}
              />
            </Field>
          </div>
          <Field label="Description" htmlFor="zone-description">
            <textarea
              id="zone-description"
              rows={3}
              value={zoneForm.description}
              onChange={(e) => setZoneForm((p) => ({ ...p, description: e.target.value }))}
              className="input resize-none"
            />
          </Field>
          <div>
            <span className="label">UI display colour</span>
            <div className="flex flex-wrap gap-2">
              {ZONE_PALETTE.map((color) => {
                const active = zoneForm.displayColor.toLowerCase() === color.toLowerCase();
                return (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setZoneForm((p) => ({ ...p, displayColor: color }))}
                    aria-label={`Use colour ${color}`}
                    aria-pressed={active}
                    className={cn(
                      "flex h-9 w-9 items-center justify-center rounded-xl transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2",
                      active && "ring-2 ring-ink-900 ring-offset-2",
                    )}
                    style={{ background: color }}
                  >
                    {active ? <Check size={15} className="text-white" strokeWidth={3} aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] leading-4 text-slate-500">
              Chosen colour: <span className="font-mono font-semibold text-slate-700">{zoneForm.displayColor}</span>. This
              is not claimed as an official CDA zone colour.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <input
              type="checkbox"
              checked={zoneForm.isActive}
              onChange={(e) => setZoneForm((p) => ({ ...p, isActive: e.target.checked }))}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-brand-600"
            />
            Zone active
          </label>
          <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1}>Save</button>
        </form>
      </Modal>

      {/* Deploy truck modal */}
      <Modal
        open={deployOpen}
        onClose={() => setDeployOpen(false)}
        title="Deploy truck to a zone"
        description="Fleet movement is dynamic. This changes the current deployment only; the truck's starting location and history stay intact."
        size="md"
        icon={<Truck size={18} aria-hidden="true" />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeployOpen(false)}>Cancel</Button>
            <Button variant="primary" icon={ArrowRightLeft} onClick={handleDeploy}>Move truck</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Truck" htmlFor="deploy-truck" required>
            <select
              id="deploy-truck"
              value={deployTruckId}
              onChange={(e) => {
                const id = e.target.value;
                setDeployTruckId(id);
                const truck = state.trucks.find((t) => t.truckId === id);
                setDeployZoneId(truck?.deployedZoneId ?? "");
              }}
              className="select"
            >
              {state.trucks.map((t) => {
                const zone = zoneById.get(t.deployedZoneId ?? "");
                return (
                  <option key={t.truckId} value={t.truckId}>
                    {t.vehicleCode} · {ownerLabels[getTruckOwnerType(t, state)]} · currently {zone?.name ?? "Unassigned pool"}
                  </option>
                );
              })}
            </select>
          </Field>
          <Field label="Target deployment" htmlFor="deploy-zone" required>
            <select id="deploy-zone" value={deployZoneId} onChange={(e) => setDeployZoneId(e.target.value)} className="select">
              <option value="">Unassigned pool</option>
              {state.zones.map((z) => (
                <option key={z.zoneId} value={z.zoneId}>{z.name}</option>
              ))}
            </select>
          </Field>
          {deployTruck ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-[11px] leading-4 text-slate-600">
              <p className="font-bold text-ink-950">{deployTruck.vehicleCode} · {deployTruck.registrationNumber ?? "No registration"}</p>
              <p className="mt-1">
                {availabilityLabels[deployTruck.availabilityStatus]} · {deployTruck.isSpare ? "Registered spare" : "Primary fleet"} ·{" "}
                Capacity {deployTruck.capacityValue !== null ? `${deployTruck.capacityValue} ${deployTruck.capacityUnit === "m3" ? "m³" : deployTruck.capacityUnit}` : "not recorded"}
              </p>
              <p className="mt-1 text-slate-500">Starting location stays: {deployTruck.startLocationLabel ?? "Not recorded"}</p>
            </div>
          ) : null}
          <FormInfo>
            A truck can be shifted across zones when accumulation changes. Assignment to a task still checks availability,
            shift coverage and capacity separately.
          </FormInfo>
        </div>
      </Modal>
    </>
  );
}
