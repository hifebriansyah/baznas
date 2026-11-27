export const JENIS_DANA_OPTIONS = [
  "Zakat",
  "Infak Terikat",
  "Infak Tidak Terikat",
  "Dana Sosial Keagamaan Lainnya",
  "CSR",
] as const;

export const JENIS_KELAMIN_OPTIONS = ["Laki-laki", "Perempuan"] as const;

/** The flow of a permohonan, by the full name (menus, details, filters). */
export const STATUS_LABELS: Record<string, string> = {
  aa: "Asesmen amil",
  rw: "Rekomendasi wakil",
  pk: "Persetujuan ketua",
  dtw: "Ditolak wakil",
  ds: "Disetujui",
  dtk: "Ditolak ketua",
  ar: "Arsip",
};

/** The same statuses, short: what a table shows (the full name appears when the badge is hovered). */
export const STATUS_SHORT: Record<string, string> = {
  aa: "AA",
  rw: "RW",
  pk: "PK",
  dtw: "DTW",
  ds: "DS",
  dtk: "DTK",
  ar: "AR",
};

/** Both rejections as one filter value: "Ditolak" in the menu and the filter. */
export const REJECTED_FILTER = "dtw,dtk";

export const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  amil: "Amil",
  wakil: "Wakil",
  ketua: "Ketua",
};
