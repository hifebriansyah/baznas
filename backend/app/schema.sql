-- Pendis BAZNAS schema (Cloudflare D1 / SQLite). Applied by scripts/migrate.py; every statement is idempotent.

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'amil', 'wakil', 'ketua')),
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS mustahik (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nik TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  jenis_kelamin TEXT NOT NULL,
  tempat_lahir TEXT,
  tanggal_lahir TEXT,
  alamat TEXT NOT NULL,
  kelurahan TEXT NOT NULL,
  kecamatan TEXT NOT NULL,
  domisili_alamat TEXT,
  domisili_kelurahan TEXT,
  domisili_kecamatan TEXT,
  usaha_alamat TEXT,
  usaha_kelurahan TEXT,
  usaha_kecamatan TEXT,
  pekerjaan TEXT NOT NULL,
  penghasilan INTEGER NOT NULL DEFAULT 0,
  kontak TEXT NOT NULL,
  asnaf TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'permohonan')),
  created_by INTEGER REFERENCES users (id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS permohonan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no_register TEXT NOT NULL UNIQUE,
  tanggal TEXT NOT NULL,
  mustahik_id INTEGER NOT NULL REFERENCES mustahik (id),
  nama TEXT NOT NULL,
  nik TEXT NOT NULL,
  jenis_kelamin TEXT NOT NULL,
  alamat TEXT NOT NULL,
  kelurahan TEXT NOT NULL,
  kecamatan TEXT NOT NULL,
  lembaga_referrer TEXT,
  pekerjaan TEXT NOT NULL,
  penghasilan INTEGER NOT NULL DEFAULT 0,
  kontak TEXT NOT NULL,
  asnaf TEXT NOT NULL,
  jumlah_pm INTEGER NOT NULL DEFAULT 1,
  perihal TEXT NOT NULL,
  program TEXT NOT NULL,
  pemohon_jenis TEXT NOT NULL DEFAULT 'perorangan',
  ketua_nik TEXT,
  ketua_jenis_kelamin TEXT,
  ketua_alamat TEXT,
  ketua_kelurahan TEXT,
  ketua_kecamatan TEXT,
  surat_rekomendasi TEXT,
  keterangan TEXT,
  catatan_assessment TEXT,
  jenis_dana TEXT,
  tanggal_penyaluran TEXT,
  status TEXT NOT NULL DEFAULT 'aa',
  nominal_rekomendasi INTEGER,
  nominal_acc INTEGER,
  created_by INTEGER REFERENCES users (id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS permohonan_status ON permohonan (status);
CREATE INDEX IF NOT EXISTS permohonan_mustahik ON permohonan (mustahik_id);

-- Append-only: an update is a new row; the latest row per role is the effective decision.
CREATE TABLE IF NOT EXISTS moderasi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  permohonan_id INTEGER NOT NULL REFERENCES permohonan (id),
  role TEXT NOT NULL CHECK (role IN ('wakil', 'ketua')),
  decision TEXT NOT NULL CHECK (decision IN ('rekomendasi', 'acc', 'tolak')),
  nominal INTEGER,
  catatan TEXT,
  user_id INTEGER NOT NULL REFERENCES users (id),
  user_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS moderasi_permohonan ON moderasi (permohonan_id, role);

-- File bytes live in attachment_chunks as base64 text (D1 rows are limited to 2 MB).
CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  permohonan_id INTEGER NOT NULL REFERENCES permohonan (id),
  category TEXT NOT NULL CHECK (category IN ('assessment', 'penyaluran', 'permohonan')),
  kind TEXT NOT NULL CHECK (kind IN ('dokumen', 'media')),
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  uploaded_by INTEGER REFERENCES users (id),
  uploader_name TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS attachments_permohonan ON attachments (permohonan_id, category);

CREATE TABLE IF NOT EXISTS attachment_chunks (
  attachment_id INTEGER NOT NULL REFERENCES attachments (id),
  idx INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (attachment_id, idx)
);

-- The people a permohonan is for (many per permohonan); each one is a row of the mustahik registry.
CREATE TABLE IF NOT EXISTS penerima_manfaat (
  permohonan_id INTEGER NOT NULL REFERENCES permohonan (id),
  mustahik_id INTEGER NOT NULL REFERENCES mustahik (id),
  PRIMARY KEY (permohonan_id, mustahik_id)
);
CREATE INDEX IF NOT EXISTS penerima_manfaat_mustahik ON penerima_manfaat (mustahik_id);

-- Categories offered in the Jenis Dana dropdown of a permohonan (managed on their own page).
CREATE TABLE IF NOT EXISTS jenis_dana (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- The asnaf (groups of zakat recipients) offered on every form and filter; managed on its own page.
CREATE TABLE IF NOT EXISTS asnaf (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- The programs a permohonan belongs to; managed on its own page.
CREATE TABLE IF NOT EXISTS program (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Which permissions each group (role) has; edited on the Ijin page. See constants.PERMISSION_CATALOG.
CREATE TABLE IF NOT EXISTS role_permissions (
  role TEXT NOT NULL,
  permission TEXT NOT NULL,
  PRIMARY KEY (role, permission)
);

-- Exceptions for one user on top of the group: always allow or always deny a permission.
CREATE TABLE IF NOT EXISTS user_permissions (
  user_id INTEGER NOT NULL REFERENCES users (id),
  permission TEXT NOT NULL,
  effect TEXT NOT NULL CHECK (effect IN ('allow', 'deny')),
  PRIMARY KEY (user_id, permission)
);
