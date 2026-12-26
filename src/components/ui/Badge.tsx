import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { Tone } from "../../utils/status";
import { cn } from "../../utils/cn";

const toneClasses: Record<Tone, string> = {
  navy: "border-ink-800 bg-ink-900 text-white",
  teal: "border-brand-200 bg-brand-50 text-brand-800",
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-700",
  amber: "border-amber-200 bg-amber-50 text-amber-800",
  red: "border-red-200 bg-red-50 text-red-700",
  blue: "border-sky-200 bg-sky-50 text-sky-700",
  slate: "border-slate-200 bg-slate-100 text-slate-600",
  violet: "border-violet-200 bg-violet-50 text-violet-700",
};

const dotClasses: Record<Tone, string> = {
  navy: "bg-brand-300",
  teal: "bg-brand-500",
  emerald: "bg-emerald-500",
  amber: "bg-amber-500",
  red: "bg-red-500",
  blue: "bg-sky-500",
  slate: "bg-slate-400",
  violet: "bg-violet-500",
};

interface BadgeProps {
  tone?: Tone;
  children: ReactNode;
  icon?: LucideIcon;
  dot?: boolean;
  className?: string;
  title?: string;
}

export function Badge({ tone = "slate", children, icon: Icon, dot = false, className, title }: BadgeProps) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none",
        toneClasses[tone],
        className,
      )}
    >
      {dot ? <span className={cn("h-1.5 w-1.5 rounded-full", dotClasses[tone])} aria-hidden="true" /> : null}
      {Icon ? <Icon size={12} strokeWidth={2.4} aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export function DemoBadge({ className, label = "DEMO DATA" }: { className?: string; label?: string }) {
  return (
    <span
      title="Synthetic demonstration data. Not an official CDA record."
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-300/70 bg-amber-50 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.1em] text-amber-800",
        className,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
      {label}
    </span>
  );
}

export function DemoTelemetryBadge({ className }: { className?: string }) {
  return (
    <span
      title="Sample telemetry for interface demonstration. The project has no live CDA tracking connection."
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.1em] text-sky-800",
        className,
      )}
    >
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-500 motion-reduce:animate-none" aria-hidden="true" />
      DEMO TELEMETRY
    </span>
  );
}
