import type { ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "../../utils/cn";

interface FieldProps {
  label: string;
  htmlFor?: string;
  error?: string | null;
  hint?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}

export function Field({ label, htmlFor, error, hint, required, children, className }: FieldProps) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="label">
        {label}
        {required ? <span className="ml-0.5 text-red-500" aria-hidden="true">*</span> : null}
      </label>
      {children}
      {error ? (
        <p className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-red-600" role="alert">
          <AlertCircle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-[11px] leading-4 text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium leading-5 text-red-700"
    >
      <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function FormInfo({ children, tone = "teal" }: { children: ReactNode; tone?: "teal" | "amber" | "slate" | "red" | "sky" }) {
  const tones = {
    teal: "border-brand-200 bg-brand-50/70 text-brand-900",
    amber: "border-amber-200 bg-amber-50/80 text-amber-900",
    slate: "border-slate-200 bg-slate-50 text-slate-600",
    red: "border-red-200 bg-red-50 text-red-800",
    sky: "border-sky-200 bg-sky-50 text-sky-900",
  };
  return (
    <div className={cn("rounded-xl border px-3.5 py-2.5 text-xs leading-5", tones[tone])}>{children}</div>
  );
}

export function RequiredNote() {
  return (
    <p className="text-[11px] text-slate-400">
      <span className="text-red-500">*</span> Required field
    </p>
  );
}
