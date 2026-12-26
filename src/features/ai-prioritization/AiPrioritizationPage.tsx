import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Flame,
  History,
  Info,
  MapPin,
  Search,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  Area,
  CollectionPoint,
  PriorityAssessment,
  PriorityLevel,
  ScoringWeights,
  Zone,
} from "../../types/domain";
import {
  assessAllPriorities,
  saveScoringWeights,
  useDemoState,
} from "../../services/store";
import {
  DEFAULT_SCORING_WEIGHTS,
  DEMO_MODEL_NAME,
  DEMO_MODEL_VERSION,
} from "../../services/priority-demo";
import {
  getAssessmentForPoint,
  getCurrentUser,
  getPointHistory,
  getPointReports,
  getPointTrend,
  getPointVerifiedReports,
  getPriorityPointOrder,
  getZone,
} from "../../services/derived";
import { PageHeader, RoleNotice } from "../../components/layout/PageHeader";
import { Button } from "../../components/ui/Button";
import { Badge, DemoBadge } from "../../components/ui/Badge";
import { EmptyState, ProgressBar, Segmented, StatCard } from "../../components/ui/Basic";
import { Drawer, Modal } from "../../components/ui/Overlay";
import { FormError } from "../../components/ui/Form";
import {
  OperationalMap,
  type MapMarker,
  type MapOverlayCircle,
  type MapPinVariant,
  type MapPolyline,
} from "../../components/maps/OperationalMap";
import { useToast } from "../../components/feedback/Toast";
import {
  collectionOutcomeLabels,
  collectionOutcomeTones,
  pointTypeLabels,
  priorityLabels,
  priorityTones,
  reportStatusLabels,
  reportStatusTones,
  reportTypeLabels,
  roleLabels,
} from "../../utils/status";
import { formatDateTime, formatShortDate } from "../../utils/format";
import { cn } from "../../utils/cn";

type LevelFilter = "all" | PriorityLevel;
type SortKey = "priority" | "score" | "days" | "reports" | "name";
type MapMode = "pins" | "heat";

interface PointRow {
  point: CollectionPoint;
  assessment: PriorityAssessment | null;
  level: PriorityLevel;
  area: Area | null;
  zone: Zone | null;
  verifiedCount: number;
  nonVerifiedCount: number;
}

const LEVEL_RANK: Record<PriorityLevel, number> = { high: 0, medium: 1, low: 2, insufficient_data: 3 };
const LEVEL_COLOR: Record<PriorityLevel, string> = {
  high: "#ef4444",
  medium: "#f59e0b",
  low: "#0ea5e9",
  insufficient_data: "#94a3b8",
};
const FACTOR_COLOR: Record<string, string> = {
  time: "#0ea5e9",
  history: "#14b8a6",
  reports: "#f59e0b",
  context: "#8b5cf6",
};
const FACTOR_SHORT: Record<string, string> = {
  time: "Time since last pickup",
  history: "Collection history & frequency",
  reports: "Verified citizen reports",
  context: "Location / context",
};

const SORT_LABELS: Record<SortKey, string> = {
  priority: "Priority level (default)",
  score: "Score: high to low",
  days: "Days since pickup: high to low",
  reports: "Verified reports: high to low",
  name: "Collection point name (A–Z)",
};

function levelVariant(level: PriorityLevel): MapPinVariant {
  return level === "insufficient_data" ? "insufficient" : level;
}

function emptyWeightsForm(weights: ScoringWeights): Record<keyof ScoringWeights, string> {
  return {
    time: String(weights.time),
    history: String(weights.history),
    reports: String(weights.reports),
    context: String(weights.context),
  };
}

export default function AiPrioritizationPage() {
  const state = useDemoState();
  const navigate = useNavigate();
  const toast = useToast();
  const currentUser = getCurrentUser(state);
  const canAssess = Boolean(currentUser && ["supervisor", "admin"].includes(currentUser.role));

  const [selectedPointId, setSelectedPointId] = useState<string | null>(() => {
    const ordered = getPriorityPointOrder(state, state.collectionPoints);
    return ordered[0]?.pointId ?? null;
  });
  const [search, setSearch] = useState("");
  const [levelFilter, setLevelFilter] = useState<LevelFilter>("all");
  const [sortBy, setSortBy] = useState<SortKey>("priority");
  const [mapMode, setMapMode] = useState<MapMode>("pins");
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [weightsOpen, setWeightsOpen] = useState(false);
  const [weightsForm, setWeightsForm] = useState<Record<keyof ScoringWeights, string>>(() =>
    emptyWeightsForm(state.scoringWeights),
  );
  const [weightsError, setWeightsError] = useState<string | null>(null);

  const allRows = useMemo<PointRow[]>(() => {
    return state.collectionPoints.map((point) => {
      const assessment = getAssessmentForPoint(state, point.pointId);
      const area = point.areaId ? state.areas.find((a) => a.areaId === point.areaId) ?? null : null;
      const zone = area ? getZone(state, area.zoneId) : null;
      const verified = getPointVerifiedReports(state, point.pointId).length;
      const total = getPointReports(state, point.pointId).length;
      return {
        point,
        assessment,
        level: assessment?.priorityLevel ?? "insufficient_data",
        area,
        zone,
        verifiedCount: verified,
        nonVerifiedCount: Math.max(0, total - verified),
      };
    });
  }, [state]);

  const levelCounts = useMemo(() => {
    const counts: Record<PriorityLevel, number> = { high: 0, medium: 0, low: 0, insufficient_data: 0 };
    allRows.forEach((row) => { counts[row.level] += 1; });
    return counts;
  }, [allRows]);

  const activeCount = state.priorityAssessments.length;
  const nonVerifiedTotal = useMemo(
    () => state.citizenReports.filter((r) => r.reportStatus !== "verified").length,
    [state.citizenReports],
  );

  const lastAssessedAt = useMemo(() => {
    const times = state.priorityAssessments
      .map((a) => new Date(a.assessedAt).getTime())
      .filter((n) => Number.isFinite(n));
    if (times.length === 0) return null;
    return new Date(Math.max(...times)).toISOString();
  }, [state.priorityAssessments]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allRows.filter((row) => {
      if (levelFilter !== "all" && row.level !== levelFilter) return false;
      if (!q) return true;
      const hay = `${row.point.name} ${row.point.pointCode} ${row.point.addressOrLandmark ?? ""} ${row.area?.name ?? ""} ${row.zone?.name ?? ""} ${pointTypeLabels[row.point.pointType]}`.toLowerCase();
      return hay.includes(q);
    });
    const scoreOf = (row: PointRow) => row.assessment?.priorityScore ?? null;
    const daysOf = (row: PointRow) => row.assessment?.daysSinceLastCollection ?? null;
    return list.sort((a, b) => {
      if (sortBy === "name") return a.point.name.localeCompare(b.point.name);
      if (sortBy === "score") {
        const as = scoreOf(a);
        const bs = scoreOf(b);
        if (as === null && bs === null) return a.point.name.localeCompare(b.point.name);
        if (as === null) return 1;
        if (bs === null) return -1;
        return bs - as;
      }
      if (sortBy === "days") {
        const ad = daysOf(a);
        const bd = daysOf(b);
        if (ad === null && bd === null) return LEVEL_RANK[a.level] - LEVEL_RANK[b.level];
        if (ad === null) return 1;
        if (bd === null) return -1;
        return bd - ad;
      }
      if (sortBy === "reports") {
        if (b.verifiedCount !== a.verifiedCount) return b.verifiedCount - a.verifiedCount;
        return (scoreOf(b) ?? -1) - (scoreOf(a) ?? -1);
      }
      const rankDiff = LEVEL_RANK[a.level] - LEVEL_RANK[b.level];
      if (rankDiff !== 0) return rankDiff;
      return (scoreOf(b) ?? -1) - (scoreOf(a) ?? -1);
    });
  }, [allRows, search, levelFilter, sortBy]);

  const selectedRow =
    allRows.find((r) => r.point.pointId === selectedPointId) ??
    allRows.find((r) => r.point.pointId === getPriorityPointOrder(state, state.collectionPoints)[0]?.pointId) ??
    allRows[0] ??
    null;

  /* Map data (demo pins and illustrative heat layer from demo scores). */
  const mapMarkers = useMemo<MapMarker[]>(() => {
    const list = filteredRows.length > 0 ? filteredRows : allRows;
    return list.flatMap((row) => {
      const { latitude, longitude } = row.point;
      if (latitude === null || longitude === null) return [];
      const a = row.assessment;
      const scoreText = a?.priorityScore !== null && a?.priorityScore !== undefined ? ` ${Math.round(a.priorityScore)}` : "";
      return [{
        id: `prio-${row.point.pointId}`,
        latitude,
        longitude,
        label: `${priorityLabels[row.level]}${scoreText}`,
        title: `${row.point.name} · ${priorityLabels[row.level]} priority`,
        sublabel: `${row.area?.name ?? "Unassigned area"} · ${row.zone?.name ?? "No zone"} · ${a?.priorityScore !== null && a?.priorityScore !== undefined ? `score ${a.priorityScore}/100` : "no score"}`,
        variant: levelVariant(row.level),
        selected: row.point.pointId === selectedRow?.point.pointId,
        kind: "point" as const,
      }];
    });
  }, [filteredRows, allRows, selectedRow]);

  const mapOverlays = useMemo<MapOverlayCircle[]>(() => {
    if (mapMode !== "heat") return [];
    const list = filteredRows.length > 0 ? filteredRows : allRows;
    return list.flatMap((row) => {
      const { latitude, longitude } = row.point;
      if (latitude === null || longitude === null) return [];
      const score = row.assessment?.priorityScore;
      if (score === null || score === undefined) return [];
      return [{
        id: `heat-${row.point.pointId}`,
        latitude,
        longitude,
        radiusM: 260 + Math.round(score * 2.2),
        color: LEVEL_COLOR[row.level],
        fillOpacity: 0.3,
        strokeOpacity: 0.55,
      }];
    });
  }, [mapMode, filteredRows, allRows]);

  const mapFitKey = `priority|${mapMode}|${(filteredRows.length > 0 ? filteredRows : allRows)
    .map((r) => `${r.point.pointId}:${r.level}:${r.assessment?.priorityScore ?? "na"}`)
    .join(",")}`;

  const mapPolylines: MapPolyline[] = [];

  /* Selected point details for insight panel and drawer. */
  const selectedAssessment = selectedRow?.assessment ?? null;
  const selectedFactors = selectedAssessment?.factors ?? [];
  const selectedTrend = useMemo(
    () => (selectedRow ? getPointTrend(state, selectedRow.point.pointId, 6) : []),
    [state, selectedRow],
  );
  const selectedHistory = useMemo(
    () => (selectedRow ? getPointHistory(state, selectedRow.point.pointId).slice(0, 4) : []),
    [state, selectedRow],
  );
  const selectedVerifiedReports = useMemo(
    () => (selectedRow ? getPointVerifiedReports(state, selectedRow.point.pointId) : []),
    [state, selectedRow],
  );
  const selectedNonVerified = selectedRow
    ? getPointReports(state, selectedRow.point.pointId).filter((r) => r.reportStatus !== "verified")
    : [];

  /* Handlers. */
  const handleAssess = () => {
    if (!canAssess) {
      toast.error("Supervisor role required", "Only a supervisor or administrator can run the demo priority assessment.");
      return;
    }
    try {
      const count = assessAllPriorities();
      toast.success(
        "Priority estimates refreshed",
        `${count} active collection points were scored with the simulated demo heuristic. Only verified reports and collection history were used; no sensor data.`,
      );
    } catch (error) {
      toast.error("Assessment failed", error instanceof Error ? error.message : "Try again.");
    }
  };

  const openWeights = () => {
    setWeightsForm(emptyWeightsForm(state.scoringWeights));
    setWeightsError(null);
    setWeightsOpen(true);
  };

  const weightsTotal = useMemo(() => {
    const nums = Object.values(weightsForm).map((v) => Number(v));
    return nums.every((n) => Number.isFinite(n) && n >= 0) ? Math.round(nums.reduce((s, n) => s + n, 0)) : null;
  }, [weightsForm]);

  const saveWeights = () => {
    if (!canAssess) {
      setWeightsError("Only a supervisor or administrator can change scoring weights in this demo.");
      return;
    }
    const parsed = {
      time: Number(weightsForm.time),
      history: Number(weightsForm.history),
      reports: Number(weightsForm.reports),
      context: Number(weightsForm.context),
    };
    if (Object.values(parsed).some((v) => !Number.isFinite(v) || v < 0 || v > 100)) {
      setWeightsError("Each weight must be a number between 0 and 100.");
      return;
    }
    if (parsed.time + parsed.history + parsed.reports + parsed.context <= 0) {
      setWeightsError("At least one weight must be greater than zero.");
      return;
    }
    try {
      const count = saveScoringWeights(parsed);
      setWeightsOpen(false);
      setWeightsError(null);
      toast.success(
        "Demo weights saved — points re-assessed",
        `${count} active points were re-scored with the new weights (time ${Math.round(parsed.time)}, history ${Math.round(parsed.history)}, verified reports ${Math.round(parsed.reports)}, context ${Math.round(parsed.context)}).`,
      );
    } catch (error) {
      setWeightsError(error instanceof Error ? error.message : "Could not save the weights.");
    }
  };

  const openDetails = (pointId: string) => {
    setSelectedPointId(pointId);
    setDrawerOpen(true);
  };

  const handoffToTaskAssignment = () => {
    if (!selectedRow) return;
    if (!canAssess) {
      toast.error("Supervisor role required", "Ask a supervisor or administrator to create tasks from priority estimates.");
      return;
    }
    navigate(`/task-assignment?pointId=${encodeURIComponent(selectedRow.point.pointId)}`);
  };

  const levelFilterOptions: Array<{ value: LevelFilter; label: string }> = [
    { value: "all", label: `All priorities (${allRows.length})` },
    { value: "high", label: `High priority (${levelCounts.high})` },
    { value: "medium", label: `Medium priority (${levelCounts.medium})` },
    { value: "low", label: `Low priority (${levelCounts.low})` },
    { value: "insufficient_data", label: `Insufficient data (${levelCounts.insufficient_data})` },
  ];

  const resetListFilters = () => {
    setSearch("");
    setLevelFilter("all");
    setSortBy("priority");
  };

  const modelLabel = selectedAssessment?.modelName ?? DEMO_MODEL_NAME;
  const modelVersion = selectedAssessment?.modelVersion ?? DEMO_MODEL_VERSION;
  const selectedCompleteness = selectedAssessment
    ? Math.round((selectedAssessment.dataCompleteness ?? selectedAssessment.confidence ?? 0) * 100)
    : 0;
  const weightsFields: Array<{ key: keyof ScoringWeights; label: string; description: string }> = [
    { key: "time", label: "Time since last pickup", description: "Elapsed days since the last recorded pickup. Longer gaps raise the score." },
    { key: "history", label: "Collection history & frequency", description: "Logged successful pickups in the last 21 days. Fewer pickups raise the score." },
    { key: "reports", label: "Verified citizen reports", description: "Only reports with status Verified in the last 30 days. Unverified reports count as zero." },
    { key: "context", label: "Location / context", description: "Point type and area type context using demo weights. Not official CDA risk data." },
  ];

  return (
    <>
      <PageHeader
        moduleNo="12"
        title="AI Prioritization"
        description="Explainable, simulated priority estimates for collection points using elapsed time since pickup, collection history and frequency, location context, and verified citizen reports only."
        meta={
          <>
            <DemoBadge />
            <Badge tone="amber" dot>SIMULATED PRIORITY ESTIMATE — MODEL/API NOT CONNECTED</Badge>
            <Badge tone="slate" dot>CHECKPOINT 2 · P2 FINAL</Badge>
          </>
        }
        actions={
          <>
            <Button variant="secondary" icon={SlidersHorizontal} onClick={openWeights} disabled={!canAssess}>
              Scoring weights
            </Button>
            <Button variant="primary" icon={Sparkles} onClick={handleAssess} disabled={!canAssess}>
              Assess priority
            </Button>
          </>
        }
      />

      {!canAssess ? (
        <RoleNotice>
          <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            You are viewing as {roleLabels[currentUser?.role ?? "resident"]}. The priority view is read-only for this role:
            running assessments, changing weights and sending a point to Task Assignment need a supervisor or administrator.
          </span>
        </RoleNotice>
      ) : null}

      {/* Overview cards */}
      <div className="mb-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className={cn("rounded-2xl", levelFilter === "high" && "ring-2 ring-red-300 ring-offset-1")}>
          <StatCard
            label="High priority"
            value={levelCounts.high}
            hint="Score ≥ 65 · review these first"
            icon={Flame}
            tone="red"
            onClick={() => setLevelFilter((prev) => (prev === "high" ? "all" : "high"))}
          />
        </div>
        <div className={cn("rounded-2xl", levelFilter === "medium" && "ring-2 ring-amber-300 ring-offset-1")}>
          <StatCard
            label="Medium priority"
            value={levelCounts.medium}
            hint="Score 40–64.9 · schedule soon"
            icon={AlertTriangle}
            tone="amber"
            onClick={() => setLevelFilter((prev) => (prev === "medium" ? "all" : "medium"))}
          />
        </div>
        <div className={cn("rounded-2xl", levelFilter === "low" && "ring-2 ring-sky-300 ring-offset-1")}>
          <StatCard
            label="Low priority"
            value={levelCounts.low}
            hint="Score below 40 · routine monitoring"
            icon={CheckCircle2}
            tone="blue"
            onClick={() => setLevelFilter((prev) => (prev === "low" ? "all" : "low"))}
          />
        </div>
        <div className={cn("rounded-2xl", levelFilter === "insufficient_data" && "ring-2 ring-slate-300 ring-offset-1")}>
          <StatCard
            label="Insufficient data"
            value={levelCounts.insufficient_data}
            hint="No history or verified reports yet"
            icon={Info}
            tone="slate"
            onClick={() => setLevelFilter((prev) => (prev === "insufficient_data" ? "all" : "insufficient_data"))}
          />
        </div>
      </div>

      {/* List + map */}
      <div className="mb-3 grid items-start gap-4 xl:grid-cols-[1.14fr_0.86fr]">
        {/* Priority list */}
        <section className="card min-w-0 overflow-hidden">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-extrabold text-ink-950">Collection point priorities</h2>
                <p className="mt-0.5 text-[10.5px] text-slate-500">
                  {activeCount} active points scored · last assessed {lastAssessedAt ? formatDateTime(lastAssessedAt) : "not yet"}
                </p>
              </div>
              <Badge tone="emerald" dot className="!text-[9.5px]">VERIFIED REPORTS ONLY</Badge>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <div className="relative min-w-[140px] flex-1">
                <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label="Search collection points by name, code, area or zone"
                  placeholder="Search point, area, zone…"
                  className="input h-8 pl-7 text-[10.5px]"
                />
              </div>
              <select
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value as LevelFilter)}
                aria-label="Filter by priority level"
                className="select h-8 w-auto text-[10.5px]"
              >
                {levelFilterOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                aria-label="Sort collection point priorities"
                className="select h-8 w-auto text-[10.5px]"
              >
                {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
                  <option key={key} value={key}>{SORT_LABELS[key]}</option>
                ))}
              </select>
            </div>
          </div>

          {filteredRows.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={Search}
                title="No collection points match this view"
                text="Clear the search text, priority filter or sort choice to see the full list of demo collection points."
                compact
                action={
                  <Button variant="secondary" size="sm" onClick={resetListFilters}>Clear list filters</Button>
                }
              />
            </div>
          ) : (
            <div className="scroll-thin max-h-[212px] overflow-auto">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
                  <tr className="table-head">
                    <th scope="col" className="px-4 py-1.5">Collection point</th>
                    <th scope="col" className="px-2.5 py-1.5">Priority / score</th>
                    <th scope="col" className="px-2.5 py-1.5">Signals used</th>
                    <th scope="col" className="px-2.5 py-1.5">Data</th>
                    <th scope="col" className="px-3 py-1.5 text-right">Explain</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRows.map((row) => {
                    const a = row.assessment;
                    const selected = row.point.pointId === selectedRow?.point.pointId;
                    const completeness = a ? Math.round((a.dataCompleteness ?? a.confidence ?? 0) * 100) : 0;
                    return (
                      <tr
                        key={row.point.pointId}
                        onClick={() => setSelectedPointId(row.point.pointId)}
                        className={cn(
                          "cursor-pointer align-middle text-[11px] transition-colors",
                          selected ? "bg-brand-50/70" : "hover:bg-slate-50/70",
                        )}
                      >
                        <td className="px-4 py-1.5">
                          <div className="flex items-center gap-2">
                            <span
                              className={cn("h-1.5 w-1.5 shrink-0 rounded-full", selected ? "bg-brand-600" : "bg-transparent")}
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <p className="max-w-[185px] truncate text-[11.5px] font-bold text-ink-950" title={row.point.name}>{row.point.name}</p>
                              <p className="mt-0.5 max-w-[195px] truncate text-[9.5px] text-slate-500">
                                {row.point.pointCode} · {row.area?.name ?? "Unassigned area"} · {row.zone?.name ?? "No zone"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-2.5 py-1.5">
                          <Badge tone={priorityTones[row.level]} dot className="!px-1.5 !py-0.5 !text-[9px]">
                            {priorityLabels[row.level]}
                          </Badge>
                          <p className="mt-1 text-[10px] font-bold text-slate-600">
                            {a?.priorityScore !== null && a?.priorityScore !== undefined ? `${a.priorityScore} / 100` : "No score"}
                          </p>
                        </td>
                        <td className="px-2.5 py-1.5">
                          <p className="whitespace-nowrap text-[10px] font-semibold text-slate-700">
                            {row.verifiedCount} verified report{row.verifiedCount === 1 ? "" : "s"}
                          </p>
                          <p className="mt-0.5 whitespace-nowrap text-[9.5px] text-slate-500">
                            {a?.daysSinceLastCollection !== null && a?.daysSinceLastCollection !== undefined
                              ? `${a.daysSinceLastCollection.toFixed(1)} d since pickup`
                              : "No pickup on record"}
                          </p>
                        </td>
                        <td className="px-2.5 py-1.5">
                          {a ? (
                            <>
                              <ProgressBar
                                value={completeness}
                                tone={completeness >= 70 ? "teal" : completeness >= 45 ? "amber" : "red"}
                                label={`Data completeness for ${row.point.name}`}
                              />
                              <p className="mt-0.5 whitespace-nowrap text-[9px] font-semibold text-slate-500">
                                {completeness}% · {completeness >= 70 ? "good" : completeness >= 45 ? "partial" : "low confidence"}
                              </p>
                            </>
                          ) : (
                            <span className="text-[9.5px] text-slate-400">Not assessed</span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDetails(row.point.pointId);
                            }}
                          >
                            Explain
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-100 bg-slate-50/60 px-4 py-2">
            <p className="text-[9.5px] leading-4 text-slate-500">
              Showing {filteredRows.length} of {allRows.length} demo points · {nonVerifiedTotal} non-verified report{nonVerifiedTotal === 1 ? "" : "s"} excluded from all scores. No smart-bin sensor data exists or is shown.
            </p>
            <Badge tone="slate" dot className="!text-[9px]">DEMO PIN POSITIONS</Badge>
          </div>
        </section>

        {/* Priority map */}
        <section className="card min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-ink-950">Priority map</h2>
              <p className="mt-0.5 truncate text-[10.5px] text-slate-500">
                Demo pins coloured by priority level · select a pin to view its explanation
              </p>
            </div>
            <Segmented
              options={[{ value: "pins", label: "Priority pins" }, { value: "heat", label: "Heat layer" }]}
              value={mapMode}
              onChange={setMapMode}
              size="sm"
              ariaLabel="Priority map layer"
            />
          </div>
          <div className="p-2.5">
            <OperationalMap
              markers={mapMarkers}
              polylines={mapPolylines}
              overlays={mapOverlays}
              height={212}
              fitKey={mapFitKey}
              fitToMarkers={mapMarkers.length > 0}
              selectedMarkerId={selectedRow ? `prio-${selectedRow.point.pointId}` : null}
              onMarkerClick={(markerId) => {
                if (markerId.startsWith("prio-")) setSelectedPointId(markerId.slice("prio-".length));
              }}
              emptyMessage={
                <div className="w-[250px] rounded-2xl border border-slate-200 bg-white px-4 py-3 text-center shadow-sm">
                  <MapPin size={18} className="mx-auto text-slate-400" aria-hidden="true" />
                  <p className="mt-1.5 text-xs font-bold text-ink-950">No point coordinates to show</p>
                  <p className="mt-1 text-[10.5px] leading-4 text-slate-500">Clear the list filters or add demo coordinates in Collection Points.</p>
                </div>
              }
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 px-4 py-2">
            {(Object.keys(priorityLabels) as PriorityLevel[]).map((level) => (
              <span key={level} className="inline-flex items-center gap-1.5 text-[9.5px] font-medium text-slate-600">
                <span className="h-2 w-2 rounded-full" style={{ background: LEVEL_COLOR[level] }} aria-hidden="true" />
                {priorityLabels[level]}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5 text-[9.5px] font-medium text-slate-600">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-brand-600 bg-white" aria-hidden="true" />
              Selected point
            </span>
            <span className="ml-auto text-[9px] text-slate-400">
              {mapMode === "heat" ? "Illustrative heat layer from demo scores" : "Pin label = priority + score"}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-2">
            {selectedRow ? (
              <>
                <p className="min-w-0 truncate text-[10.5px] text-slate-600">
                  <strong className="font-bold text-ink-950">{selectedRow.point.name}</strong> ·{" "}
                  {selectedAssessment?.priorityScore !== null && selectedAssessment?.priorityScore !== undefined
                    ? `score ${selectedAssessment.priorityScore}/100`
                    : "no score yet"}{" "}
                  · {selectedCompleteness}% data completeness
                </p>
                <Button variant="ghost" size="sm" icon={ArrowRight} onClick={() => openDetails(selectedRow.point.pointId)}>
                  Explanation
                </Button>
              </>
            ) : (
              <span className="text-[10px] text-slate-500">Select a point to see its priority explanation.</span>
            )}
          </div>
        </section>
      </div>

      {/* Selected point insight: explanation + trend chart */}
      <section className="card mb-3 p-3.5">
        {!selectedRow ? (
          <EmptyState icon={Sparkles} title="No collection point selected" text="Add collection points or choose a row in the priority list." compact />
        ) : (
          <div className="grid gap-4 xl:grid-cols-[1.04fr_0.96fr]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-brand-700">Selected point · why this priority?</p>
                  <h2 className="mt-0.5 truncate font-display text-[16px] font-extrabold leading-tight text-ink-950">{selectedRow.point.name}</h2>
                  <p className="mt-0.5 truncate text-[10.5px] text-slate-500">
                    {selectedRow.point.pointCode} · {pointTypeLabels[selectedRow.point.pointType]} · {selectedRow.area?.name ?? "Unassigned area"} · {selectedRow.zone?.name ?? "No zone"}
                  </p>
                </div>
                <Button variant="secondary" size="sm" icon={ArrowRight} onClick={() => openDetails(selectedRow.point.pointId)}>
                  Open explanation
                </Button>
              </div>

              <div className="mt-2.5 grid grid-cols-[0.72fr_0.95fr_1.15fr] gap-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5">
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Score</p>
                  <p className="mt-0.5 font-display text-lg font-extrabold leading-none text-ink-950">
                    {selectedAssessment?.priorityScore !== null && selectedAssessment?.priorityScore !== undefined ? selectedAssessment.priorityScore : "—"}
                    <span className="text-[10px] font-semibold text-slate-400"> / 100</span>
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5">
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Priority level</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <Badge tone={priorityTones[selectedRow.level]} dot className="!px-1.5 !py-0.5 !text-[9.5px]">
                      {priorityLabels[selectedRow.level]}
                    </Badge>
                    {selectedRow.level === "insufficient_data" ? (
                      <span className="text-[9px] font-semibold text-slate-500">Low confidence</span>
                    ) : selectedCompleteness < 50 ? (
                      <span className="text-[9px] font-semibold text-amber-700">Low confidence</span>
                    ) : null}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Data completeness</p>
                    <span className="text-[9.5px] font-extrabold text-slate-700">{selectedCompleteness}%</span>
                  </div>
                  <ProgressBar
                    value={selectedCompleteness}
                    tone={selectedCompleteness >= 70 ? "teal" : selectedCompleteness >= 45 ? "amber" : "red"}
                    className="mt-1.5"
                    label="Selected point data completeness"
                  />
                </div>
              </div>

              <p className="mt-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[10.5px] leading-4 text-slate-600">
                <strong className="font-bold text-ink-950">Explanation: </strong>
                {selectedAssessment?.explanation ?? "No assessment exists for this point yet. Run Assess priority to create one."}
              </p>

              {selectedFactors.length > 0 ? (
                <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
                  {selectedFactors.map((factor) => {
                    const color = FACTOR_COLOR[factor.key] ?? "#64748b";
                    return (
                      <div key={factor.key}>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-[10px] font-bold text-ink-950" title={FACTOR_SHORT[factor.key] ?? factor.label}>
                            {FACTOR_SHORT[factor.key] ?? factor.label}
                          </span>
                          <span className="shrink-0 text-[9.5px] font-extrabold text-slate-700">+{factor.contribution} pts</span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                          <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, Math.round(factor.normalized * 100)))}%`, background: color }} />
                        </div>
                        <p className="mt-0.5 truncate text-[9px] text-slate-500" title={factor.rawValue}>
                          {factor.rawValue} · weight {factor.weight}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-2 text-[10px] text-slate-500">No factor values yet. Run Assess priority to calculate the demo factors.</p>
              )}

              <p className="mt-2 flex items-start gap-1.5 text-[9px] leading-4 text-slate-400">
                <Info size={11} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  {selectedNonVerified.length} non-verified report{selectedNonVerified.length === 1 ? "" : "s"} for this point are excluded from the score. No smart-bin fill-level data is available or shown.
                </span>
              </p>
            </div>

            <div className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-slate-50/40 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-1.5 text-xs font-extrabold text-ink-950">
                    <History size={14} className="text-brand-600" aria-hidden="true" />
                    History trend — last 6 weeks
                  </h3>
                  <p className="mt-0.5 text-[10px] text-slate-500">Verified reports and completed pickups per week · demo history</p>
                </div>
                <Badge tone="slate" dot className="!text-[9px]">RECHARTS · DEMO DATA</Badge>
              </div>
              <div className="mt-1.5 h-[150px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={selectedTrend} margin={{ top: 6, right: 4, left: -18, bottom: 0 }} barGap={3}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 9.5, fill: "#64748b" }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 9.5, fill: "#64748b" }} axisLine={false} tickLine={false} width={34} />
                    <Tooltip
                      cursor={{ fill: "rgba(148,163,184,0.12)" }}
                      contentStyle={{ fontSize: 10.5, borderRadius: 12, border: "1px solid #e2e8f0", boxShadow: "0 8px 24px rgba(15,23,42,0.08)" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 10 }} iconType="circle" iconSize={7} />
                    <Bar dataKey="verifiedReports" name="Verified reports" fill="#f59e0b" radius={[3, 3, 0, 0]} maxBarSize={16} />
                    <Bar dataKey="completedPickups" name="Completed pickups" fill="#0d9488" radius={[3, 3, 0, 0]} maxBarSize={16} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-auto pt-1.5 text-[9px] leading-4 text-slate-500">
                Model: {modelLabel} v{modelVersion} · isDemoEstimate: true · transparent heuristic, not a trained AI model. Inputs: elapsed time, collection history/frequency, verified reports only, and location context.
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Explanation drawer */}
      <Drawer
        open={drawerOpen && Boolean(selectedRow)}
        onClose={() => setDrawerOpen(false)}
        title={selectedRow?.point.name ?? "Priority explanation"}
        subtitle={
          selectedRow
            ? `${selectedRow.point.pointCode} · ${pointTypeLabels[selectedRow.point.pointType]} · ${selectedRow.area?.name ?? "Unassigned area"} · ${selectedRow.zone?.name ?? "No zone"}`
            : undefined
        }
        icon={<Sparkles size={18} aria-hidden="true" />}
        footer={
          selectedRow ? (
            <>
              <Button variant="secondary" onClick={() => setDrawerOpen(false)}>Close</Button>
              <Button variant="primary" icon={ArrowRight} onClick={handoffToTaskAssignment} disabled={!canAssess}>
                Open Task Assignment
              </Button>
            </>
          ) : null
        }
      >
        {selectedRow ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={priorityTones[selectedRow.level]} dot>
                {priorityLabels[selectedRow.level]} priority
              </Badge>
              <Badge tone="slate">
                Score: {selectedAssessment?.priorityScore !== null && selectedAssessment?.priorityScore !== undefined ? `${selectedAssessment.priorityScore} / 100` : "not available"}
              </Badge>
              <Badge tone="amber" dot>SIMULATED — DEMO ESTIMATE</Badge>
              {selectedRow.level === "insufficient_data" || selectedCompleteness < 50 ? (
                <Badge tone="violet" dot>Low confidence</Badge>
              ) : null}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
              <h3 className="text-xs font-extrabold text-ink-950">Why this score?</h3>
              <p className="mt-1.5 text-[11.5px] leading-5 text-slate-600">
                {selectedAssessment?.explanation ?? "No assessment exists for this point yet. Run Assess priority to create one."}
              </p>
              {selectedAssessment ? (
                <dl className="mt-3 grid grid-cols-2 gap-3 text-[11px]">
                  <div>
                    <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Data completeness / confidence</dt>
                    <dd className="mt-0.5 font-bold text-ink-950">{selectedCompleteness}% · {selectedCompleteness >= 70 ? "Good" : selectedCompleteness >= 45 ? "Partial" : "Low confidence"}</dd>
                    <ProgressBar value={selectedCompleteness} tone={selectedCompleteness >= 70 ? "teal" : selectedCompleteness >= 45 ? "amber" : "red"} className="mt-1.5" label="Data completeness" />
                  </div>
                  <div>
                    <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Assessed at</dt>
                    <dd className="mt-0.5 font-bold text-ink-950">{formatDateTime(selectedAssessment.assessedAt)}</dd>
                    <dd className="mt-0.5 text-[10px] text-slate-500">Model: {selectedAssessment.modelName} v{selectedAssessment.modelVersion}</dd>
                  </div>
                  <div>
                    <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Time since last pickup</dt>
                    <dd className="mt-0.5 font-bold text-ink-950">
                      {selectedAssessment.daysSinceLastCollection !== null ? `${selectedAssessment.daysSinceLastCollection.toFixed(1)} days` : "No pickup on record"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Collection frequency (21 days)</dt>
                    <dd className="mt-0.5 font-bold text-ink-950">{selectedAssessment.collectionFrequencyIndicator ?? "No logged pickups"}</dd>
                  </div>
                  <div>
                    <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Verified reports (30 days)</dt>
                    <dd className="mt-0.5 font-bold text-ink-950">{selectedAssessment.verifiedReportCount} verified report{selectedAssessment.verifiedReportCount === 1 ? "" : "s"}</dd>
                  </div>
                  <div>
                    <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Reported condition</dt>
                    <dd className="mt-0.5 font-bold text-ink-950">{selectedAssessment.conditionSummary ?? "No verified condition reported"}</dd>
                  </div>
                </dl>
              ) : null}
            </div>

            <section>
              <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-500">Factors used</h3>
              {selectedFactors.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-[11px] leading-4 text-slate-500">
                  No factor values are stored yet. Use Assess priority to calculate the transparent demo factors.
                </p>
              ) : (
                <ul className="space-y-2">
                  {selectedFactors.map((factor) => {
                    const color = FACTOR_COLOR[factor.key] ?? "#64748b";
                    return (
                      <li key={factor.key} className="rounded-2xl border border-slate-200 px-3 py-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[11.5px] font-extrabold text-ink-950">{FACTOR_SHORT[factor.key] ?? factor.label}</p>
                            <p className="mt-0.5 text-[10px] leading-4 text-slate-500">{factor.rawValue}</p>
                          </div>
                          <span className="shrink-0 text-[11px] font-extrabold text-slate-700">+{factor.contribution} pts</span>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                          <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, Math.round(factor.normalized * 100)))}%`, background: color }} />
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[9.5px] text-slate-500">
                          <span>Normalised input: {Math.round(factor.normalized * 100)}%</span>
                          <span>Weight: {factor.weight}</span>
                          <span>Weighted contribution: +{factor.contribution} of 100</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-2 flex items-start gap-1.5 text-[10px] leading-4 text-slate-500">
                <Info size={12} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span>
                  Weights are relative and normalised to their total. Time, history and context are demo inputs; only verified citizen reports
                  contribute. No smart-bin fill percentage is used because no sensors are installed.
                </span>
              </p>
            </section>

            <section>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">Verified citizen reports used</h3>
                <Badge tone="emerald" dot className="!text-[9.5px]">{selectedVerifiedReports.length} verified</Badge>
              </div>
              {selectedVerifiedReports.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 px-3 py-2.5 text-[11px] leading-4 text-slate-500">
                  No verified reports for this point. Unverified reports do not affect the priority score.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {selectedVerifiedReports.slice(0, 4).map((report) => (
                    <li key={report.reportId} className="rounded-xl border border-slate-200 px-3 py-2">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[11px] font-bold text-ink-950">{reportTypeLabels[report.reportType]}</p>
                        <span className="shrink-0 text-[9.5px] text-slate-500">{formatShortDate(report.updatedAt)}</span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-4 text-slate-600">{report.description}</p>
                      <Badge tone="emerald" dot className="mt-1 !px-1.5 !py-0.5 !text-[9px]">Verified · counts toward score</Badge>
                    </li>
                  ))}
                </ul>
              )}
              {selectedNonVerified.length > 0 ? (
                <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    Non-verified reports at this point — excluded from the score ({selectedNonVerified.length})
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {selectedNonVerified.slice(0, 3).map((report) => (
                      <li key={report.reportId} className="flex items-start justify-between gap-2 text-[10.5px] text-slate-600">
                        <span className="min-w-0 truncate">
                          {reportTypeLabels[report.reportType]} · {report.description}
                        </span>
                        <Badge tone={reportStatusTones[report.reportStatus]} dot className="!shrink-0 !px-1.5 !py-0.5 !text-[9px]">
                          {reportStatusLabels[report.reportStatus]} · 0 pts
                        </Badge>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-[9.5px] leading-4 text-slate-500">
                    These reports stay at zero points and zero priority influence until an authorised officer approves them in Report Verification.
                  </p>
                </div>
              ) : null}
            </section>

            <section>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                  <Clock size={13} aria-hidden="true" />
                  Recent collection history
                </h3>
                <span className="text-[10px] text-slate-400">Last {selectedHistory.length} record{selectedHistory.length === 1 ? "" : "s"}</span>
              </div>
              {selectedHistory.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 px-3 py-2.5 text-[11px] leading-4 text-slate-500">
                  No driver-recorded pickups for this point yet. History appears after a driver saves a stop outcome in Collection Monitoring.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {selectedHistory.map((h) => (
                    <li key={h.record.collectionRecordId} className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-ink-950">{h.taskReference} · {h.truckCode} · {h.driverName}</p>
                        <p className="mt-0.5 text-[10px] leading-4 text-slate-500">
                          {formatDateTime(h.recordedAt)}{h.record.notes ? ` · ${h.record.notes}` : ""}
                        </p>
                      </div>
                      <Badge tone={collectionOutcomeTones[h.outcome]} dot className="!shrink-0 !text-[9.5px]">
                        {collectionOutcomeLabels[h.outcome]}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/60 px-3 py-2.5 text-[10.5px] leading-4 text-amber-900">
              <strong className="font-bold">Simulated priority estimate — model/API not connected.</strong> This score is a transparent,
              configurable demo heuristic, not a trained AI model. It is intended for supervisor review before task creation; the supervisor can
              still create tasks manually in Task Assignment.
            </div>
          </div>
        ) : null}
      </Drawer>

      {/* Scoring weights modal */}
      <Modal
        open={weightsOpen}
        onClose={() => setWeightsOpen(false)}
        title="Scoring weights — demo heuristic"
        description="Simulated priority estimate — model/API not connected. Weights are relative and normalised to their total."
        size="md"
        icon={<SlidersHorizontal size={18} aria-hidden="true" />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setWeightsOpen(false)}>Cancel</Button>
            <Button variant="primary" icon={Sparkles} onClick={saveWeights} disabled={!canAssess}>
              Save &amp; re-assess
            </Button>
          </>
        }
      >
        <div className="space-y-3.5">
          <FormError message={weightsError ?? undefined} />
          <div className="rounded-2xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-[11px] leading-5 text-sky-900">
            <p className="flex items-start gap-2">
              <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                Each factor is scored from 0 to 100%, multiplied by its weight, and divided by the total weight of all four factors. Saving
                re-scores every active collection point immediately. These are demo weights, not CDA policy or trained-model parameters.
              </span>
            </p>
          </div>
          <div className="space-y-2.5">
            {weightsFields.map((field) => (
              <div key={field.key} className="grid grid-cols-[1fr_86px] items-start gap-3 rounded-2xl border border-slate-200 px-3 py-2.5">
                <div>
                  <label htmlFor={`weight-${field.key}`} className="block text-[11.5px] font-extrabold text-ink-950">{field.label}</label>
                  <p className="mt-0.5 text-[10px] leading-4 text-slate-500">{field.description}</p>
                </div>
                <div>
                  <input
                    id={`weight-${field.key}`}
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    inputMode="numeric"
                    value={weightsForm[field.key]}
                    onChange={(e) => {
                      setWeightsForm((prev) => ({ ...prev, [field.key]: e.target.value }));
                      if (weightsError) setWeightsError(null);
                    }}
                    className="input h-9 text-xs font-bold"
                  />
                  <p className="mt-0.5 text-center text-[9px] text-slate-400">0–100</p>
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3 py-2.5 text-[10.5px] text-slate-600">
            <span>
              Current total weight: <strong className="font-extrabold text-ink-950">{weightsTotal !== null ? weightsTotal : "—"}</strong>{" "}
              <span className="text-slate-400">(normalised; any positive total is valid)</span>
            </span>
            <button
              type="button"
              onClick={() => { setWeightsForm(emptyWeightsForm(DEFAULT_SCORING_WEIGHTS)); setWeightsError(null); }}
              className="text-[10px] font-bold text-brand-700 transition hover:text-brand-800 hover:underline"
            >
              Reset to defaults (35 / 20 / 30 / 15)
            </button>
          </div>
          <p className="text-[10px] leading-4 text-slate-500">
            Current saved weights: time {state.scoringWeights.time} · history {state.scoringWeights.history} · verified reports {state.scoringWeights.reports} · context {state.scoringWeights.context}. Only verified reports contribute; unverified reports count as zero. No smart-bin sensor input exists.
          </p>
        </div>
      </Modal>
    </>
  );
}
