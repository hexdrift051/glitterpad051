import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Loader2, type LucideIcon } from "lucide-react";
import { cn } from "../../utils/cn";

type Variant = "primary" | "dark" | "secondary" | "ghost" | "danger" | "outlineDanger" | "amber";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary:
    "bg-brand-600 text-white shadow-[0_10px_24px_-12px_rgba(13,148,136,0.9)] hover:bg-brand-700 active:bg-brand-800",
  dark: "bg-ink-900 text-white shadow-[0_10px_24px_-12px_rgba(11,27,43,0.8)] hover:bg-ink-800 active:bg-ink-950",
  secondary:
    "border border-slate-200 bg-white text-slate-700 shadow-sm hover:border-slate-300 hover:bg-slate-50 active:bg-slate-100",
  ghost: "text-slate-600 hover:bg-slate-100 hover:text-ink-900 active:bg-slate-200",
  danger: "bg-red-600 text-white shadow-[0_10px_24px_-12px_rgba(220,38,38,0.8)] hover:bg-red-700",
  outlineDanger: "border border-red-200 bg-white text-red-700 hover:bg-red-50",
  amber: "border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100",
};

const sizes: Record<Size, string> = {
  sm: "h-8 gap-1.5 rounded-lg px-2.5 text-xs",
  md: "h-10 gap-2 rounded-xl px-4 text-[13px]",
  lg: "h-11 gap-2 rounded-xl px-5 text-sm",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: LucideIcon;
  iconRight?: LucideIcon;
  loading?: boolean;
  fullWidth?: boolean;
  children?: ReactNode;
}

export function Button({
  variant = "secondary",
  size = "md",
  icon: Icon,
  iconRight: IconRight,
  loading = false,
  fullWidth = false,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        "inline-flex shrink-0 items-center justify-center whitespace-nowrap font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        variants[variant],
        sizes[size],
        fullWidth && "w-full",
        className,
      )}
      {...rest}
    >
      {loading ? (
        <Loader2 size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
      ) : Icon ? (
        <Icon size={size === "sm" ? 14 : 16} strokeWidth={2.2} aria-hidden="true" />
      ) : null}
      {children}
      {IconRight && !loading ? (
        <IconRight size={size === "sm" ? 14 : 16} strokeWidth={2.2} aria-hidden="true" />
      ) : null}
    </button>
  );
}
