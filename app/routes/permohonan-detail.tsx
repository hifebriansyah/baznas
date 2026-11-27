import { useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { CheckCircle2, Printer, XCircle } from "lucide-react";
import { AppShell } from "~/components/AppShell";
import { AttachmentGallery } from "~/components/AttachmentGallery";
import { LoadingState } from "~/components/LoadingState";
import { StatusBadge } from "~/components/StatusBadge";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, INPUT_CLASS } from "~/components/form";
import { apiFetch, useAuthStore } from "~/lib/api";
import { joinAddress } from "~/lib/address";
import { formatDateId, formatRupiah } from "~/lib/format";
import { useIsAdmin } from "~/lib/can";
import { usePrograms } from "~/lib/use-master";
import type { JenisDana, PermohonanDetail } from "~/lib/types";

function Row({ label, children, to }: { label: string; children: ReactNode; to?: string }) {
  return (
    <div className="grid grid-cols-1 gap-2 py-5 sm:grid-cols-12 sm:items-start sm:gap-6">
      <dt className="text-sm text-slate-500 sm:col-span-4">{label}</dt>
      <dd className="flex items-start justify-between gap-4 text-sm text-slate-950 sm:col-span-8">
        <div className="min-w-0 flex-1">{children}</div>
        {to && (
          <Link to={to} className="no-print shrink-0 font-medium text-emerald-700 hover:text-emerald-800">
            Detail
          </Link>
        )}
      </dd>
    </div>
  );
}

function Decision({ entry, accept }: { entry: PermohonanDetail["moderasi"][number] | null; accept: "rekomendasi" | "acc" }) {
  if (!entry) return <span className="text-slate-400">Belum ada keputusan</span>;
  if (entry.decision === "tolak") {
    return (
      <span className="inline-flex items-center gap-2 font-medium text-rose-600">
        <XCircle className="h-4 w-4" />
        Ditolak
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
      <span className="inline-flex items-center gap-2 font-medium text-emerald-600">
        <CheckCircle2 className="h-4 w-4" />
        {accept === "acc" ? "ACC" : "Rekomendasi"}
      </span>
      <span className="font-mono">{formatRupiah(entry.nominal)}</span>
    </span>
  );
}

export default function PermohonanDetailPage() {
  const { id } = useParams();
  const user = useAuthStore((s) => s.user);
  const programs = usePrograms();
  const isAdmin = useIsAdmin();

  const [data, setData] = useState<PermohonanDetail | null>(null);
  const [jenisDana, setJenisDana] = useState<JenisDana[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({
    surat_rekomendasi: "",
    perihal: "",
    program: "",
    keterangan: "",
    jenis_dana: "",
    tanggal_penyaluran: "",
  });

  const adopt = (res: PermohonanDetail) => {
    setData(res);
    setDraft({
      surat_rekomendasi: res.surat_rekomendasi ?? "",
      perihal: res.perihal,
      program: res.program,
      keterangan: res.keterangan ?? "",
      jenis_dana: res.jenis_dana ?? "",
      tanggal_penyaluran: res.tanggal_penyaluran ?? "",
    });
  };

  const load = () => {
    if (!id) return;
    setLoading(true);
    apiFetch<PermohonanDetail>(`/permohonan/${id}`)
      .then((res) => {
        adopt(res);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Gagal memuat permohonan"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.role]);

  useEffect(() => {
    apiFetch<JenisDana[]>("/jenis-dana")
      .then(setJenisDana)
      .catch(() => undefined);
  }, []);

  if (loading && !data) {
    return (
      <AppShell title="Detail Permohonan">
        <LoadingState />
      </AppShell>
    );
  }
  if (!data) {
    return (
      <AppShell title="Detail Permohonan">
        <p className="text-sm text-rose-700">{error ?? "Permohonan tidak ditemukan"}</p>
      </AppShell>
    );
  }

  const canEdit = data.can.edit;
  const canDistribute = data.can.distribute;

  const docs = (category: string) => data.attachments.filter((a) => a.category === category);
  const count = (category: string) => {
    const files = docs(category);
    return `${files.filter((a) => a.kind === "dokumen").length} dokumen, ${files.filter((a) => a.kind === "media").length} media`;
  };
  const latest = (role: "wakil" | "ketua") => data.moderasi.filter((m) => m.role === role).at(-1) ?? null;

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const payload: Record<string, unknown> = {};
      if (canEdit) {
        Object.assign(payload, {
          surat_rekomendasi: draft.surat_rekomendasi,
          perihal: draft.perihal,
          program: draft.program,
          keterangan: draft.keterangan,
        });
      }
      if (canDistribute) {
        if (draft.jenis_dana) payload.jenis_dana = draft.jenis_dana;
        if (draft.tanggal_penyaluran) payload.tanggal_penyaluran = draft.tanggal_penyaluran;
      }
      adopt(await apiFetch<PermohonanDetail>(`/permohonan/${data.id}`, { method: "PATCH", body: JSON.stringify(payload) }));
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  };

  const lembaga = data.pemohon_jenis === "lembaga";

  return (
    <AppShell title="Detail Permohonan" permohonanStatus={data.status} actions={<StatusBadge status={data.status} />}>
      {error && <p className="mb-6 rounded-lg border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">{error}</p>}
      {saved && <p className="mb-6 rounded-lg border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm text-emerald-900">Tersimpan</p>}

      <div className="rounded-xl border border-slate-200 bg-white px-7 sm:px-10">
        <dl className="divide-y divide-slate-100">
          <Row label="No. Register">
            <span className="font-mono font-semibold">{data.no_register}</span>
          </Row>
          <Row label="Tanggal">{formatDateId(data.tanggal)}</Row>

          <Row label={lembaga ? "Pemohon (Lembaga)" : "Pemohon (Perorangan)"}>
            <p className="font-medium">{data.nama}</p>
            <p className="mt-2 text-slate-600">{joinAddress(data)}</p>
            {!lembaga && (
              <p className="mt-2 text-slate-600">
                <span className="font-mono">{data.nik}</span> · {data.jenis_kelamin}
              </p>
            )}
            {lembaga && (
              <div className="mt-4 space-y-2 border-l-2 border-slate-100 pl-4 text-slate-600">
                <p className="text-xs text-slate-500">Ketua</p>
                <p>
                  <span className="font-mono">{data.ketua_nik}</span> · {data.ketua_jenis_kelamin}
                </p>
                <p>{joinAddress({ alamat: data.ketua_alamat ?? "", kelurahan: data.ketua_kelurahan ?? "", kecamatan: data.ketua_kecamatan ?? "" })}</p>
              </div>
            )}
          </Row>

          <Row label="Penerima Manfaat" to={`/permohonan/${data.id}/penerima`}>
            {data.penerima.length} orang
          </Row>

          <Row label="Surat Rekomendasi">
            {canEdit ? (
              <input aria-label="Surat Rekomendasi" className={INPUT_CLASS} value={draft.surat_rekomendasi} onChange={(e) => setDraft({ ...draft, surat_rekomendasi: e.target.value })} />
            ) : (
              data.surat_rekomendasi || <span className="text-slate-400">—</span>
            )}
          </Row>
          <Row label="Perihal">
            {canEdit ? (
              <input aria-label="Perihal" className={INPUT_CLASS} value={draft.perihal} onChange={(e) => setDraft({ ...draft, perihal: e.target.value })} />
            ) : (
              data.perihal
            )}
          </Row>
          <Row label="Program">
            {canEdit ? (
              <select aria-label="Program" className={`${INPUT_CLASS} sm:max-w-xs`} value={draft.program} onChange={(e) => setDraft({ ...draft, program: e.target.value })}>
                {(programs.includes(draft.program) ? programs : [draft.program, ...programs]).map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            ) : (
              data.program
            )}
          </Row>
          <Row label="Keterangan">
            {canEdit ? (
              <textarea aria-label="Keterangan" rows={3} className={INPUT_CLASS} value={draft.keterangan} onChange={(e) => setDraft({ ...draft, keterangan: e.target.value })} />
            ) : (
              data.keterangan || <span className="text-slate-400">—</span>
            )}
          </Row>

          <Row label="Asesmen" to={`/permohonan/${data.id}/assessment`}>
            <span className="text-slate-600">
              {count("assessment")}
              {data.catatan_assessment ? " · catatan terisi" : ""}
            </span>
          </Row>
          <Row label="Moderasi Wakil" to={`/permohonan/${data.id}/riwayat`}>
            <Decision entry={latest("wakil")} accept="rekomendasi" />
          </Row>
          <Row label="Moderasi Ketua" to={`/permohonan/${data.id}/riwayat`}>
            <Decision entry={latest("ketua")} accept="acc" />
          </Row>

          <Row label="Jenis Dana">
            {canDistribute ? (
              <div className="flex flex-wrap items-center gap-4">
                <select aria-label="Jenis Dana" className={`${INPUT_CLASS} sm:max-w-xs`} value={draft.jenis_dana} onChange={(e) => setDraft({ ...draft, jenis_dana: e.target.value })}>
                  <option value="">Pilih</option>
                  {jenisDana.map((j) => (
                    <option key={j.id}>{j.nama}</option>
                  ))}
                </select>
                {isAdmin && (
                  <Link to="/master/jenis-dana" className="text-sm font-medium text-emerald-700 hover:text-emerald-800">
                    Kelola
                  </Link>
                )}
              </div>
            ) : (
              data.jenis_dana || <span className="text-slate-400">—</span>
            )}
          </Row>
          <Row label="Tanggal Penyaluran">
            {canDistribute ? (
              <input aria-label="Tanggal Penyaluran" type="date" className={`${INPUT_CLASS} sm:max-w-xs`} value={draft.tanggal_penyaluran} onChange={(e) => setDraft({ ...draft, tanggal_penyaluran: e.target.value })} />
            ) : data.tanggal_penyaluran ? (
              formatDateId(data.tanggal_penyaluran)
            ) : (
              <span className="text-slate-400">—</span>
            )}
          </Row>
          <Row label="Dokumentasi Penyaluran" to={`/permohonan/${data.id}/penyaluran`}>
            <span className="text-slate-600">{count("penyaluran")}</span>
          </Row>
        </dl>

        <div className="border-t border-slate-100 py-8">
          <AttachmentGallery permohonanId={data.id} category="permohonan" attachments={data.attachments} canEdit={canEdit} onChanged={load} />
        </div>
      </div>

      <div className="no-print mt-8 flex flex-wrap items-center justify-end gap-3">
        <Link to="/permohonan" className={BUTTON_SECONDARY}>
          Kembali
        </Link>
        <button type="button" onClick={() => window.print()} className={BUTTON_SECONDARY}>
          <Printer className="h-4 w-4" />
          Cetak
        </button>
        {(canEdit || canDistribute) && (
          <button type="button" disabled={saving} onClick={save} className={BUTTON_PRIMARY}>
            {saving ? "Menyimpan…" : "Simpan"}
          </button>
        )}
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
