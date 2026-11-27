import { EMPTY_ADDRESS, sameAddress, type Address } from "~/lib/address";
import type { MustahikItem } from "~/lib/types";

/** The form state for one person (a mustahik or a penerima manfaat): three addresses, domisili and usaha may copy the KTP one. */
export interface MustahikDraft {
  nik: string;
  nama: string;
  jenis_kelamin: "Laki-laki" | "Perempuan";
  tanggal_lahir: string;
  kontak: string;
  pekerjaan: string;
  asnaf: string;
  ktp: Address;
  domisili: Address;
  usaha: Address;
  sameDomisili: boolean;
  sameUsaha: boolean;
}

export function emptyDraft(): MustahikDraft {
  return {
    nik: "",
    nama: "",
    jenis_kelamin: "Laki-laki",
    tanggal_lahir: "",
    kontak: "",
    pekerjaan: "",
    asnaf: "",
    ktp: { ...EMPTY_ADDRESS },
    domisili: { ...EMPTY_ADDRESS },
    usaha: { ...EMPTY_ADDRESS },
    sameDomisili: false,
    sameUsaha: false,
  };
}

function addressOf(a: string | null, k: string | null, c: string | null): Address {
  return { alamat: a ?? "", kelurahan: k ?? "", kecamatan: c ?? "" };
}

export function mustahikToDraft(m: MustahikItem): MustahikDraft {
  const ktp = addressOf(m.alamat, m.kelurahan, m.kecamatan);
  const domisili = addressOf(m.domisili_alamat, m.domisili_kelurahan, m.domisili_kecamatan);
  const usaha = addressOf(m.usaha_alamat, m.usaha_kelurahan, m.usaha_kecamatan);
  return {
    nik: m.nik,
    nama: m.nama,
    jenis_kelamin: m.jenis_kelamin,
    tanggal_lahir: m.tanggal_lahir ?? "",
    kontak: m.kontak,
    pekerjaan: m.pekerjaan,
    asnaf: m.asnaf,
    ktp,
    domisili,
    usaha,
    sameDomisili: !!domisili.alamat && sameAddress(domisili, ktp),
    sameUsaha: !!usaha.alamat && sameAddress(usaha, ktp),
  };
}

/** The body the API expects; a "same as KTP" address is sent as a copy of the KTP one. */
export function draftToPayload(d: MustahikDraft) {
  const domisili = d.sameDomisili ? d.ktp : d.domisili;
  const usaha = d.sameUsaha ? d.ktp : d.usaha;
  return {
    nik: d.nik.trim(),
    nama: d.nama.trim(),
    jenis_kelamin: d.jenis_kelamin,
    tanggal_lahir: d.tanggal_lahir,
    kontak: d.kontak.trim(),
    pekerjaan: d.pekerjaan.trim(),
    asnaf: d.asnaf,
    alamat: d.ktp.alamat.trim(),
    kelurahan: d.ktp.kelurahan.trim(),
    kecamatan: d.ktp.kecamatan.trim(),
    domisili_alamat: domisili.alamat.trim() || null,
    domisili_kelurahan: domisili.kelurahan.trim() || null,
    domisili_kecamatan: domisili.kecamatan.trim() || null,
    usaha_alamat: usaha.alamat.trim() || null,
    usaha_kelurahan: usaha.kelurahan.trim() || null,
    usaha_kecamatan: usaha.kecamatan.trim() || null,
  };
}

/** The first problem in a draft, or null when it can be sent. */
/** `asnaf` is the master list; when it is given, a name that is not in it is reported (an Excel upload can contain one). */
export function draftProblem(d: MustahikDraft, asnaf?: string[]): string | null {
  if (!/^\d{16}$/.test(d.nik.trim())) return "NIK harus 16 digit angka";
  if (!d.nama.trim()) return "Nama wajib diisi";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.tanggal_lahir)) return "Tanggal lahir wajib diisi";
  if (d.kontak.trim().length < 6) return "Kontak wajib diisi";
  if (!d.pekerjaan.trim()) return "Pekerjaan wajib diisi";
  if (!d.asnaf) return "Jenis asnaf wajib dipilih";
  if (asnaf && asnaf.length > 0 && !asnaf.some((a) => a.toLowerCase() === d.asnaf.toLowerCase())) return `Jenis asnaf "${d.asnaf}" tidak dikenal`;
  if (!d.ktp.alamat.trim() || !d.ktp.kelurahan.trim() || !d.ktp.kecamatan.trim()) return "Alamat KTP belum lengkap";
  return null;
}
