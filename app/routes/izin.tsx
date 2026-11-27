import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Lock } from "lucide-react";
import { AppShell } from "~/components/AppShell";
import { LoadingState } from "~/components/LoadingState";
import { BUTTON_PRIMARY, INPUT_CLASS } from "~/components/form";
import { apiFetch, refreshUser, useAuthStore } from "~/lib/api";
import { useIsAdmin } from "~/lib/can";
import { ROLE_LABELS } from "~/lib/constants";
import type { IzinOverview, UserIzin } from "~/lib/types";

const checkbox = "h-4 w-4 cursor-pointer rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:cursor-not-allowed disabled:opacity-60";

/** Ijin: what each group may do (tick a box, it is saved at once), and exceptions for single users on top of their group. */
export default function IzinPage() {
  const navigate = useNavigate();
  const signedIn = useAuthStore((s) => !!s.user);
  const myId = useAuthStore((s) => s.user?.id);
  const allowed = useIsAdmin();

  const [data, setData] = useState<IzinOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (signedIn && !allowed) navigate("/", { replace: true });
  }, [signedIn, allowed, navigate]);

  const load = () =>
    apiFetch<IzinOverview>("/izin")
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat ijin"));

  useEffect(() => {
    if (allowed) load();
  }, [allowed]);

  // the permissions grouped by section, in the order of the catalog
  const sections = useMemo(() => {
    const map = new Map<string, IzinOverview["katalog"]>();
    for (const p of data?.katalog ?? []) map.set(p.section, [...(map.get(p.section) ?? []), p]);
    return [...map.entries()];
  }, [data]);

  const toggle = async (role: string, code: string, on: boolean) => {
    if (!data) return;
    const next = on ? [...data.role_permissions[role], code] : data.role_permissions[role].filter((c) => c !== code);
    setData({ ...data, role_permissions: { ...data.role_permissions, [role]: next } }); // shown at once
    try {
      setData(await apiFetch<IzinOverview>(`/izin/roles/${role}`, { method: "PUT", body: JSON.stringify({ permissions: next }) }));
      setError(null);
      refreshUser(); // in case it was the signed-in user's own group
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan ijin");
      load();
    }
  };

  return (
    <AppShell title="Ijin">
      {error && <p className="mb-6 rounded-lg border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">{error}</p>}
      {!data && !error && <LoadingState />}
      {data && (
        <div className="space-y-8">
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <h2 className="px-7 py-6 text-base font-semibold text-slate-950">Grup</h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-y border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-7 py-4 font-medium">Ijin</th>
                    {data.roles.map((r) => (
                      <th key={r.code} className="px-4 py-4 text-center font-medium whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          {r.label}
                          {r.locked.length > 0 && <Lock className="h-3.5 w-3.5 text-slate-400" aria-label="Terkunci" />}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sections.map(([section, perms]) => (
                    <SectionRows key={section} section={section} perms={perms} data={data} onToggle={toggle} />
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <UserExceptions overview={data} sections={sections} myId={myId} onSaved={() => refreshUser()} />
        </div>
      )}
    </AppShell>
  );
}

function SectionRows({
  section,
  perms,
  data,
  onToggle,
}: {
  section: string;
  perms: IzinOverview["katalog"];
  data: IzinOverview;
  onToggle: (role: string, code: string, on: boolean) => void;
}) {
  return (
    <>
      <tr>
        <td colSpan={data.roles.length + 1} className="bg-slate-50 px-7 py-2.5 text-xs font-medium text-slate-500">
          {section}
        </td>
      </tr>
      {perms.map((p) => (
        <tr key={p.code} className="border-b border-slate-100 last:border-0">
          <td className="px-7 py-4 text-slate-950">{p.label}</td>
          {data.roles.map((r) => {
            const locked = r.locked.includes(p.code);
            return (
              <td key={r.code} className="px-4 py-4 text-center">
                <input
                  type="checkbox"
                  className={checkbox}
                  checked={locked || (data.role_permissions[r.code] ?? []).includes(p.code)}
                  disabled={locked}
                  aria-label={`${p.label} (${r.label})`}
                  onChange={(e) => onToggle(r.code, p.code, e.target.checked)}
                />
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

/** Per user: follow the group, always allow, or always deny a permission. */
function UserExceptions({
  overview,
  sections,
  myId,
  onSaved,
}: {
  overview: IzinOverview;
  sections: [string, IzinOverview["katalog"]][];
  myId?: number;
  onSaved: () => void;
}) {
  const [userId, setUserId] = useState("");
  const [access, setAccess] = useState<UserIzin | null>(null);
  const [draft, setDraft] = useState<Record<string, "allow" | "deny">>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setAccess(null);
    setMessage(null);
    if (!userId) return;
    apiFetch<UserIzin>(`/izin/users/${userId}`)
      .then((a) => {
        setAccess(a);
        setDraft(a.overrides);
      })
      .catch((e) => setMessage({ ok: false, text: e instanceof Error ? e.message : "Gagal memuat" }));
  }, [userId]);

  const lockedList = overview.roles.find((r) => r.code === access?.user.role)?.locked ?? [];
  const allLocked = lockedList.length >= overview.katalog.length;

  const save = async () => {
    if (!access) return;
    setSaving(true);
    setMessage(null);
    try {
      const next = await apiFetch<UserIzin>(`/izin/users/${access.user.id}`, { method: "PUT", body: JSON.stringify({ overrides: draft }) });
      setAccess(next);
      setDraft(next.overrides);
      setMessage({ ok: true, text: "Tersimpan" });
      if (next.user.id === myId) onSaved();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "Gagal menyimpan" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-7">
      <h2 className="text-base font-semibold text-slate-950">User</h2>
      <div className="mt-5 max-w-md">
        <select aria-label="User" className={INPUT_CLASS} value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">Pilih user</option>
          {overview.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name.replace(/\s*\(.*\)\s*$/, "")} · {ROLE_LABELS[u.role]}
            </option>
          ))}
        </select>
      </div>

      {userId && !access && !message && <LoadingState className="py-10" />}

      {access && (
        <div className="mt-8 space-y-8">
          {sections.map(([section, perms]) => (
            <div key={section}>
              <p className="mb-3 text-xs font-medium text-slate-500">{section}</p>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {perms.map((p) => {
                  const locked = lockedList.includes(p.code);
                  const value = draft[p.code] ?? "";
                  const byGroup = locked || access.role_permissions.includes(p.code);
                  return (
                    <li key={p.code} className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
                      <span className="min-w-0 text-sm">
                        <span className={value === "deny" ? "text-slate-400 line-through" : "text-slate-950"}>{p.label}</span>
                        <span className="ml-3 text-xs text-slate-400">grup: {byGroup ? "ya" : "tidak"}</span>
                      </span>
                      <select
                        aria-label={p.label}
                        disabled={locked}
                        value={value}
                        onChange={(e) => {
                          const next = { ...draft };
                          if (e.target.value) next[p.code] = e.target.value as "allow" | "deny";
                          else delete next[p.code];
                          setDraft(next);
                          setMessage(null);
                        }}
                        className={`rounded-lg border bg-white px-3 py-2 text-sm focus:outline-none ${
                          value === "allow" ? "border-emerald-500 text-emerald-700" : value === "deny" ? "border-rose-400 text-rose-700" : "border-slate-300 text-slate-700"
                        } disabled:bg-slate-50 disabled:text-slate-400`}
                      >
                        <option value="">Ikuti grup</option>
                        <option value="allow">Selalu izinkan</option>
                        <option value="deny">Selalu tolak</option>
                      </select>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-slate-500">
              {access.permissions.length} dari {overview.katalog.length} ijin berlaku
            </p>
            <div className="flex items-center gap-4">
              {message && <span className={`text-sm ${message.ok ? "text-emerald-700" : "text-rose-700"}`}>{message.text}</span>}
              {!allLocked && (
                <button type="button" className={BUTTON_PRIMARY} onClick={save} disabled={saving}>
                  {saving ? "Menyimpan…" : "Simpan"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {!access && message && <p className="mt-6 text-sm text-rose-700">{message.text}</p>}
    </section>
  );
}
