import {
  Camera,
  ClipboardCheck,
  Layers3,
  ListChecks,
  MapPin,
  Radar,
  Route,
  ShieldCheck,
  Sparkles,
  Trophy,
  Truck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import type { UserRole } from "../types/domain";

export interface ModuleDef {
  number: string;
  key: string;
  title: string;
  path: string;
  icon: LucideIcon;
  allowedRoles: UserRole[];
}

const ALL: UserRole[] = ["resident", "driver", "supervisor", "municipal_officer", "admin"];

/** The 12 approved modules in the exact order from the Long Proposal. */
export const MODULES: ModuleDef[] = [
  {
    number: "01",
    key: "user-authentication",
    title: "User Authentication",
    path: "/auth",
    icon: ShieldCheck,
    allowedRoles: ALL,
  },
  {
    number: "02",
    key: "collection-points",
    title: "Collection Points",
    path: "/collection-points",
    icon: MapPin,
    allowedRoles: ["supervisor", "municipal_officer", "admin"],
  },
  {
    number: "03",
    key: "area-management",
    title: "Area Management",
    path: "/areas",
    icon: Layers3,
    allowedRoles: ["supervisor", "municipal_officer", "admin"],
  },
  {
    number: "04",
    key: "truck-management",
    title: "Truck Management",
    path: "/trucks",
    icon: Truck,
    allowedRoles: ["supervisor", "municipal_officer", "admin"],
  },
  {
    number: "05",
    key: "driver-management",
    title: "Driver Management",
    path: "/drivers",
    icon: UserRound,
    allowedRoles: ["supervisor", "municipal_officer", "admin"],
  },
  {
    number: "06",
    key: "citizen-reporting",
    title: "Citizen Reporting",
    path: "/citizen-reporting",
    icon: Camera,
    allowedRoles: ["resident", "supervisor", "municipal_officer", "admin"],
  },
  {
    number: "07",
    key: "citizen-leaderboard",
    title: "Citizen Leaderboard",
    path: "/leaderboard",
    icon: Trophy,
    allowedRoles: ALL,
  },
  {
    number: "08",
    key: "report-verification",
    title: "Report Verification",
    path: "/report-verification",
    icon: ClipboardCheck,
    allowedRoles: ["municipal_officer", "admin"],
  },
  {
    number: "09",
    key: "collection-monitoring",
    title: "Collection Monitoring",
    path: "/collection-monitoring",
    icon: Radar,
    allowedRoles: ["driver", "supervisor", "municipal_officer", "admin"],
  },
  {
    number: "10",
    key: "task-assignment",
    title: "Task Assignment",
    path: "/task-assignment",
    icon: ListChecks,
    allowedRoles: ["supervisor", "admin"],
  },
  {
    number: "11",
    key: "route-optimization",
    title: "Route Optimization",
    path: "/route-optimization",
    icon: Route,
    allowedRoles: ["supervisor", "admin"],
  },
  {
    number: "12",
    key: "ai-prioritization",
    title: "AI Prioritization",
    path: "/ai-prioritization",
    icon: Sparkles,
    allowedRoles: ["supervisor", "municipal_officer", "admin"],
  },
];

export function getModuleByPath(path: string): ModuleDef | undefined {
  return MODULES.find((m) => m.path === path);
}

export function canAccessModule(role: UserRole, path: string): boolean {
  const mod = getModuleByPath(path);
  if (!mod) return false;
  return mod.allowedRoles.includes(role);
}

export function roleHomePath(role: UserRole): string {
  return role === "resident" ? "/citizen-reporting" : "/collection-monitoring";
}

export const DEMO_IDENTITIES: Array<{ role: UserRole; label: string; email: string }> = [
  { role: "resident", label: "Citizen", email: "ayesha.resident@demo.swiftsort.pk" },
  { role: "driver", label: "Driver", email: "imran.driver@demo.swiftsort.pk" },
  { role: "supervisor", label: "Supervisor", email: "supervisor@demo.swiftsort.pk" },
  { role: "municipal_officer", label: "Officer", email: "officer@demo.swiftsort.pk" },
  { role: "admin", label: "Admin", email: "admin@demo.swiftsort.pk" },
];
