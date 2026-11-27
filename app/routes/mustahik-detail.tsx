import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { AppShell } from "~/components/AppShell";
import { AsnafBadge } from "~/components/AsnafBadge";
import { LoadingState } from "~/components/LoadingState";
import { MustahikForm } from "~/components/MustahikForm";
import { StatusBadge } from "~/components/StatusBadge";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "~/components/form";
import { apiFetch } from "~/lib/api";
import { useCan } from "~/lib/can";
import { formatDateShort, formatRupiah } from "~/lib/format";
import { draftProblem, draftToPayload, mustahikToDraft, type MustahikDraft } from "~/lib/mustahik-form";
import type { MustahikDetail } from "~/lib/types";

export default function MustahikDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const canManage = useCan()("mustahik.kelola");

  const [data, setData] = useState<MustahikDetail | null>(null);
  const [draft, setDraft] = useState<MustahikDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!id) return;
    setData(null);
    apiFetch<MustahikDetail>(`/mustahik/${id}`)
      .then((res) => {
        setData(res);
        setDraft(mustahikToDraft(res));
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat mustahik"));
  }, [id]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || !draft) return;
    const problem = draftProblem(draft);
    setError(problem);
    setSaved(false);
    if (problem) return;
    setSaving(true);
    try {
      const updated = await apiFetch<MustahikDetail>(`/mustahik/${data.id}`, { method: "PATCH", body: JSON.stringify(draftToPayload(draft)) });
      setData(updated);
      setDraft(mustahikToDraft(updated));
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  };

  if (!data || !draft) {
    return <AppShell title="Mustahik">{error ? <p className="text-sm text-rose-700">{error}</p> : <LoadingState />}</AppShell>;
  }

  return (
    <AppShell
      title={data.nama}
      actions={
        <>
          <AsnafBadge asnaf={data.asnaf} />
          <Link to="/mustahik" className={BUTTON_SECONDARY}>
            Kembali
          </Link>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <form onSubmit={save} className="space-y-8 rounded-xl border border-slate-200 bg-white p-7 sm:p-10 lg:col-span-7">
          <MustahikForm value={draft} onChange={(d) => { setDraft(d); setSaved(false); }} disabled={!canManage} />
          {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">{error}</p>}
          {saved && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm text-emerald-900">Tersimpan</p>}
          {canManage && (
            <div className="flex justify-end border-t border-slate-100 pt-8">
              <button type="submit" disabled={saving} className={BUTTON_PRIMARY}>
                {saving ? "Menyimpan…" : "Simpan"}
              </button>
            </div>
          )}
        </form>

        <section className="self-start rounded-xl border border-slate-200 bg-white p-7 sm:p-8 lg:col-span-5">
          <h2 className="text-base font-semibold text-slate-950">Riwayat ({data.permohonan.length})</h2>
          {data.permohonan.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-500">Belum ada permohonan</p>
          ) : (
            <ul className="mt-6 space-y-4">
              {data.permohonan.map((p) => (
                <li
                  key={p.id}
                  onClick={() => navigate(`/permohonan/${p.id}`)}
                  className="cursor-pointer rounded-xl border border-slate-200 p-5 transition hover:border-emerald-400"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono text-sm font-semibold text-slate-950">{p.no_register}</span>
                    <StatusBadge status={p.status} size="sm" short />
                  </div>
                  <p className="mt-3 text-sm text-slate-700">{p.perihal}</p>
                  <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
                    <span>
                      {p.program} · {formatDateShort(p.tanggal)}
                    </span>
                    <span className="font-mono text-slate-700">{formatRupiah(p.nominal_acc ?? p.nominal_rekomendasi)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppShell>
  );
}
