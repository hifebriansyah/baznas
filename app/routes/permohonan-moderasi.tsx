import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { AppShell } from "~/components/AppShell";
import { LoadingState } from "~/components/LoadingState";
import { RupiahInput } from "~/components/RupiahInput";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, Field, INPUT_CLASS } from "~/components/form";
import { apiFetch } from "~/lib/api";
import { formatRupiah } from "~/lib/format";
import type { PermohonanDetail } from "~/lib/types";

type Decision = "rekomendasi" | "acc" | "tolak";

const TITLES: Record<Decision, string> = {
  rekomendasi: "Rekomendasi",
  acc: "ACC",
  tolak: "Tolak",
};

function isDecision(v: string | undefined): v is Decision {
  return v === "rekomendasi" || v === "acc" || v === "tolak";
}

export default function PermohonanModerasiPage() {
  const { id, keputusan } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<PermohonanDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nominal, setNominal] = useState(0);
  const [catatan, setCatatan] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    apiFetch<PermohonanDetail>(`/permohonan/${id}`)
      .then((res) => {
        setData(res);
        // ACC starts from what the Wakil recommended
        setNominal(res.nominal_rekomendasi ?? res.nominal_acc ?? 0);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat permohonan"));
  }, [id]);

  if (!isDecision(keputusan)) return <Navigate to={`/permohonan/${id}`} replace />;
  const reject = keputusan === "tolak";
  const back = `/permohonan/${id}`;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (reject && !catatan.trim()) return setError("Alasan penolakan wajib diisi");
    if (!reject && nominal <= 0) return setError("Nominal wajib diisi");
    setBusy(true);
    try {
      await apiFetch(`/permohonan/${id}/moderasi`, {
        method: "POST",
        body: JSON.stringify({ decision: keputusan, nominal: reject ? undefined : nominal, catatan: catatan.trim() || undefined }),
      });
      navigate(back);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan keputusan");
      setBusy(false);
    }
  };

  const title = TITLES[keputusan];

  if (!data) {
    return <AppShell title={title}>{error ? <p className="text-sm text-rose-700">{error}</p> : <LoadingState />}</AppShell>;
  }

  return (
    <AppShell title={title} permohonanStatus={data.status} narrow="2xl">
      <form onSubmit={submit} className="space-y-8">
        <div className="space-y-8 rounded-xl border border-slate-200 bg-white p-7 sm:p-10">
          <dl className="space-y-4 border-b border-slate-100 pb-8 text-sm">
            {[
              ["No. Register", <span key="n" className="font-mono">{data.no_register}</span>],
              ["Pemohon", data.nama],
              ["Penerima Manfaat", `${data.penerima.length} orang`],
              ["Program", data.program],
              ["Perihal", data.perihal],
              ...(keputusan === "acc" && data.nominal_rekomendasi ? [["Rekomendasi Wakil", formatRupiah(data.nominal_rekomendasi)]] : []),
            ].map(([label, value]) => (
              <div key={String(label)} className="grid grid-cols-3 gap-4">
                <dt className="text-slate-500">{label}</dt>
                <dd className="col-span-2 text-slate-950">{value}</dd>
              </div>
            ))}
          </dl>

          {!reject && (
            <Field label="Nominal" htmlFor="nominal" required>
              <RupiahInput id="nominal" value={nominal} onChange={setNominal} autoFocus />
            </Field>
          )}

          <Field label={reject ? "Alasan penolakan" : "Catatan"} htmlFor="catatan" required={reject}>
            <textarea id="catatan" rows={4} className={INPUT_CLASS} value={catatan} onChange={(e) => setCatatan(e.target.value)} autoFocus={reject} />
          </Field>

          {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">{error}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Link to={back} className={BUTTON_SECONDARY}>
            Batal
          </Link>
          <button type="submit" disabled={busy} className={reject ? `${BUTTON_PRIMARY} !bg-rose-600 hover:!bg-rose-700` : BUTTON_PRIMARY}>
            {busy ? "Menyimpan…" : `Simpan ${title}`}
          </button>
        </div>
      </form>
    </AppShell>
  );
}
