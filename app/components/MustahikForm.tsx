import { useEffect, useId, useRef, useState } from "react";
import { apiFetch } from "~/lib/api";
import { JENIS_KELAMIN_OPTIONS } from "~/lib/constants";
import { useAsnaf } from "~/lib/use-master";
import { mustahikToDraft, type MustahikDraft } from "~/lib/mustahik-form";
import type { Address } from "~/lib/address";
import type { MustahikItem } from "~/lib/types";
import { Field, INPUT_CLASS } from "~/components/form";

interface MustahikFormProps {
  value: MustahikDraft;
  onChange: (next: MustahikDraft) => void;
  /**
   * What typing a known NIK does: "autofill" fills the form from the registry (a penerima manfaat who is already known),
   * "reject" reports it as taken (adding a new mustahik), "none" does not look it up (editing).
   */
  nikMode?: "autofill" | "reject" | "none";
  disabled?: boolean;
  /** Called when a looked-up NIK turns out to be taken (nikMode "reject"). */
  onNikTaken?: (taken: boolean) => void;
}

export function AddressGroup({
  title,
  value,
  onChange,
  disabled,
  same,
  onSame,
  prefix,
}: {
  title: string;
  value: Address;
  onChange: (a: Address) => void;
  disabled?: boolean;
  same?: boolean;
  onSame?: (v: boolean) => void;
  prefix: string;
}) {
  const locked = disabled || same;
  return (
    <fieldset className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <legend className="text-sm font-semibold text-slate-950">{title}</legend>
        {onSame && (
          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-600">
            <input
              type="checkbox"
              checked={!!same}
              disabled={disabled}
              onChange={(e) => onSame(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
            />
            Sama dengan alamat KTP
          </label>
        )}
      </div>
      {!same && (
        <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
          <Field label="Nama Jalan/Kampung/Gang" htmlFor={`${prefix}-alamat`} className="sm:col-span-2">
            <input
              id={`${prefix}-alamat`}
              className={INPUT_CLASS}
              disabled={locked}
              value={value.alamat}
              onChange={(e) => onChange({ ...value, alamat: e.target.value })}
            />
          </Field>
          <Field label="Kelurahan/Desa" htmlFor={`${prefix}-kelurahan`}>
            <input
              id={`${prefix}-kelurahan`}
              className={INPUT_CLASS}
              disabled={locked}
              value={value.kelurahan}
              onChange={(e) => onChange({ ...value, kelurahan: e.target.value })}
            />
          </Field>
          <Field label="Kecamatan" htmlFor={`${prefix}-kecamatan`}>
            <input
              id={`${prefix}-kecamatan`}
              className={INPUT_CLASS}
              disabled={locked}
              value={value.kecamatan}
              onChange={(e) => onChange({ ...value, kecamatan: e.target.value })}
            />
          </Field>
        </div>
      )}
    </fieldset>
  );
}

/** All the fields of one person: identity, contact, asnaf and the KTP, domisili and work addresses. */
export function MustahikForm({ value, onChange, nikMode = "none", disabled, onNikTaken }: MustahikFormProps) {
  const id = useId();
  const asnaf = useAsnaf();
  const [nikNote, setNikNote] = useState<string | null>(null);
  const lastLookup = useRef("");
  const set = <K extends keyof MustahikDraft>(key: K, v: MustahikDraft[K]) => onChange({ ...value, [key]: v });

  // A complete NIK is looked up once: either to fill the form from what is already known, or to say it is taken.
  useEffect(() => {
    const nik = value.nik.trim();
    if (nikMode === "none" || !/^\d{16}$/.test(nik)) {
      setNikNote(null);
      onNikTaken?.(false);
      return;
    }
    if (lastLookup.current === nik) return;
    lastLookup.current = nik;
    let active = true;
    apiFetch<MustahikItem>(`/mustahik/nik/${nik}`)
      .then((found) => {
        if (!active) return;
        if (nikMode === "autofill") {
          onChange({ ...mustahikToDraft(found), nik });
          setNikNote(null);
        } else {
          setNikNote("NIK sudah terdaftar");
          onNikTaken?.(true);
        }
      })
      .catch(() => {
        if (!active) return;
        setNikNote(null);
        onNikTaken?.(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.nik, nikMode]);

  return (
    <div className="space-y-10">
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
        <Field label="NIK" htmlFor={`${id}-nik`} required error={nikNote}>
          <input
            id={`${id}-nik`}
            inputMode="numeric"
            placeholder="16 digit"
            disabled={disabled}
            className={`${INPUT_CLASS} font-mono`}
            value={value.nik}
            onChange={(e) => {
              lastLookup.current = "";
              set("nik", e.target.value.replace(/\D/g, "").slice(0, 16));
            }}
          />
        </Field>
        <Field label="Nama" htmlFor={`${id}-nama`} required>
          <input id={`${id}-nama`} disabled={disabled} className={INPUT_CLASS} value={value.nama} onChange={(e) => set("nama", e.target.value)} />
        </Field>
        <Field label="Jenis Kelamin" htmlFor={`${id}-jk`}>
          <select
            id={`${id}-jk`}
            disabled={disabled}
            className={INPUT_CLASS}
            value={value.jenis_kelamin}
            onChange={(e) => set("jenis_kelamin", e.target.value as MustahikDraft["jenis_kelamin"])}
          >
            {JENIS_KELAMIN_OPTIONS.map((jk) => (
              <option key={jk}>{jk}</option>
            ))}
          </select>
        </Field>
        <Field label="Tanggal Lahir" htmlFor={`${id}-lahir`} required>
          <input
            id={`${id}-lahir`}
            type="date"
            disabled={disabled}
            className={INPUT_CLASS}
            value={value.tanggal_lahir}
            onChange={(e) => set("tanggal_lahir", e.target.value)}
          />
        </Field>
        <Field label="Kontak (WhatsApp)" htmlFor={`${id}-kontak`} required>
          <input
            id={`${id}-kontak`}
            type="tel"
            placeholder="08123456789"
            disabled={disabled}
            className={INPUT_CLASS}
            value={value.kontak}
            onChange={(e) => set("kontak", e.target.value)}
          />
        </Field>
        <Field label="Pekerjaan" htmlFor={`${id}-kerja`} required>
          <input id={`${id}-kerja`} disabled={disabled} className={INPUT_CLASS} value={value.pekerjaan} onChange={(e) => set("pekerjaan", e.target.value)} />
        </Field>
        <Field label="Jenis Asnaf" htmlFor={`${id}-asnaf`} required>
          <select id={`${id}-asnaf`} disabled={disabled} className={INPUT_CLASS} value={value.asnaf} onChange={(e) => set("asnaf", e.target.value)}>
            {!value.asnaf && <option value="">Pilih</option>}
            {value.asnaf && !asnaf.includes(value.asnaf) && <option>{value.asnaf}</option>}
            {asnaf.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </Field>
      </div>

      <AddressGroup title="Alamat KTP" prefix={`${id}-ktp`} value={value.ktp} disabled={disabled} onChange={(a) => set("ktp", a)} />
      <AddressGroup
        title="Alamat Domisili"
        prefix={`${id}-dom`}
        value={value.domisili}
        disabled={disabled}
        same={value.sameDomisili}
        onSame={(v) => set("sameDomisili", v)}
        onChange={(a) => set("domisili", a)}
      />
      <AddressGroup
        title="Alamat Pekerjaan/Usaha"
        prefix={`${id}-usaha`}
        value={value.usaha}
        disabled={disabled}
        same={value.sameUsaha}
        onSame={(v) => set("sameUsaha", v)}
        onChange={(a) => set("usaha", a)}
      />
    </div>
  );
}
