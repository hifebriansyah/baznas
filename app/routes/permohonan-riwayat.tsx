import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { CheckCircle2, XCircle } from "lucide-react";
import { AppShell } from "~/components/AppShell";
import { StatusBadge } from "~/components/StatusBadge";
import { LoadingState } from "~/components/LoadingState";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "~/components/form";
import { apiFetch, useAuthStore } from "~/lib/api";
import { formatDateId, formatDateTimeWib, formatRupiah } from "~/lib/format";
import type { PermohonanDetail } from "~/lib/types";

export default function PermohonanRiwayatPage() {
  const { id } = useParams();
  const user = useAuthStore((s) => s.user);

  const [data, setData] = useState<PermohonanDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = () => {
    if (!id) return;
    setLoading(true);
    apiFetch<PermohonanDetail>(`/permohonan/${id}`)
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Gagal memuat riwayat moderasi");
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.role]);

  if (loading || !data) {
    return (
      <AppShell title="Riwayat Moderasi">
        <LoadingState />
      </AppShell>
    );
  }


  return (
    <AppShell
      permohonanStatus={data.status}
      title="Riwayat Moderasi"
      actions={<StatusBadge status={data.status} />}
    >
      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
          {error}
        </div>
      )}

      {/* Main Card matching `riwayat moderasi pov waka 2.png` and `riwayat moderasi pov ketua.png` */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        {/* Header Fields: No. Register, Nama Pemohon, Tanggal */}
        <dl className="grid max-w-lg grid-cols-3 gap-y-2.5 border-b border-slate-100 pb-6 text-sm">
          <dt className="font-semibold text-slate-900">No. Register</dt>
          <dd className="col-span-2 font-mono font-semibold text-slate-900">{data.no_register}</dd>

          <dt className="font-medium text-slate-600">Nama Pemohon</dt>
          <dd className="col-span-2 font-semibold text-slate-900">{data.nama}</dd>

          <dt className="font-medium text-slate-600">Tanggal</dt>
          <dd className="col-span-2 font-medium text-slate-900">{formatDateId(data.tanggal)}</dd>
        </dl>

        {/* Append-only Timeline */}
        <div className="mt-8 space-y-5">
          {data.moderasi.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 py-10 text-center text-sm text-slate-500">
              Belum ada riwayat
            </div>
          ) : (
            data.moderasi.map((entry) => {
              const roleTitle = entry.role === "wakil" ? "Wakil" : "Ketua";
              const actionTitle =
                entry.decision === "rekomendasi"
                  ? "Rekomendasi"
                  : entry.decision === "acc"
                    ? "ACC"
                    : "Tolak";
              const isReject = entry.decision === "tolak";

              return (
                <div
                  key={entry.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-5 transition hover:bg-white hover:shadow-2xs"
                >
                  <p className="text-sm font-medium text-slate-500">
                    {formatDateTimeWib(entry.created_at)}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-2">
                      {isReject ? (
                        <XCircle className="h-4 w-4 text-rose-600" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      )}
                      <span className="text-sm font-semibold text-slate-900">
                        {roleTitle} {actionTitle}
                      </span>
                      <span className="text-sm text-slate-500">({entry.user_name})</span>
                    </div>

                    {entry.nominal ? (
                      <span className="font-mono text-sm font-semibold text-slate-900">
                        {formatRupiah(entry.nominal)}
                      </span>
                    ) : (
                      <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-sm font-semibold text-rose-800">
                        Ditolak
                      </span>
                    )}
                  </div>
                  {entry.catatan && (
                    <p className="mt-2 rounded-xl bg-white px-3.5 py-2 text-sm leading-relaxed text-slate-700 ring-1 ring-slate-200/80">
                      {entry.catatan}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-end gap-3">
        <Link to={`/permohonan/${data.id}`} className={BUTTON_SECONDARY}>
          Kembali
        </Link>
        {data.can.decisions.includes("tolak") && (
          <Link to={`/permohonan/${data.id}/moderasi/tolak`} className={`${BUTTON_SECONDARY} !border-rose-300 !text-rose-700 hover:!bg-rose-50`}>
            Tolak
          </Link>
        )}
        {data.can.decisions.includes("rekomendasi") && (
          <Link to={`/permohonan/${data.id}/moderasi/rekomendasi`} className={BUTTON_PRIMARY}>
            Rekomendasi
          </Link>
        )}
        {data.can.decisions.includes("acc") && (
          <Link to={`/permohonan/${data.id}/moderasi/acc`} className={BUTTON_PRIMARY}>
            ACC
          </Link>
        )}
      </div>
    </AppShell>
  );
}
