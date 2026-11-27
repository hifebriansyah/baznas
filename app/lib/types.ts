export type Role = "admin" | "amil" | "wakil" | "ketua";

export type PermohonanStatus =
  | "aa"
  | "rw"
  | "pk"
  | "dtw"
  | "ds"
  | "dtk"
  | "ar";

export interface AuthUser {
  id: number;
  username: string;
  name: string;
  role: Role;
  /** what this user may do, from the Ijin page (their group's, plus their own exceptions) */
  permissions: string[];
}

export interface ModerasiEntry {
  id: number;
  role: "wakil" | "ketua";
  decision: "rekomendasi" | "acc" | "tolak";
  nominal: number | null;
  catatan: string | null;
  user_name: string;
  created_at: string;
}

export interface AttachmentItem {
  id: number;
  category: "assessment" | "penyaluran" | "permohonan";
  kind: "dokumen" | "media";
  filename: string;
  mime: string;
  size: number;
  uploader_name: string | null;
  created_at: string;
}

export interface PermohonanListItem {
  id: number;
  no_register: string;
  tanggal: string;
  pemohon_jenis: "perorangan" | "lembaga";
  nama: string;
  nik: string;
  program: string;
  perihal: string;
  status: PermohonanStatus;
  nominal_rekomendasi: number | null;
  nominal_acc: number | null;
  jumlah_pm: number;
  created_at: string;
  updated_at: string;
}

export interface PermohonanDetail extends PermohonanListItem {
  mustahik_id: number;
  jenis_kelamin: "Laki-laki" | "Perempuan";
  alamat: string;
  kelurahan: string;
  kecamatan: string;
  lembaga_referrer: string | null;
  pekerjaan: string;
  penghasilan: number;
  kontak: string;
  asnaf: string;
  ketua_nik: string | null;
  ketua_jenis_kelamin: "Laki-laki" | "Perempuan" | null;
  ketua_alamat: string | null;
  ketua_kelurahan: string | null;
  ketua_kecamatan: string | null;
  surat_rekomendasi: string | null;
  keterangan: string | null;
  penerima: MustahikItem[];
  catatan_assessment: string | null;
  jenis_dana: string | null;
  tanggal_penyaluran: string | null;
  moderasi: ModerasiEntry[];
  attachments: AttachmentItem[];
  can: {
    edit: boolean;
    assess: boolean;
    moderate: boolean;
    /** which of "rekomendasi", "acc" and "tolak" this user may decide now */
    decisions: Array<"rekomendasi" | "acc" | "tolak">;
    distribute: boolean;
  };
}

export interface MustahikItem {
  id: number;
  nik: string;
  nama: string;
  jenis_kelamin: "Laki-laki" | "Perempuan";
  tempat_lahir: string | null;
  tanggal_lahir: string | null;
  alamat: string;
  kelurahan: string;
  kecamatan: string;
  domisili_alamat: string | null;
  domisili_kelurahan: string | null;
  domisili_kecamatan: string | null;
  usaha_alamat: string | null;
  usaha_kelurahan: string | null;
  usaha_kecamatan: string | null;
  pekerjaan: string;
  penghasilan: number;
  kontak: string;
  asnaf: string;
  source: "manual" | "permohonan";
  created_at: string;
  permohonan_count?: number;
}

export interface MustahikDetail extends MustahikItem {
  permohonan: PermohonanListItem[];
}

export interface MetaResponse {
  roles: Record<Role, string>;
  status: Record<PermohonanStatus, string>;
  asnaf: string[];
  program: string[];
  jenis_dana: string[];
  jenis_kelamin: string[];
  suggestions: {
    kecamatan: string[];
    kelurahan: string[];
    lembaga_referrer: string[];
    pekerjaan: string[];
  };
}

export interface DashboardResponse {
  by_status: Record<string, number>;
  totals: {
    n: number;
    disetujui: number;
    disalurkan: number;
    penerima: number;
    mustahik: number;
  };
  by_program: Array<{
    program: string;
    n: number;
    nominal: number;
  }>;
  recent: PermohonanListItem[];
  inbox: {
    statuses: PermohonanStatus[];
    count: number;
    items: PermohonanListItem[];
  };
}

/** One entry of a master list (jenis dana, asnaf): its name and how many records use it. */
export interface MasterItem {
  id: number;
  nama: string;
  dipakai: number;
}

export type JenisDana = MasterItem;

/** One cell of a chart: how many people were helped (n) and how much money (nominal) for a category and a series. */
export interface ChartRow {
  k: string;
  s: string;
  n: number;
  nominal: number;
}

export interface DashboardCharts {
  tahun: string;
  tahun_list: string[];
  program_bulan: ChartRow[];
  asnaf_bulan: ChartRow[];
  program_kecamatan: ChartRow[];
  asnaf_kecamatan: ChartRow[];
}

export interface UserItem {
  id: number;
  username: string;
  name: string;
  role: Role;
  created_at: string;
}

export interface IzinOverview {
  roles: Array<{ code: Role; label: string; /** permissions this group always has */ locked: string[] }>;
  katalog: Array<{ code: string; label: string; section: string }>;
  role_permissions: Record<string, string[]>;
  users: Array<{ id: number; username: string; name: string; role: Role }>;
}

export interface UserIzin {
  user: { id: number; username: string; name: string; role: Role };
  role_permissions: string[];
  overrides: Record<string, "allow" | "deny">;
  permissions: string[];
}
