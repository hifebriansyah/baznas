import type { ChartRow } from "~/lib/types";

export type Metric = "n" | "nominal";

const PALETTE = ["#1a8f52", "#0ea5e9", "#f59e0b", "#8b5cf6", "#ef4444", "#14b8a6", "#ec4899", "#64748b"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const compact = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 });

export function formatMetric(value: number, metric: Metric) {
  return metric === "nominal" ? `Rp ${compact.format(value)}` : String(value);
}

interface Props {
  rows: ChartRow[];
  metric: Metric;
  /** "bulan": twelve columns of one year. "kecamatan": the places with the most people, as rows. */
  by: "bulan" | "kecamatan";
  tahun: string;
}

/** A stacked bar chart drawn with plain elements: each bar is one category (a month or a kecamatan), split by series. */
export function StackedBarChart({ rows, metric, by, tahun }: Props) {
  const series = [...new Set(rows.map((r) => r.s))];
  const totals = new Map<string, number>();
  const cells = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const v = r[metric];
    totals.set(r.k, (totals.get(r.k) ?? 0) + v);
    if (!cells.has(r.k)) cells.set(r.k, new Map());
    cells.get(r.k)!.set(r.s, v);
  }
  // series sorted by size so the colour order is the same on every load
  series.sort((a, b) => rows.filter((r) => r.s === b).reduce((x, r) => x + r[metric], 0) - rows.filter((r) => r.s === a).reduce((x, r) => x + r[metric], 0));
  const color = (s: string) => PALETTE[series.indexOf(s) % PALETTE.length];

  const categories =
    by === "bulan"
      ? MONTHS.map((label, i) => ({ key: `${tahun}-${String(i + 1).padStart(2, "0")}`, label }))
      : [...totals.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([key]) => ({ key, label: key }));
  const max = Math.max(1, ...categories.map((c) => totals.get(c.key) ?? 0));

  if (rows.length === 0) {
    return <p className="py-16 text-center text-sm text-slate-400">Belum ada data</p>;
  }

  const segments = (key: string, vertical: boolean) =>
    series.map((s) => {
      const v = cells.get(key)?.get(s) ?? 0;
      if (!v) return null;
      const size = `${(v / max) * 100}%`;
      return (
        <div
          key={s}
          title={`${s}: ${formatMetric(v, metric)}`}
          style={vertical ? { height: size, backgroundColor: color(s) } : { width: size, backgroundColor: color(s) }}
          className="min-h-[2px] min-w-[2px] first:rounded-b-sm last:rounded-t-sm"
        />
      );
    });

  return (
    <div>
      {by === "bulan" ? (
        <div className="grid grid-cols-12 gap-2">
          {categories.map((c) => {
            const total = totals.get(c.key) ?? 0;
            return (
              <div key={c.key} className="flex flex-col items-center gap-2">
                <span className="h-4 text-[11px] text-slate-500">{total ? formatMetric(total, metric) : ""}</span>
                <div className="flex h-44 w-full max-w-[28px] flex-col-reverse justify-start">{segments(c.key, true)}</div>
                <span className="text-xs text-slate-500">{c.label}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <ul className="space-y-4">
          {categories.map((c) => (
            <li key={c.key} className="grid grid-cols-[7rem_1fr_auto] items-center gap-4">
              <span className="truncate text-sm text-slate-700">{c.label}</span>
              <div className="flex h-5 overflow-hidden rounded-sm bg-slate-50">{segments(c.key, false)}</div>
              <span className="w-14 text-right text-xs text-slate-500">{formatMetric(totals.get(c.key) ?? 0, metric)}</span>
            </li>
          ))}
        </ul>
      )}

      <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2">
        {series.map((s) => (
          <li key={s} className="flex items-center gap-2 text-xs text-slate-600">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color(s) }} />
            {s}
          </li>
        ))}
      </ul>
    </div>
  );
}
