import { useMemo, useRef, useState, type DragEvent } from "react";
import {
  AlertTriangle,
  Camera,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock,
  Eye,
  Info,
  Leaf,
  MapPin,
  MoreHorizontal,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import type { CitizenReport, ReportType } from "../../types/domain";
import { submitCitizenReport, useDemoState } from "../../services/store";
import { getCurrentUser, getPointZone, getUser, getReportLedgerEntries, getReportVerifications } from "../../services/derived";
import { DEMO_IDENTITIES } from "../../app/modules";
import { PageHeader, RoleNotice } from "../../components/layout/PageHeader";
import { Button } from "../../components/ui/Button";
import { Badge, DemoBadge } from "../../components/ui/Badge";
import { Avatar, EmptyState, Segmented } from "../../components/ui/Basic";
import { Drawer } from "../../components/ui/Overlay";
import { FormError } from "../../components/ui/Form";
import { LocationPicker, OperationalMap, type MapMarker } from "../../components/maps/OperationalMap";
import { useToast } from "../../components/feedback/Toast";
import {
  decisionLabels,
  reportStatusLabels,
  reportStatusTones,
  reportTypeLabels,
  roleLabels,
} from "../../utils/status";
import { formatDateTime } from "../../utils/format";
import { cn } from "../../utils/cn";

const ISSUE_TYPES: Array<{ value: ReportType; label: string; icon: LucideIcon; help: string }> = [
  { value: "overflow", label: "Overflowing Skip / Bin", icon: Trash2, help: "Waste is spilling out of a container" },
  { value: "open_dumping", label: "Open Dumping", icon: AlertTriangle, help: "Rubbish dumped on open ground or a road" },
  { value: "missed_collection", label: "Missed Collection", icon: Clock, help: "The scheduled pickup did not happen" },
  { value: "damaged_container", label: "Damaged Container", icon: Wrench, help: "A skip, trolley or bin is broken" },
  { value: "blocked_access", label: "Blocked Access", icon: MapPin, help: "The truck cannot reach the container" },
  { value: "green_waste", label: "Green Waste", icon: Leaf, help: "Branches, leaves or garden waste" },
  { value: "other", label: "Other", icon: MoreHorizontal, help: "Another waste issue" },
];

const DEMO_PHOTOS: Array<{ label: string; url: string }> = [
  { label: "Overflowing skip", url: "/demo/overflow-skip.svg" },
  { label: "Open dumping", url: "/demo/open-dumping.svg" },
  { label: "Wheel bins", url: "/demo/wheel-bins.svg" },
  { label: "Blocked access", url: "/demo/blocked-access.svg" },
  { label: "Green waste", url: "/demo/green-waste.svg" },
];

const MAX_PHOTO_BYTES = 1_500_000;

type ReportFilter = "all" | "submitted" | "review" | "verified" | "rejected";

interface PinValue {
  latitude: number | null;
  longitude: number | null;
}

function reportReference(reportId: string): string {
  return `RPT-${reportId.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase()}`;
}

export default function CitizenReportingPage() {
  const state = useDemoState();
  const toast = useToast();
  const currentUser = getCurrentUser(state);
  const isResident = currentUser?.role === "resident";

  const resident = useMemo(() => {
    if (currentUser?.role === "resident") return currentUser;
    const demoEmail = DEMO_IDENTITIES.find((d) => d.role === "resident")?.email;
    return state.users.find((u) => u.email === demoEmail && u.role === "resident") ?? state.users.find((u) => u.role === "resident") ?? null;
  }, [currentUser, state.users]);

  const [issueType, setIssueType] = useState<ReportType>("overflow");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState("");
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [matchedPointId, setMatchedPointId] = useState("");
  const [coords, setCoords] = useState<PinValue>({ latitude: null, longitude: null });
  const [dragActive, setDragActive] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [lastSubmittedId, setLastSubmittedId] = useState<string | null>(null);

  const [reportFilter, setReportFilter] = useState<ReportFilter>("all");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const residentReports = useMemo(() => {
    if (!resident) return [];
    return state.citizenReports
      .filter((r) => r.residentId === resident.userId)
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
  }, [state.citizenReports, resident]);

  const ledgerBalance = useMemo(() => {
    if (!resident) return 0;
    return state.pointsLedger.filter((e) => e.residentId === resident.userId).reduce((sum, e) => sum + e.pointsDelta, 0);
  }, [state.pointsLedger, resident]);

  const pointsByReport = useMemo(() => {
    const map = new Map<string, { award: number; reversal: number }>();
    state.pointsLedger.forEach((e) => {
      if (!e.reportId) return;
      const entry = map.get(e.reportId) ?? { award: 0, reversal: 0 };
      if (e.entryType === "award") entry.award += e.pointsDelta;
      if (e.entryType === "reversal") entry.reversal += e.pointsDelta;
      map.set(e.reportId, entry);
    });
    return map;
  }, [state.pointsLedger]);

  const counts = useMemo(() => {
    const base: Record<ReportFilter, number> = { all: residentReports.length, submitted: 0, review: 0, verified: 0, rejected: 0 };
    residentReports.forEach((r) => {
      if (r.reportStatus === "submitted") base.submitted += 1;
      else if (r.reportStatus === "verified") base.verified += 1;
      else if (r.reportStatus === "rejected" || r.reportStatus === "withdrawn") base.rejected += 1;
      else base.review += 1;
    });
    return base;
  }, [residentReports]);

  const filterOptions: Array<{ value: ReportFilter; label: string; count: number }> = [
    { value: "all", label: "All", count: counts.all },
    { value: "submitted", label: "Awaiting", count: counts.submitted },
    { value: "review", label: "In review", count: counts.review },
    { value: "verified", label: "Verified", count: counts.verified },
    { value: "rejected", label: "Rejected", count: counts.rejected },
  ];

  const filteredReports = useMemo(() => {
    return residentReports.filter((r) => {
      if (reportFilter === "all") return true;
      if (reportFilter === "submitted") return r.reportStatus === "submitted";
      if (reportFilter === "review") return ["under_review", "needs_manual_review"].includes(r.reportStatus);
      if (reportFilter === "verified") return r.reportStatus === "verified";
      return ["rejected", "withdrawn"].includes(r.reportStatus);
    });
  }, [residentReports, reportFilter]);

  const selectedReport = useMemo(
    () => (detailId ? state.citizenReports.find((r) => r.reportId === detailId) ?? null : null),
    [state.citizenReports, detailId],
  );

  const verifiedCount = counts.verified;
  const awaitingCount = counts.submitted + counts.review;

  const clearError = (key: string) => {
    setErrors((prev) => {
      if (!prev[key] && !prev.form) return prev;
      const next = { ...prev };
      delete next[key];
      delete next.form;
      return next;
    });
  };

  const clearPhotoError = () => {
    setErrors((prev) => {
      if (!prev.photo) return prev;
      const next = { ...prev };
      delete next.photo;
      return next;
    });
  };

  const useDemoPhoto = (label: string, url: string) => {
    setPhotoUrl(url);
    setPhotoName(`${label} — demo illustration`);
    clearPhotoError();
  };

  const handleFile = (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrors((p) => ({ ...p, photo: "Choose an image file (PNG, JPG, WebP or SVG)." }));
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setErrors((p) => ({ ...p, photo: "Image must be 1.5 MB or smaller so the local demo preview can be stored in this browser." }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPhotoUrl(reader.result);
        setPhotoName(file.name);
        clearPhotoError();
      }
    };
    reader.onerror = () => {
      setErrors((p) => ({ ...p, photo: "Could not read this file. Try another image." }));
    };
    reader.readAsDataURL(file);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    handleFile(event.dataTransfer.files?.[0]);
  };

  const handleIssueType = (value: ReportType) => {
    setIssueType(value);
    clearError("issueType");
  };

  const handlePinChange = (value: PinValue) => {
    setCoords(value);
    if (value.latitude !== null && value.longitude !== null) clearError("location");
  };

  const useDemoPin = () => {
    setCoords({ latitude: 33.715, longitude: 73.071 });
    if (!address.trim()) setAddress("Blue Area service lane, Jinnah Avenue (demo landmark)");
    clearError("location");
    clearError("address");
    toast.info("Demo pin placed", "Blue Area, Islamabad · sample coordinates only. Click the map or drag the pin to move it.");
  };

  const handleMatchedPoint = (value: string) => {
    setMatchedPointId(value);
    if (!value) return;
    const point = state.collectionPoints.find((p) => p.pointId === value);
    if (!point) return;
    if (point.latitude !== null && point.longitude !== null) {
      setCoords({ latitude: point.latitude, longitude: point.longitude });
      clearError("location");
    }
    if (!address.trim() && point.addressOrLandmark) {
      setAddress(point.addressOrLandmark);
      clearError("address");
    }
  };

  const resetForm = () => {
    setIssueType("overflow");
    setPhotoUrl(null);
    setPhotoName("");
    setDescription("");
    setAddress("");
    setMatchedPointId("");
    setCoords({ latitude: null, longitude: null });
    setErrors({});
    setDragActive(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSubmit = () => {
    if (!isResident || !resident) {
      toast.error("Resident sign-in required", "Sign in with a citizen demo account to submit a report. This view is read-only for review.");
      return;
    }
    const nextErrors: Record<string, string> = {};
    if (!photoUrl) nextErrors.photo = "Add a photo or choose a demo image.";
    const trimmedDescription = description.trim();
    if (trimmedDescription.length < 10) nextErrors.description = "Add a short description (at least 10 characters).";
    else if (trimmedDescription.length > 400) nextErrors.description = "Keep the description under 400 characters.";
    if (coords.latitude === null || coords.longitude === null) nextErrors.location = "Place a demo map pin or use the demo pin button.";
    if (!address.trim()) nextErrors.address = "Add an address or landmark so crews can find the point.";
    if (!issueType) nextErrors.issueType = "Choose an issue type.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      toast.error("Check the form", "Fix the highlighted fields and submit again. No points are awarded for an incomplete report.");
      return;
    }
    try {
      const id = submitCitizenReport({
        reportType: issueType,
        description: trimmedDescription,
        photoUrl,
        latitude: coords.latitude,
        longitude: coords.longitude,
        addressOrLandmark: address.trim(),
        pointId: matchedPointId || null,
      });
      resetForm();
      setLastSubmittedId(id);
      setReportFilter("all");
      toast.success(
        "Report submitted — Awaiting Verification",
        "0 points awarded. You earn sample points only after an officer verifies the report.",
      );
    } catch (error) {
      setErrors({ form: error instanceof Error ? error.message : "Could not submit the report." });
    }
  };

  const openDetail = (reportId: string) => {
    setDetailId(reportId);
    setDetailOpen(true);
  };

  const ledgerText = (report: CitizenReport): { text: string; tone: "emerald" | "amber" | "red" | "slate"; note: string } => {
    const entry = pointsByReport.get(report.reportId);
    const award = entry?.award ?? 0;
    const reversal = entry?.reversal ?? 0;
    if (award > 0 && reversal !== 0) {
      return {
        text: `Award reversed (${reversal} sample pts)`,
        tone: "red",
        note: `Reversal entry ${reversal} pts. The original +${award} pts award is kept in the ledger.`,
      };
    }
    if (award > 0) {
      return {
        text: `+${award} sample pts`,
        tone: "emerald",
        note: "One award was created when the report was verified.",
      };
    }
    if (["submitted", "under_review", "needs_manual_review"].includes(report.reportStatus)) {
      return { text: "0 pts until verified", tone: "amber", note: "No ledger entry yet. Unverified reports earn no points." };
    }
    if (report.reportStatus === "rejected") {
      return { text: "No points awarded", tone: "slate", note: "Rejected reports do not create a points award." };
    }
    return { text: "No points", tone: "slate", note: "No ledger entry is linked to this report." };
  };

  const pointsBadgeTone: Record<string, "emerald" | "amber" | "red" | "slate"> = {
    emerald: "emerald",
    amber: "amber",
    red: "red",
    slate: "slate",
  };

  const ownerPoints = state.policies.pointsPerVerifiedReport;

  return (
    <>
      <PageHeader
        moduleNo="06"
        title="Citizen Reporting"
        description="Report overflowing or problematic waste with a photo, a short description and a map location. Points are awarded only after an officer verifies the report."
        meta={
          <>
            <DemoBadge />
            <Badge tone="amber" dot>0 POINTS UNTIL VERIFIED</Badge>
          </>
        }
      />

      {!isResident && resident ? (
        <RoleNotice>
          <Eye size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            You are viewing as {roleLabels[currentUser?.role ?? "supervisor"]}. This is a read-only preview of the resident
            experience for {resident.fullName}. Sign in with the Citizen demo account to submit a report.
          </span>
        </RoleNotice>
      ) : null}

      {!resident ? (
        <div className="card p-5">
          <EmptyState
            icon={Camera}
            title="No demo resident profile found"
            text="Reset the demo data from the user menu, or sign in with the Citizen demo account."
          />
        </div>
      ) : (
        <>
          {lastSubmittedId ? (
            <section className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                <CheckCircle2 size={18} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-extrabold text-emerald-900">
                  Report {reportReference(lastSubmittedId)} submitted — Awaiting Verification
                </p>
                <p className="mt-0.5 text-[11px] leading-4 text-emerald-800/80">
                  0 points awarded so far. It earns {ownerPoints} sample points only after a municipal officer approves it.
                  Unverified reports do not affect priority.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <Button variant="secondary" size="sm" onClick={() => openDetail(lastSubmittedId)}>
                  View report
                </Button>
                <button
                  type="button"
                  onClick={() => setLastSubmittedId(null)}
                  aria-label="Dismiss submission message"
                  className="rounded-lg p-1.5 text-emerald-800/60 transition hover:bg-emerald-100 hover:text-emerald-900"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </section>
          ) : null}

          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            {/* Report form */}
            <section className="card overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                <div>
                  <h2 className="text-sm font-extrabold text-ink-950">Report a waste issue</h2>
                  <p className="mt-0.5 text-[11px] text-slate-500">Mobile-first form · photo, description and a demo map location.</p>
                </div>
                <span className="hidden items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-500 sm:inline-flex">
                  <ShieldCheck size={11} aria-hidden="true" />
                  Resident submission
                </span>
              </div>

              <form
                className="p-3.5 sm:p-4"
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSubmit();
                }}
              >
                <fieldset disabled={!isResident} className="m-0 min-w-0 space-y-3.5 border-0 p-0">
                  <FormError message={errors.form} />

                  {/* Issue type */}
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="label !mb-0">
                        Issue type <span className="text-red-500" aria-hidden="true">*</span>
                      </span>
                      <span className="hidden text-[10px] text-slate-400 sm:inline">
                        {ISSUE_TYPES.find((t) => t.value === issueType)?.help}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="radiogroup" aria-label="Issue type">
                      {ISSUE_TYPES.map((type) => {
                        const Icon = type.icon;
                        const active = issueType === type.value;
                        return (
                          <button
                            key={type.value}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => handleIssueType(type.value)}
                            className={cn(
                              "flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2 py-1.5 text-left text-[10.5px] font-bold leading-tight transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-1",
                              active
                                ? "border-brand-600 bg-brand-50 text-brand-900 shadow-sm ring-1 ring-brand-600"
                                : "border-slate-200 bg-white text-slate-600 hover:border-brand-300 hover:bg-slate-50",
                            )}
                          >
                            <Icon size={13} className={cn("shrink-0", active ? "text-brand-700" : "text-slate-400")} aria-hidden="true" />
                            <span>{type.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    {errors.issueType ? <p className="mt-1 text-[11px] font-medium text-red-600">{errors.issueType}</p> : null}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {/* Photo */}
                    <div className="min-w-0">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="label !mb-0">
                          Photo <span className="text-red-500" aria-hidden="true">*</span>
                        </span>
                        {photoUrl ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPhotoUrl(null);
                              setPhotoName("");
                              if (fileInputRef.current) fileInputRef.current.value = "";
                            }}
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 transition hover:text-red-600"
                          >
                            <X size={11} aria-hidden="true" />
                            Remove photo
                          </button>
                        ) : null}
                      </div>

                      <input
                        ref={fileInputRef}
                        id="report-photo-input"
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => {
                          handleFile(e.target.files?.[0]);
                          e.currentTarget.value = "";
                        }}
                      />

                      {photoUrl ? (
                        <div className="relative h-[124px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                          <img src={photoUrl} alt="Selected waste issue preview" className="h-full w-full object-cover" />
                          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-ink-950/85 to-ink-950/0 px-2.5 pb-2 pt-6">
                            <span className="truncate text-[10px] font-semibold text-white/90">{photoName || "Selected photo"}</span>
                            <label
                              htmlFor="report-photo-input"
                              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-white/95 px-2 py-1 text-[10px] font-bold text-ink-900 shadow-sm transition hover:bg-white"
                            >
                              <RefreshCw size={10} aria-hidden="true" />
                              Replace
                            </label>
                          </div>
                        </div>
                      ) : (
                        <div
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragActive(true);
                          }}
                          onDragLeave={() => setDragActive(false)}
                          onDrop={handleDrop}
                          className={cn(
                            "flex h-[124px] flex-col items-center justify-center rounded-xl border-2 border-dashed px-3 text-center transition",
                            dragActive ? "border-brand-500 bg-brand-50/70" : "border-slate-300 bg-slate-50/70",
                            errors.photo && "border-red-300 bg-red-50/40",
                          )}
                        >
                          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white text-slate-400 shadow-sm ring-1 ring-slate-200/70">
                            <Upload size={15} aria-hidden="true" />
                          </span>
                          <p className="mt-1.5 text-[11px] font-semibold text-slate-600">Drop a photo here</p>
                          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-1.5">
                            <label
                              htmlFor="report-photo-input"
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10.5px] font-bold text-ink-900 shadow-sm transition hover:border-brand-300 hover:bg-brand-50/40"
                            >
                              <Camera size={11} aria-hidden="true" />
                              Choose photo
                            </label>
                            <span className="text-[10px] text-slate-400">or pick a demo image below</span>
                          </div>
                        </div>
                      )}
                      {errors.photo ? <p className="mt-1 text-[11px] font-medium text-red-600">{errors.photo}</p> : null}

                      <div className="mt-2 flex flex-wrap items-center gap-1">
                        <span className="mr-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Demo:</span>
                        {DEMO_PHOTOS.map((demo) => (
                          <button
                            key={demo.url}
                            type="button"
                            onClick={() => useDemoPhoto(demo.label, demo.url)}
                            className={cn(
                              "rounded-full border px-2 py-0.5 text-[9.5px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                              photoUrl === demo.url
                                ? "border-brand-400 bg-brand-50 text-brand-800"
                                : "border-slate-200 bg-white text-slate-500 hover:border-brand-300 hover:text-brand-700",
                            )}
                          >
                            {demo.label}
                          </button>
                        ))}
                      </div>
                      <p className="mt-1 text-[9.5px] leading-3.5 text-slate-400">
                        Preview only — the image stays in this browser (no storage upload). Max 1.5 MB.
                      </p>
                    </div>

                    {/* Description */}
                    <div className="min-w-0">
                      <label htmlFor="report-description" className="label">
                        Short description <span className="text-red-500" aria-hidden="true">*</span>
                      </label>
                      <div className="relative">
                        <textarea
                          id="report-description"
                          rows={4}
                          maxLength={400}
                          value={description}
                          onChange={(e) => {
                            setDescription(e.target.value);
                            clearError("description");
                          }}
                          placeholder="What did you see? e.g. Skip overflowing near the market entrance and blocking the footpath…"
                          className={cn("input h-[124px] resize-none pb-6", errors.description ? "input-error" : "")}
                        />
                        <span className="pointer-events-none absolute bottom-2 right-2.5 text-[10px] font-medium text-slate-400">
                          {description.trim().length}/400
                        </span>
                      </div>
                      {errors.description ? (
                        <p className="mt-1 text-[11px] font-medium text-red-600">{errors.description}</p>
                      ) : (
                        <p className="mt-1 text-[10px] leading-4 text-slate-400">
                          Required: at least 10 characters. Describe the waste and anything blocking access.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Location */}
                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="label !mb-0">
                        Location pin <span className="text-red-500" aria-hidden="true">*</span>
                      </span>
                      <button
                        type="button"
                        onClick={useDemoPin}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-brand-700 shadow-sm transition hover:border-brand-300 hover:bg-brand-50/50"
                      >
                        <MapPin size={11} aria-hidden="true" />
                        Use demo pin (Blue Area)
                      </button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-[1.02fr_0.98fr]">
                      <div>
                        <LocationPicker value={coords} onChange={handlePinChange} height={152} />
                        <div className="mt-1 flex items-center justify-between gap-2">
                          {coords.latitude !== null && coords.longitude !== null ? (
                            <>
                              <span className="text-[10px] font-semibold text-slate-500">
                                Pin: {coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)} <span className="font-normal text-slate-400">(demo)</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => setCoords({ latitude: null, longitude: null })}
                                className="text-[10px] font-bold text-slate-400 transition hover:text-red-600"
                              >
                                Clear pin
                              </button>
                            </>
                          ) : (
                            <span className="text-[10px] text-slate-400">Click the map or drag the pin to set a demo location.</span>
                          )}
                        </div>
                        {errors.location ? <p className="mt-0.5 text-[11px] font-medium text-red-600">{errors.location}</p> : null}
                      </div>

                      <div className="space-y-2">
                        <div>
                          <label htmlFor="report-point" className="label !mb-1 !text-[11px]">
                            Matched collection point <span className="font-normal text-slate-400">(optional)</span>
                          </label>
                          <select
                            id="report-point"
                            value={matchedPointId}
                            onChange={(e) => handleMatchedPoint(e.target.value)}
                            className="select h-9 text-[11.5px]"
                          >
                            <option value="">Not sure / no match</option>
                            {state.collectionPoints.map((point) => {
                              const zone = getPointZone(state, point);
                              return (
                                <option key={point.pointId} value={point.pointId}>
                                  {point.name} · {zone?.name ?? "No zone"}
                                </option>
                              );
                            })}
                          </select>
                          <p className="mt-1 text-[9.5px] leading-3.5 text-slate-400">
                            Optional. Choosing a point copies its demo pin; an officer confirms the final match.
                          </p>
                        </div>
                        <div>
                          <label htmlFor="report-address" className="label !mb-1 !text-[11px]">
                            Address or landmark <span className="text-red-500" aria-hidden="true">*</span>
                          </label>
                          <input
                            id="report-address"
                            value={address}
                            onChange={(e) => {
                              setAddress(e.target.value);
                              clearError("address");
                            }}
                            className={cn("input h-9 text-[11.5px]", errors.address ? "input-error" : "")}
                            placeholder="e.g. Jinnah Super Market entrance"
                          />
                          {errors.address ? <p className="mt-1 text-[11px] font-medium text-red-600">{errors.address}</p> : null}
                        </div>
                      </div>
                    </div>
                  </div>

                  <Button type="submit" variant="primary" icon={Send} fullWidth className="!h-10" disabled={!isResident}>
                    Submit report for verification
                  </Button>

                  <div className="flex items-start gap-1.5 rounded-xl bg-slate-50 px-3 py-2 text-[10px] leading-4 text-slate-500">
                    <ShieldCheck size={12} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" />
                    <span>
                      A new report starts as <strong className="font-semibold text-slate-700">Awaiting Verification</strong> and earns 0
                      points. Residents earn sample points for a verified report — you do not need to collect the waste yourself.
                    </span>
                  </div>
                </fieldset>
              </form>
            </section>

            {/* My Reports */}
            <section className="card overflow-hidden">
              <div className="border-b border-slate-100 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar name={resident.fullName} size="sm" />
                    <div className="min-w-0">
                      <h2 className="text-sm font-extrabold text-ink-950">My Reports</h2>
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">{resident.fullName} · demo resident account</p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[9.5px] font-bold uppercase tracking-wide text-slate-400">Ledger balance</p>
                    <p className="font-display text-lg font-extrabold leading-tight text-ink-950">
                      {ledgerBalance} <span className="text-[10px] font-semibold text-slate-500">sample pts</span>
                    </p>
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <Segmented options={filterOptions} value={reportFilter} onChange={setReportFilter} size="sm" ariaLabel="Filter my reports by status" />
                </div>
                <p className="mt-2 text-[10px] text-slate-500">
                  {residentReports.length} report{residentReports.length === 1 ? "" : "s"} · {verifiedCount} verified · {awaitingCount} awaiting
                  verification · {counts.rejected} rejected
                </p>
              </div>

              {filteredReports.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    icon={Camera}
                    title={residentReports.length === 0 ? "No reports yet" : "No reports in this view"}
                    text={
                      residentReports.length === 0
                        ? "Submit your first waste report with a photo and a demo map pin. It will appear here as Awaiting Verification."
                        : "Choose another status filter to see your other reports."
                    }
                    compact
                    action={
                      residentReports.length > 0 ? (
                        <Button variant="secondary" size="sm" onClick={() => setReportFilter("all")}>Show all reports</Button>
                      ) : undefined
                    }
                  />
                </div>
              ) : (
                <div className="scroll-thin max-h-[560px] space-y-2 overflow-y-auto p-3">
                  {filteredReports.map((report) => {
                    const point = state.collectionPoints.find((p) => p.pointId === report.pointId);
                    const pointsInfo = ledgerText(report);
                    const isNew = report.reportId === lastSubmittedId;
                    return (
                      <button
                        key={report.reportId}
                        type="button"
                        onClick={() => openDetail(report.reportId)}
                        className={cn(
                          "flex w-full items-start gap-3 rounded-2xl border bg-white p-2.5 text-left transition hover:border-brand-300 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                          isNew ? "border-brand-400 ring-1 ring-brand-300" : "border-slate-200",
                        )}
                      >
                        <span className="relative block h-[72px] w-[96px] shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                          {report.photoUrl ? (
                            <img src={report.photoUrl} alt={`${reportTypeLabels[report.reportType]} report photo`} className="h-full w-full object-cover" />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center text-slate-400">
                              <Camera size={18} aria-hidden="true" />
                            </span>
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                            <span className="text-[11.5px] font-extrabold text-ink-950">{reportTypeLabels[report.reportType]}</span>
                            <Badge tone={reportStatusTones[report.reportStatus]} dot className="!px-1.5 !py-0.5 !text-[9.5px]">
                              {reportStatusLabels[report.reportStatus]}
                            </Badge>
                          </span>
                          <span className="mt-1 line-clamp-2 block text-[11px] leading-4 text-slate-600">{report.description}</span>
                          <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              <CalendarDays size={10} aria-hidden="true" />
                              {formatDateTime(report.submittedAt)}
                            </span>
                            <span className="truncate">{report.addressOrLandmark ?? point?.name ?? "No address"}</span>
                          </span>
                          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <Badge tone={pointsBadgeTone[pointsInfo.tone]} className="!px-1.5 !py-0.5 !text-[9.5px]">
                              {pointsInfo.text}
                            </Badge>
                            {report.duplicateFlag ? (
                              <Badge tone="amber" icon={AlertTriangle} className="!px-1.5 !py-0.5 !text-[9.5px]">
                                Possible duplicate
                              </Badge>
                            ) : null}
                            {report.imageReuseFlag ? (
                              <Badge tone="amber" icon={AlertTriangle} className="!px-1.5 !py-0.5 !text-[9.5px]">
                                Old / reused image flag
                              </Badge>
                            ) : null}
                            {isNew ? (
                              <Badge tone="teal" dot className="!px-1.5 !py-0.5 !text-[9.5px]">Just submitted</Badge>
                            ) : null}
                          </span>
                        </span>
                        <ChevronRight size={14} className="mt-1 shrink-0 text-slate-300" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-[10px] leading-4 text-slate-500">
                Point amounts are sample demo values ({ownerPoints} per verified report). Scores derive from ledger entries, so a
                reversal lowers the balance without deleting the original award.
              </p>
            </section>
          </div>
        </>
      )}

      {/* Report detail drawer */}
      <Drawer
        open={detailOpen && Boolean(selectedReport)}
        onClose={() => setDetailOpen(false)}
        title={selectedReport ? reportTypeLabels[selectedReport.reportType] : "Report"}
        subtitle={selectedReport ? `${reportReference(selectedReport.reportId)} · submitted ${formatDateTime(selectedReport.submittedAt)}` : undefined}
        icon={<Camera size={18} aria-hidden="true" />}
        footer={<Button variant="secondary" onClick={() => setDetailOpen(false)}>Close</Button>}
      >
        {selectedReport ? (() => {
          const point = state.collectionPoints.find((p) => p.pointId === selectedReport.pointId);
          const pointsInfo = ledgerText(selectedReport);
          const ledgerEntries = getReportLedgerEntries(state, selectedReport.reportId);
          const verifications = [...getReportVerifications(state, selectedReport.reportId)].sort(
            (a, b) => new Date(a.reviewedAt).getTime() - new Date(b.reviewedAt).getTime(),
          );
          const markers: MapMarker[] = [];
          if (selectedReport.latitude !== null && selectedReport.longitude !== null) {
            markers.push({
              id: selectedReport.reportId,
              latitude: selectedReport.latitude,
              longitude: selectedReport.longitude,
              label: "Report pin",
              title: reportTypeLabels[selectedReport.reportType],
              sublabel: selectedReport.addressOrLandmark ?? "Demo report location",
              variant: "pending",
              color: "#0ea5e9",
              selected: true,
            });
          }
          return (
            <div className="space-y-4">
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
                {selectedReport.photoUrl ? (
                  <img src={selectedReport.photoUrl} alt="Reported waste issue" className="max-h-[230px] w-full object-cover" />
                ) : (
                  <div className="flex h-[160px] flex-col items-center justify-center gap-2 text-slate-400">
                    <Camera size={26} aria-hidden="true" />
                    <span className="text-xs font-medium">No photo preview</span>
                  </div>
                )}
              </div>
              <p className="-mt-2 text-[10px] leading-4 text-slate-400">
                Photo shown from a local demo image or browser preview only. No real storage service is used.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={reportStatusTones[selectedReport.reportStatus]} dot>{reportStatusLabels[selectedReport.reportStatus]}</Badge>
                {selectedReport.duplicateFlag ? (
                  <Badge tone="amber" icon={AlertTriangle}>Possible duplicate near this point (demo flag)</Badge>
                ) : null}
                {selectedReport.imageReuseFlag ? (
                  <Badge tone="amber" icon={AlertTriangle}>Old / reused image warning (demo flag)</Badge>
                ) : null}
                <Badge tone="slate">DEMO REPORT</Badge>
              </div>

              {/* Points outcome */}
              <section className={cn(
                "rounded-2xl border p-3.5",
                pointsInfo.tone === "emerald" && "border-emerald-200 bg-emerald-50/60",
                pointsInfo.tone === "amber" && "border-amber-200 bg-amber-50/60",
                pointsInfo.tone === "red" && "border-red-200 bg-red-50/60",
                pointsInfo.tone === "slate" && "border-slate-200 bg-slate-50",
              )}>
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">Points outcome</h3>
                <p className="mt-1.5 text-sm font-extrabold text-ink-950">{pointsInfo.text}</p>
                <p className="mt-1 text-[11px] leading-4 text-slate-600">{pointsInfo.note}</p>
                {ledgerEntries.length > 0 ? (
                  <ul className="mt-2.5 space-y-1.5">
                    {ledgerEntries.map((entry) => (
                      <li key={entry.ledgerEntryId} className="flex items-start justify-between gap-2 rounded-xl bg-white/80 px-2.5 py-2 text-[10.5px] ring-1 ring-slate-200/70">
                        <div className="min-w-0">
                          <p className="font-bold text-ink-950">
                            {entry.entryType === "award" ? "Award" : entry.entryType === "reversal" ? "Reversal" : "Manual adjustment"}
                            <span className="font-medium text-slate-500"> · {formatDateTime(entry.createdAt)}</span>
                          </p>
                          <p className="mt-0.5 leading-4 text-slate-500">{entry.reason}</p>
                        </div>
                        <span className={cn("shrink-0 font-mono text-xs font-extrabold", entry.pointsDelta < 0 ? "text-red-600" : "text-emerald-700")}>
                          {entry.pointsDelta > 0 ? "+" : ""}{entry.pointsDelta}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="mt-2 text-[10px] leading-4 text-slate-500">
                  Verified reports earn {ownerPoints} sample points (configurable). A report earns points at most once; a later
                  reversal adds a negative entry and never deletes the original award.
                </p>
              </section>

              <section>
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">Description</h3>
                <p className="mt-1.5 rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-700">{selectedReport.description}</p>
              </section>

              <section>
                <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-500">Location</h3>
                <div className="overflow-hidden rounded-2xl border border-slate-200">
                  <OperationalMap
                    markers={markers}
                    height={170}
                    fitKey={`${selectedReport.reportId}:${selectedReport.latitude}:${selectedReport.longitude}`}
                    fitToMarkers={markers.length > 0}
                    emptyMessage={
                      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-center text-[11px] text-slate-500 shadow-sm">
                        No map pin was recorded for this report.
                      </div>
                    }
                  />
                </div>
                <dl className="mt-2.5 grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-slate-50 px-3 py-2">
                    <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Address / landmark</dt>
                    <dd className="mt-0.5 font-semibold text-ink-950">{selectedReport.addressOrLandmark ?? "Not recorded"}</dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 px-3 py-2">
                    <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Demo coordinates</dt>
                    <dd className="mt-0.5 font-mono text-[10.5px] font-semibold text-ink-950">
                      {selectedReport.latitude !== null && selectedReport.longitude !== null
                        ? `${selectedReport.latitude.toFixed(4)}, ${selectedReport.longitude.toFixed(4)}`
                        : "Not recorded"}
                    </dd>
                  </div>
                  <div className="col-span-2 rounded-xl bg-slate-50 px-3 py-2">
                    <dt className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Matched collection point</dt>
                    <dd className="mt-0.5 font-semibold text-ink-950">
                      {point ? `${point.pointCode} · ${point.name}` : "No collection point matched yet — an officer can confirm the link."}
                    </dd>
                  </div>
                </dl>
              </section>

              <section>
                <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-500">Review timeline</h3>
                <ol className="relative space-y-3 border-l border-slate-200 pl-4">
                  <li className="relative">
                    <span className="absolute -left-[21px] top-0.5 flex h-3 w-3 items-center justify-center rounded-full border-2 border-white bg-amber-500 shadow-sm" aria-hidden="true" />
                    <p className="text-[11.5px] font-bold text-ink-950">Report submitted</p>
                    <p className="mt-0.5 text-[10px] text-slate-500">{formatDateTime(selectedReport.submittedAt)} · Awaiting Verification · 0 points</p>
                  </li>
                  {verifications.length === 0 ? (
                    <li className="relative">
                      <span className="absolute -left-[21px] top-0.5 flex h-3 w-3 items-center justify-center rounded-full border-2 border-white bg-slate-300 shadow-sm" aria-hidden="true" />
                      <p className="text-[11.5px] font-bold text-slate-500">Awaiting officer review</p>
                      <p className="mt-0.5 text-[10px] leading-4 text-slate-500">
                        An authorised municipal officer will review the photo, location, description and any duplicate or
                        reused-image warning.
                      </p>
                    </li>
                  ) : (
                    verifications.map((v) => {
                      const reviewer = getUser(state, v.reviewerUserId);
                      const tone = v.decision === "approved" ? "bg-emerald-500" : v.decision === "rejected" || v.decision === "revoked" ? "bg-red-500" : "bg-violet-500";
                      return (
                        <li key={v.verificationId} className="relative">
                          <span className={cn("absolute -left-[21px] top-0.5 flex h-3 w-3 items-center justify-center rounded-full border-2 border-white shadow-sm", tone)} aria-hidden="true" />
                          <p className="text-[11.5px] font-bold text-ink-950">{decisionLabels[v.decision] ?? v.decision}</p>
                          <p className="mt-0.5 text-[10px] text-slate-500">
                            {formatDateTime(v.reviewedAt)} · {reviewer?.fullName ?? "Municipal officer"}
                          </p>
                          {v.reason ? <p className="mt-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[10.5px] leading-4 text-slate-600">“{v.reason}”</p> : null}
                          {v.imageOldOrReusedFlag ? (
                            <p className="mt-1 text-[10px] font-semibold text-amber-700">Image was marked old or reused during review.</p>
                          ) : null}
                        </li>
                      );
                    })
                  )}
                </ol>
              </section>

              <div className="flex items-start gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[10.5px] leading-4 text-slate-500">
                <Info size={13} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span>
                  Only municipal officers and administrators can approve, reject, flag or revoke reports. Unverified reports
                  never affect the simulated priority score.
                </span>
              </div>
            </div>
          );
        })() : null}
      </Drawer>
    </>
  );
}
