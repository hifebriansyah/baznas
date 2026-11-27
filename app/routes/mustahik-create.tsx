import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { AppShell } from "~/components/AppShell";
import { MustahikForm } from "~/components/MustahikForm";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "~/components/form";
import { apiFetch, useAuthStore } from "~/lib/api";
import { draftProblem, draftToPayload, emptyDraft, type MustahikDraft } from "~/lib/mustahik-form";

export default function MustahikCreatePage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const [draft, setDraft] = useState<MustahikDraft>(emptyDraft);
  const [nikTaken, setNikTaken] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user && !user.permissions.includes("mustahik.kelola")) navigate("/mustahik", { replace: true });
  }, [user, navigate]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = nikTaken ? "NIK sudah terdaftar" : draftProblem(draft);
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      const created = await apiFetch<{ id: number }>("/mustahik", { method: "POST", body: JSON.stringify(draftToPayload(draft)) });
      navigate(`/mustahik/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan mustahik");
      setBusy(false);
    }
  };

  return (
    <AppShell title="Tambah Mustahik">
      <form onSubmit={submit} className="space-y-8">
        <div className="space-y-8 rounded-xl border border-slate-200 bg-white p-7 sm:p-10">
          <MustahikForm value={draft} onChange={setDraft} nikMode="reject" onNikTaken={setNikTaken} />
          {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">{error}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Link to="/mustahik" className={BUTTON_SECONDARY}>
            Batal
          </Link>
          <button type="submit" disabled={busy} className={BUTTON_PRIMARY}>
            {busy ? "Menyimpan…" : "Simpan"}
          </button>
        </div>
      </form>
    </AppShell>
  );
}
