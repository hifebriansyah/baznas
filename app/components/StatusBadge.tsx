import type { PermohonanStatus } from "~/lib/types";
import { STATUS_LABELS, STATUS_SHORT } from "~/lib/constants";

interface StatusBadgeProps {
  status: PermohonanStatus | string;
  size?: "sm" | "md";
  /** the short code (AA, MW, ...) as tables show it; the full name is the tooltip */
  short?: boolean;
}

const STYLES: Record<string, { badge: string; dot: string }> = {
  aa: {
    badge: "bg-slate-100 text-slate-700 ring-slate-200",
    dot: "bg-slate-500",
  },
  mw: {
    badge: "bg-sky-50 text-sky-800 ring-sky-200",
    dot: "bg-sky-500",
  },
  mk: {
    badge: "bg-amber-50 text-amber-800 ring-amber-200",
    dot: "bg-amber-500",
  },
  dtw: {
    badge: "bg-rose-50 text-rose-800 ring-rose-200",
    dot: "bg-rose-500",
  },
  ds: {
    badge: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    dot: "bg-emerald-600",
  },
  dtk: {
    badge: "bg-rose-100 text-rose-800 ring-rose-300",
    dot: "bg-rose-600",
  },
  ar: {
    badge: "bg-teal-50 text-teal-900 ring-teal-200",
    dot: "bg-teal-600",
  },
};

export function StatusBadge({ status, size = "md", short = false }: StatusBadgeProps) {
  const style = STYLES[status] || STYLES.aa;
  const full = STATUS_LABELS[status] || status;
  const label = short ? (STATUS_SHORT[status] ?? status) : full;
  const pad = size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-xs";

  return (
    <span
      title={short ? full : undefined}
      className={`inline-flex items-center gap-1.5 rounded-full font-medium ring-1 ring-inset ${pad} ${style.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
      {label}
    </span>
  );
}
