import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Check, ChevronDown, Download, FileUp, Plus, Trash2, Upload, X } from "lucide-react";
import { AppShell } from "~/components/AppShell";
import { AsnafBadge } from "~/components/AsnafBadge";
import { AddressGroup, MustahikForm } from "~/components/MustahikForm";
import { BUTTON_ADD, BUTTON_PRIMARY, BUTTON_SECONDARY, Field, INPUT_CLASS } from "~/components/form";
import { apiFetch, useAuthStore } from "~/lib/api";
import { EMPTY_ADDRESS, type Address } from "~/lib/address";
import { JENIS_KELAMIN_OPTIONS } from "~/lib/constants";
import { downloadPenerimaTemplate, readPenerimaFile } from "~/lib/excel";
import { draftProblem, draftToPayload, emptyDraft, type MustahikDraft } from "~/lib/mustahik-form";
import { formatBytes } from "~/lib/format";
import { useAsnaf, usePrograms } from "~/lib/use-master";

const STEPS = ["Pemohon", "Penerima Manfaat", "Permohonan"] as const;
const MAX_FILE_BYTES = 4 * 1024 * 1024;

type Gender = (typeof JENIS_KELAMIN_OPTIONS)[number];

interface PemohonState {
  jenis: "perorangan" | "lembaga";
  nama: string;
  nik: string;
  jenis_kelamin: Gender;
  alamat: Address;
  ketua_nik: string;
  ketua_jenis_kelamin: Gender;
  ketua_alamat: Address;
}

interface Row {
  key: number;
  draft: MustahikDraft;
  open: boolean;
}

function emptyPemohon(): PemohonState {
  return {
    jenis: "perorangan",
    nama: "",
    nik: "",
    jenis_kelamin: "Laki-laki",
    alamat: { ...EMPTY_ADDRESS },
    ketua_nik: "",
    ketua_jenis_kelamin: "Laki-laki",
    ketua_alamat: { ...EMPTY_ADDRESS },
  };
}

const addressComplete = (a: Address) => !!(a.alamat.trim() && a.kelurahan.trim() && a.kecamatan.trim());
const nikOk = (n: string) => /^\d{16}$/.test(n.trim());

function pemohonProblem(p: PemohonState): string | null {
  if (p.jenis === "perorangan") {
    if (!nikOk(p.nik)) return "NIK pemohon harus 16 digit angka";
    if (!p.nama.trim()) return "Nama pemohon wajib diisi";
    if (!addressComplete(p.alamat)) return "Alamat pemohon belum lengkap";
    return null;
  }
  if (!p.nama.trim()) return "Nama lembaga wajib diisi";
  if (!addressComplete(p.alamat)) return "Alamat lembaga belum lengkap";
  if (!nikOk(p.ketua_nik)) return "NIK ketua lembaga harus 16 digit angka";
  if (!addressComplete(p.ketua_alamat)) return "Alamat ketua lembaga belum lengkap";
  return null;
}

function Stepper({ step }: { step: number }) {
  return (
    <ol className="grid grid-cols-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
      {STEPS.map((label, i) => {
        const done = i < step;
        const current = i === step;
        return (
          <li
            key={label}
            className={`flex items-center gap-3 px-4 py-4 sm:px-6 ${i > 0 ? "border-l border-slate-200" : ""}`}
            aria-current={current ? "step" : undefined}
          >
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                done
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : current
                    ? "border-emerald-600 text-emerald-700"
                    : "border-slate-300 text-slate-400"
              }`}
            >
              {done ? <Check className="h-4 w-4" /> : String(i + 1).padStart(2, "0")}
            </span>
            <span className={`hidden text-sm sm:block ${current ? "font-semibold text-emerald-700" : done ? "text-slate-900" : "text-slate-500"}`}>
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export default function PermohonanCreatePage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const asnafList = useAsnaf();
  const programs = usePrograms();

  const [step, setStep] = useState(0);
  const [pemohon, setPemohon] = useState<PemohonState>(emptyPemohon);
  const [rows, setRows] = useState<Row[]>([{ key: 1, draft: emptyDraft(), open: true }]);
  const nextKey = useRef(2);
  const [info, setInfo] = useState({ no_register: "", surat_rekomendasi: "", perihal: "", program: "", keterangan: "" });
  const [files, setFiles] = useState<File[]>([]);
  const [registerState, setRegisterState] = useState<"idle" | "checking" | "taken" | "free">("idle");
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: number; no_register: string; failed: string[] } | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (user && !user.permissions.includes("permohonan.buat")) navigate("/permohonan", { replace: true });
  }, [user, navigate]);

  // The register number is typed by hand, so check it against the existing ones while typing.
  useEffect(() => {
    const no = info.no_register.trim();
    if (!no) {
      setRegisterState("idle");
      return;
    }
    setRegisterState("checking");
    let active = true;
    const timer = setTimeout(() => {
      apiFetch<{ exists: boolean }>(`/permohonan/check-register?no_register=${encodeURIComponent(no)}`)
        .then((r) => active && setRegisterState(r.exists ? "taken" : "free"))
        .catch(() => active && setRegisterState("idle"));
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [info.no_register]);

  // Same NIK twice in the list of recipients.
  const duplicateNiks = useMemo(() => {
    const seen = new Map<string, number>();
    rows.forEach((r) => r.draft.nik && seen.set(r.draft.nik, (seen.get(r.draft.nik) ?? 0) + 1));
    return new Set([...seen].filter(([, n]) => n > 1).map(([nik]) => nik));
  }, [rows]);

  const setP = <K extends keyof PemohonState>(key: K, value: PemohonState[K]) => setPemohon((p) => ({ ...p, [key]: value }));

  // Typing a known applicant's NIK fills the rest from the earlier permohonan.
  const lookedUp = useRef({ nik: "", ketua: "" });
  useEffect(() => {
    const nik = pemohon.jenis === "perorangan" ? pemohon.nik.trim() : pemohon.ketua_nik.trim();
    const slot = pemohon.jenis === "perorangan" ? "nik" : "ketua";
    if (!nikOk(nik) || lookedUp.current[slot] === nik) return;
    lookedUp.current[slot] = nik;
    apiFetch<{ nama?: string; jenis_kelamin: Gender; alamat: string; kelurahan: string; kecamatan: string }>(`/pemohon/nik/${nik}`)
      .then((r) => {
        const address = { alamat: r.alamat ?? "", kelurahan: r.kelurahan ?? "", kecamatan: r.kecamatan ?? "" };
        setPemohon((p) =>
          p.jenis === "perorangan"
            ? { ...p, nama: r.nama ?? p.nama, jenis_kelamin: r.jenis_kelamin ?? p.jenis_kelamin, alamat: address }
            : { ...p, ketua_jenis_kelamin: r.jenis_kelamin ?? p.ketua_jenis_kelamin, ketua_alamat: address },
        );
      })
      .catch(() => undefined);
  }, [pemohon.jenis, pemohon.nik, pemohon.ketua_nik]);

  const updateRow = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const addRow = () => {
    const key = nextKey.current++;
    setRows((rs) => [...rs.map((r) => ({ ...r, open: false })), { key, draft: emptyDraft(), open: true }]);
  };

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setNotes([]);
    try {
      const { drafts, skipped } = await readPenerimaFile(file, asnafList);
      if (drafts.length === 0) {
        setError("Tidak ada baris data pada berkas ini");
        return;
      }
      setRows((rs) => {
        // a still-empty first row makes way for the imported ones
        const keep = rs.filter((r) => r.draft.nik || r.draft.nama);
        return [...keep.map((r) => ({ ...r, open: false })), ...drafts.map((draft) => ({ key: nextKey.current++, draft, open: false }))];
      });
      setNotes([`${drafts.length} penerima manfaat dimuat dari ${file.name}`, ...skipped]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Berkas tidak dapat dibaca");
    }
  };

  const rowProblem = (r: Row): string | null => (duplicateNiks.has(r.draft.nik) ? "NIK ganda" : draftProblem(r.draft, asnafList));

  const validate = (s: number): string | null => {
    if (s === 0) return pemohonProblem(pemohon);
    if (s === 1) {
      if (rows.length === 0) return "Tambahkan minimal satu penerima manfaat";
      const bad = rows.find((r) => rowProblem(r));
      if (bad) {
        setRows((rs) => rs.map((r) => ({ ...r, open: r.key === bad.key })));
        return `Penerima ${rows.indexOf(bad) + 1}: ${rowProblem(bad)}`;
      }
      return null;
    }
    if (!info.no_register.trim()) return "No. Register wajib diisi";
    if (!info.perihal.trim()) return "Perihal wajib diisi";
    if (!info.program) return "Program wajib dipilih";
    return null;
  };

  const next = () => {
    const problem = validate(step);
    setError(problem);
    if (!problem) {
      setNotes([]);
      setStep(step + 1);
      window.scrollTo({ top: 0 });
    }
  };

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const tooBig = Array.from(list).filter((f) => f.size > MAX_FILE_BYTES);
    setError(tooBig.length ? `${tooBig[0].name}: ukuran maksimal 4 MB` : null);
    setFiles((fs) => [...fs, ...Array.from(list).filter((f) => f.size <= MAX_FILE_BYTES)]);
  };

  const submit = async () => {
    if (registerState === "taken") return; // already shown under the field
    const problem = validate(2);
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      const orang = pemohon.jenis === "perorangan";
      const body = {
        no_register: info.no_register.trim(),
        pemohon: {
          jenis: pemohon.jenis,
          nama: pemohon.nama.trim(),
          nik: orang ? pemohon.nik.trim() : null,
          jenis_kelamin: orang ? pemohon.jenis_kelamin : null,
          alamat: pemohon.alamat.alamat.trim(),
          kelurahan: pemohon.alamat.kelurahan.trim(),
          kecamatan: pemohon.alamat.kecamatan.trim(),
          ketua_nik: orang ? null : pemohon.ketua_nik.trim(),
          ketua_jenis_kelamin: orang ? null : pemohon.ketua_jenis_kelamin,
          ketua_alamat: orang ? null : pemohon.ketua_alamat.alamat.trim(),
          ketua_kelurahan: orang ? null : pemohon.ketua_alamat.kelurahan.trim(),
          ketua_kecamatan: orang ? null : pemohon.ketua_alamat.kecamatan.trim(),
        },
        surat_rekomendasi: info.surat_rekomendasi.trim() || null,
        perihal: info.perihal.trim(),
        program: info.program,
        keterangan: info.keterangan.trim() || null,
        penerima: rows.map((r) => draftToPayload(r.draft)),
      };
      const res = await apiFetch<{ id: number; no_register: string }>("/permohonan", { method: "POST", body: JSON.stringify(body) });
      const failed: string[] = [];
      for (const file of files) {
        const form = new FormData();
        form.append("category", "permohonan");
        form.append("file", file);
        try {
          await apiFetch(`/permohonan/${res.id}/attachments`, { method: "POST", body: form });
        } catch (e) {
          failed.push(`${file.name}: ${e instanceof Error ? e.message : "gagal"}`);
        }
      }
      if (failed.length) setCreated({ ...res, failed });
      else navigate(`/permohonan/${res.id}`);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Gagal menyimpan permohonan";
      if (/Register/i.test(message)) setRegisterState("taken");
      else setError(message);
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <AppShell title="Tambah Permohonan" narrow="xl">
        <div className="space-y-6 rounded-xl border border-slate-200 bg-white p-8">
          <p className="text-sm text-slate-700">
            Permohonan <span className="font-mono font-semibold text-slate-950">{created.no_register}</span> tersimpan, tetapi sebagian berkas gagal diunggah:
          </p>
          <ul className="space-y-2 text-sm text-rose-700">
            {created.failed.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <Link to={`/permohonan/${created.id}`} className={BUTTON_PRIMARY}>
            Buka permohonan
          </Link>
        </div>
      </AppShell>
    );
  }

  const orang = pemohon.jenis === "perorangan";

  return (
    <AppShell title="Tambah Permohonan">
      <div className="space-y-8">
        <Stepper step={step} />

        <div className="rounded-xl border border-slate-200 bg-white p-7 sm:p-10">
          {step === 0 && (
            <div className="space-y-10">
              <div className="inline-flex rounded-lg border border-slate-300 p-1" role="radiogroup" aria-label="Jenis pemohon">
                {(["perorangan", "lembaga"] as const).map((j) => (
                  <button
                    key={j}
                    type="button"
                    role="radio"
                    aria-checked={pemohon.jenis === j}
                    onClick={() => setP("jenis", j)}
                    className={`rounded-md px-6 py-2 text-sm font-medium transition ${
                      pemohon.jenis === j ? "bg-emerald-700 text-white" : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {j === "perorangan" ? "Perorangan" : "Lembaga"}
                  </button>
                ))}
              </div>

              {orang ? (
                <div className="space-y-10">
                  <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                    <Field label="NIK Pemohon" htmlFor="p-nik" required>
                      <input
                        id="p-nik"
                        inputMode="numeric"
                        placeholder="16 digit"
                        className={`${INPUT_CLASS} font-mono`}
                        value={pemohon.nik}
                        onChange={(e) => {
                          lookedUp.current.nik = "";
                          setP("nik", e.target.value.replace(/\D/g, "").slice(0, 16));
                        }}
                      />
                    </Field>
                    <Field label="Nama" htmlFor="p-nama" required>
                      <input id="p-nama" className={INPUT_CLASS} value={pemohon.nama} onChange={(e) => setP("nama", e.target.value)} />
                    </Field>
                    <Field label="Jenis Kelamin" htmlFor="p-jk">
                      <select id="p-jk" className={INPUT_CLASS} value={pemohon.jenis_kelamin} onChange={(e) => setP("jenis_kelamin", e.target.value as Gender)}>
                        {JENIS_KELAMIN_OPTIONS.map((jk) => (
                          <option key={jk}>{jk}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <AddressGroup title="Alamat" prefix="p-alamat" value={pemohon.alamat} onChange={(a) => setP("alamat", a)} />
                </div>
              ) : (
                <div className="space-y-10">
                  <Field label="Nama Lembaga" htmlFor="l-nama" required>
                    <input id="l-nama" className={INPUT_CLASS} value={pemohon.nama} onChange={(e) => setP("nama", e.target.value)} />
                  </Field>
                  <AddressGroup title="Alamat Lembaga" prefix="l-alamat" value={pemohon.alamat} onChange={(a) => setP("alamat", a)} />
                  <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                    <Field label="NIK Ketua Lembaga" htmlFor="k-nik" required>
                      <input
                        id="k-nik"
                        inputMode="numeric"
                        placeholder="16 digit"
                        className={`${INPUT_CLASS} font-mono`}
                        value={pemohon.ketua_nik}
                        onChange={(e) => {
                          lookedUp.current.ketua = "";
                          setP("ketua_nik", e.target.value.replace(/\D/g, "").slice(0, 16));
                        }}
                      />
                    </Field>
                    <Field label="Jenis Kelamin Ketua Lembaga" htmlFor="k-jk">
                      <select
                        id="k-jk"
                        className={INPUT_CLASS}
                        value={pemohon.ketua_jenis_kelamin}
                        onChange={(e) => setP("ketua_jenis_kelamin", e.target.value as Gender)}
                      >
                        {JENIS_KELAMIN_OPTIONS.map((jk) => (
                          <option key={jk}>{jk}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <AddressGroup title="Alamat Ketua Lembaga" prefix="k-alamat" value={pemohon.ketua_alamat} onChange={(a) => setP("ketua_alamat", a)} />
                </div>
              )}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-8">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm font-medium text-slate-700">
                  {rows.length} penerima manfaat
                </p>
                <div className="flex flex-wrap gap-3">
                  <button type="button" className={BUTTON_SECONDARY} onClick={() => downloadPenerimaTemplate()}>
                    <Download className="h-4 w-4" />
                    Unduh template
                  </button>
                  <button type="button" className={BUTTON_SECONDARY} onClick={() => importRef.current?.click()}>
                    <Upload className="h-4 w-4" />
                    Unggah .xlsx
                  </button>
                  <input
                    ref={importRef}
                    type="file"
                    accept=".xlsx"
                    className="hidden"
                    onChange={(e) => {
                      handleImport(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </div>
              </div>

              {notes.length > 0 && (
                <ul className="space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm text-emerald-900">
                  {notes.slice(0, 6).map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                  {notes.length > 6 && <li>dan {notes.length - 6} lainnya</li>}
                </ul>
              )}

              <ul className="space-y-4">
                {rows.map((r, i) => {
                  const problem = rowProblem(r);
                  return (
                    <li key={r.key} className="rounded-xl border border-slate-200">
                      <div className="flex items-center gap-3 px-5 py-4">
                        <button
                          type="button"
                          onClick={() => updateRow(r.key, { open: !r.open })}
                          aria-expanded={r.open}
                          className="flex min-w-0 flex-1 items-center gap-4 text-left"
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-medium text-slate-600">
                            {i + 1}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-slate-950">{r.draft.nama || "Penerima baru"}</span>
                            {r.draft.nik && <span className="mt-1 block font-mono text-xs text-slate-500">{r.draft.nik}</span>}
                          </span>
                          {r.draft.nama && r.draft.asnaf && <AsnafBadge asnaf={r.draft.asnaf} />}
                          {!r.open && problem && r.draft.nik + r.draft.nama !== "" && <span className="hidden text-sm text-rose-600 sm:block">{problem}</span>}
                          <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${r.open ? "rotate-180" : ""}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                          className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                          aria-label={`Hapus penerima ${i + 1}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      {r.open && (
                        <div className="border-t border-slate-100 p-7">
                          <MustahikForm value={r.draft} onChange={(draft) => updateRow(r.key, { draft })} nikMode="autofill" />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              <div className="flex justify-center">
                <button type="button" className={BUTTON_ADD} onClick={addRow} aria-label="Tambah penerima manfaat" title="Tambah penerima manfaat">
                  <Plus className="h-5 w-5" />
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                <Field
                  label="No. Register"
                  htmlFor="i-register"
                  required
                  error={registerState === "taken" ? "No. Register sudah digunakan" : null}
                >
                  <input
                    id="i-register"
                    className={`${INPUT_CLASS} font-mono ${registerState === "taken" ? "border-rose-400" : ""}`}
                    value={info.no_register}
                    onChange={(e) => setInfo({ ...info, no_register: e.target.value })}
                  />
                </Field>
                <Field label="Surat Rekomendasi" htmlFor="i-surat">
                  <input id="i-surat" className={INPUT_CLASS} value={info.surat_rekomendasi} onChange={(e) => setInfo({ ...info, surat_rekomendasi: e.target.value })} />
                </Field>
                <Field label="Perihal" htmlFor="i-perihal" required>
                  <input id="i-perihal" className={INPUT_CLASS} value={info.perihal} onChange={(e) => setInfo({ ...info, perihal: e.target.value })} />
                </Field>
                <Field label="Program" htmlFor="i-program" required>
                  <select id="i-program" className={INPUT_CLASS} value={info.program} onChange={(e) => setInfo({ ...info, program: e.target.value })}>
                    {!info.program && <option value="">Pilih</option>}
                    {programs.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Keterangan/Catatan" htmlFor="i-ket">
                <textarea id="i-ket" rows={4} className={INPUT_CLASS} value={info.keterangan} onChange={(e) => setInfo({ ...info, keterangan: e.target.value })} />
              </Field>

              <div className="space-y-3">
                <span className="block text-sm font-medium text-slate-700">Upload Files</span>
                <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-slate-300 px-6 py-10 text-sm text-slate-500 transition hover:border-emerald-500 hover:bg-emerald-50/40">
                  <FileUp className="h-6 w-6 text-slate-400" />
                  <span>Pilih berkas</span>
                  <input
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.xls,.xlsx"
                    className="hidden"
                    onChange={(e) => {
                      addFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
                {files.length > 0 && (
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {files.map((f, i) => (
                      <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm">
                        <span className="min-w-0 truncate text-slate-900">{f.name}</span>
                        <span className="flex shrink-0 items-center gap-3 text-slate-500">
                          {formatBytes(f.size)}
                          <button
                            type="button"
                            onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}
                            className="rounded-md p-1.5 hover:bg-slate-100"
                            aria-label={`Hapus ${f.name}`}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {error && <p className="mt-8 rounded-lg border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">{error}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {step > 0 ? (
            <button type="button" className={BUTTON_SECONDARY} onClick={() => { setError(null); setStep(step - 1); }}>
              Kembali
            </button>
          ) : (
            <Link to="/permohonan" className={BUTTON_SECONDARY}>
              Batal
            </Link>
          )}
          {step < 2 ? (
            <button type="button" className={BUTTON_PRIMARY} onClick={next}>
              Lanjut
            </button>
          ) : (
            <button type="button" className={BUTTON_PRIMARY} onClick={submit} disabled={busy}>
              {busy ? "Menyimpan…" : "Simpan"}
            </button>
          )}
        </div>
      </div>
    </AppShell>
  );
}
