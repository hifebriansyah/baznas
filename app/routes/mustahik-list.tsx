import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { AppShell } from "~/components/AppShell";
import { AsnafBadge } from "~/components/AsnafBadge";
import { SearchFilterBar } from "~/components/SearchFilterBar";
import { Plus } from "lucide-react";
import { LoadingState } from "~/components/LoadingState";
import { BUTTON_ADD } from "~/components/form";
import { apiFetch } from "~/lib/api";
import { useCan } from "~/lib/can";
import { calculateAge } from "~/lib/format";
import { useAsnaf } from "~/lib/use-master";
import type { MustahikItem } from "~/lib/types";

interface MustahikListResponse {
  items: MustahikItem[];
  total: number;
  page: number;
  per_page: number;
}

export default function MustahikListPage() {
  const navigate = useNavigate();
  const canManage = useCan()("mustahik.kelola");
  const asnafList = useAsnaf();

  const [q, setQ] = useState("");
  const [asnafFilter, setAsnafFilter] = useState("");
  const [items, setItems] = useState<MustahikItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadList = () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (asnafFilter) params.set("asnaf", asnafFilter);
    params.set("per_page", "100");

    apiFetch<MustahikListResponse>(`/mustahik?${params.toString()}`)
      .then((res) => {
        setItems(res.items);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Gagal memuat daftar mustahik");
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    const timer = setTimeout(loadList, 120);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, asnafFilter]);

  return (
    <AppShell
      title="Mustahik"
      actions={
        canManage && (
          <Link to="/mustahik/baru" className={BUTTON_ADD} aria-label="Tambah mustahik" title="Tambah mustahik">
            <Plus className="h-5 w-5" />
          </Link>
        )
      }
    >
      <SearchFilterBar
        search={q}
        onSearch={setQ}
        placeholder="Cari nama, NIK, alamat, atau pekerjaan"
        value={{ asnaf: asnafFilter || undefined }}
        onChange={(v) => setAsnafFilter(v.asnaf ?? "")}
        filters={[{ key: "asnaf", label: "Asnaf", options: asnafList.map((a) => ({ value: a, label: a })) }]}
      />

      {error && <p className="mb-6 rounded-lg border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">{error}</p>}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-7 py-4 font-medium">Nama</th>
                <th className="px-4 py-4 font-medium">Alamat</th>
                <th className="px-4 py-4 font-medium">Pekerjaan</th>
                <th className="px-4 py-4 font-medium">Umur</th>
                <th className="px-7 py-4 font-medium">Asnaf</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5}>
                    <LoadingState />
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-16 text-center text-slate-500">
                    Tidak ada data
                  </td>
                </tr>
              ) : (
                items.map((m) => {
                  const age = calculateAge(m.tanggal_lahir);
                  return (
                    <tr
                      key={m.id}
                      onClick={() => navigate(`/mustahik/${m.id}`)}
                      className="cursor-pointer transition hover:bg-slate-50"
                    >
                      <td className="px-7 py-5">
                        <p className="font-medium text-slate-950">{m.nama}</p>
                        <p className="mt-1.5 font-mono text-xs text-slate-400">{m.nik}</p>
                      </td>
                      <td className="max-w-sm px-4 py-5 text-slate-700">
                        <p className="truncate">{m.alamat}</p>
                        <p className="mt-1.5 truncate text-slate-500">
                          {[m.kelurahan, m.kecamatan].filter(Boolean).join(", ")}
                        </p>
                      </td>
                      <td className="px-4 py-5 text-slate-700">{m.pekerjaan}</td>
                      <td className="px-4 py-5 text-slate-700">{age !== null ? age : "—"}</td>
                      <td className="px-7 py-5 whitespace-nowrap">
                        <AsnafBadge asnaf={m.asnaf} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
