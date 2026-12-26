import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Flag,
  Info,
  MapPin,
  RotateCcw,
  Search,
  ShieldCheck,
  UserRound,
  XCircle,
} from "lucide-react";
import type { CitizenReport, DemoState } from "../../types/domain";
import { revokeVerifiedReport, reviewReport, useDemoState } from "../../services/store";
import {
  getCurrentUser,
  getPointReports,
  getPointZone,
  getReportLedgerEntries,
  getReportVerifications,
  getUser,
} from "../../services/derived";
import { PageHeader, RoleNotice } from "../../components/layout/PageHeader";
import { Button } from "../../components/ui/Button";
import { Badge, DemoBadge } from "../../components/ui/Badge";
import { Avatar, EmptyState } from "../../components/ui/Basic";
import { Modal } from "../../components/ui/Overlay";
import { FormError, FormInfo } from "../../components/ui/Form";
import { OperationalMap, type MapMarker } from "../../components/maps/OperationalMap";
import { useToast } from "../../components/feedback/Toast";
import {
  decisionLabels,
  reportStatusLabels,
  reportStatusTones,
  reportTypeLabels,
  roleLabels,
} from "../../utils/status";
import { formatDateTime, maskEmail, maskPhone } from "../../utils/format";
import { cn } from "../../utils/cn";

type QueueTab = "awaiting" | "flagged" | "approved" | "rejected";
type DecisionAction = "approve" | "reject" | "flag" | "revoke";

function reportReference(reportId: string): string {
  return `RPT-${reportId.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase()}`;
}

const TAB_LABELS: Record<QueueTab, string> = {
  awaiting: "Awaiting Review",
  flagged: "Flagged",
  approved: "Approved",
  rejected: "Rejected",
};

function reportsForTab(state: DemoState, tab: QueueTab): CitizenReport[] {
  const sortDesc = (a: CitizenReport, b: CitizenReport, key: "submittedAt" | "updatedAt") =>
    new Date(b[key]).getTime() - new Date(a[key]).getTime();
  let list: CitizenReport[] = [];
  if (tab === "awaiting") list = state.citizenReports.filter((r) => ["submitted", "under_review"].includes(r.reportStatus));
  if (tab === "flagged") list = state.citizenReports.filter((r) => r.reportStatus === "needs_manual_review");
  if (tab === "approved") list = state.citizenReports.filter((r) => r.reportStatus === "verified");
  if (tab === "rejected") list = state.citizenReports.filter((r) => ["rejected", "withdrawn"].includes(r.reportStatus));
  return [...list].sort((a, b) => sortDesc(a, b, tab === "approved" || tab === "rejected" ? "updatedAt" : "submittedAt"));
}

export default function ReportVerificationPage() {
  const state = useDemoState();
  const toast = useToast();
  const currentUser = getCurrentUser(state);
  const canReview = Boolean(currentUser && ["municipal_officer", "admin"].includes(currentUser.role));

  const [activeTab, setActiveTab] = useState<QueueTab>("awaiting");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(() => reportsForTab(state, "awaiting")[0]?.reportId ?? null);

  const [action, setAction] = useState<DecisionAction | null>(null);
  const [actionNote, setActionNote] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [requestClarification, setRequestClarification] = useState(false);

  const [photoOpen, setPhotoOpen] = useState(false);

  const queues = useMemo(
    () => ({
      awaiting: reportsForTab(state, "awaiting"),
      flagged: reportsForTab(state, "flagged"),
      approved: reportsForTab(state, "approved"),
      rejected: reportsForTab(state, "rejected"),
    }),
    [state],
  );

  const activeQueueAll = queues[activeTab];

  const filteredQueue = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activeQueueAll;
    return activeQueueAll.filter((report) => {
      const resident = getUser(state, report.residentId);
      const hay = `${reportReference(report.reportId)} ${reportTypeLabels[report.reportType]} ${resident?.fullName ?? ""} ${report.addressOrLandmark ?? ""} ${report.description}`.toLowerCase();
      return hay.includes(q);
    });
  }, [activeQueueAll, search, state]);

  const selectedReport = useMemo(
    () => (selectedId ? state.citizenReports.find((r) => r.reportId === selectedId) ?? null : null),
    [state.citizenReports, selectedId],
  );

  const selectedInQueue = Boolean(selectedReport && filteredQueue.some((r) => r.reportId === selectedReport.reportId));
  const nextInQueueId = filteredQueue.find((r) => r.reportId !== selectedReport?.reportId)?.reportId ?? filteredQueue[0]?.reportId ?? null;
  const firstAwaitingId = queues.awaiting[0]?.reportId ?? null;

  const changeTab = (tab: QueueTab) => {
    setActiveTab(tab);
    setSearch("");
    const first = reportsForTab(state, tab)[0];
    setSelectedId(first?.reportId ?? null);
  };

  const selectReport = (reportId: string) => {
    setSelectedId(reportId);
  };

  const openAction = (next: DecisionAction) => {
    setAction(next);
    setActionNote("");
    setActionError(null);
    setRequestClarification(false);
  };

  const closeAction = () => {
    setAction(null);
    setActionNote("");
    setActionError(null);
    setRequestClarification(false);
  };

  const handleConfirmAction = () => {
    if (!action || !selectedReport) return;
    if (!canReview) {
      setActionError("Only a municipal officer or administrator can make verification decisions in this demo.");
      return;
    }
    const note = actionNote.trim();
    if (action !== "approve" && note.length < 5) {
      setActionError(
        action === "reject"
          ? "A rejection reason is required (at least 5 characters)."
          : action === "flag"
            ? "Add a note explaining why manual review is needed (at least 5 characters)."
            : "A revocation reason is required (at least 5 characters).",
      );
      return;
    }
    const ref = reportReference(selectedReport.reportId);
    try {
      if (action === "approve") {
        const result = reviewReport(selectedReport.reportId, "approved", note);
        toast.success(
          "Report approved — verified",
          result.ledgerDelta > 0
            ? `${ref}: one ledger award of +${result.ledgerDelta} sample points created. The verified report is now eligible as a priority input.`
            : `${ref}: verified. No new award was created because an award already exists for this report.`,
        );
      } else if (action === "reject") {
        reviewReport(selectedReport.reportId, "rejected", note);
        toast.success("Report rejected", `${ref}: no points were awarded. The rejection reason is saved in the review timeline.`);
      } else if (action === "flag") {
        const finalReason = requestClarification ? `Clarification requested — ${note}` : note;
        reviewReport(selectedReport.reportId, "manual_review", finalReason);
        toast.success(
          "Flagged for manual review",
          requestClarification
            ? `${ref}: moved to Manual Review. Clarification note saved (demo only — no message was sent to the resident). 0 points awarded.`
            : `${ref}: moved to Manual Review. 0 points awarded; it cannot affect priority while unverified.`,
        );
      } else {
        const result = revokeVerifiedReport(selectedReport.reportId, note);
        toast.success(
          "Approval revoked — reversal recorded",
          result.reversalDelta !== 0
            ? `${ref}: reversal entry of ${result.reversalDelta} sample points added. The original award is kept; the resident balance and rank are recalculated.`
            : `${ref}: approval revoked. No reversal entry was needed because no un-reversed award remained.`,
        );
      }
      closeAction();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "The decision could not be saved.");
    }
  };

  const selectedLedger = selectedReport ? getReportLedgerEntries(state, selectedReport.reportId) : [];
  const selectedAward = selectedLedger.filter((e) => e.entryType === "award").reduce((sum, e) => sum + e.pointsDelta, 0);
  const selectedReversal = selectedLedger.filter((e) => e.entryType === "reversal").reduce((sum, e) => sum + e.pointsDelta, 0);

  const actionMeta: Record<DecisionAction, { title: string; button: string; noteLabel: string; placeholder: string; required: boolean; info: string; tone: string }> = {
    approve: {
      title: "Approve report",
      button: "Approve & award points",
      noteLabel: "Reviewer note (optional)",
      placeholder: "e.g. Photo and location checked; waste condition confirmed at the point.",
      required: false,
      info: `Approving marks this report Verified and creates exactly one points-ledger award of +${state.policies.pointsPerVerifiedReport} sample points for the resident. The verified report becomes eligible as a priority input. Approval cannot create a second award.`,
      tone: "emerald",
    },
    reject: {
      title: "Reject report",
      button: "Reject report",
      noteLabel: "Rejection reason (required)",
      placeholder: "e.g. Photo is too old or unclear; the point could not be located.",
      required: true,
      info: "Rejecting an unverified report creates no points award. The resident sees the status as Rejected and can read this reason in their report timeline. The report cannot affect priority.",
      tone: "red",
    },
    flag: {
      title: "Flag for manual review",
      button: "Flag for manual review",
      noteLabel: "Manual review note (required)",
      placeholder: "e.g. Reused image suspected; site inspection needed before a decision.",
      required: true,
      info: "The report moves to Manual Review. It stays unverified: no points are awarded and it cannot affect priority. A suspicious or reused image is a flag for review, not automatic proof of fraud.",
      tone: "amber",
    },
    revoke: {
      title: "Revoke approval",
      button: "Revoke & record reversal",
      noteLabel: "Revocation reason (required)",
      placeholder: "e.g. Later found to be false or outdated after a field check.",
      required: true,
      info: `Revoking adds a new negative reversal ledger entry of ${selectedAward > 0 ? -selectedAward : -state.policies.pointsPerVerifiedReport} sample points linked to this report. The original +${selectedAward || state.policies.pointsPerVerifiedReport} award entry is not deleted. The resident's balance and leaderboard rank update from the ledger.`,
      tone: "red",
    },
  };

  return (
    <>
      <PageHeader
        moduleNo="08"
        title="Report Verification"
        description="Review citizen reports with photos, demo map pins, duplicate/old-image warnings and prior reports. Only authorised municipal officers and administrators can approve, reject, flag or revoke."
        meta={
          <>
            <DemoBadge />
            <Badge tone="violet" dot>OFFICER / ADMIN DECISIONS</Badge>
          </>
        }
      />

      {!canReview ? (
        <RoleNotice>
          <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            You are viewing as {roleLabels[currentUser?.role ?? "supervisor"]}. Verification decisions are read-only for
            this role — sign in as the Municipal Officer (Bilal Hussain) or Administrator demo account to approve, reject,
            flag or revoke reports.
          </span>
        </RoleNotice>
      ) : null}

      <div className="grid gap-4 xl:h-[calc(100vh-214px)] xl:max-h-[820px] xl:min-h-[580px] xl:grid-cols-[336px_minmax(0,1fr)]">
        {/* Queue */}
        <section className="card flex min-h-0 flex-col overflow-hidden">
          <div className="shrink-0 border-b border-slate-100 px-3.5 pb-3 pt-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-ink-950">
                <ClipboardCheck size={15} className="text-brand-600" aria-hidden="true" />
                Review queue
              </h2>
              <Badge tone="slate" dot>{state.citizenReports.length} demo reports</Badge>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-1.5" role="tablist" aria-label="Verification queues">
              {(Object.keys(TAB_LABELS) as QueueTab[]).map((tab) => {
                const active = tab === activeTab;
                return (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => changeTab(tab)}
                    className={cn(
                      "flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                      active
                        ? "border-brand-600 bg-brand-50 text-brand-900 shadow-sm ring-1 ring-brand-600"
                        : "border-slate-200 bg-white text-slate-500 hover:border-brand-300 hover:text-ink-900",
                    )}
                  >
                    <span className="truncate">{TAB_LABELS[tab]}</span>
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none",
                        active ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600",
                      )}
                    >
                      {queues[tab].length}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative mt-2.5">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search this queue…"
                aria-label="Search this review queue"
                className="input input-sm h-9 pl-8"
              />
            </div>
          </div>

          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-2.5">
            {filteredQueue.length === 0 ? (
              <div className="p-2">
                <EmptyState
                  icon={ClipboardCheck}
                  title={activeQueueAll.length === 0 ? `No ${TAB_LABELS[activeTab].toLowerCase()} reports` : "No reports match this search"}
                  text={
                    activeQueueAll.length === 0
                      ? activeTab === "awaiting"
                        ? "New citizen submissions arrive here as Submitted / Awaiting Verification with 0 points."
                        : activeTab === "flagged"
                          ? "Reports flagged for manual review will be listed here. No points are awarded while flagged."
                          : activeTab === "approved"
                            ? "Approved reports and their single ledger awards will be listed here."
                            : "Rejected or revoked reports will be listed here. Revoked reports keep their original award plus a negative reversal entry."
                      : "Clear the search to see all reports in this queue."
                  }
                  compact
                  action={
                    search ? (
                      <Button variant="secondary" size="sm" onClick={() => setSearch("")}>Clear search</Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <ul className="space-y-1.5">
                {filteredQueue.map((report) => {
                  const resident = getUser(state, report.residentId);
                  const active = selectedReport?.reportId === report.reportId;
                  return (
                    <li key={report.reportId}>
                      <button
                        type="button"
                        onClick={() => selectReport(report.reportId)}
                        className={cn(
                          "flex w-full items-start gap-2.5 rounded-2xl border p-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                          active
                            ? "border-brand-500 bg-brand-50/60 ring-1 ring-brand-500"
                            : "border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50/60",
                        )}
                      >
                        <span className="block h-[54px] w-[68px] shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                          {report.photoUrl ? (
                            <img src={report.photoUrl} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center text-slate-400">
                              <Camera size={16} aria-hidden="true" />
                            </span>
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className="truncate text-[11.5px] font-extrabold text-ink-950">{reportTypeLabels[report.reportType]}</span>
                            <Badge tone={reportStatusTones[report.reportStatus]} dot className="!shrink-0 !px-1.5 !py-0.5 !text-[9px]">
                              {reportStatusLabels[report.reportStatus]}
                            </Badge>
                          </span>
                          <span className="mt-0.5 block truncate text-[10.5px] font-medium text-slate-600">{resident?.fullName ?? "Resident"}</span>
                          <span className="mt-0.5 block truncate text-[9.5px] text-slate-400">
                            {reportReference(report.reportId)} · {formatDateTime(report.submittedAt)}
                          </span>
                          {report.duplicateFlag || report.imageReuseFlag ? (
                            <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 ring-1 ring-amber-200/70">
                              <AlertTriangle size={9} aria-hidden="true" />
                              {report.duplicateFlag && report.imageReuseFlag
                                ? "Duplicate + image warning"
                                : report.duplicateFlag
                                  ? "Duplicate warning"
                                  : "Old / reused image warning"}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <p className="shrink-0 border-t border-slate-100 bg-slate-50/60 px-3.5 py-2.5 text-[10px] leading-4 text-slate-500">
            New reports start as <strong className="font-semibold text-slate-600">Awaiting Verification</strong> and earn 0 points. Unverified reports
            cannot affect priority.
          </p>
        </section>

        {/* Workspace */}
        <section className="card flex min-h-0 flex-col overflow-hidden">
          {!selectedReport ? (
            <div className="flex flex-1 items-center justify-center p-5">
              <EmptyState
                icon={ClipboardCheck}
                title={activeQueueAll.length === 0 ? `${TAB_LABELS[activeTab]} queue is empty` : "Select a report to review"}
                text={
                  firstAwaitingId
                    ? "Choose a report from the queue on the left to review its photo, location, warnings and history."
                    : "No reports await review. New resident submissions will appear in the Awaiting Review queue."
                }
                action={
                  firstAwaitingId && activeTab !== "awaiting" ? (
                    <Button variant="secondary" size="sm" onClick={() => changeTab("awaiting")}>Go to Awaiting Review</Button>
                  ) : undefined
                }
              />
            </div>
          ) : (() => {
            const report = selectedReport;
            const resident = getUser(state, report.residentId);
            const point = state.collectionPoints.find((p) => p.pointId === report.pointId);
            const zone = point ? getPointZone(state, point) : null;
            const verifications = [...getReportVerifications(state, report.reportId)].sort(
              (a, b) => new Date(a.reviewedAt).getTime() - new Date(b.reviewedAt).getTime(),
            );
            const relatedReports = report.pointId
              ? getPointReports(state, report.pointId).filter((r) => r.reportId !== report.reportId).slice(0, 3)
              : [];
            const isPending = ["submitted", "under_review", "needs_manual_review"].includes(report.reportStatus);
            const isVerified = report.reportStatus === "verified";
            const isClosed = ["rejected", "withdrawn"].includes(report.reportStatus);
            const wasRevoked = selectedReversal !== 0;
            const markers: MapMarker[] = [];
            if (report.latitude !== null && report.longitude !== null) {
              markers.push({
                id: report.reportId,
                latitude: report.latitude,
                longitude: report.longitude,
                label: "Report location",
                title: reportTypeLabels[report.reportType],
                sublabel: report.addressOrLandmark ?? "Demo report location",
                variant: isVerified ? "completed" : isClosed ? "missed" : "pending",
                color: isVerified ? "#10b981" : isClosed ? "#ef4444" : "#f59e0b",
                selected: true,
              });
            }
            const ledgerSummary = isVerified
              ? `Ledger: +${selectedAward || state.policies.pointsPerVerifiedReport} sample pts award (one award per verified report)`
              : isClosed && wasRevoked
                ? `Ledger: +${selectedAward} award kept, ${selectedReversal} reversal recorded → net ${selectedAward + selectedReversal} sample pts`
                : isClosed
                  ? "Ledger: no award — rejected reports earn 0 points"
                  : "0 points until approved — this report cannot affect priority yet";

            return (
              <>
                {/* Workspace header */}
                <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="slate" className="!font-mono !text-[10px]">{reportReference(report.reportId)}</Badge>
                      <Badge tone={reportStatusTones[report.reportStatus]} dot>{reportStatusLabels[report.reportStatus]}</Badge>
                      {report.duplicateFlag ? (
                        <Badge tone="amber" icon={AlertTriangle} className="!text-[10px]">Duplicate warning</Badge>
                      ) : null}
                      {report.imageReuseFlag ? (
                        <Badge tone="amber" icon={AlertTriangle} className="!text-[10px]">Old / reused image warning</Badge>
                      ) : null}
                      <Badge tone="slate" dot className="!text-[10px]">DEMO REPORT</Badge>
                    </div>
                    <h2 className="mt-1.5 font-display text-[19px] font-extrabold leading-tight text-ink-950">
                      {reportTypeLabels[report.reportType]}
                    </h2>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Submitted {formatDateTime(report.submittedAt)} · Last updated {formatDateTime(report.updatedAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {!selectedInQueue && nextInQueueId ? (
                      <Button variant="secondary" size="sm" onClick={() => selectReport(nextInQueueId)}>
                        Next in queue
                      </Button>
                    ) : null}
                    <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-500">
                      <ShieldCheck size={11} aria-hidden="true" />
                      {report.reportStatus === "needs_manual_review" ? "Field check required" : "Citizen evidence"}
                    </span>
                  </div>
                </div>

                {/* Workspace body */}
                <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">
                  <div className="grid gap-4 lg:grid-cols-[1.02fr_0.98fr]">
                    {/* Left: photo + map */}
                    <div className="min-w-0 space-y-3">
                      <div>
                        <button
                          type="button"
                          onClick={() => report.photoUrl && setPhotoOpen(true)}
                          disabled={!report.photoUrl}
                          className={cn(
                            "group relative block h-[224px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 text-left",
                            report.photoUrl && "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2",
                          )}
                          aria-label="Open larger photo preview"
                        >
                          {report.photoUrl ? (
                            <>
                              <img src={report.photoUrl} alt={`${reportTypeLabels[report.reportType]} reported by resident`} className="h-full w-full object-cover" />
                              <span className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-ink-950/80 to-ink-950/0 px-3 pb-2.5 pt-8">
                                <span className="text-[10px] font-semibold text-white/90">Resident photo · local demo image</span>
                                <span className="rounded-lg bg-white/95 px-2 py-1 text-[10px] font-bold text-ink-900 shadow-sm">View larger</span>
                              </span>
                            </>
                          ) : (
                            <span className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-slate-400">
                              <Camera size={24} aria-hidden="true" />
                              <span className="text-[11px] font-medium">No photo attached</span>
                            </span>
                          )}
                        </button>
                        <p className="mt-1.5 flex items-start gap-1.5 text-[10px] leading-4 text-slate-500">
                          <Camera size={12} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                          Photo preview only. A duplicate or reused-image warning is a review flag, not proof of fraud. The image is stored as a
                          local demo reference or browser preview.
                        </p>
                      </div>

                      <div>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                            <MapPin size={13} aria-hidden="true" />
                            Reported location
                          </h3>
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-amber-700 ring-1 ring-amber-200/70">
                            Demo pin
                          </span>
                        </div>
                        <div className="overflow-hidden rounded-2xl border border-slate-200">
                          <OperationalMap
                            markers={markers}
                            height={156}
                            fitKey={`${report.reportId}:${report.latitude}:${report.longitude}`}
                            fitToMarkers={markers.length > 0}
                            emptyMessage={
                              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-center text-[11px] text-slate-500 shadow-sm">
                                No map pin is recorded for this report.
                              </div>
                            }
                          />
                        </div>
                        <dl className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                          <div className="rounded-xl bg-slate-50 px-2.5 py-2">
                            <dt className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Address / landmark</dt>
                            <dd className="mt-0.5 font-semibold leading-4 text-ink-950">{report.addressOrLandmark ?? "Not recorded"}</dd>
                          </div>
                          <div className="rounded-xl bg-slate-50 px-2.5 py-2">
                            <dt className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Demo coordinates</dt>
                            <dd className="mt-0.5 font-mono text-[10.5px] font-semibold text-ink-950">
                              {report.latitude !== null && report.longitude !== null
                                ? `${report.latitude.toFixed(4)}, ${report.longitude.toFixed(4)}`
                                : "Not recorded"}
                            </dd>
                          </div>
                          <div className="col-span-2 rounded-xl bg-slate-50 px-2.5 py-2">
                            <dt className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Matched collection point</dt>
                            <dd className="mt-0.5 font-semibold text-ink-950">
                              {point ? `${point.pointCode} · ${point.name}${zone ? ` · ${zone.name}` : ""}` : "No collection point matched yet — an officer can confirm the link."}
                            </dd>
                            {point ? (
                              <dd className="mt-0.5 text-[10px] text-slate-500">{point.addressOrLandmark ?? "No address on the point record"}</dd>
                            ) : null}
                          </div>
                        </dl>
                      </div>
                    </div>

                    {/* Right: resident, description, warnings, prior reports */}
                    <div className="min-w-0 space-y-3">
                      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                        <div className="flex items-start gap-2.5">
                          <Avatar name={resident?.fullName ?? "Resident"} size="sm" />
                          <div className="min-w-0 flex-1">
                            <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-slate-400">Submitted by resident</p>
                            <p className="mt-0.5 truncate text-[13px] font-extrabold text-ink-950">{resident?.fullName ?? "Unknown resident"}</p>
                            <p className="mt-0.5 truncate text-[10.5px] text-slate-500">
                              {resident ? `${maskEmail(resident.email)} · ${maskPhone(resident.phone)}` : "No linked account"}
                            </p>
                          </div>
                          <Badge tone="slate" dot className="!text-[9.5px]">Resident</Badge>
                        </div>
                        <p className="mt-2 flex items-start gap-1.5 text-[10px] leading-4 text-slate-500">
                          <UserRound size={11} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                          Residents earn sample points for verified reports; they do not need to collect waste themselves.
                        </p>
                      </div>

                      <div>
                        <h3 className="mb-1 text-xs font-extrabold uppercase tracking-wide text-slate-500">Resident description</h3>
                        <p className="rounded-2xl border border-slate-200 bg-white px-3 py-2.5 text-xs leading-5 text-slate-700">
                          “{report.description}”
                        </p>
                      </div>

                      {/* Warnings */}
                      {report.duplicateFlag || report.imageReuseFlag ? (
                        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3">
                          <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-amber-900">
                            <AlertTriangle size={13} aria-hidden="true" />
                            Review warnings
                          </p>
                          <ul className="mt-1.5 space-y-1.5 text-[11px] leading-4 text-amber-900/90">
                            {report.duplicateFlag ? (
                              <li className="flex items-start gap-1.5">
                                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-600" aria-hidden="true" />
                                <span>
                                  <strong className="font-bold">Possible duplicate:</strong> another active report exists for this collection point within
                                  the last 48 hours. Check the related reports before approving.
                                </span>
                              </li>
                            ) : null}
                            {report.imageReuseFlag ? (
                              <li className="flex items-start gap-1.5">
                                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-600" aria-hidden="true" />
                                <span>
                                  <strong className="font-bold">Old or reused image warning:</strong> this photo matches an earlier demo submission.
                                  Treat it as a flag for manual checking — not automatic proof of fraud.
                                </span>
                              </li>
                            ) : null}
                          </ul>
                        </div>
                      ) : (
                        <div className="flex items-start gap-2 rounded-2xl border border-emerald-200/70 bg-emerald-50/60 px-3 py-2.5 text-[11px] leading-4 text-emerald-900">
                          <ShieldCheck size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                          <span>No duplicate or old/reused-image warning is set on this report. Continue with the usual photo, location and description check.</span>
                        </div>
                      )}

                      {/* Related prior reports */}
                      <div>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">Related prior reports</h3>
                          <span className="text-[10px] text-slate-400">{relatedReports.length} at this point</span>
                        </div>
                        {relatedReports.length === 0 ? (
                          <p className="rounded-xl border border-dashed border-slate-200 px-3 py-2.5 text-[11px] text-slate-500">
                            {report.pointId ? "No earlier reports are recorded for this collection point." : "This report is not matched to a collection point yet, so no related reports can be listed."}
                          </p>
                        ) : (
                          <ul className="space-y-1.5">
                            {relatedReports.map((other) => (
                              <li key={other.reportId}>
                                <button
                                  type="button"
                                  onClick={() => selectReport(other.reportId)}
                                  className="flex w-full items-start justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-left transition hover:border-brand-300 hover:bg-brand-50/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                                >
                                  <span className="min-w-0">
                                    <span className="block truncate text-[11px] font-bold text-ink-950">
                                      {reportReference(other.reportId)} · {reportTypeLabels[other.reportType]}
                                    </span>
                                    <span className="mt-0.5 block truncate text-[10px] text-slate-500">
                                      {formatDateTime(other.submittedAt)} · {other.description}
                                    </span>
                                  </span>
                                  <Badge tone={reportStatusTones[other.reportStatus]} dot className="!shrink-0 !px-1.5 !py-0.5 !text-[9px]">
                                    {reportStatusLabels[other.reportStatus]}
                                  </Badge>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        <p className="mt-1 text-[10px] leading-4 text-slate-400">Click a related report to open it in this workspace. No decision is changed.</p>
                      </div>
                    </div>
                  </div>

                  {/* Review timeline */}
                  <div className="mt-4 border-t border-slate-100 pt-3.5">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                        <Clock size={13} aria-hidden="true" />
                        Review history &amp; audit timeline
                      </h3>
                      <span className="text-[10px] text-slate-400">{verifications.length + 1} event{verifications.length === 0 ? "" : "s"}</span>
                    </div>
                    <ol className="relative space-y-2.5 border-l border-slate-200 pl-4">
                      <li className="relative">
                        <span className="absolute -left-[21px] top-1 flex h-3 w-3 items-center justify-center rounded-full border-2 border-white bg-amber-500 shadow-sm" aria-hidden="true" />
                        <p className="text-[11.5px] font-bold text-ink-950">Report submitted by resident</p>
                        <p className="mt-0.5 text-[10px] text-slate-500">
                          {formatDateTime(report.submittedAt)} · Status set to Awaiting Verification · 0 points · Priority unaffected
                        </p>
                      </li>
                      {verifications.map((v) => {
                        const reviewer = getUser(state, v.reviewerUserId);
                        const dot =
                          v.decision === "approved"
                            ? "bg-emerald-500"
                            : v.decision === "rejected"
                              ? "bg-red-500"
                              : v.decision === "revoked"
                                ? "bg-red-600"
                                : "bg-violet-500";
                        const reportLedger = getReportLedgerEntries(state, report.reportId);
                        const awardForEvent = reportLedger.filter((e) => e.entryType === "award").reduce((s, e) => s + e.pointsDelta, 0);
                        const reversalForEvent = reportLedger.filter((e) => e.entryType === "reversal").reduce((s, e) => s + e.pointsDelta, 0);
                        return (
                          <li key={v.verificationId} className="relative">
                            <span className={cn("absolute -left-[21px] top-1 flex h-3 w-3 items-center justify-center rounded-full border-2 border-white shadow-sm", dot)} aria-hidden="true" />
                            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                              <p className="text-[11.5px] font-bold text-ink-950">{decisionLabels[v.decision] ?? v.decision}</p>
                              <p className="text-[10px] text-slate-400">
                                {formatDateTime(v.reviewedAt)} · {reviewer?.fullName ?? "Municipal officer"}
                                {reviewer ? ` (${roleLabels[reviewer.role]})` : ""}
                              </p>
                            </div>
                            {v.reason ? (
                              <p className="mt-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[10.5px] leading-4 text-slate-600">“{v.reason}”</p>
                            ) : null}
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[9.5px] text-slate-500">
                              {v.imageOldOrReusedFlag ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-200/70">
                                  <AlertTriangle size={9} aria-hidden="true" />
                                  Image flagged old/reused in review
                                </span>
                              ) : null}
                              {v.decision === "approved" ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800 ring-1 ring-emerald-200/70">
                                  <CheckCircle2 size={9} aria-hidden="true" />
                                  Ledger award +{awardForEvent || state.policies.pointsPerVerifiedReport} sample pts created once
                                </span>
                              ) : null}
                              {v.decision === "rejected" ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">
                                  <XCircle size={9} aria-hidden="true" />
                                  No points award created
                                </span>
                              ) : null}
                              {v.decision === "manual_review" ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-1.5 py-0.5 font-semibold text-violet-800 ring-1 ring-violet-200/70">
                                  <Flag size={9} aria-hidden="true" />
                                  Unverified · 0 points · priority unaffected
                                </span>
                              ) : null}
                              {v.decision === "revoked" ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-1.5 py-0.5 font-semibold text-red-800 ring-1 ring-red-200/70">
                                  <RotateCcw size={9} aria-hidden="true" />
                                  Reversal {reversalForEvent} sample pts · original award +{awardForEvent} kept
                                </span>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                      {verifications.length === 0 ? (
                        <li className="relative">
                          <span className="absolute -left-[21px] top-1 flex h-3 w-3 items-center justify-center rounded-full border-2 border-white bg-slate-300 shadow-sm" aria-hidden="true" />
                          <p className="text-[11.5px] font-semibold text-slate-500">No officer decision yet</p>
                          <p className="mt-0.5 text-[10px] leading-4 text-slate-500">
                            Awaiting review by a municipal officer or administrator. The report cannot affect priority until it is verified.
                          </p>
                        </li>
                      ) : null}
                    </ol>
                  </div>
                </div>

                {/* Sticky action footer */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 bg-white/95 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-[260px]">
                    <p className="flex items-start gap-1.5 text-[11px] font-semibold leading-4 text-slate-700">
                      <ShieldCheck size={13} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" />
                      <span>{ledgerSummary}</span>
                    </p>
                    {!canReview ? (
                      <p className="mt-0.5 text-[10px] leading-4 text-slate-500">View only — decisions need a municipal officer or administrator.</p>
                    ) : report.reportStatus === "needs_manual_review" ? (
                      <p className="mt-0.5 text-[10px] leading-4 text-violet-700">Flagged for manual review. Complete a field check, then approve or reject.</p>
                    ) : null}
                  </div>

                  {isPending ? (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button variant="outlineDanger" size="sm" icon={XCircle} onClick={() => openAction("reject")} disabled={!canReview}>
                        Reject
                      </Button>
                      {report.reportStatus !== "needs_manual_review" ? (
                        <Button variant="amber" size="sm" icon={Flag} onClick={() => openAction("flag")} disabled={!canReview}>
                          Flag for manual review
                        </Button>
                      ) : null}
                      <Button variant="primary" size="sm" icon={CheckCircle2} onClick={() => openAction("approve")} disabled={!canReview}>
                        Approve report
                      </Button>
                    </div>
                  ) : isVerified ? (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button variant="outlineDanger" size="sm" icon={RotateCcw} onClick={() => openAction("revoke")} disabled={!canReview}>
                        Revoke approval
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Badge tone={wasRevoked ? "red" : "slate"} dot>
                        {wasRevoked ? "Approval revoked — reversal on ledger" : "Rejected — closed, no award"}
                      </Badge>
                    </div>
                  )}
                </div>
              </>
            );
          })()}
        </section>
      </div>

      {/* Large photo preview */}
      <Modal
        open={photoOpen && Boolean(selectedReport?.photoUrl)}
        onClose={() => setPhotoOpen(false)}
        title={selectedReport ? `${reportTypeLabels[selectedReport.reportType]} · photo preview` : "Photo preview"}
        description={
          selectedReport
            ? `${reportReference(selectedReport.reportId)} · resident photo evidence (local demo image or browser preview)`
            : undefined
        }
        size="lg"
        icon={<Camera size={18} aria-hidden="true" />}
        footer={<Button variant="secondary" onClick={() => setPhotoOpen(false)}>Close</Button>}
      >
        {selectedReport?.photoUrl ? (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
            <img src={selectedReport.photoUrl} alt="Reported waste issue, larger preview" className="max-h-[65vh] w-full object-contain" />
          </div>
        ) : null}
      </Modal>

      {/* Decision modal */}
      <Modal
        open={Boolean(action && selectedReport)}
        onClose={closeAction}
        title={action ? actionMeta[action].title : "Review decision"}
        description={
          selectedReport && action
            ? `${reportReference(selectedReport.reportId)} · ${reportTypeLabels[selectedReport.reportType]} · ${reportStatusLabels[selectedReport.reportStatus]}`
            : undefined
        }
        size="md"
        icon={
          action === "approve" ? (
            <CheckCircle2 size={18} aria-hidden="true" />
          ) : action === "flag" ? (
            <Flag size={18} aria-hidden="true" />
          ) : action === "revoke" ? (
            <RotateCcw size={18} aria-hidden="true" />
          ) : (
            <XCircle size={18} aria-hidden="true" />
          )
        }
        footer={
          <>
            <Button variant="secondary" onClick={closeAction}>Cancel</Button>
            <Button
              variant={action === "approve" ? "primary" : action === "flag" ? "amber" : "danger"}
              icon={action === "approve" ? CheckCircle2 : action === "flag" ? Flag : action === "revoke" ? RotateCcw : XCircle}
              onClick={handleConfirmAction}
              disabled={!canReview}
            >
              {action ? actionMeta[action].button : "Confirm"}
            </Button>
          </>
        }
      >
        {selectedReport && action ? (
          <div className="space-y-3.5">
            <FormError message={actionError ?? undefined} />

            <div
              className={cn(
                "rounded-2xl border px-3.5 py-3 text-[11.5px] leading-5",
                actionMeta[action].tone === "emerald" && "border-emerald-200 bg-emerald-50/70 text-emerald-900",
                actionMeta[action].tone === "red" && "border-red-200 bg-red-50/70 text-red-900",
                actionMeta[action].tone === "amber" && "border-amber-200 bg-amber-50/70 text-amber-900",
              )}
            >
              <p className="flex items-start gap-2">
                <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{actionMeta[action].info}</span>
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-[11px] leading-4 text-slate-600">
              <p className="font-bold text-ink-950">{reportTypeLabels[selectedReport.reportType]} · {reportReference(selectedReport.reportId)}</p>
              <p className="mt-0.5">
                Resident: {getUser(state, selectedReport.residentId)?.fullName ?? "Unknown"} · Point:{" "}
                {state.collectionPoints.find((p) => p.pointId === selectedReport.pointId)?.name ?? "No matched point"}
              </p>
              {selectedReport.duplicateFlag || selectedReport.imageReuseFlag ? (
                <p className="mt-1 font-semibold text-amber-800">
                  Review flags: {[selectedReport.duplicateFlag ? "possible duplicate" : null, selectedReport.imageReuseFlag ? "old/reused image" : null].filter(Boolean).join(", ")}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="decision-note" className="label">
                {actionMeta[action].noteLabel}
                {actionMeta[action].required ? <span className="ml-0.5 text-red-500" aria-hidden="true">*</span> : null}
              </label>
              <textarea
                id="decision-note"
                rows={3}
                value={actionNote}
                onChange={(e) => {
                  setActionNote(e.target.value);
                  if (actionError) setActionError(null);
                }}
                placeholder={actionMeta[action].placeholder}
                className={cn("input resize-none", actionError && actionMeta[action].required && actionNote.trim().length < 5 && "input-error")}
                autoFocus
              />
              <p className="mt-1 text-[10px] leading-4 text-slate-500">
                {actionMeta[action].required
                  ? "A reason of at least 5 characters is required and is saved in the review timeline."
                  : "Optional. If left blank, a standard verification note is recorded."}
              </p>
            </div>

            {action === "flag" ? (
              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[11.5px] leading-4 text-slate-600">
                <input
                  type="checkbox"
                  checked={requestClarification}
                  onChange={(e) => setRequestClarification(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-brand-600"
                />
                <span>
                  Also request clarification from the resident. This is a demo note only — <strong className="font-semibold">no message is sent</strong> to
                  the resident and the report stays unverified.
                </span>
              </label>
            ) : null}

            {action === "revoke" ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Ledger trail for this report</p>
                {selectedLedger.length === 0 ? (
                  <p className="mt-1 text-[11px] text-slate-500">No ledger entries are linked to this report yet.</p>
                ) : (
                  <ul className="mt-1.5 space-y-1">
                    {selectedLedger.map((entry) => (
                      <li key={entry.ledgerEntryId} className="flex items-start justify-between gap-2 text-[10.5px]">
                        <span className="min-w-0 text-slate-600">
                          <span className="font-bold text-ink-950">{entry.entryType === "award" ? "Award" : entry.entryType === "reversal" ? "Reversal" : "Adjustment"}</span> ·{" "}
                          {formatDateTime(entry.createdAt)}
                        </span>
                        <span className={cn("shrink-0 font-mono font-extrabold", entry.pointsDelta < 0 ? "text-red-600" : "text-emerald-700")}>
                          {entry.pointsDelta > 0 ? "+" : ""}{entry.pointsDelta}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1.5 text-[10px] leading-4 text-slate-500">
                  After revocation, a new negative entry is added. The original entry is never deleted or edited.
                </p>
              </div>
            ) : null}

            {action === "approve" && selectedAward === 0 ? (
              <FormInfo>
                One award per report: this approval creates a single +{state.policies.pointsPerVerifiedReport} sample-point ledger entry. The award amount is a
                configurable demo value, not an official CDA amount.
              </FormInfo>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </>
  );
}
