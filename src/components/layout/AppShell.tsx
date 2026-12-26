import { useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Bell,
  CalendarDays,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  ListChecks,
  LogOut,
  MapPin,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Recycle,
  RotateCcw,
  Search,
  Truck,
  UserRound,
  X,
} from "lucide-react";
import { useDemoState, signInDemoUser, signOutDemo, resetDemoData, markAllNotificationsRead, markNotificationRead } from "../../services/store";
import {
  getCurrentUser,
  getUserNotifications,
  getTaskStops,
  getPointArea,
  getPointZone,
  getDriverUser,
  getZone,
  getArea,
} from "../../services/derived";
import { DEMO_IDENTITIES, MODULES, getModuleByPath, roleHomePath } from "../../app/modules";
import { DATE_OPTIONS, SHIFT_OPTIONS, useUi } from "../../app/ui-context";
import { roleLabels } from "../../utils/status";
import { cn } from "../../utils/cn";
import { Avatar, Switch } from "../ui/Basic";
import { DemoBadge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Overlay";
import { useToast } from "../feedback/Toast";
import { DEMO_DISCLOSURE } from "../../data/constants";
import { formatShortDate } from "../../utils/format";
import type { Notification as DemoNotification } from "../../types/domain";

function useClickOutside(ref: React.RefObject<HTMLElement>, onOutside: () => void) {
  useEffect(() => {
    const onDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (ref.current && target && !ref.current.contains(target)) onOutside();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [ref, onOutside]);
}

interface SearchResult {
  id: string;
  title: string;
  subtitle: string;
  path: string;
  type: "point" | "truck" | "driver" | "task" | "report";
}

function ModuleGuard({ path, children }: { path: string; children: React.ReactNode }) {
  const state = useDemoState();
  const { previewAll, setPreviewAll } = useUi();
  const navigate = useNavigate();
  const user = getCurrentUser(state);
  const mod = getModuleByPath(path);
  const allowed = Boolean(user && mod && (mod.allowedRoles.includes(user.role) || previewAll));
  if (allowed) return <>{children}</>;
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="card w-full max-w-lg p-7 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
          <Eye size={22} aria-hidden="true" />
        </span>
        <h2 className="mt-4 text-xl font-extrabold text-ink-950">This screen is outside your role</h2>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-500">
          The {roleLabels[user?.role ?? "resident"]} role does not have access to {mod?.title ?? "this module"} when
          role-based navigation is on. Turn on Preview all modules for the screenshot walkthrough, or switch to a
          suitable demo identity.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button variant="primary" icon={Eye} onClick={() => setPreviewAll(true)}>
            Turn on Preview all modules
          </Button>
          <Button variant="secondary" icon={ChevronRight} onClick={() => navigate(roleHomePath(user?.role ?? "resident"))}>
            Go to my home screen
          </Button>
        </div>
      </div>
    </div>
  );
}

function Sidebar({
  collapsed,
  mobileOpen,
  onCloseMobile,
  onToggleCollapse,
}: {
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onToggleCollapse: () => void;
}) {
  const state = useDemoState();
  const { previewAll, setPreviewAll } = useUi();
  const currentUser = getCurrentUser(state);
  const location = useLocation();
  const navigate = useNavigate();

  const visibleModules = useMemo(() => {
    if (previewAll || !currentUser) return MODULES;
    return MODULES.filter((m) => m.allowedRoles.includes(currentUser.role));
  }, [previewAll, currentUser]);

  return (
    <>
      {mobileOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-40 bg-ink-950/55 backdrop-blur-[2px] lg:hidden"
          onClick={onCloseMobile}
        />
      ) : null}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[272px] flex-col overflow-hidden border-r border-white/[0.06] text-slate-200 transition-transform duration-200 lg:sticky lg:top-0 lg:z-40 lg:h-screen lg:shrink-0 lg:translate-x-0",
          "bg-[radial-gradient(circle_at_18%_0%,rgba(20,184,149,0.17),transparent_36%),linear-gradient(180deg,#071521_0%,#0B1B2B_52%,#0C2233_100%)]",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
          collapsed ? "lg:w-[84px]" : "lg:w-[272px]",
        )}
        aria-label="Primary navigation"
      >
        <div
          className={cn(
            "flex h-[68px] shrink-0 items-center gap-3 border-b border-white/[0.06] px-4",
            collapsed && "lg:justify-center lg:px-2",
          )}
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-300 to-brand-600 text-ink-950 shadow-[0_10px_28px_-10px_rgba(52,211,174,0.8)]">
            <Recycle size={21} strokeWidth={2.4} aria-hidden="true" />
          </span>
          <div className={cn("min-w-0 flex-1", collapsed && "lg:hidden")}>
            <p className="font-display text-[17px] font-extrabold leading-none tracking-[-0.02em] text-white">
              SwiftSort
            </p>
            <p className="mt-1.5 text-[9px] font-bold uppercase tracking-[0.17em] text-brand-200/70">
              Smart Waste Command
            </p>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X size={18} />
          </button>
        </div>

        <div className="scroll-thin flex-1 overflow-y-auto px-3 py-3">
          <p
            className={cn(
              "mb-2 px-2.5 text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500",
              collapsed && "lg:hidden",
            )}
          >
            Approved modules · 12
          </p>
          <nav className="flex flex-col gap-0.5" aria-label="Modules">
            {visibleModules.map((mod) => {
              const Icon = mod.icon;
              const active = location.pathname === mod.path;
              return (
                <NavLink
                  key={mod.key}
                  to={mod.path}
                  onClick={onCloseMobile}
                  title={collapsed ? `${mod.number} · ${mod.title}` : undefined}
                  className={cn(
                    "group flex items-center gap-2.5 rounded-xl px-2.5 py-[7px] text-[12.5px] font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400",
                    active
                      ? "bg-white/[0.09] text-white shadow-[inset_0_0_0_1px_rgba(52,211,174,0.24)]"
                      : "text-slate-300/80 hover:bg-white/[0.05] hover:text-white",
                    collapsed && "lg:justify-center lg:px-2",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-extrabold tabular-nums transition-colors",
                      active
                        ? "bg-brand-400 text-ink-950"
                        : "bg-white/[0.05] text-slate-400 group-hover:text-brand-200",
                    )}
                  >
                    {collapsed ? <Icon size={15} strokeWidth={2.2} aria-hidden="true" /> : mod.number}
                  </span>
                  {!collapsed ? <span className="truncate">{mod.title}</span> : null}
                  {!collapsed && active ? (
                    <span className="ml-auto h-1.5 w-1.5 rounded-full bg-brand-300" aria-hidden="true" />
                  ) : null}
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className="shrink-0 border-t border-white/[0.06] p-3">
          {collapsed ? (
            <div className="hidden flex-col items-center gap-2 lg:flex">
              <button
                type="button"
                onClick={() => setPreviewAll(!previewAll)}
                title={`Preview all modules: ${previewAll ? "On" : "Off"}`}
                aria-label="Preview all modules"
                aria-pressed={previewAll}
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-xl border transition",
                  previewAll
                    ? "border-brand-300/40 bg-brand-400/15 text-brand-200"
                    : "border-white/10 bg-white/[0.04] text-slate-400 hover:text-white",
                )}
              >
                <Eye size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onToggleCollapse}
                title="Expand sidebar"
                aria-label="Expand sidebar"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-400 hover:text-white"
              >
                <PanelLeftOpen size={16} aria-hidden="true" />
              </button>
            </div>
          ) : null}
          <div className={cn(collapsed && "hidden")}>
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.04] p-2.5">
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold text-white">
                    <Eye size={12} aria-hidden="true" />
                    Preview all modules
                  </p>
                  <p className="mt-1 text-[10px] leading-4 text-slate-400">
                    {previewAll
                      ? "On — all 12 screens are visible for the walkthrough."
                      : "Off — navigation follows the active demo role."}
                  </p>
                </div>
                <Switch checked={previewAll} onChange={setPreviewAll} label="Preview all modules" />
              </div>
            </div>
            <p className="mt-2.5 px-1 text-[9.5px] leading-4 text-slate-500">
              Demo data only. No live CDA feed, sensors, CCTV, WhatsApp or Citizen Portal connection.
            </p>
          </div>
          {collapsed ? (
            <div className="mt-2 hidden justify-center lg:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="Demo data only" />
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => navigate("/auth")}
            className="mt-3 hidden w-full text-left text-[10px] text-slate-500 hover:text-slate-300 lg:block"
          >
            Signed in as{" "}
            <span className="font-semibold text-slate-300">{currentUser?.fullName ?? "Demo user"}</span>
          </button>
        </div>
      </aside>
    </>
  );
}

export function AppShell() {
  const state = useDemoState();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const prefersReduced = useReducedMotion();
  const currentUser = getCurrentUser(state);
  const {
    zoneFilter,
    setZoneFilter,
    date,
    setDate,
    shift,
    setShift,
    previewAll,
    sidebarCollapsed,
    setSidebarCollapsed,
  } = useUi();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);

  useClickOutside(searchRef, () => setSearchOpen(false));
  useClickOutside(notifRef, () => setNotifOpen(false));
  useClickOutside(userRef, () => setUserOpen(false));

  useEffect(() => {
    setMobileOpen(false);
    setSearchOpen(false);
    setNotifOpen(false);
    setUserOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSearchOpen(false);
        setNotifOpen(false);
        setUserOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const currentModule = getModuleByPath(location.pathname);

  const notifications = useMemo<DemoNotification[]>(
    () => getUserNotifications(state, currentUser?.userId),
    [state, currentUser?.userId],
  );
  const unreadCount = notifications.filter((n) => !n.readAt).length;

  const searchResults = useMemo<SearchResult[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: SearchResult[] = [];

    state.collectionPoints
      .filter((p) => {
        const area = getArea(state, p.areaId);
        return `${p.name} ${p.pointCode} ${area?.name ?? ""} ${p.pointType}`.toLowerCase().includes(q);
      })
      .slice(0, 3)
      .forEach((p) => {
        const area = getPointArea(state, p);
        results.push({
          id: `point-${p.pointId}`,
          title: p.name,
          subtitle: `Collection point · ${p.pointCode} · ${area?.name ?? "Unassigned area"}`,
          path: "/collection-points",
          type: "point",
        });
      });

    state.trucks
      .filter((t) => `${t.vehicleCode} ${t.registrationNumber ?? ""} ${t.vehicleType}`.toLowerCase().includes(q))
      .slice(0, 2)
      .forEach((t) => {
        results.push({
          id: `truck-${t.truckId}`,
          title: `${t.vehicleCode} · ${t.registrationNumber ?? "No registration"}`,
          subtitle: `Truck · ${t.vehicleType.replace(/_/g, " ")} · ${t.availabilityStatus.replace(/_/g, " ")}`,
          path: "/trucks",
          type: "truck",
        });
      });

    state.driverProfiles.forEach((d) => {
      const user = getDriverUser(state, d.driverId);
      if (!user) return;
      if (!`${user.fullName} ${d.employeeCode ?? ""}`.toLowerCase().includes(q)) return;
      if (results.filter((r) => r.type === "driver").length >= 2) return;
      results.push({
        id: `driver-${d.driverId}`,
        title: user.fullName,
        subtitle: `Driver · ${d.employeeCode ?? "No code"} · ${d.availabilityStatus.replace(/_/g, " ")}`,
        path: "/drivers",
        type: "driver",
      });
    });

    state.collectionTasks
      .filter((t) => `${t.taskReference} ${t.taskTitle}`.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((t) => {
        results.push({
          id: `task-${t.taskId}`,
          title: `${t.taskReference} · ${t.taskTitle}`,
          subtitle: `Collection task · ${t.taskStatus.replace(/_/g, " ")} · ${getTaskStops(state, t.taskId).length} stops`,
          path: "/task-assignment",
          type: "task",
        });
      });

    state.citizenReports
      .filter((r) => `${r.description} ${r.reportType.replace(/_/g, " ")} ${r.addressOrLandmark ?? ""}`.toLowerCase().includes(q))
      .slice(0, 2)
      .forEach((r) => {
        results.push({
          id: `report-${r.reportId}`,
          title: r.description.slice(0, 62) + (r.description.length > 62 ? "…" : ""),
          subtitle: `Citizen report · ${r.reportStatus.replace(/_/g, " ")}`,
          path: "/report-verification",
          type: "report",
        });
      });

    return results.slice(0, 8);
  }, [searchQuery, state]);

  const resultIcon: Record<SearchResult["type"], typeof MapPin> = {
    point: MapPin,
    truck: Truck,
    driver: UserRound,
    task: ListChecks,
    report: Camera,
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (searchResults[0]) {
      navigate(searchResults[0].path);
      setSearchQuery("");
      setSearchOpen(false);
    }
  };

  const handleNotificationClick = (notificationId: string, type: string, role: string | undefined) => {
    markNotificationRead(notificationId);
    let path: string | null = null;
    if (type === "verification" || type === "flag") {
      path = role === "municipal_officer" || role === "admin" ? "/report-verification" : null;
    } else if (["task", "route", "delay", "exception", "update"].includes(type)) {
      path = "/collection-monitoring";
    } else if (type === "report") {
      path = role === "resident" ? "/citizen-reporting" : null;
    } else if (type === "points") {
      path = role === "resident" ? "/leaderboard" : null;
    } else if (type === "shift") {
      path = role === "driver" ? "/collection-monitoring" : "/drivers";
    } else if (type === "policy") {
      path = "/drivers";
    }
    if (path) {
      setNotifOpen(false);
      navigate(path);
    }
  };

  const switchIdentity = (userId: string) => {
    try {
      const user = signInDemoUser(userId);
      setUserOpen(false);
      navigate(roleHomePath(user.role));
      toast.success("Demo identity switched", `${user.fullName} · ${roleLabels[user.role]}. Demo role switch only.`);
    } catch (err) {
      toast.error("Could not switch demo identity", err instanceof Error ? err.message : "Try again.");
    }
  };

  const handleSignOut = () => {
    signOutDemo();
    setUserOpen(false);
    navigate("/auth");
    toast.info("Signed out", "Your saved demo stop updates remain in local storage.");
  };

  const handleReset = () => {
    resetDemoData();
    setZoneFilter("all");
    setDate("2026-12-26");
    setShift("all");
    setResetOpen(false);
    setUserOpen(false);
    navigate("/auth");
    toast.info("Demo data reset", "All records are back to the seeded demo dataset. Sign in again to continue.");
  };

  const unreadBadge = unreadCount > 9 ? "9+" : String(unreadCount);
  const activeZoneName = getZone(state, zoneFilter)?.name;

  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar
        collapsed={sidebarCollapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-2 border-b border-slate-200/80 bg-white/90 px-3 backdrop-blur-md sm:px-5 lg:px-6">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-50 lg:hidden"
          >
            <Menu size={18} />
          </button>
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm hover:bg-slate-50 hover:text-ink-900 lg:flex"
          >
            {sidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>

          <div className="hidden min-w-0 items-center gap-2 text-xs text-slate-400 2xl:flex">
            <span>Workspace</span>
            <ChevronRight size={12} aria-hidden="true" />
            <span className="truncate font-semibold text-slate-600">{currentModule?.title ?? "Overview"}</span>
            {activeZoneName ? (
              <>
                <span className="mx-1 h-3 w-px bg-slate-200" aria-hidden="true" />
                <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                  <MapPin size={10} aria-hidden="true" />
                  {activeZoneName}
                </span>
              </>
            ) : null}
          </div>

          <div className="ml-auto flex items-center gap-1.5 xl:gap-2">
            {/* Zone filter */}
            <div className="relative hidden items-center md:flex">
              <MapPin size={14} className="pointer-events-none absolute left-2.5 text-slate-400" aria-hidden="true" />
              <select
                aria-label="Active zone filter"
                value={zoneFilter}
                onChange={(e) => setZoneFilter(e.target.value)}
                className="h-9 w-[132px] cursor-pointer appearance-none rounded-xl border border-slate-200 bg-white pl-8 pr-6 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-slate-300 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
              >
                <option value="all">All zones</option>
                {state.zones.map((z) => (
                  <option key={z.zoneId} value={z.zoneId}>
                    {z.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} className="pointer-events-none absolute right-2 text-slate-400" aria-hidden="true" />
            </div>

            {/* Date selector */}
            <div className="relative hidden items-center md:flex">
              <CalendarDays size={14} className="pointer-events-none absolute left-2.5 text-slate-400" aria-hidden="true" />
              <select
                aria-label="Operational date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-9 w-[136px] cursor-pointer appearance-none rounded-xl border border-slate-200 bg-white pl-8 pr-6 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-slate-300 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
              >
                {DATE_OPTIONS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} className="pointer-events-none absolute right-2 text-slate-400" aria-hidden="true" />
            </div>

            {/* Shift selector */}
            <div className="relative hidden items-center lg:flex">
              <Clock size={14} className="pointer-events-none absolute left-2.5 text-slate-400" aria-hidden="true" />
              <select
                aria-label="Shift"
                value={shift}
                onChange={(e) => setShift(e.target.value)}
                className="h-9 w-[154px] cursor-pointer appearance-none rounded-xl border border-slate-200 bg-white pl-8 pr-6 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-slate-300 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
              >
                {SHIFT_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} className="pointer-events-none absolute right-2 text-slate-400" aria-hidden="true" />
            </div>

            {/* Global search */}
            <div ref={searchRef} className="relative hidden lg:block">
              <form onSubmit={handleSearchSubmit}>
                <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                  }}
                  onFocus={() => setSearchOpen(true)}
                  placeholder="Search demo records…"
                  aria-label="Search demo records"
                  className="h-9 w-[168px] rounded-xl border border-slate-200 bg-slate-50/70 pl-8 pr-3 text-xs text-slate-700 placeholder:text-slate-400 transition focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-brand-500/10 xl:w-[196px]"
                />
              </form>
              {searchOpen ? (
                <div className="absolute right-0 top-11 z-50 w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lift">
                  <div className="border-b border-slate-100 px-3.5 py-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      {searchQuery.trim() ? `Search results · ${searchResults.length}` : "Global search"}
                    </p>
                  </div>
                  {!searchQuery.trim() ? (
                    <p className="px-3.5 py-4 text-xs leading-5 text-slate-500">
                      Search collection points, trucks, drivers, tasks and citizen reports. Results open the matching
                      module.
                    </p>
                  ) : searchResults.length === 0 ? (
                    <p className="px-3.5 py-4 text-xs leading-5 text-slate-500">
                      No demo records match “{searchQuery.trim()}”. Try a point code such as CP-F10-01 or a truck code
                      such as TRK-04.
                    </p>
                  ) : (
                    <ul className="scroll-thin max-h-[320px] overflow-y-auto p-1.5">
                      {searchResults.map((result) => {
                        const Icon = resultIcon[result.type];
                        return (
                          <li key={result.id}>
                            <button
                              type="button"
                              onClick={() => {
                                navigate(result.path);
                                setSearchQuery("");
                                setSearchOpen(false);
                              }}
                              className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-slate-50"
                            >
                              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                                <Icon size={14} aria-hidden="true" />
                              </span>
                              <span className="min-w-0">
                                <span className="block truncate text-xs font-semibold text-ink-950">{result.title}</span>
                                <span className="mt-0.5 block truncate text-[11px] text-slate-500">{result.subtitle}</span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>

            <DemoBadge className="hidden xl:inline-flex" />

            {/* Notifications */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setUserOpen(false);
                }}
                aria-label={`Notifications (${unreadCount} unread)`}
                aria-expanded={notifOpen}
                className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:bg-slate-50 hover:text-ink-900"
              >
                <Bell size={17} aria-hidden="true" />
                {unreadCount > 0 ? (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white ring-2 ring-white">
                    {unreadBadge}
                  </span>
                ) : null}
              </button>
              {notifOpen ? (
                <div className="absolute right-0 top-11 z-50 w-[350px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lift">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                    <div>
                      <p className="text-xs font-extrabold text-ink-950">Notifications</p>
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        {unreadCount} unread · {currentUser ? roleLabels[currentUser.role] : "Demo"} view
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => markAllNotificationsRead()}
                      disabled={unreadCount === 0}
                      className="rounded-lg px-2 py-1 text-[10px] font-bold text-brand-700 transition hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Mark all read
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-slate-500">No notifications for this demo identity.</p>
                  ) : (
                    <ul className="scroll-thin max-h-[330px] overflow-y-auto p-1.5">
                      {notifications.map((n) => (
                        <li key={n.notificationId}>
                          <button
                            type="button"
                            onClick={() => handleNotificationClick(n.notificationId, n.notificationType, currentUser?.role)}
                            className={cn(
                              "flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition hover:bg-slate-50",
                              !n.readAt && "bg-brand-50/40",
                            )}
                          >
                            <span
                              className={cn(
                                "mt-1 h-2 w-2 shrink-0 rounded-full",
                                n.readAt ? "bg-slate-300" : "bg-brand-500",
                              )}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-start justify-between gap-2">
                                <span className="text-xs font-semibold leading-4 text-ink-950">{n.title}</span>
                                <span className="shrink-0 text-[10px] text-slate-400">{formatShortDate(n.createdAt)}</span>
                              </span>
                              <span className="mt-0.5 block text-[11px] leading-4 text-slate-500">{n.message}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>

            {/* User menu */}
            <div ref={userRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setUserOpen((o) => !o);
                  setNotifOpen(false);
                }}
                aria-label="Open user menu and demonstration role switch"
                aria-expanded={userOpen}
                className="flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white pl-1.5 pr-2 shadow-sm transition hover:bg-slate-50"
              >
                <Avatar name={currentUser?.fullName ?? "Demo User"} size="xs" />
                <span className="hidden rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-bold text-brand-700 md:inline-flex">
                  {currentUser ? roleLabels[currentUser.role] : "Demo"}
                </span>
                <ChevronDown size={13} className="text-slate-400" aria-hidden="true" />
              </button>

              {userOpen ? (
                <div className="scroll-thin absolute right-0 top-11 z-50 max-h-[calc(100vh-5rem)] w-[326px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-lift">
                  <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5">
                    <Avatar name={currentUser?.fullName ?? "Demo User"} size="md" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-extrabold text-ink-950">{currentUser?.fullName}</p>
                      <p className="truncate text-[11px] text-slate-500">{currentUser?.email}</p>
                      <span className="mt-1 inline-flex rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-bold text-brand-700">
                        {currentUser ? roleLabels[currentUser.role] : "Demo"}
                      </span>
                    </div>
                  </div>

                  <div className="border-b border-slate-100 px-3 py-3">
                    <div className="mb-2 flex items-center justify-between px-1">
                      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                        Demonstration role switch
                      </p>
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-800">
                        Demo only
                      </span>
                    </div>
                    <p className="mb-2 px-1 text-[10px] leading-4 text-slate-400">
                      In a real system, privileged roles are assigned by the authority — never self-selected.
                    </p>
                    <div className="space-y-0.5">
                      {DEMO_IDENTITIES.map((identity) => {
                        const user = state.users.find((u) => u.email === identity.email);
                        if (!user) return null;
                        const isCurrent = user.userId === currentUser?.userId;
                        return (
                          <button
                            key={identity.role}
                            type="button"
                            onClick={() => {
                              if (isCurrent) {
                                setUserOpen(false);
                                return;
                              }
                              switchIdentity(user.userId);
                            }}
                            className={cn(
                              "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition",
                              isCurrent ? "bg-brand-50/70" : "hover:bg-slate-50",
                            )}
                          >
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-ink-900 text-brand-200">
                              {identity.role === "driver" ? (
                                <Truck size={14} aria-hidden="true" />
                              ) : identity.role === "supervisor" ? (
                                <ListChecks size={14} aria-hidden="true" />
                              ) : identity.role === "resident" ? (
                                <UserRound size={14} aria-hidden="true" />
                              ) : (
                                <Eye size={14} aria-hidden="true" />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-xs font-semibold text-ink-950">
                                {identity.label} · {user.fullName}
                              </span>
                              <span className="block text-[10px] text-slate-500">{roleLabels[user.role]}</span>
                            </span>
                            {isCurrent ? <Check size={15} className="text-brand-600" aria-label="Current demo identity" /> : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="p-2">
                    <button
                      type="button"
                      onClick={() => {
                        setUserOpen(false);
                        navigate(roleHomePath(currentUser?.role ?? "resident"));
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
                    >
                      <ChevronRight size={14} aria-hidden="true" />
                      Open my home screen
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUserOpen(false);
                        setResetOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      Reset demo data
                    </button>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-red-600 transition hover:bg-red-50"
                    >
                      <LogOut size={14} aria-hidden="true" />
                      Sign out
                    </button>
                  </div>
                  <p className="border-t border-slate-100 px-4 py-2.5 text-[10px] leading-4 text-slate-400">
                    {DEMO_DISCLOSURE}
                  </p>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main className="page-bg min-h-0 flex-1">
          <div className="mx-auto w-full max-w-[1560px] px-4 py-5 sm:px-6 lg:px-7 lg:py-6">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0, y: prefersReduced ? 0 : 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: prefersReduced ? 0 : -3 }}
                transition={{ duration: prefersReduced ? 0 : 0.18, ease: "easeOut" }}
              >
                <ModuleGuard path={location.pathname}>
                  <Outlet />
                </ModuleGuard>
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Reset demo data?"
        description="This restores the seeded demo dataset and signs you out. Local demo edits, point updates, approvals, routes and stop outcomes will be cleared."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" icon={RotateCcw} onClick={handleReset}>
              Reset demo data
            </Button>
          </>
        }
      >
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-3 text-xs leading-5 text-amber-900">
          This is a frontend-only demo. Resetting never contacts a server, CDA system or external service.
        </div>
      </Modal>
    </div>
  );
}
