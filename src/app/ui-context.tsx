import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { DEMO_DATE } from "../data/constants";

export interface UiPreferences {
  zoneFilter: string;
  date: string;
  shift: string;
  previewAll: boolean;
  sidebarCollapsed: boolean;
}

export const SHIFT_OPTIONS = [
  { value: "all", label: "All shifts" },
  { value: "morning", label: "Morning · 06:30–14:30" },
  { value: "afternoon", label: "Afternoon · 13:00–21:00" },
];

export const DATE_OPTIONS = [
  { value: "2026-12-26", label: "Sat 26 Dec 2026" },
  { value: "2026-12-25", label: "Fri 25 Dec 2026" },
  { value: "2026-12-24", label: "Thu 24 Dec 2026" },
];

const UI_KEY = "swiftsort-ui-prefs-v1";

const DEFAULT_UI: UiPreferences = {
  zoneFilter: "all",
  date: DEMO_DATE,
  shift: "all",
  previewAll: true,
  sidebarCollapsed: false,
};

function loadUi(): UiPreferences {
  if (typeof window === "undefined") return DEFAULT_UI;
  try {
    const raw = window.localStorage.getItem(UI_KEY);
    if (!raw) return DEFAULT_UI;
    const parsed = JSON.parse(raw) as Partial<UiPreferences>;
    return {
      zoneFilter: typeof parsed.zoneFilter === "string" ? parsed.zoneFilter : "all",
      date: typeof parsed.date === "string" ? parsed.date : DEMO_DATE,
      shift: typeof parsed.shift === "string" ? parsed.shift : "all",
      previewAll: typeof parsed.previewAll === "boolean" ? parsed.previewAll : true,
      sidebarCollapsed: typeof parsed.sidebarCollapsed === "boolean" ? parsed.sidebarCollapsed : false,
    };
  } catch {
    return DEFAULT_UI;
  }
}

interface UiContextValue extends UiPreferences {
  setZoneFilter: (value: string) => void;
  setDate: (value: string) => void;
  setShift: (value: string) => void;
  setPreviewAll: (value: boolean) => void;
  setSidebarCollapsed: (value: boolean) => void;
}

const UiContext = createContext<UiContextValue | null>(null);

export function UiProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<UiPreferences>(() => loadUi());

  useEffect(() => {
    try {
      window.localStorage.setItem(UI_KEY, JSON.stringify(prefs));
    } catch {
      // UI preferences are non-critical.
    }
  }, [prefs]);

  const update = useCallback((patch: Partial<UiPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const value = useMemo<UiContextValue>(
    () => ({
      ...prefs,
      setZoneFilter: (zoneFilter) => update({ zoneFilter }),
      setDate: (date) => update({ date }),
      setShift: (shift) => update({ shift }),
      setPreviewAll: (previewAll) => update({ previewAll }),
      setSidebarCollapsed: (sidebarCollapsed) => update({ sidebarCollapsed }),
    }),
    [prefs, update],
  );

  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function useUi(): UiContextValue {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error("useUi must be used inside UiProvider");
  return ctx;
}
