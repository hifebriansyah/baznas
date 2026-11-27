import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Plus, Trash2 } from "lucide-react";
import { AppShell } from "~/components/AppShell";
import { LoadingState } from "~/components/LoadingState";
import { BUTTON_ADD, BUTTON_PRIMARY, BUTTON_SECONDARY, INPUT_CLASS } from "~/components/form";
import { apiFetch, useAuthStore } from "~/lib/api";
import { useIsAdmin } from "~/lib/can";
import type { MasterItem } from "~/lib/types";

interface Props {
  title: string;
  /** API path of the list, e.g. "/asnaf" */
  path: string;
  placeholder: string;
  /** What the count under each name counts, e.g. "mustahik" */
  used: string;
}

/**
 * A master list (Jenis Dana, Asnaf, Program): add a name, delete one that nothing uses.
 * Used by the pages under Master Data. The delete confirmation sits in the row, not in a dialog.
 */
export function MasterListPage({ title, path, placeholder, used }: Props) {
  const isAdmin = useIsAdmin();
  const signedIn = useAuthStore((s) => !!s.user);
  const navigate = useNavigate();
  const [items, setItems] = useState<MasterItem[] | null>(null);
  const [nama, setNama] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);

  const load = () =>
    apiFetch<MasterItem[]>(path)
      .then(setItems)
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat data"));

  // only the Admin works in this part of the app
  useEffect(() => {
    if (signedIn && !isAdmin) navigate("/", { replace: true });
  }, [signedIn, isAdmin, navigate]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nama.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(path, { method: "POST", body: JSON.stringify({ nama }) });
      setNama("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menambah");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item: MasterItem) => {
    setError(null);
    try {
      await apiFetch(`${path}/${item.id}`, { method: "DELETE" });
      setConfirming(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus");
    }
  };

  return (
    <AppShell title={title} narrow="2xl">
      <div className="space-y-8">
        {isAdmin && (
          <form onSubmit={add} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-6">
            <input
              aria-label={`Nama ${title.toLowerCase()}`}
              placeholder={placeholder}
              className={`${INPUT_CLASS} min-w-0 flex-1`}
              value={nama}
              maxLength={80}
              onChange={(e) => setNama(e.target.value)}
            />
            <button
              type="submit"
              className={BUTTON_ADD}
              aria-label={`Tambah ${title.toLowerCase()}`}
              title={`Tambah ${title.toLowerCase()}`}
              disabled={busy || !nama.trim()}
            >
              <Plus className="h-5 w-5" />
            </button>
          </form>
        )}

        {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">{error}</p>}

        {!items ? (
          <LoadingState />
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {items.length === 0 && <li className="px-7 py-12 text-center text-sm text-slate-500">Belum ada data</li>}
            {items.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-4 px-7 py-5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-950">{item.nama}</p>
                  <p className="mt-1.5 text-sm text-slate-500">
                    {item.dipakai} {used}
                  </p>
                </div>
                {isAdmin &&
                  (confirming === item.id ? (
                    <div className="flex items-center gap-2">
                      <button type="button" className={`${BUTTON_SECONDARY} !px-4 !py-2`} onClick={() => setConfirming(null)}>
                        Batal
                      </button>
                      <button type="button" className={`${BUTTON_PRIMARY} !bg-rose-600 !px-4 !py-2 hover:!bg-rose-700`} onClick={() => remove(item)}>
                        Hapus
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={item.dipakai > 0}
                      title={item.dipakai > 0 ? "Sedang dipakai" : "Hapus"}
                      aria-label={`Hapus ${item.nama}`}
                      className="rounded-lg p-2.5 text-slate-500 transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-500"
                      onClick={() => setConfirming(item.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ))}
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
