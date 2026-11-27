import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Download } from "lucide-react";
import { AppShell } from "~/components/AppShell";
import { AsnafBadge } from "~/components/AsnafBadge";
import { LoadingState } from "~/components/LoadingState";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "~/components/form";
import { apiFetch } from "~/lib/api";
import { joinAddress } from "~/lib/address";
import { exportPenerima } from "~/lib/excel";
import { formatDateShort } from "~/lib/format";
import type { PermohonanDetail } from "~/lib/types";

export default function PermohonanPenerimaPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<PermohonanDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!id) return;
    apiFetch<PermohonanDetail>(`/permohonan/${id}`)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat penerima manfaat"));
  }, [id]);

  const download = async () => {
    if (!data) return;
    setExporting(true);
    try {
      await exportPenerima(data.penerima, `penerima-manfaat-${data.no_register}.xlsx`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <AppShell
      permohonanStatus={data?.status}
      title="Penerima Manfaat"
      actions={
        data && (
          <>
            <Link to={`/permohonan/${data.id}`} className={BUTTON_SECONDARY}>
              Kembali
            </Link>
            <button type="button" className={BUTTON_PRIMARY} onClick={download} disabled={exporting || data.penerima.length === 0}>
              <Download className="h-4 w-4" />
              {exporting ? "Menyiapkan…" : "Unduh .xlsx"}
            </button>
          </>
        )
      }
    >
      {error && <p className="text-sm text-rose-700">{error}</p>}
      {!data && !error && <LoadingState />}
      {data && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <p className="px-7 py-6 text-sm text-slate-600">
            <span className="font-mono font-semibold text-slate-950">{data.no_register}</span> · {data.penerima.length} orang
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-y border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-7 py-4 font-medium">Nama</th>
                  <th className="px-4 py-4 font-medium">Jenis Kelamin</th>
                  <th className="px-4 py-4 font-medium">Tanggal Lahir</th>
                  <th className="px-4 py-4 font-medium">Kontak</th>
                  <th className="px-4 py-4 font-medium">Pekerjaan</th>
                  <th className="px-4 py-4 font-medium">Alamat KTP</th>
                  <th className="px-7 py-4 font-medium">Asnaf</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.penerima.map((m) => (
                  <tr key={m.id} onClick={() => navigate(`/mustahik/${m.id}`)} className="cursor-pointer transition hover:bg-slate-50">
                    <td className="px-7 py-5">
                      <p className="font-medium text-slate-950">{m.nama}</p>
                      <p className="mt-1.5 font-mono text-xs text-slate-400">{m.nik}</p>
                    </td>
                    <td className="px-4 py-5 whitespace-nowrap text-slate-700">{m.jenis_kelamin}</td>
                    <td className="px-4 py-5 whitespace-nowrap text-slate-700">{formatDateShort(m.tanggal_lahir)}</td>
                    <td className="px-4 py-5 whitespace-nowrap text-slate-700">{m.kontak}</td>
                    <td className="px-4 py-5 text-slate-700">{m.pekerjaan}</td>
                    <td className="max-w-xs px-4 py-5 text-slate-700">{joinAddress({ alamat: m.alamat, kelurahan: m.kelurahan, kecamatan: m.kecamatan })}</td>
                    <td className="px-7 py-5 whitespace-nowrap">
                      <AsnafBadge asnaf={m.asnaf} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AppShell>
  );
}
