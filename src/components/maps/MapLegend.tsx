import { CheckCircle2, CircleDashed, CircleSlash, Clock3, TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";

interface LegendItem {
  label: string;
  className: string;
  icon: LucideIcon;
}

const items: LegendItem[] = [
  { label: "Pending", className: "bg-amber-500", icon: Clock3 },
  { label: "Completed", className: "bg-emerald-500", icon: CheckCircle2 },
  { label: "Incomplete", className: "bg-sky-500", icon: CircleDashed },
  { label: "Missed", className: "bg-red-500", icon: CircleSlash },
  { label: "Delayed flag", className: "bg-orange-500", icon: TriangleAlert },
];

/** A compact, text-first legend. Markers also carry their status as text. */
export function MapLegend({ className }: { className?: string }) {
  return (
    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-slate-200/80 bg-white/95 px-3 py-2 text-[10px] font-semibold text-slate-600 shadow-sm ${className ?? ""}`}
    >
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5">
          <span className={`h-2 w-2 rounded-full ${item.className}`} aria-hidden="true" />
          {item.label}
        </span>
      ))}
    </div>
  );
}
