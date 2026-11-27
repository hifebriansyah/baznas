import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Plus } from "lucide-react";
import { AppShell } from "~/components/AppShell";
import { LoadingState } from "~/components/LoadingState";
import { BUTTON_ADD } from "~/components/form";
import { apiFetch, useAuthStore } from "~/lib/api";
import { useIsAdmin } from "~/lib/can";
import { ROLE_LABELS } from "~/lib/constants";
import { formatDateShort } from "~/lib/format";
import type { UserItem } from "~/lib/types";

export default function UserListPage() {
  const navigate = useNavigate();
  const allowed = useIsAdmin();
  const signedIn = useAuthStore((s) => !!s.user);
  const [items, setItems] = useState<UserItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (signedIn && !allowed) navigate("/", { replace: true });
  }, [signedIn, allowed, navigate]);

  useEffect(() => {
    if (!allowed) return;
    apiFetch<UserItem[]>("/users")
      .then(setItems)
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat user"));
  }, [allowed]);

  return (
    <AppShell
      title="User"
      actions={
        <Link to="/user/baru" className={BUTTON_ADD} aria-label="Tambah user" title="Tambah user">
          <Plus className="h-5 w-5" />
        </Link>
      }
    >
      {error && <p className="mb-6 rounded-lg border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">{error}</p>}
      {!items && !error && <LoadingState />}
      {items && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-7 py-4 font-medium">Nama</th>
                <th className="px-4 py-4 font-medium">Peran</th>
                <th className="px-7 py-4 font-medium">Dibuat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((u) => (
                <tr key={u.id} onClick={() => navigate(`/user/${u.id}`)} className="cursor-pointer transition hover:bg-slate-50">
                  <td className="px-7 py-5">
                    <p className="font-medium text-slate-950">{u.name.replace(/\s*\(.*\)\s*$/, "")}</p>
                    <p className="mt-1.5 font-mono text-xs text-slate-400">{u.username}</p>
                  </td>
                  <td className="px-4 py-5 whitespace-nowrap text-slate-700">{ROLE_LABELS[u.role]}</td>
                  <td className="px-7 py-5 whitespace-nowrap text-slate-600">{formatDateShort(u.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AppShell>
  );
}
