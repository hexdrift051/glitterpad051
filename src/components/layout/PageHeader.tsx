import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

interface PageHeaderProps {
  moduleNo?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  meta?: ReactNode;
}

export function PageHeader({ moduleNo, title, description, actions, meta }: PageHeaderProps) {
  return (
    <header className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
          <span>Operations</span>
          <ChevronRight size={11} aria-hidden="true" />
          <span className="font-semibold text-slate-500">
            {moduleNo ? `Module ${moduleNo} · ` : ""}
            {title}
          </span>
        </nav>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
          <h1 className="font-display text-[26px] font-extrabold leading-tight tracking-[-0.025em] text-ink-950 sm:text-[30px]">
            {title}
          </h1>
          {meta}
        </div>
        {description ? (
          <p className="mt-1.5 max-w-3xl text-[13px] leading-5 text-slate-500">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function RoleNotice({ children, tone = "amber" }: { children: ReactNode; tone?: "amber" | "slate" | "teal" }) {
  const tones = {
    amber: "border-amber-200 bg-amber-50/80 text-amber-900",
    slate: "border-slate-200 bg-slate-50 text-slate-600",
    teal: "border-brand-200 bg-brand-50/70 text-brand-900",
  };
  return (
    <div className={`mb-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs leading-5 ${tones[tone]}`}>
      {children}
    </div>
  );
}
