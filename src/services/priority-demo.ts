import type {
  CollectionPoint,
  CollectionRecord,
  DemoState,
  PriorityAssessment,
  PriorityFactor,
  PriorityLevel,
  ScoringWeights,
  TaskStop,
} from "../types/domain";
import { DEMO_NOW_ISO } from "../data/constants";
import { demoId } from "../utils/id";
import { daysSince } from "../utils/format";
import { clamp, round } from "../utils/validation";

export const DEMO_MODEL_NAME = "simulated-demo-heuristic";
export const DEMO_MODEL_VERSION = "0.1.0-demo";
export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  time: 35,
  history: 20,
  reports: 30,
  context: 15,
};

const CONTEXT_BASE: Record<CollectionPoint["pointType"], number> = {
  open_dumping: 0.95,
  skip: 0.86,
  wheel_bin: 0.82,
  trolley: 0.78,
  green_waste: 0.65,
  door_to_door: 0.5,
  other: 0.5,
};

export interface PriorityComputationContext {
  nowIso?: string;
  weights?: ScoringWeights;
}

/**
 * Explainable demo scoring function. It is NOT a trained AI model and uses no
 * smart-bin fill data. Only verified citizen reports can affect the score.
 */
export function assessPoint(
  state: Pick<
    DemoState,
    | "collectionPoints"
    | "wasteContainers"
    | "areas"
    | "citizenReports"
    | "collectionRecords"
    | "taskStops"
  >,
  point: CollectionPoint,
  context: PriorityComputationContext = {},
): PriorityAssessment {
  const nowIso = context.nowIso ?? DEMO_NOW_ISO;
  const weights = context.weights ?? DEFAULT_SCORING_WEIGHTS;
  const since = daysSince(nowIso, point.lastCollectedAt);

  const pointStopIds = new Set(
    state.taskStops.filter((s) => s.pointId === point.pointId).map((s) => s.taskStopId),
  );
  const records = state.collectionRecords
    .filter((r) => pointStopIds.has(r.taskStopId))
    .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
  const successfulRecords = records.filter(
    (r) => r.outcome === "completed" || r.outcome === "incomplete",
  );
  const recentCutoff = new Date(nowIso).getTime() - 21 * 86_400_000;
  const recentSuccessful = successfulRecords.filter(
    (r) => new Date(r.recordedAt).getTime() >= recentCutoff,
  );
  const verifiedCutoff = new Date(nowIso).getTime() - 30 * 86_400_000;
  const verifiedReports = state.citizenReports.filter(
    (r) =>
      r.pointId === point.pointId &&
      r.reportStatus === "verified" &&
      new Date(r.updatedAt).getTime() >= verifiedCutoff,
  );
  const containers = state.wasteContainers.filter((c) => c.pointId === point.pointId);
  const area = state.areas.find((a) => a.areaId === point.areaId);

  // Factor 1 — elapsed time since last pickup.
  const timeNormalized = since === null ? 0 : clamp((since - 0.5) / 6, 0, 1);

  // Factor 2 — logged collection history / frequency in the last 21 days.
  const historyNormalized =
    recentSuccessful.length >= 3 ? 0.15 : recentSuccessful.length === 2 ? 0.3 : recentSuccessful.length === 1 ? 0.5 : 0.8;
  const frequencyPerWeek = round((recentSuccessful.length / 21) * 7, 1);
  const historyRaw =
    recentSuccessful.length === 0
      ? "No logged pickups in 21 days"
      : `${recentSuccessful.length} pickup${recentSuccessful.length === 1 ? "" : "s"} in 21 days (${frequencyPerWeek}/week)`;

  // Factor 3 — verified reports in the last 30 days (unverified reports excluded).
  const reportNormalized = clamp(verifiedReports.length / 2, 0, 1);
  const reportRaw =
    verifiedReports.length === 0
      ? "0 verified reports (30 days)"
      : `${verifiedReports.length} verified report${verifiedReports.length === 1 ? "" : "s"} (30 days)`;

  // Factor 4 — location / context. Demo weights only, not CDA data.
  const areaAdjustment =
    area?.areaType === "markaz"
      ? 0.06
      : area?.areaType === "neighbourhood"
        ? -0.04
        : area?.areaType === "rural_area"
          ? -0.12
          : 0;
  const contextNormalized = clamp(CONTEXT_BASE[point.pointType] + areaAdjustment, 0, 1);
  const contextRaw = `${area?.areaType ? area.areaType.replace("_", " ") : "area"} context · ${point.pointType.replace(/_/g, " ")}`;

  const totalWeight = weights.time + weights.history + weights.reports + weights.context;
  const safeTotal = totalWeight > 0 ? totalWeight : 1;
  const factorInputs: Array<{
    key: PriorityFactor["key"];
    label: string;
    rawValue: string;
    normalized: number;
    weight: number;
  }> = [
    { key: "time", label: "Time since last pickup", rawValue: since === null ? "No pickup on record" : `${since.toFixed(1)} days`, normalized: timeNormalized, weight: weights.time },
    { key: "history", label: "Collection history & frequency", rawValue: historyRaw, normalized: historyNormalized, weight: weights.history },
    { key: "reports", label: "Verified citizen reports", rawValue: reportRaw, normalized: reportNormalized, weight: weights.reports },
    { key: "context", label: "Location / context", rawValue: contextRaw, normalized: contextNormalized, weight: weights.context },
  ];
  const factors: PriorityFactor[] = factorInputs.map((f) => ({
    ...f,
    contribution: round((f.normalized * f.weight * 100) / safeTotal, 1),
  }));

  const insufficient =
    point.lastCollectedAt === null && successfulRecords.length === 0 && verifiedReports.length === 0;

  const scoreRaw = factors.reduce((sum, f) => sum + f.contribution, 0);
  const priorityScore = insufficient ? null : round(clamp(scoreRaw, 0, 100), 1);
  const priorityLevel: PriorityLevel = insufficient
    ? "insufficient_data"
    : (priorityScore as number) >= 65
      ? "high"
      : (priorityScore as number) >= 40
        ? "medium"
        : "low";

  // Data completeness is a transparent count of available demo inputs.
  const dataCompleteness = round(
    (point.lastCollectedAt ? 0.4 : 0) +
      (records.length > 0 ? 0.25 : 0) +
      (verifiedReports.length > 0 ? 0.2 : 0) +
      (containers.length > 0 ? 0.15 : 0),
    2,
  );

  const conditionTypes = Array.from(
    new Set(verifiedReports.map((r) => r.reportType.replace(/_/g, " "))),
  );
  const conditionSummary = conditionTypes.length > 0 ? conditionTypes.join(", ") : null;
  const explanation = buildExplanation({
    insufficient,
    since,
    recentSuccessfulCount: recentSuccessful.length,
    verifiedCount: verifiedReports.length,
    areaType: area?.areaType ?? null,
    pointType: point.pointType,
    conditionTypes,
  });

  return {
    assessmentId: demoId(`assessment-${point.pointId}`),
    pointId: point.pointId,
    priorityScore,
    priorityLevel,
    daysSinceLastCollection: since === null ? null : round(since, 1),
    collectionFrequencyIndicator:
      recentSuccessful.length === 0
        ? "No logged pickups (21 days)"
        : `${frequencyPerWeek}/week (demo records)`,
    verifiedReportCount: verifiedReports.length,
    conditionSummary,
    explanation,
    modelName: DEMO_MODEL_NAME,
    modelVersion: DEMO_MODEL_VERSION,
    isDemoEstimate: true,
    assessedAt: nowIso,
    confidence: dataCompleteness,
    dataCompleteness,
    factors,
  };
}

function buildExplanation(args: {
  insufficient: boolean;
  since: number | null;
  recentSuccessfulCount: number;
  verifiedCount: number;
  areaType: string | null;
  pointType: CollectionPoint["pointType"];
  conditionTypes: string[];
}): string {
  if (args.insufficient) {
    return "No pickup history or verified reports are available for this point. Collect field data before prioritizing it.";
  }
  const parts: string[] = [];
  if (args.since === null) {
    parts.push("No pickup timestamp on record");
  } else if (args.since < 1) {
    const hours = Math.max(1, Math.round(args.since * 24));
    parts.push(`Last pickup about ${hours} hr ago`);
  } else {
    parts.push(
      args.since >= 4.5
        ? `${args.since.toFixed(1)} days since last pickup (above the 3-day demo benchmark)`
        : `${args.since.toFixed(1)} days since last pickup`,
    );
  }
  parts.push(
    args.recentSuccessfulCount === 0
      ? "no logged pickups in 21 days"
      : `${args.recentSuccessfulCount} logged pickup${args.recentSuccessfulCount === 1 ? "" : "s"} in 21 days`,
  );
  parts.push(
    args.verifiedCount === 0
      ? "no verified reports in 30 days"
      : `${args.verifiedCount} verified report${args.verifiedCount === 1 ? "" : "s"} in 30 days`,
  );
  if (args.conditionTypes.length > 0) {
    parts.push(`reported condition: ${args.conditionTypes.join(", ")}`);
  }
  const contextLabel = args.areaType ? args.areaType.replace("_", " ") : "unassigned area";
  parts.push(`${contextLabel} + ${args.pointType.replace(/_/g, " ")} context`);
  return `${parts.join(" · ")}.`;
}

export function assessAllPoints(
  state: DemoState,
  options: { nowIso?: string; weights?: ScoringWeights } = {},
): PriorityAssessment[] {
  const weights = options.weights ?? state.scoringWeights;
  const nowIso = options.nowIso ?? new Date().toISOString();
  return state.collectionPoints
    .filter((p) => p.operationalStatus !== "inactive")
    .map((p) => assessPoint(state, p, { nowIso, weights }));
}

export function countPointRecords(
  pointId: string,
  taskStops: TaskStop[],
  records: CollectionRecord[],
): CollectionRecord[] {
  const ids = new Set(taskStops.filter((s) => s.pointId === pointId).map((s) => s.taskStopId));
  return records.filter((r) => ids.has(r.taskStopId));
}
