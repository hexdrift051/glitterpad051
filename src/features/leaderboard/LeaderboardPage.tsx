import { useMemo, useState } from "react";
import {
  Award,
  CalendarDays,
  ChevronRight,
  History,
  Info,
  Medal,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  Trophy,
  UserRound,
} from "lucide-react";
import type { CitizenReport, PointsLedgerEntry } from "../../types/domain";
import { computeLeaderboard, periodStartIso, type LeaderboardEntry, type LeaderboardPeriod } from "../../services/leaderboard";
import { getCurrentUser, getUser } from "../../services/derived";
import { useDemoState } from "../../services/store";
import { DEMO_IDENTITIES } from "../../app/modules";
import { PageHeader } from "../../components/layout/PageHeader";
import { Button } from "../../components/ui/Button";
import { Badge, DemoBadge } from "../../components/ui/Badge";
import { Avatar, EmptyState, Segmented } from "../../components/ui/Basic";
import { Drawer } from "../../components/ui/Overlay";
import {
  reportStatusLabels,
  reportStatusTones,
  reportTypeLabels,
  roleLabels,
} from "../../utils/status";
import { formatDateTime, formatShortDate } from "../../utils/format";
import { cn } from "../../utils/cn";

function reportReference(reportId: string): string {
  return `RPT-${reportId.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase()}`;
}

const PODIUM_STYLES: Record<number, { ring: string; chip: string; iconTone: string; note: string }> = {
  1: {
    ring: "border-amber-300/80 bg-gradient-to-b from-amber-50 via-white to-white",
    chip: "bg-amber-100 text-amber-800",
    iconTone: "text-amber-500",
    note: "Top contributor",
  },
  2: {
    ring: "border-slate-300/80 bg-gradient-to-b from-slate-100/80 via-white to-white",
    chip: "bg-slate-200/80 text-slate-700",
    iconTone: "text-slate-500",
    note: "Second place",
  },
  3: {
    ring: "border-orange-200 bg-gradient-to-b from-orange-50/70 via-white to-white",
    chip: "bg-orange-100 text-orange-800",
    iconTone: "text-orange-500",
    note: "Third place",
  },
};

export default function LeaderboardPage() {
  const state = useDemoState();
  const currentUser = getCurrentUser(state);
  const isResident = currentUser?.role === "resident";

  const [period, setPeriod] = useState<LeaderboardPeriod>("all");
  const [search, setSearch] = useState("");
  const [historyUserId, setHistoryUserId] = useState<string | null>(null);
  const [drawerUserId, setDrawerUserId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const board = useMemo(() => computeLeaderboard(state, period), [state, period]);
  const allTimeBoard = useMemo(() => computeLeaderboard(state, "all"), [state]);

  const ownResident = useMemo(() => {
    if (currentUser?.role === "resident") return currentUser;
    const demoEmail = DEMO_IDENTITIES.find((d) => d.role === "resident")?.email;
    return state.users.find((u) => u.email === demoEmail && u.role === "resident") ?? null;
  }, [currentUser, state.users]);

  const ownEntry = useMemo(
    () => (ownResident ? board.find((row) => row.userId === ownResident.userId) ?? null : null),
    [board, ownResident],
  );
  const ownAllTimeEntry = useMemo(
    () => (ownResident ? allTimeBoard.find((row) => row.userId === ownResident.userId) ?? null : null),
    [allTimeBoard, ownResident],
  );

  const defaultHistoryId = ownResident?.userId ?? board[0]?.userId ?? null;
  const activeHistoryId =
    historyUserId && board.some((row) => row.userId === historyUserId) ? historyUserId : defaultHistoryId;
  const historyEntry = useMemo(
    () => board.find((row) => row.userId === activeHistoryId) ?? null,
    [board, activeHistoryId],
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return board;
    return board.filter((row) => row.name.toLowerCase().includes(q));
  }, [board, search]);

  const topThree = board.slice(0, 3);
  const anyReversal = board.some((row) => row.ledger.some((e) => e.entryType === "reversal"));

  const periodLabel = period === "month" ? "December 2026 (demo month)" : "All-time demo ledger";

  const periodOptions: Array<{ value: LeaderboardPeriod; label: string }> = [
    { value: "all", label: "All time" },
    { value: "month", label: "This month" },
  ];

  const openContributor = (userId: string) => {
    setDrawerUserId(userId);
    setDrawerOpen(true);
  };

  const selectHistory = (userId: string) => {
    setHistoryUserId(userId);
  };

  const drawerEntry = useMemo(
    () => (drawerUserId ? board.find((row) => row.userId === drawerUserId) ?? null : null),
    [board, drawerUserId],
  );
  const drawerUser = drawerEntry ? getUser(state, drawerEntry.userId) : null;

  const ledgerIcon = (entry: PointsLedgerEntry) => {
    if (entry.entryType === "award") return TrendingUp;
    if (entry.entryType === "reversal") return RotateCcw;
    return SlidersHorizontal;
  };

  const entryTitle = (entry: PointsLedgerEntry) => {
    if (entry.entryType === "award") return "Verified report award";
    if (entry.entryType === "reversal") return "Award reversal";
    return "Manual adjustment";
  };

  const entryTone = (entry: PointsLedgerEntry) => {
    if (entry.pointsDelta > 0) return "emerald";
    if (entry.pointsDelta < 0) return "red";
    return "slate";
  };

  const periodAwardsTotal = historyEntry ? historyEntry.ledger.filter((e) => e.pointsDelta > 0).reduce((s, e) => s + e.pointsDelta, 0) : 0;
  const periodReversalsTotal = historyEntry ? historyEntry.ledger.filter((e) => e.pointsDelta < 0).reduce((s, e) => s + e.pointsDelta, 0) : 0;

  const drawerVerifiedReports = useMemo(() => {
    if (!drawerEntry) return [];
    const startIso = periodStartIso(period);
    const startMs = startIso ? new Date(startIso).getTime() : null;
    return state.citizenReports
      .filter(
        (r) =>
          r.residentId === drawerEntry.userId &&
          r.reportStatus === "verified" &&
          (startMs === null || new Date(r.updatedAt).getTime() >= startMs),
      )
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [drawerEntry, period, state.citizenReports]);

  return (
    <>
      <PageHeader
        moduleNo="07"
        title="Citizen Leaderboard"
        description="Verified public participation ranked by ledger-derived scores. Awards add points once; reversals subtract through a new ledger entry and never erase the earlier award."
        meta={
          <>
            <DemoBadge />
            <Badge tone="amber" dot>SAMPLE POINT VALUES</Badge>
          </>
        }
        actions={
          <Segmented options={periodOptions} value={period} onChange={setPeriod} ariaLabel="Leaderboard period" />
        }
      />

      {!isResident ? (
        <div className="mb-3 flex items-start gap-2 rounded-2xl border border-sky-200/80 bg-sky-50/70 px-3.5 py-2.5 text-[11px] leading-4 text-sky-900">
          <Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            Public leaderboard view · signed in as {roleLabels[currentUser?.role ?? "supervisor"]}. The resident score card
            shows {ownResident?.fullName ?? "a demo resident"} for review continuity; sign in as the Citizen demo account to
            see your own card.
          </span>
        </div>
      ) : null}

      {/* Podium + own score */}
      <div className="mb-4 grid items-stretch gap-4 xl:grid-cols-[1.5fr_0.5fr]">
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-ink-950">
                <Trophy size={15} className="text-amber-500" aria-hidden="true" />
                Top contributors
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {periodLabel} · scores derived from the points ledger · click a contributor for details
              </p>
            </div>
            <Badge tone="amber" dot>Points per verified report: {state.policies.pointsPerVerifiedReport} (sample)</Badge>
          </div>
          {topThree.length === 0 ? (
            <div className="p-4">
              <EmptyState icon={Trophy} title="No leaderboard entries yet" text="Verified resident reports will create ledger awards and ranks here." compact />
            </div>
          ) : (
            <div className="grid gap-3 p-4 sm:grid-cols-3">
              {topThree.map((row) => {
                const style = PODIUM_STYLES[row.rank] ?? PODIUM_STYLES[3];
                const isOne = row.rank === 1;
                return (
                  <button
                    key={row.userId}
                    type="button"
                    onClick={() => {
                      selectHistory(row.userId);
                      openContributor(row.userId);
                    }}
                    className={cn(
                      "relative flex flex-col items-center rounded-2xl border px-3 pb-3 pt-3.5 text-center shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2",
                      style.ring,
                      isOne && "sm:pb-4 sm:pt-5",
                    )}
                  >
                    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wide", style.chip)}>
                      <Medal size={11} className={style.iconTone} aria-hidden="true" />
                      #{row.rank} · {style.note}
                    </span>
                    <Avatar name={row.name} size="lg" className={cn("mt-2.5", isOne && "ring-4 ring-amber-200/70")} />
                    <p className="mt-2 max-w-full truncate text-[13px] font-extrabold text-ink-950">{row.name}</p>
                    <p className="mt-1 font-display text-[28px] font-extrabold leading-none tracking-tight text-ink-950">
                      {row.score}
                      <span className="ml-1 text-[10px] font-semibold tracking-normal text-slate-500">sample pts</span>
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
                      <Badge tone="teal" className="!px-1.5 !py-0.5 !text-[9.5px]">{row.approvedReports} verified report{row.approvedReports === 1 ? "" : "s"}</Badge>
                      {row.reversals > 0 ? (
                        <Badge tone="red" className="!px-1.5 !py-0.5 !text-[9.5px]">{row.reversals} reversal{row.reversals === 1 ? "" : "s"}</Badge>
                      ) : null}
                    </div>
                    <p className="mt-2 text-[10px] text-slate-500">
                      {row.lastContribution ? `Last award ${formatShortDate(row.lastContribution)}` : "No award in this period"}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
          <p className="flex items-start gap-1.5 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-[10px] leading-4 text-slate-500">
            <Info size={12} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
            <span>
              Residents earn points for a <strong className="font-semibold text-slate-600">verified report</strong> — not for physically
              collecting waste. Submitting a report earns 0 points. Point amounts are sample demo values and are configurable;
              the project documents do not define an official value.
            </span>
          </p>
        </section>

        {/* Own score card */}
        <section className="card flex flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-extrabold text-ink-950">{isResident ? "Your score card" : "Resident score card"}</h2>
            <Badge tone={isResident ? "teal" : "slate"} dot>{isResident ? "Signed in" : "Demo preview"}</Badge>
          </div>
          {ownResident && ownEntry ? (
            <div className="flex flex-1 flex-col p-4">
              <div className="flex items-center gap-2.5">
                <Avatar name={ownResident.fullName} size="md" />
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-extrabold text-ink-950">{ownResident.fullName}</p>
                  <p className="mt-0.5 truncate text-[10.5px] text-slate-500">Resident · {ownResident.email}</p>
                </div>
              </div>

              <div className="mt-4 flex items-end justify-between gap-2">
                <div>
                  <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-slate-400">Sample ledger balance</p>
                  <p className="mt-1 font-display text-[34px] font-extrabold leading-none tracking-tight text-ink-950">
                    {ownEntry.score}
                    <span className="ml-1.5 text-[10px] font-semibold tracking-normal text-slate-500">pts</span>
                  </p>
                </div>
                <Badge tone={ownEntry.rank === 1 ? "amber" : "teal"} dot>
                  Rank #{ownEntry.rank} of {board.length}
                </Badge>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-slate-50 px-3 py-2">
                  <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Verified reports</dt>
                  <dd className="mt-0.5 text-base font-extrabold text-ink-950">{ownEntry.approvedReports}</dd>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2">
                  <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Reversals</dt>
                  <dd className="mt-0.5 text-base font-extrabold text-ink-950">{ownEntry.reversals}</dd>
                </div>
                <div className="col-span-2 rounded-xl bg-slate-50 px-3 py-2">
                  <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Why this score</dt>
                  <dd className="mt-0.5 text-[11px] leading-4 text-slate-600">
                    {ownEntry.awards} award entr{ownEntry.awards === 1 ? "y" : "ies"}
                    {ownEntry.reversals > 0 ? ` and ${ownEntry.reversals} reversal entr${ownEntry.reversals === 1 ? "y" : "ies"}` : ""} in this period
                    {" → "}
                    <span className="font-bold text-ink-950">{ownEntry.score} sample pts</span>.
                  </dd>
                </div>
              </dl>

              <div className="mt-auto pt-3.5">
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth
                  icon={History}
                  onClick={() => {
                    selectHistory(ownResident.userId);
                    openContributor(ownResident.userId);
                  }}
                >
                  View contribution history
                </Button>
                <p className="mt-2 text-[10px] leading-4 text-slate-500">
                  {period === "month"
                    ? `All-time balance: ${ownAllTimeEntry?.score ?? 0} sample pts. Monthly view only counts entries from December 2026.`
                    : "Last contribution: " + (ownEntry.lastContribution ? formatDateTime(ownEntry.lastContribution) : "none yet") + "."}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 items-center p-4">
              <p className="w-full text-xs leading-5 text-slate-500">No resident demo account is available for this score card.</p>
            </div>
          )}
        </section>
      </div>

      {/* Ranked table + history panel */}
      <div className="grid items-start gap-4 xl:grid-cols-[1.5fr_0.5fr]">
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <h2 className="text-sm font-extrabold text-ink-950">Ranked citizens</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {filteredRows.length} of {board.length} residents · click a row to preview its ledger · <span className="font-semibold text-slate-600">Details</span> opens the full profile
              </p>
            </div>
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search citizens…"
                aria-label="Search citizens"
                className="input input-sm h-9 w-[190px] pl-8"
              />
            </div>
          </div>

          {filteredRows.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={UserRound}
                title="No citizens match this search"
                text="Clear the search to see the full ranking for this period."
                compact
                action={<Button variant="secondary" size="sm" onClick={() => setSearch("")}>Clear search</Button>}
              />
            </div>
          ) : (
            <div className="scroll-thin max-h-[430px] overflow-auto">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
                  <tr className="table-head">
                    <th scope="col" className="px-4 py-2.5">Rank</th>
                    <th scope="col" className="px-3 py-2.5">Contributor</th>
                    <th scope="col" className="px-3 py-2.5">Score</th>
                    <th scope="col" className="px-3 py-2.5">Verified reports</th>
                    <th scope="col" className="px-3 py-2.5">Awards / reversals</th>
                    <th scope="col" className="px-3 py-2.5">Last contribution</th>
                    <th scope="col" className="px-4 py-2.5 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRows.map((row) => {
                    const active = row.userId === activeHistoryId;
                    const isOwnRow = isResident && row.userId === currentUser?.userId;
                    return (
                      <tr
                        key={row.userId}
                        onClick={() => selectHistory(row.userId)}
                        className={cn(
                          "cursor-pointer transition-colors",
                          active ? "bg-brand-50/60" : "hover:bg-slate-50/70",
                        )}
                      >
                        <td className="px-4 py-2.5">
                          <span
                            className={cn(
                              "inline-flex h-7 w-7 items-center justify-center rounded-xl text-[11px] font-extrabold",
                              row.rank === 1
                                ? "bg-amber-100 text-amber-800"
                                : row.rank === 2
                                  ? "bg-slate-200 text-slate-700"
                                  : row.rank === 3
                                    ? "bg-orange-100 text-orange-800"
                                    : "bg-slate-100 text-slate-500",
                            )}
                          >
                            {row.rank}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              selectHistory(row.userId);
                              openContributor(row.userId);
                            }}
                            className="flex items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded-lg"
                          >
                            <Avatar name={row.name} size="sm" />
                            <span className="min-w-0">
                              <span className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-xs font-bold text-ink-950 hover:text-brand-700">{row.name}</span>
                                {isOwnRow ? <Badge tone="teal" className="!px-1.5 !py-0.5 !text-[9px]">You</Badge> : null}
                              </span>
                              <span className="mt-0.5 block text-[10px] text-slate-400">Resident · ledger-derived score</span>
                            </span>
                          </button>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="text-[13px] font-extrabold text-ink-950">{row.score}</span>
                          <span className="ml-1 text-[9.5px] font-medium text-slate-400">sample pts</span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="text-xs font-bold text-slate-700">{row.approvedReports}</span>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge tone="emerald" className="!px-1.5 !py-0.5 !text-[9.5px]">+{row.awards} award{row.awards === 1 ? "" : "s"}</Badge>
                            {row.reversals > 0 ? (
                              <Badge tone="red" className="!px-1.5 !py-0.5 !text-[9.5px]">{row.reversals} reversal{row.reversals === 1 ? "" : "s"}</Badge>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-slate-500">
                          {row.lastContribution ? formatShortDate(row.lastContribution) : "—"}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              selectHistory(row.userId);
                              openContributor(row.userId);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold text-brand-700 transition hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                          >
                            Details
                            <ChevronRight size={12} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5">
            <p className="text-[10px] leading-4 text-slate-500">
              Score = sum of ledger entries in the selected period (positive awards + negative reversals). Ties break by verified
              reports, then latest award, then name.
            </p>
            {anyReversal ? <Badge tone="red" dot className="!text-[9.5px]">A reversal is shown as a separate negative entry</Badge> : null}
          </div>
        </section>

        {/* Contribution history panel */}
        <section className="card flex flex-col overflow-hidden">
          <div className="border-b border-slate-100 px-4 py-3">
            <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-ink-950">
              <History size={15} className="text-brand-600" aria-hidden="true" />
              Contribution history
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500">Ledger trail for the selected citizen</p>
          </div>
          {historyEntry ? (
            <>
              <div className="px-4 pt-3.5">
                <button
                  type="button"
                  onClick={() => openContributor(historyEntry.userId)}
                  className="flex w-full items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-left transition hover:border-brand-300 hover:bg-brand-50/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <Avatar name={historyEntry.name} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-extrabold text-ink-950">{historyEntry.name}</span>
                    <span className="mt-0.5 block text-[10px] text-slate-500">
                      Rank #{historyEntry.rank} · {historyEntry.awards} award entr{historyEntry.awards === 1 ? "y" : "ies"} ·{" "}
                      {historyEntry.reversals} reversal{historyEntry.reversals === 1 ? "" : "s"}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-display text-lg font-extrabold leading-none text-ink-950">{historyEntry.score}</span>
                    <span className="text-[9px] font-semibold text-slate-400">sample pts</span>
                  </span>
                </button>
              </div>

              {historyEntry.ledger.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    icon={History}
                    title="No ledger entries in this period"
                    text="This resident has no awards or reversals for the selected period. Try All time or another contributor."
                    compact
                  />
                </div>
              ) : (
                <div className="scroll-thin mt-2 max-h-[268px] space-y-2 overflow-y-auto px-4 py-1.5">
                  {historyEntry.ledger.map((entry) => {
                    const Icon = ledgerIcon(entry);
                    const report = entry.reportId ? state.citizenReports.find((r) => r.reportId === entry.reportId) : null;
                    const actor = getUser(state, entry.createdBy);
                    return (
                      <div key={entry.ledgerEntryId} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                        <div className="flex items-start gap-2.5">
                          <span
                            className={cn(
                              "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                              entry.pointsDelta > 0 ? "bg-emerald-50 text-emerald-600" : entry.pointsDelta < 0 ? "bg-red-50 text-red-600" : "bg-slate-100 text-slate-500",
                            )}
                          >
                            <Icon size={13} aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-[11.5px] font-extrabold text-ink-950">{entryTitle(entry)}</p>
                              <Badge tone={entryTone(entry)} className="!px-1.5 !py-0.5 !font-mono !text-[10px]">
                                {entry.pointsDelta > 0 ? "+" : ""}{entry.pointsDelta} pts
                              </Badge>
                            </div>
                            <p className="mt-1 line-clamp-2 text-[10.5px] leading-4 text-slate-600">{entry.reason}</p>
                            <p className="mt-1 text-[9.5px] text-slate-400">
                              {formatShortDate(entry.createdAt)} · {actor?.fullName ?? "System"}
                              {report ? ` · ${reportReference(report.reportId)}` : ""}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mt-auto border-t border-slate-100 bg-slate-50/60 px-4 py-2.5">
                <p className="text-[10px] leading-4 text-slate-500">
                  {period === "all"
                    ? "All ledger entries are shown. A reversal keeps the earlier award and adds a negative entry, so the total falls."
                    : "Only entries dated in December 2026 are counted in this monthly view."}
                </p>
                <button
                  type="button"
                  onClick={() => historyEntry && openContributor(historyEntry.userId)}
                  className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-brand-700 transition hover:text-brand-800 hover:underline"
                >
                  Open full contributor profile
                  <ChevronRight size={12} aria-hidden="true" />
                </button>
              </div>
            </>
          ) : (
            <div className="p-4">
              <EmptyState icon={History} title="No contributor selected" text="Select a row in the ranked table to preview its ledger history." compact />
            </div>
          )}
        </section>
      </div>

      {/* Contributor drawer */}
      <Drawer
        open={drawerOpen && Boolean(drawerEntry)}
        onClose={() => setDrawerOpen(false)}
        title={drawerEntry?.name ?? "Contributor"}
        subtitle={
          drawerEntry
            ? `Rank #${drawerEntry.rank} of ${board.length} · ${periodLabel}`
            : undefined
        }
        icon={<UserRound size={18} aria-hidden="true" />}
        footer={<Button variant="secondary" onClick={() => setDrawerOpen(false)}>Close</Button>}
      >
        {drawerEntry && drawerUser ? (
          <div className="space-y-4">
            <section className="rounded-2xl border border-brand-200/70 bg-brand-50/40 p-4">
              <div className="flex items-center gap-3">
                <Avatar name={drawerEntry.name} size="lg" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold text-ink-950">{drawerUser.fullName}</p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500">Resident · joined {formatShortDate(drawerUser.createdAt)}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge tone={drawerEntry.rank === 1 ? "amber" : "teal"} dot>Rank #{drawerEntry.rank}</Badge>
                    <Badge tone="slate">Ledger-derived</Badge>
                  </div>
                </div>
              </div>
              <div className="mt-4 flex items-end justify-between gap-3 rounded-2xl bg-white px-3.5 py-3 ring-1 ring-brand-100">
                <div>
                  <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-slate-400">Score in this period</p>
                  <p className="mt-1 font-display text-[32px] font-extrabold leading-none tracking-tight text-ink-950">
                    {drawerEntry.score}
                    <span className="ml-1.5 text-[10px] font-semibold tracking-normal text-slate-500">sample pts</span>
                  </p>
                </div>
                <div className="text-right text-[10.5px] leading-4 text-slate-500">
                  <p><span className="font-bold text-emerald-700">+{periodAwardsTotal}</span> awards</p>
                  <p><span className={cn("font-bold", periodReversalsTotal < 0 ? "text-red-600" : "text-slate-500")}>{periodReversalsTotal}</span> reversals</p>
                  <p className="mt-0.5 border-t border-slate-200 pt-0.5 font-bold text-ink-950">= {drawerEntry.score} pts</p>
                </div>
              </div>
              <p className="mt-2.5 text-[10px] leading-4 text-slate-500">
                This score is the sum of ledger entries for {periodLabel.toLowerCase()}. It is not edited directly. The
                per-report award is {state.policies.pointsPerVerifiedReport} sample points (configurable; no official value is
                defined in the project documents).
              </p>
            </section>

            <section>
              <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-500">Why the score changed</h3>
              <dl className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                  <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Verified reports</dt>
                  <dd className="mt-0.5 text-base font-extrabold text-ink-950">{drawerEntry.approvedReports}</dd>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                  <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Award entries</dt>
                  <dd className="mt-0.5 text-base font-extrabold text-ink-950">{drawerEntry.awards}</dd>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                  <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Reversal entries</dt>
                  <dd className="mt-0.5 text-base font-extrabold text-ink-950">{drawerEntry.reversals}</dd>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                  <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Last award</dt>
                  <dd className="mt-1 text-[11px] font-bold text-ink-950">
                    {drawerEntry.lastContribution ? formatDateTime(drawerEntry.lastContribution) : "No award in this period"}
                  </dd>
                </div>
              </dl>
            </section>

            <section>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">Points ledger trail</h3>
                <span className="text-[10px] text-slate-400">{drawerEntry.ledger.length} entr{drawerEntry.ledger.length === 1 ? "y" : "ies"}</span>
              </div>
              {drawerEntry.ledger.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-xs text-slate-500">
                  No ledger entries in this period. Nothing has been awarded or reversed yet.
                </p>
              ) : (
                <ol className="space-y-2">
                  {drawerEntry.ledger.map((entry) => {
                    const Icon = ledgerIcon(entry);
                    const report = entry.reportId ? state.citizenReports.find((r) => r.reportId === entry.reportId) : null;
                    const actor = getUser(state, entry.createdBy);
                    return (
                      <li key={entry.ledgerEntryId} className="rounded-2xl border border-slate-200 px-3 py-2.5">
                        <div className="flex items-start gap-2.5">
                          <span
                            className={cn(
                              "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl",
                              entry.pointsDelta > 0 ? "bg-emerald-50 text-emerald-600" : entry.pointsDelta < 0 ? "bg-red-50 text-red-600" : "bg-slate-100 text-slate-500",
                            )}
                          >
                            <Icon size={14} aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="text-xs font-extrabold text-ink-950">{entryTitle(entry)}</p>
                                <p className="mt-0.5 text-[10px] text-slate-400">{formatDateTime(entry.createdAt)} · by {actor?.fullName ?? "System"}</p>
                              </div>
                              <span className={cn("shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-extrabold", entry.pointsDelta > 0 ? "bg-emerald-50 text-emerald-700" : entry.pointsDelta < 0 ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-600")}>
                                {entry.pointsDelta > 0 ? "+" : ""}{entry.pointsDelta} pts
                              </span>
                            </div>
                            <p className="mt-1.5 text-[11px] leading-4 text-slate-600">{entry.reason}</p>
                            {report ? (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <Badge tone="slate" className="!px-1.5 !py-0.5 !text-[9.5px]">{reportReference(report.reportId)}</Badge>
                                <Badge tone="slate" className="!px-1.5 !py-0.5 !text-[9.5px]">{reportTypeLabels[report.reportType]}</Badge>
                                <Badge tone={reportStatusTones[report.reportStatus]} dot className="!px-1.5 !py-0.5 !text-[9.5px]">
                                  {reportStatusLabels[report.reportStatus]}
                                </Badge>
                              </div>
                            ) : null}
                            {entry.entryType === "reversal" ? (
                              <p className="mt-1.5 flex items-start gap-1 text-[10px] leading-4 text-red-700/80">
                                <RotateCcw size={11} className="mt-0.5 shrink-0" aria-hidden="true" />
                                This negative entry lowers the aggregate. The original award entry is still kept in the ledger.
                              </p>
                            ) : null}
                            {entry.entryType === "award" ? (
                              <p className="mt-1.5 flex items-start gap-1 text-[10px] leading-4 text-emerald-700/80">
                                <ShieldCheck size={11} className="mt-0.5 shrink-0" aria-hidden="true" />
                                One award per verified report. Submitting a report never creates an award.
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            <section>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">Verified reports in this period</h3>
                <span className="text-[10px] text-slate-400">{drawerVerifiedReports.length} report{drawerVerifiedReports.length === 1 ? "" : "s"}</span>
              </div>
              {drawerVerifiedReports.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-xs text-slate-500">
                  No verified reports in this period. Only verified reports count as approved contributions.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {drawerVerifiedReports.slice(0, 6).map((report: CitizenReport) => {
                    const point = state.collectionPoints.find((p) => p.pointId === report.pointId);
                    return (
                      <li key={report.reportId} className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-[11.5px] font-bold text-ink-950">{reportTypeLabels[report.reportType]}</p>
                          <p className="mt-0.5 truncate text-[10px] text-slate-500">
                            {reportReference(report.reportId)} · {point?.name ?? "No matched point"} · verified {formatShortDate(report.updatedAt)}
                          </p>
                        </div>
                        <Badge tone={reportStatusTones[report.reportStatus]} dot className="!px-1.5 !py-0.5 !text-[9.5px]">
                          {reportStatusLabels[report.reportStatus]}
                        </Badge>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-2 flex items-start gap-1.5 text-[10px] leading-4 text-slate-500">
                <Info size={12} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                A revoked report is no longer counted as verified, but its earlier award and reversal both remain visible
                in the ledger trail above.
              </p>
            </section>

            <div className="flex items-start gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[10.5px] leading-4 text-slate-500">
              <Award size={13} className="mt-0.5 shrink-0 text-amber-500" aria-hidden="true" />
              <span>
                Demo leaderboard for {periodLabel.toLowerCase()}. Values are sample/demo only — no official point value or
                live municipal scoring service is connected.
              </span>
            </div>
          </div>
        ) : null}
      </Drawer>
    </>
  );
}
