import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { AppShell } from "~/components/AppShell";
import { SearchFilterBar } from "~/components/SearchFilterBar";
import { StatusBadge } from "~/components/StatusBadge";
import { LoadingState } from "~/components/LoadingState";
import { apiFetch } from "~/lib/api";
import { formatDateShort, formatRupiah } from "~/lib/format";
import { REJECTED_FILTER, STATUS_LABELS } from "~/lib/constants";
import { usePrograms } from "~/lib/use-master";
import type { PermohonanListItem } from "~/lib/types";

interface ListResponse {
  items: PermohonanListItem[];
  total: number;
  page: number;
  per_page: number;
}

export default function PermohonanListPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const programs = usePrograms();

  const [q, setQ] = useState(searchParams.get("q") || "");
  // the filters live in the address, so the status links in the sidebar and a shared link both work
  const statusFilter = searchParams.get("status") || "";
  const programFilter = searchParams.get("program") || "";
  const [items, setItems] = useState<PermohonanListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadList = () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (statusFilter) params.set("status", statusFilter);
    if (programFilter) params.set("program", programFilter);
    params.set("per_page", "100");

    apiFetch<ListResponse>(`/permohonan?${params.toString()}`)
      .then((res) => {
        setItems(res.items);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Gagal memuat daftar permohonan");
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    const timer = setTimeout(loadList, 120);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, statusFilter, programFilter]);

  return (
    <AppShell title="Permohonan">
      <SearchFilterBar
        search={q}
        onSearch={setQ}
        placeholder="Cari no. register, pemohon, NIK, program, atau perihal"
        value={{ status: statusFilter || undefined, program: programFilter || undefined }}
        onChange={(v) => {
          const next = new URLSearchParams(searchParams);
          for (const key of ["status", "program"] as const) {
            if (v[key]) next.set(key, v[key]!);
            else next.delete(key);
          }
          setSearchParams(next, { replace: true });
        }}
        filters={[
          { key: "status", label: "Status", options: [...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })), { value: REJECTED_FILTER, label: "Ditolak" }] },
          { key: "program", label: "Program", options: programs.map((p) => ({ value: p, label: p })) },
        ]}
      />

      {error && <p className="mb-6 rounded-lg border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">{error}</p>}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-7 py-4 font-medium">Tanggal</th>
                <th className="px-4 py-4 font-medium">No. Register</th>
                <th className="px-4 py-4 font-medium">Pemohon</th>
                <th className="px-4 py-4 font-medium">Program</th>
                <th className="px-4 py-4 font-medium">Nominal</th>
                <th className="px-7 py-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6}>
                    <LoadingState />
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-slate-500">
                    Tidak ada data
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => navigate(`/permohonan/${item.id}`)}
                    className="cursor-pointer transition hover:bg-slate-50"
                  >
                    <td className="px-7 py-5 whitespace-nowrap text-slate-600">
                      {formatDateShort(item.tanggal)}
                    </td>
                    <td className="px-4 py-5 whitespace-nowrap font-mono text-slate-950">
                      {item.no_register}
                    </td>
                    <td className="px-4 py-5 font-medium text-slate-950">{item.nama}</td>
                    <td className="px-4 py-5 whitespace-nowrap text-slate-700">{item.program}</td>
                    <td className="px-4 py-5 whitespace-nowrap font-mono text-slate-700">
                      {formatRupiah(item.nominal_acc ?? item.nominal_rekomendasi)}
                    </td>
                    <td className="px-7 py-5 whitespace-nowrap">
                      <StatusBadge status={item.status} size="sm" short />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

    </AppShell>
  );
}
