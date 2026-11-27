import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowRight } from "lucide-react";
import { LoadingState, SkeletonBlock } from "~/components/LoadingState";
import { StackedBarChart, type Metric } from "~/components/StackedBarChart";
import { AppShell } from "~/components/AppShell";
import { StatusBadge } from "~/components/StatusBadge";
import { apiFetch, useAuthStore } from "~/lib/api";
import { formatDateShort, formatRupiah } from "~/lib/format";
import type { DashboardCharts, DashboardResponse } from "~/lib/types";

const CHARTS = [
  { key: "program_bulan", title: "Program per Bulan", by: "bulan" },
  { key: "asnaf_bulan", title: "Asnaf per Bulan", by: "bulan" },
  { key: "program_kecamatan", title: "Program per Kecamatan", by: "kecamatan" },
  { key: "asnaf_kecamatan", title: "Asnaf per Kecamatan", by: "kecamatan" },
] as const;

/** Penyaluran of finished permohonan: people helped (or Rupiah) by program and asnaf, per month and per kecamatan. */
function Charts() {
  const [tahun, setTahun] = useState("");
  const [metric, setMetric] = useState<Metric>("n");
  const [charts, setCharts] = useState<DashboardCharts | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<DashboardCharts>(`/dashboard/charts${tahun ? `?tahun=${tahun}` : ""}`)
      .then((res) => {
        if (!active) return;
        setCharts(res);
        setError(null);
      })
      .catch((e) => active && setError(e instanceof Error ? e.message : "Gagal memuat grafik"));
    return () => {
      active = false;
    };
  }, [tahun]);

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-lg font-semibold text-slate-950">Penyaluran</h2>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-slate-300 p-1" role="radiogroup" aria-label="Ukuran">
            {([["n", "Penerima"], ["nominal", "Nominal"]] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={metric === value}
                onClick={() => setMetric(value)}
                className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${metric === value ? "bg-emerald-700 text-white" : "text-slate-600 hover:bg-slate-100"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {charts && charts.tahun_list.length > 0 && (
            <select
              aria-label="Tahun"
              value={charts.tahun}
              onChange={(e) => setTahun(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
            >
              {charts.tahun_list.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {error && <p className="text-sm text-rose-700">{error}</p>}
      {!charts && !error && <LoadingState />}
      {charts && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {CHARTS.map((c) => (
            <div key={c.key} className="rounded-xl border border-slate-200 bg-white p-7">
              <h3 className="mb-6 text-base font-semibold text-slate-950">{c.title}</h3>
              <StackedBarChart rows={charts[c.key]} metric={metric} by={c.by} tahun={charts.tahun} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-7">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-3 text-2xl font-semibold tracking-tight whitespace-nowrap text-slate-950">
        {value}
      </p>
      {hint && <p className="mt-3 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export default function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<DashboardResponse>("/dashboard")
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Gagal memuat dashboard");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.role]);

  return (
    <AppShell title="Dashboard">
      {error && (
        <div className="mb-8 rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading || !data ? (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <SkeletonBlock key={n} className="h-36" />
          ))}
        </div>
      ) : (
        <div className="space-y-10">
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Total Permohonan" value={data.totals.n} />
            <Stat label="Nominal Disetujui" value={formatRupiah(data.totals.disetujui)} />
            <Stat label="Dana Tersalurkan" value={formatRupiah(data.totals.disalurkan)} />
            <Stat label="Jumlah Mustahik" value={data.totals.mustahik} hint="Berdasarkan Permohonan dan Pendaftaran Manual" />
          </div>

          <Charts />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
            <section className="rounded-xl border border-slate-200 bg-white p-7 lg:col-span-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-950">Antrean</h2>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                  {data.inbox.count}
                </span>
              </div>

              {data.inbox.items.length === 0 ? (
                <p className="py-12 text-center text-sm text-slate-500">Tidak ada antrean</p>
              ) : (
                <ul className="mt-5 divide-y divide-slate-100">
                  {data.inbox.items.map((item) => (
                    <li
                      key={item.id}
                      onClick={() => navigate(`/permohonan/${item.id}`)}
                      className="-mx-3 flex cursor-pointer items-center justify-between gap-6 rounded-lg px-3 py-4 transition hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-950">{item.nama}</p>
                        <p className="mt-1.5 truncate text-sm text-slate-500">
                          {item.no_register} · {item.program}
                        </p>
                      </div>
                      <StatusBadge status={item.status} size="sm" short />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-7 lg:col-span-2">
              <h2 className="text-base font-semibold text-slate-950">Program</h2>
              <ul className="mt-5 divide-y divide-slate-100">
                {data.by_program.map((prog) => (
                  <li key={prog.program} className="flex items-center justify-between gap-4 py-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-950">{prog.program}</p>
                      <p className="mt-1.5 text-sm text-slate-500">{prog.n}</p>
                    </div>
                    <span className="font-mono text-sm text-slate-700">
                      {formatRupiah(prog.nominal)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between px-7 py-6">
              <h2 className="text-base font-semibold text-slate-950">Permohonan Terbaru</h2>
              <Link
                to="/permohonan"
                className="inline-flex items-center gap-2 text-sm font-medium text-emerald-700 hover:text-emerald-800"
              >
                Lihat semua
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-y border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-7 py-4 font-medium">Tanggal</th>
                    <th className="px-4 py-4 font-medium">No. Register</th>
                    <th className="px-4 py-4 font-medium">Pemohon</th>
                    <th className="px-4 py-4 font-medium">Program</th>
                    <th className="px-4 py-4 font-medium">Nominal</th>
                    <th className="px-7 py-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recent.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => navigate(`/permohonan/${row.id}`)}
                      className="cursor-pointer transition hover:bg-slate-50"
                    >
                      <td className="px-7 py-5 whitespace-nowrap text-slate-600">
                        {formatDateShort(row.tanggal)}
                      </td>
                      <td className="px-4 py-5 font-mono text-slate-950">{row.no_register}</td>
                      <td className="px-4 py-5 font-medium text-slate-950">{row.nama}</td>
                      <td className="px-4 py-5 whitespace-nowrap text-slate-700">{row.program}</td>
                      <td className="px-4 py-5 whitespace-nowrap font-mono text-slate-700">
                        {formatRupiah(row.nominal_acc ?? row.nominal_rekomendasi)}
                      </td>
                      <td className="px-7 py-5 whitespace-nowrap">
                        <StatusBadge status={row.status} size="sm" short />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}
