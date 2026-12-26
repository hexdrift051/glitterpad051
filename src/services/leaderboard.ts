import type { DemoState, PointsLedgerEntry } from "../types/domain";
import { DEMO_MONTH_START_ISO } from "../data/constants";

export type LeaderboardPeriod = "all" | "month";

export interface LeaderboardEntry {
  userId: string;
  name: string;
  score: number;
  approvedReports: number;
  reversals: number;
  awards: number;
  lastContribution: string | null;
  ledger: PointsLedgerEntry[];
  rank: number;
}

export function periodStartIso(period: LeaderboardPeriod): string | null {
  return period === "month" ? DEMO_MONTH_START_ISO : null;
}

/**
 * Scores are always derived from the points ledger. A reversal is a new
 * negative entry; the original award stays in the ledger.
 */
export function computeLeaderboard(
  state: DemoState,
  period: LeaderboardPeriod = "all",
): LeaderboardEntry[] {
  const startMs = periodStartIso(period)
    ? new Date(periodStartIso(period) as string).getTime()
    : null;

  const residents = state.users.filter((u) => u.role === "resident");
  const rows = residents.map((user) => {
    const ledger = state.pointsLedger
      .filter(
        (e) =>
          e.residentId === user.userId &&
          (startMs === null || new Date(e.createdAt).getTime() >= startMs),
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const score = ledger.reduce((sum, e) => sum + e.pointsDelta, 0);
    const awards = ledger
      .filter((e) => e.entryType === "award")
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const reversals = ledger.filter((e) => e.entryType === "reversal").length;
    const approvedReports = state.citizenReports.filter(
      (r) =>
        r.residentId === user.userId &&
        r.reportStatus === "verified" &&
        (startMs === null || new Date(r.updatedAt).getTime() >= startMs),
    ).length;
    return {
      userId: user.userId,
      name: user.fullName,
      score,
      approvedReports,
      reversals,
      awards: awards.length,
      lastContribution: awards[0]?.createdAt ?? null,
      ledger,
    };
  });

  rows.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.approvedReports !== a.approvedReports) return b.approvedReports - a.approvedReports;
    const aTime = a.lastContribution ? new Date(a.lastContribution).getTime() : 0;
    const bTime = b.lastContribution ? new Date(b.lastContribution).getTime() : 0;
    if (bTime !== aTime) return bTime - aTime;
    return a.name.localeCompare(b.name);
  });

  return rows.map((row, index) => ({ ...row, rank: index + 1 }));
}

export function getResidentScore(state: DemoState, residentId: string): {
  total: number;
  approvedReports: number;
  rank: number | null;
} {
  const board = computeLeaderboard(state, "all");
  const row = board.find((r) => r.userId === residentId);
  return {
    total: row?.score ?? 0,
    approvedReports: row?.approvedReports ?? 0,
    rank: row?.rank ?? null,
  };
}
