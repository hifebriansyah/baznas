import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { AppShell } from "~/components/AppShell";
import { LoadingState } from "~/components/LoadingState";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, Field, INPUT_CLASS } from "~/components/form";
import { apiFetch, useAuthStore } from "~/lib/api";
import { useIsAdmin } from "~/lib/can";
import { ROLE_LABELS } from "~/lib/constants";
import type { Role, UserItem } from "~/lib/types";

const ROLES: Role[] = ["admin", "amil", "wakil", "ketua"];

/** Tambah User (/user/baru) and Ubah User (/user/:id): the same form; a username cannot be changed once made. */
export default function UserFormPage() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const me = useAuthStore((s) => s.user);
  const allowed = useIsAdmin();

  const [form, setForm] = useState({ username: "", name: "", role: "amil" as Role, password: "" });
  const [loaded, setLoaded] = useState(isNew);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (me && !allowed) navigate("/", { replace: true });
  }, [me, allowed, navigate]);

  useEffect(() => {
    if (isNew || !allowed) return;
    apiFetch<UserItem>(`/users/${id}`)
      .then((u) => {
        setForm({ username: u.username, name: u.name.replace(/\s*\(.*\)\s*$/, ""), role: u.role, password: "" });
        setLoaded(true);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat user"));
  }, [id, isNew, allowed]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setSaved(false);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (form.name.trim().length < 2) return setError("Nama wajib diisi");
    if (isNew && !/^[a-z0-9._-]{3,30}$/.test(form.username.trim().toLowerCase())) return setError("Username 3 sampai 30 karakter: huruf, angka, titik, garis bawah atau strip");
    if ((isNew || form.password) && form.password.length < 8) return setError("Kata sandi minimal 8 karakter");
    setBusy(true);
    try {
      if (isNew) {
        await apiFetch("/users", { method: "POST", body: JSON.stringify({ ...form, username: form.username.trim() }) });
        navigate("/user");
        return;
      }
      await apiFetch(`/users/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: form.name, role: form.role, ...(form.password ? { password: form.password } : {}) }),
      });
      setForm((f) => ({ ...f, password: "" }));
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan");
    } finally {
      setBusy(false);
    }
  };

  const own = !isNew && me?.id === Number(id);

  return (
    <AppShell title={isNew ? "Tambah User" : "Ubah User"} narrow="2xl">
      {!loaded ? (
        error ? <p className="text-sm text-rose-700">{error}</p> : <LoadingState />
      ) : (
        <form onSubmit={submit} className="space-y-8">
          <div className="space-y-6 rounded-xl border border-slate-200 bg-white p-7 sm:p-10">
            <Field label="Nama" htmlFor="u-nama" required>
              <input id="u-nama" className={INPUT_CLASS} value={form.name} onChange={(e) => set("name", e.target.value)} />
            </Field>
            <Field label="Username" htmlFor="u-username" required={isNew}>
              <input
                id="u-username"
                className={`${INPUT_CLASS} font-mono`}
                value={form.username}
                disabled={!isNew}
                autoComplete="off"
                onChange={(e) => set("username", e.target.value)}
              />
            </Field>
            <Field label="Peran" htmlFor="u-role">
              <select id="u-role" className={INPUT_CLASS} value={form.role} disabled={own} onChange={(e) => set("role", e.target.value as Role)}>
                {ROLES.filter((r) => r !== "admin" || me?.role === "admin" || form.role === "admin").map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={isNew ? "Kata Sandi" : "Kata Sandi Baru"} htmlFor="u-pass" required={isNew}>
              <input
                id="u-pass"
                type="password"
                className={INPUT_CLASS}
                value={form.password}
                autoComplete="new-password"
                placeholder={isNew ? undefined : "Kosongkan bila tidak diganti"}
                onChange={(e) => set("password", e.target.value)}
              />
            </Field>

            {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">{error}</p>}
            {saved && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm text-emerald-900">Tersimpan</p>}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3">
            <Link to="/user" className={BUTTON_SECONDARY}>
              {isNew ? "Batal" : "Kembali"}
            </Link>
            <button type="submit" disabled={busy} className={BUTTON_PRIMARY}>
              {busy ? "Menyimpan…" : "Simpan"}
            </button>
          </div>
        </form>
      )}
    </AppShell>
  );
}
