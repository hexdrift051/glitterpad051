import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "../../utils/cn";
import type { Tone } from "../../utils/status";

/* ------------------------------- Avatar ---------------------------------- */

const avatarPalette = [
  "bg-brand-100 text-brand-800",
  "bg-sky-100 text-sky-800",
  "bg-amber-100 text-amber-800",
  "bg-violet-100 text-violet-800",
  "bg-rose-100 text-rose-800",
  "bg-emerald-100 text-emerald-800",
];

export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function Avatar({
  name,
  size = "md",
  className,
}: {
  name: string;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const sizes = {
    xs: "h-6 w-6 text-[9px]",
    sm: "h-8 w-8 text-[10px]",
    md: "h-10 w-10 text-xs",
    lg: "h-12 w-12 text-sm",
  };
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash + name.charCodeAt(i) * 31) % avatarPalette.length;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-bold ring-2 ring-white",
        sizes[size],
        avatarPalette[hash],
        className,
      )}
      aria-hidden="true"
    >
      {initialsOf(name)}
    </span>
  );
}

/* ------------------------------- StatCard -------------------------------- */

const statIconTones: Record<Tone, string> = {
  teal: "bg-brand-50 text-brand-700",
  emerald: "bg-emerald-50 text-emerald-600",
  amber: "bg-amber-50 text-amber-600",
  red: "bg-red-50 text-red-600",
  blue: "bg-sky-50 text-sky-600",
  slate: "bg-slate-100 text-slate-600",
  violet: "bg-violet-50 text-violet-600",
  navy: "bg-ink-900 text-brand-200",
};

const statAccent: Record<Tone, string> = {
  teal: "from-brand-500/70 to-brand-300/0",
  emerald: "from-emerald-500/70 to-emerald-300/0",
  amber: "from-amber-500/70 to-amber-300/0",
  red: "from-red-500/70 to-red-300/0",
  blue: "from-sky-500/70 to-sky-300/0",
  slate: "from-slate-400/70 to-slate-300/0",
  violet: "from-violet-500/70 to-violet-300/0",
  navy: "from-brand-400/80 to-brand-300/0",
};

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "teal",
  className,
  onClick,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: LucideIcon;
  tone?: Tone;
  className?: string;
  onClick?: () => void;
}) {
  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "card relative overflow-hidden p-4 text-left transition-all",
        onClick && "hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
        className,
      )}
    >
      <span className={cn("absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r", statAccent[tone])} aria-hidden="true" />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-slate-500">{label}</p>
          <p className="mt-1.5 font-display text-[26px] font-extrabold leading-none tracking-tight text-ink-950">{value}</p>
          {hint ? <p className="mt-2 text-[11px] leading-4 text-slate-500">{hint}</p> : null}
        </div>
        {Icon ? (
          <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", statIconTones[tone])}>
            <Icon size={17} strokeWidth={2.1} aria-hidden="true" />
          </span>
        ) : null}
      </div>
    </Comp>
  );
}

/* ------------------------------ EmptyState ------------------------------- */

export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
  className,
  compact = false,
}: {
  icon: LucideIcon;
  title: string;
  text?: string;
  action?: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/40 text-center",
        compact ? "px-4 py-6" : "px-6 py-10",
        className,
      )}
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-slate-400 shadow-sm ring-1 ring-slate-200/70">
        <Icon size={20} aria-hidden="true" />
      </span>
      <p className="mt-3 text-sm font-bold text-ink-900">{title}</p>
      {text ? <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500">{text}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/* ------------------------------- Segmented ------------------------------- */

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  className,
  ariaLabel,
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100/70 p-1",
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition-all",
              size === "sm" ? "px-2.5 py-1.5 text-[11px]" : "px-3 py-1.5 text-xs",
              active
                ? "bg-white text-ink-950 shadow-sm ring-1 ring-slate-200/70"
                : "text-slate-500 hover:text-ink-900",
            )}
          >
            {opt.label}
            {opt.count !== undefined ? (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none",
                  active ? "bg-brand-50 text-brand-700" : "bg-slate-200/80 text-slate-600",
                )}
              >
                {opt.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------- Switch --------------------------------- */

export function Switch({
  checked,
  onChange,
  label,
  id,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  id?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "border-brand-600 bg-brand-600" : "border-slate-300 bg-slate-200",
      )}
    >
      <span
        className={cn(
          "inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform",
          checked ? "translate-x-[18px]" : "translate-x-[2px]",
        )}
        aria-hidden="true"
      />
    </button>
  );
}

/* ------------------------------ ProgressBar ------------------------------ */

export function ProgressBar({
  value,
  tone = "teal",
  className,
  label,
}: {
  value: number;
  tone?: Tone;
  className?: string;
  label?: string;
}) {
  const bars: Record<Tone, string> = {
    teal: "bg-brand-500",
    emerald: "bg-emerald-500",
    amber: "bg-amber-500",
    red: "bg-red-500",
    blue: "bg-sky-500",
    slate: "bg-slate-400",
    violet: "bg-violet-500",
    navy: "bg-ink-900",
  };
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      aria-label={label}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80", className)}
    >
      <div
        className={cn("h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none", bars[tone])}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

/* -------------------------------- IconButton ------------------------------ */

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  label: string;
  variant?: "ghost" | "outline" | "danger";
  size?: "sm" | "md";
}

export function IconButton({ icon: Icon, label, variant = "ghost", size = "md", className, ...rest }: IconButtonProps) {
  const styles = {
    ghost: "text-slate-500 hover:bg-slate-100 hover:text-ink-900",
    outline: "border border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-50 hover:text-ink-900",
    danger: "text-slate-400 hover:bg-red-50 hover:text-red-600",
  };
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-40",
        size === "sm" ? "h-7 w-7" : "h-9 w-9",
        styles[variant],
        className,
      )}
      {...rest}
    >
      <Icon size={size === "sm" ? 14 : 17} aria-hidden="true" />
    </button>
  );
}
