// Pendis BAZNAS API (Cloudflare Worker + D1 "baznas"). The same API the FastAPI backend had, so the web app is unchanged.
// Deploy: python3 baznas/scripts/deploy_worker.py. Local run: node baznas/worker/dev.mjs (SQLite file, no Cloudflare needed).
//
// Auth: POST /auth/login -> { token, user }; send "Authorization: Bearer <token>". Tokens and password hashes keep the format
// of the Python backend (HMAC-SHA256 token, pbkdf2$<iterations>$<salt>$<hash>), so sessions and accounts carry over.
// Errors: { "detail": "message" } with the HTTP status.

// ─── reference data ───────────────────────────────────────────────────────────
const ROLES = { admin: 'Admin', amil: 'Amil', wakil: 'Wakil', ketua: 'Ketua' };
const JENIS_KELAMIN = ['Laki-laki', 'Perempuan'];

// The flow of a permohonan: a status is its code (short form in tables) and a full name (menus).
//   aa waiting for the Amil's assessment, mw for the Wakil's moderation, mk for the Ketua's moderation, ds approved by the Ketua,
//   dtw rejected by the Wakil, dtk rejected by the Ketua, ar finished (approved and the distribution documented).
const STATUS = { aa: 'Asesmen amil', mw: 'Moderasi wakil', mk: 'Moderasi ketua', dtw: 'Ditolak wakil', ds: 'Disetujui', dtk: 'Ditolak ketua', ar: 'Arsip' };
const EDITABLE = new Set(['aa', 'mw']);
const ASSESSABLE = new Set(['aa', 'mw', 'mk', 'dtw']);
const WAKIL_MODERATABLE = new Set(['mw', 'mk', 'dtw']);
const KETUA_MODERATABLE = new Set(['mk', 'dtw', 'ds', 'dtk']);
const DISTRIBUTABLE = new Set(['ds', 'ar']);

const MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DOCUMENT_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const CHUNK_CHARS = 900000; // base64 characters per row, well under D1's 2 MB row limit

const PERMISSION_CATALOG = [
  ['permohonan.buat', 'Membuat dan mengubah permohonan', 'Permohonan'],
  ['assessment.isi', 'Mengisi asesmen lapangan', 'Permohonan'],
  ['moderasi.wakil', 'Memberi rekomendasi atau menolak (tahap Wakil)', 'Permohonan'],
  ['moderasi.ketua', 'Memberi ACC atau menolak (tahap Ketua)', 'Permohonan'],
  ['penyaluran.isi', 'Mengisi penyaluran dan dokumentasinya', 'Permohonan'],
  ['mustahik.kelola', 'Mendaftarkan dan mengubah mustahik', 'Mustahik'],
];
const ALL_PERMISSIONS = PERMISSION_CATALOG.map((p) => p[0]);
const LOCKED_PERMISSIONS = { admin: ALL_PERMISSIONS }; // a group always has these, whatever is ticked

const TOKEN_LIFETIME_SECONDS = 12 * 60 * 60;
const PBKDF2_ITER = 100000; // the most Workers' WebCrypto allows
const PER_PAGE_MAX = 100;

// ─── small helpers ────────────────────────────────────────────────────────────
class HttpError extends Error {
  constructor(status, detail) { super(detail); this.status = status; this.detail = detail; }
}
const fail = (status, detail) => { throw new HttpError(status, detail); };
const invalid = (detail) => fail(422, detail);

const enc = new TextEncoder();
const b64url = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s) => {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
};
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const nowIso = () => new Date().toISOString().slice(0, 19) + 'Z';
const todayWib = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const like = (q) => '%' + q.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_') + '%';
const blankToNull = (v) => (v == null ? null : String(v).trim() || null);
const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
function pageArgs(page, perPage) {
  const pp = Math.max(1, Math.min(perPage, PER_PAGE_MAX));
  return [pp, (Math.max(page, 1) - 1) * pp];
}

// ─── passwords and tokens ─────────────────────────────────────────────────────
async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ITER}$${b64url(salt)}$${b64url(await pbkdf2(password, salt, PBKDF2_ITER))}`;
}
async function verifyPassword(password, stored) {
  const [kind, iter, salt, hash] = String(stored).split('$');
  if (kind !== 'pbkdf2' || !salt || !hash || +iter > 100000) return false;
  try {
    return safeEqual(b64url(await pbkdf2(password, unb64url(salt), +iter)), hash);
  } catch { return false; }
}
async function hmac(env, text) {
  if (!env.AUTH_SECRET) throw new Error('AUTH_SECRET is not set');
  const key = await crypto.subtle.importKey('raw', enc.encode(env.AUTH_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text))));
}
async function issueToken(env, user) {
  const payload = { uid: user.id, role: user.role, name: user.name, exp: Math.floor(Date.now() / 1000) + TOKEN_LIFETIME_SECONDS };
  const body = b64url(enc.encode(JSON.stringify(payload)));
  return `${body}.${await hmac(env, body)}`;
}
async function readToken(env, token) {
  const [body, sig, extra] = String(token).split('.');
  if (!body || !sig || extra !== undefined) return null;
  if (!safeEqual(sig, await hmac(env, body))) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(unb64url(body)));
    return payload.exp > Date.now() / 1000 ? payload : null;
  } catch { return null; }
}

// ─── database ─────────────────────────────────────────────────────────────────
const clean = (params) => (params || []).map((v) => (v === undefined ? null : v));
function makeDb(env) {
  const prep = ([sql, params]) => env.DB.prepare(sql).bind(...clean(params));
  return {
    query: async (sql, params) => (await prep([sql, params]).all()).results,
    batch: async (statements) => (await env.DB.batch(statements.map(prep))).map((r) => r.results),
  };
}

// ─── access ───────────────────────────────────────────────────────────────────
/** The user as stored now, with the permissions that apply: the group's, the user's own exceptions, then the locked ones. */
async function loadAccess(db, userId) {
  const [rows, rolePerms, overrides] = await db.batch([
    ['SELECT id, username, name, role FROM users WHERE id = ?', [userId]],
    ['SELECT permission FROM role_permissions WHERE role = (SELECT role FROM users WHERE id = ?1)', [userId]],
    ['SELECT permission, effect FROM user_permissions WHERE user_id = ?', [userId]],
  ]);
  if (!rows.length) return null;
  const user = rows[0];
  const perms = new Set(rolePerms.map((r) => r.permission));
  for (const o of overrides) {
    if (o.effect === 'allow') perms.add(o.permission);
    else perms.delete(o.permission);
  }
  for (const p of LOCKED_PERMISSIONS[user.role] || []) perms.add(p);
  return { ...user, perms: new Set([...perms].filter((p) => ALL_PERMISSIONS.includes(p))) };
}
const publicUser = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role, permissions: [...u.perms].sort() });
const has = (user, permission) => user.perms.has(permission);
function needAdmin(user) {
  if (user.role !== 'admin') fail(403, 'Hanya Admin yang dapat mengakses bagian Administratif.');
}
function need(user, ...permissions) {
  if (!permissions.some((p) => user.perms.has(p))) fail(403, 'Anda tidak memiliki akses untuk tindakan ini.');
}

// ─── status rules ─────────────────────────────────────────────────────────────
// Status, nominal rekomendasi and nominal ACC are always derived from the data, never set directly.
const REFRESH_SQL = `
UPDATE permohonan SET
  nominal_rekomendasi = (SELECT CASE WHEN decision = 'rekomendasi' THEN nominal END FROM moderasi
                         WHERE permohonan_id = ?1 AND role = 'wakil' ORDER BY id DESC LIMIT 1),
  nominal_acc = (SELECT CASE WHEN decision = 'acc' THEN nominal END FROM moderasi
                 WHERE permohonan_id = ?1 AND role = 'ketua' ORDER BY id DESC LIMIT 1),
  status = CASE (SELECT decision FROM moderasi WHERE permohonan_id = ?1 AND role = 'ketua' ORDER BY id DESC LIMIT 1)
    WHEN 'acc' THEN CASE
      WHEN COALESCE(jenis_dana, '') <> '' AND tanggal_penyaluran IS NOT NULL
           AND EXISTS (SELECT 1 FROM attachments WHERE permohonan_id = ?1 AND category = 'penyaluran')
      THEN 'ar' ELSE 'ds' END
    WHEN 'tolak' THEN 'dtk'
    ELSE CASE (SELECT decision FROM moderasi WHERE permohonan_id = ?1 AND role = 'wakil' ORDER BY id DESC LIMIT 1)
      WHEN 'rekomendasi' THEN 'mk'
      WHEN 'tolak' THEN 'dtw'
      ELSE CASE
        WHEN COALESCE(catatan_assessment, '') <> ''
             OR EXISTS (SELECT 1 FROM attachments WHERE permohonan_id = ?1 AND category = 'assessment')
        THEN 'mw' ELSE 'aa' END
    END
  END,
  updated_at = ?2
WHERE id = ?1
`;
const refresh = (id) => [REFRESH_SQL, [id, nowIso()]];

/** The stage ("wakil" or "ketua") this user may decide at for a permohonan in this status, or null. Ketua wins when both. */
function moderationStage(user, status) {
  if (has(user, 'moderasi.ketua') && KETUA_MODERATABLE.has(status)) return 'ketua';
  if (has(user, 'moderasi.wakil') && WAKIL_MODERATABLE.has(status)) return 'wakil';
  return null;
}
function decisions(user, status) {
  const out = [];
  if (has(user, 'moderasi.wakil') && WAKIL_MODERATABLE.has(status)) out.push('rekomendasi');
  if (has(user, 'moderasi.ketua') && KETUA_MODERATABLE.has(status)) out.push('acc');
  if (moderationStage(user, status)) out.push('tolak');
  return out;
}
function can(user, p) {
  const options = decisions(user, p.status);
  return {
    edit: has(user, 'permohonan.buat') && EDITABLE.has(p.status),
    assess: has(user, 'assessment.isi') && ASSESSABLE.has(p.status),
    moderate: options.length > 0,
    decisions: options,
    distribute: has(user, 'penyaluran.isi') && DISTRIBUTABLE.has(p.status),
  };
}
async function getPermohonan(db, id) {
  const rows = await db.query('SELECT * FROM permohonan WHERE id = ?', [id]);
  if (!rows.length) fail(404, 'Permohonan tidak ditemukan.');
  return rows[0];
}

// ─── validation (what the Pydantic models checked) ────────────────────────────
const NIK_RE = /^\d{16}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** A required text: trimmed, 1..max characters. */
function text(o, key, { min = 1, max = 500, label = key } = {}) {
  const v = o[key];
  if (typeof v !== 'string') invalid(`${label}: wajib diisi`);
  const t = v.trim();
  if (t.length < min || !t.length) invalid(`${label}: wajib diisi`);
  if (t.length > max) invalid(`${label}: terlalu panjang (maksimal ${max} karakter)`);
  return t;
}
/** An optional text (null, absent or blank means none). */
function optText(o, key, max = 500) {
  const v = o[key];
  if (v == null) return null;
  if (typeof v !== 'string') invalid(`${key}: harus berupa teks`);
  if (v.length > max) invalid(`${key}: terlalu panjang (maksimal ${max} karakter)`);
  return v.trim() || null;
}
function oneOf(o, key, list, required = true) {
  const v = o[key];
  if (v == null || v === '') { if (required) invalid(`${key}: wajib diisi`); return null; }
  if (!list.includes(v)) invalid(`${key}: pilihan tidak valid`);
  return v;
}
function pattern(o, key, re, message, required = true) {
  const v = o[key];
  if (v == null || v === '') { if (required) invalid(`${key}: wajib diisi`); return null; }
  if (typeof v !== 'string' || !re.test(v)) invalid(`${key}: ${message}`);
  return v;
}

const MUSTAHIK_KEYS = [
  'nik', 'nama', 'jenis_kelamin', 'tanggal_lahir', 'kontak', 'pekerjaan', 'asnaf', 'alamat', 'kelurahan', 'kecamatan',
  'domisili_alamat', 'domisili_kelurahan', 'domisili_kecamatan', 'usaha_alamat', 'usaha_kelurahan', 'usaha_kecamatan',
];
/** The person data shared by a mustahik and a penerima manfaat: three addresses, only the KTP one is required. */
function mustahikFields(o) {
  if (!isObject(o)) invalid('Data penerima tidak valid');
  return {
    nik: pattern(o, 'nik', NIK_RE, 'harus 16 digit'),
    nama: text(o, 'nama'),
    jenis_kelamin: oneOf(o, 'jenis_kelamin', JENIS_KELAMIN),
    tanggal_lahir: pattern(o, 'tanggal_lahir', DATE_RE, 'format YYYY-MM-DD'),
    kontak: text(o, 'kontak', { min: 6, max: 30 }),
    pekerjaan: text(o, 'pekerjaan'),
    asnaf: text(o, 'asnaf'),
    alamat: text(o, 'alamat'),
    kelurahan: text(o, 'kelurahan'),
    kecamatan: text(o, 'kecamatan'),
    domisili_alamat: optText(o, 'domisili_alamat'),
    domisili_kelurahan: optText(o, 'domisili_kelurahan'),
    domisili_kecamatan: optText(o, 'domisili_kecamatan'),
    usaha_alamat: optText(o, 'usaha_alamat'),
    usaha_kelurahan: optText(o, 'usaha_kelurahan'),
    usaha_kecamatan: optText(o, 'usaha_kecamatan'),
  };
}
function mustahikIn(o) {
  const f = mustahikFields(o);
  const tl = o.tempat_lahir;
  if (tl != null && (typeof tl !== 'string' || tl.length > 100)) invalid('tempat_lahir: terlalu panjang (maksimal 100 karakter)');
  return { ...f, tempat_lahir: blankToNull(tl) };
}
/** Perorangan: the applicant is a person. Lembaga: an institution whose head is described by the ketua_* fields. */
function pemohonIn(o) {
  if (!isObject(o)) invalid('pemohon: wajib diisi');
  const p = {
    jenis: oneOf(o, 'jenis', ['perorangan', 'lembaga']),
    nama: text(o, 'nama'),
    nik: pattern(o, 'nik', NIK_RE, 'harus 16 digit', false),
    jenis_kelamin: oneOf(o, 'jenis_kelamin', JENIS_KELAMIN, false),
    alamat: text(o, 'alamat'),
    kelurahan: text(o, 'kelurahan'),
    kecamatan: text(o, 'kecamatan'),
    ketua_nik: pattern(o, 'ketua_nik', NIK_RE, 'harus 16 digit', false),
    ketua_jenis_kelamin: oneOf(o, 'ketua_jenis_kelamin', JENIS_KELAMIN, false),
    ketua_alamat: optText(o, 'ketua_alamat'),
    ketua_kelurahan: optText(o, 'ketua_kelurahan'),
    ketua_kecamatan: optText(o, 'ketua_kecamatan'),
  };
  const needed = p.jenis === 'perorangan' ? ['nik', 'jenis_kelamin'] : ['ketua_nik', 'ketua_jenis_kelamin', 'ketua_alamat', 'ketua_kelurahan', 'ketua_kecamatan'];
  const missing = needed.filter((k) => !p[k]);
  if (missing.length) invalid('Wajib diisi: ' + missing.join(', '));
  return p;
}
function permohonanIn(o) {
  const penerima = o.penerima;
  if (!Array.isArray(penerima) || penerima.length < 1) invalid('penerima: minimal satu penerima manfaat');
  if (penerima.length > 300) invalid('penerima: maksimal 300 penerima manfaat');
  return {
    no_register: text(o, 'no_register', { max: 40, label: 'no_register' }),
    tanggal: pattern(o, 'tanggal', DATE_RE, 'format YYYY-MM-DD', false),
    pemohon: pemohonIn(o.pemohon),
    surat_rekomendasi: optText(o, 'surat_rekomendasi'),
    perihal: text(o, 'perihal'),
    program: text(o, 'program'),
    keterangan: optText(o, 'keterangan', 5000),
    penerima: penerima.map(mustahikFields),
  };
}

async function checkAsnaf(db, names) {
  const wanted = [...new Set(names.filter(Boolean))];
  if (!wanted.length) return;
  const known = new Set((await db.query('SELECT nama FROM asnaf')).map((r) => r.nama.toLowerCase()));
  const unknown = wanted.filter((n) => !known.has(n.toLowerCase())).sort();
  if (unknown.length) invalid(`Jenis asnaf tidak dikenal: ${unknown.join(', ')}`);
}
async function checkProgram(db, name) {
  if (name && !(await db.query('SELECT 1 FROM program WHERE nama = ?', [name])).length) invalid(`Program tidak dikenal: ${name}`);
}

// ─── handlers ─────────────────────────────────────────────────────────────────
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
const noContent = () => new Response(null, { status: 204 });
async function bodyOf(req) {
  try { const b = await req.json(); if (isObject(b)) return b; } catch { /* fall through */ }
  return invalid('Isi permintaan harus berupa objek JSON.');
}

const LIST_COLUMNS = 'id, no_register, tanggal, pemohon_jenis, nama, nik, program, perihal, status, nominal_rekomendasi, nominal_acc, jumlah_pm, created_at, updated_at';
const SORTS = { tanggal: 'tanggal DESC, id DESC', '-tanggal': 'tanggal ASC, id ASC', nominal: 'COALESCE(nominal_acc, nominal_rekomendasi, 0) DESC, id DESC' };
const MUSTAHIK_COLUMNS =
  'mustahik.id, mustahik.nik, mustahik.nama, mustahik.jenis_kelamin, mustahik.tempat_lahir, mustahik.tanggal_lahir, mustahik.alamat, mustahik.kelurahan, mustahik.kecamatan,' +
  ' mustahik.domisili_alamat, mustahik.domisili_kelurahan, mustahik.domisili_kecamatan, mustahik.usaha_alamat, mustahik.usaha_kelurahan, mustahik.usaha_kecamatan,' +
  ' mustahik.pekerjaan, mustahik.penghasilan, mustahik.kontak, mustahik.asnaf, mustahik.source, mustahik.created_at';
const USER_COLUMNS = 'id, username, name, role, created_at';
const MUSTAHIK_UPSERT_KEYS = MUSTAHIK_KEYS.filter((k) => k !== 'nik');
// A person already in the registry is updated with what was typed (the form was auto-filled from it), never duplicated.
const MUSTAHIK_UPSERT =
  `INSERT INTO mustahik (${MUSTAHIK_KEYS.join(', ')}, source, created_by) VALUES (${MUSTAHIK_KEYS.map(() => '?').join(', ')}, 'permohonan', ?)` +
  ` ON CONFLICT (nik) DO UPDATE SET ${MUSTAHIK_UPSERT_KEYS.map((k) => `${k} = excluded.${k}`).join(', ')}, updated_at = ?`;
const INBOX_BY_PERMISSION = [['assessment.isi', ['aa']], ['penyaluran.isi', ['ds']], ['moderasi.wakil', ['mw']], ['moderasi.ketua', ['mk', 'dtw']]];

const CHART_BASE = `
WITH x AS (
  SELECT p.program, m.asnaf, m.kecamatan, substr(p.tanggal_penyaluran, 1, 7) bulan,
         CAST(COALESCE(p.nominal_acc, 0) AS REAL) / (SELECT COUNT(*) FROM penerima_manfaat c WHERE c.permohonan_id = p.id) nominal
  FROM permohonan p
  JOIN penerima_manfaat pm ON pm.permohonan_id = p.id
  JOIN mustahik m ON m.id = pm.mustahik_id
  WHERE p.status = 'ar' AND substr(p.tanggal_penyaluran, 1, 4) = ?
)
`;
const CHART_PAIRS = { program_bulan: ['bulan', 'program'], asnaf_bulan: ['bulan', 'asnaf'], program_kecamatan: ['kecamatan', 'program'], asnaf_kecamatan: ['kecamatan', 'asnaf'] };

const ATTACHMENT_RIGHT = { assessment: 'assess', penyaluran: 'distribute', permohonan: 'edit' };
const ATTACHMENT_PERMISSION = { assessment: 'assessment.isi', penyaluran: 'penyaluran.isi', permohonan: 'permohonan.buat' };

// every handler: (ctx) where ctx = { env, db, req, url, user, params, q }
async function login({ env, db, req }) {
  const b = await bodyOf(req);
  const username = String(b.username ?? '').trim().toLowerCase();
  const rows = await db.query('SELECT * FROM users WHERE username = ?', [username]);
  // an unknown username still costs a hash, so the response time does not tell which usernames exist
  const ok = rows.length ? await verifyPassword(String(b.password ?? ''), rows[0].password_hash) : (await pbkdf2('x', new Uint8Array(16), 1000), false);
  if (!ok) fail(401, 'Username atau kata sandi salah.');
  const u = rows[0];
  return json({ token: await issueToken(env, u), user: publicUser(await loadAccess(db, u.id)) });
}

async function meta({ db }) {
  const [kec, kel, lembaga, kerja, dana, asnaf, program] = await db.batch([
    ['SELECT DISTINCT kecamatan v FROM mustahik ORDER BY 1 LIMIT 200', []],
    ['SELECT DISTINCT kelurahan v FROM mustahik ORDER BY 1 LIMIT 300', []],
    ["SELECT DISTINCT lembaga_referrer v FROM permohonan WHERE COALESCE(lembaga_referrer, '') <> '' ORDER BY 1 LIMIT 200", []],
    ['SELECT DISTINCT pekerjaan v FROM mustahik ORDER BY 1 LIMIT 200', []],
    ['SELECT nama v FROM jenis_dana ORDER BY nama COLLATE NOCASE', []],
    ['SELECT nama v FROM asnaf ORDER BY id', []],
    ['SELECT nama v FROM program ORDER BY id', []],
  ]);
  const values = (rows) => rows.map((r) => r.v);
  return json({
    roles: ROLES, status: STATUS, asnaf: values(asnaf), program: values(program), jenis_dana: values(dana), jenis_kelamin: JENIS_KELAMIN,
    suggestions: { kecamatan: values(kec), kelurahan: values(kel), lembaga_referrer: values(lembaga), pekerjaan: values(kerja) },
  });
}

async function dashboard({ db, user }) {
  const inbox = INBOX_BY_PERMISSION.filter(([perm]) => has(user, perm)).flatMap(([, s]) => s);
  if (!inbox.length) inbox.push('__none__');
  const marks = inbox.map(() => '?').join(',');
  const [byStatus, totals, byProgram, recent, waiting, mustahik] = await db.batch([
    ['SELECT status, COUNT(*) n FROM permohonan GROUP BY status', []],
    [
      "SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN status IN ('ds','ar') THEN nominal_acc END), 0) disetujui," +
      " COALESCE(SUM(CASE WHEN status = 'ar' THEN nominal_acc END), 0) disalurkan," +
      " COALESCE(SUM(CASE WHEN status IN ('ds','ar') THEN jumlah_pm END), 0) penerima FROM permohonan",
      [],
    ],
    [
      "SELECT program, COUNT(*) n, COALESCE(SUM(CASE WHEN status IN ('ds','ar') THEN nominal_acc END), 0) nominal" +
      ' FROM permohonan GROUP BY program ORDER BY nominal DESC, n DESC',
      [],
    ],
    ['SELECT id, no_register, tanggal, nama, program, perihal, status, nominal_acc, nominal_rekomendasi, updated_at FROM permohonan ORDER BY updated_at DESC LIMIT 6', []],
    [`SELECT id, no_register, tanggal, nama, program, perihal, status, nominal_acc, nominal_rekomendasi FROM permohonan WHERE status IN (${marks}) ORDER BY tanggal, id LIMIT 6`, inbox],
    ['SELECT COUNT(*) n FROM mustahik', []],
  ]);
  return json({
    by_status: Object.fromEntries(byStatus.map((r) => [r.status, r.n])),
    totals: { ...totals[0], mustahik: mustahik[0].n },
    by_program: byProgram,
    recent,
    inbox: { statuses: inbox, count: byStatus.filter((r) => inbox.includes(r.status)).reduce((a, r) => a + r.n, 0), items: waiting },
  });
}

async function dashboardCharts({ db, q }) {
  const years = (await db.query("SELECT DISTINCT substr(tanggal_penyaluran, 1, 4) y FROM permohonan WHERE status = 'ar' AND tanggal_penyaluran IS NOT NULL ORDER BY 1 DESC")).map((r) => r.y);
  const current = todayWib().slice(0, 4);
  const tahun = q.get('tahun') || '';
  const year = /^\d{4}$/.test(tahun) ? tahun : years.includes(current) || !years.length ? current : years[0];
  const results = await db.batch(
    Object.values(CHART_PAIRS).map(([cat, ser]) => [`${CHART_BASE} SELECT ${cat} k, ${ser} s, COUNT(*) n, CAST(ROUND(SUM(nominal)) AS INTEGER) nominal FROM x GROUP BY 1, 2 ORDER BY 1, 2`, [year]]),
  );
  return json({ tahun: year, tahun_list: years.length ? years : [year], ...Object.fromEntries(Object.keys(CHART_PAIRS).map((k, i) => [k, results[i]])) });
}

async function listPermohonan({ db, q }) {
  const where = ['1 = 1'];
  const params = [];
  const search = (q.get('q') || '').trim();
  if (search) {
    where.push("(no_register LIKE ?1 ESCAPE '\\' OR nama LIKE ?1 ESCAPE '\\' OR nik LIKE ?1 ESCAPE '\\' OR program LIKE ?1 ESCAPE '\\' OR perihal LIKE ?1 ESCAPE '\\')");
    params.push(like(search));
  }
  const statuses = (q.get('status') || '').split(',').filter((s) => s in STATUS);
  if (statuses.length) {
    const start = params.length + 1;
    where.push(`status IN (${statuses.map((_, i) => `?${start + i}`).join(',')})`);
    params.push(...statuses);
  }
  const program = q.get('program');
  if (program) { params.push(program); where.push(`program = ?${params.length}`); }
  const page = int(q.get('page'), 1);
  const [perPage, offset] = pageArgs(page, int(q.get('per_page'), 20));
  const clause = where.join(' AND ');
  const [count, items] = await db.batch([
    [`SELECT COUNT(*) n FROM permohonan WHERE ${clause}`, params],
    [`SELECT ${LIST_COLUMNS} FROM permohonan WHERE ${clause} ORDER BY ${SORTS[q.get('sort')] || SORTS.tanggal} LIMIT ${perPage} OFFSET ${offset}`, params],
  ]);
  return json({ items, total: count[0].n, page, per_page: perPage });
}

async function permohonanCounts({ db }) {
  const rows = await db.query('SELECT status, COUNT(*) n FROM permohonan GROUP BY status');
  return json({ by_status: Object.fromEntries(rows.map((r) => [r.status, r.n])), total: rows.reduce((a, r) => a + r.n, 0) });
}

async function checkRegister({ db, q }) {
  return json({ exists: (await db.query('SELECT 1 FROM permohonan WHERE no_register = ? LIMIT 1', [(q.get('no_register') || '').trim()])).length > 0 });
}

/** What is already known about an applicant (or the head of an institution) from earlier permohonan, to auto-fill the form. */
async function pemohonByNik({ db, params }) {
  const rows = await db.query(
    'SELECT pemohon_jenis, nama, jenis_kelamin, alamat, kelurahan, kecamatan, ketua_jenis_kelamin, ketua_alamat, ketua_kelurahan, ketua_kecamatan' +
    ' FROM permohonan WHERE nik = ? OR ketua_nik = ? ORDER BY id DESC LIMIT 1',
    [params.nik, params.nik],
  );
  if (!rows.length) fail(404, 'Data pemohon tidak ditemukan.');
  const r = rows[0];
  if (r.pemohon_jenis === 'lembaga') return json({ jenis_kelamin: r.ketua_jenis_kelamin, alamat: r.ketua_alamat, kelurahan: r.ketua_kelurahan, kecamatan: r.ketua_kecamatan });
  return json({ nama: r.nama, jenis_kelamin: r.jenis_kelamin, alamat: r.alamat, kelurahan: r.kelurahan, kecamatan: r.kecamatan });
}

async function createPermohonan({ db, req, user }) {
  need(user, 'permohonan.buat');
  const body = permohonanIn(await bodyOf(req));
  await checkAsnaf(db, body.penerima.map((p) => p.asnaf));
  await checkProgram(db, body.program);
  const niks = body.penerima.map((p) => p.nik);
  if (new Set(niks).size !== niks.length) invalid(`NIK penerima manfaat ganda: ${[...new Set(niks.filter((n, i) => niks.indexOf(n) !== i))].sort().join(', ')}`);
  if ((await db.query('SELECT 1 FROM permohonan WHERE no_register = ?', [body.no_register])).length) fail(409, 'No. Register sudah digunakan.');

  const h = body.pemohon;
  const columns = [
    'no_register', 'tanggal', 'mustahik_id', 'created_by', 'pemohon_jenis', 'nama', 'nik', 'jenis_kelamin', 'alamat', 'kelurahan', 'kecamatan',
    'ketua_nik', 'ketua_jenis_kelamin', 'ketua_alamat', 'ketua_kelurahan', 'ketua_kecamatan',
    'pekerjaan', 'penghasilan', 'kontak', 'asnaf', 'jumlah_pm', 'perihal', 'program', 'surat_rekomendasi', 'keterangan', 'status',
  ];
  const values = [
    body.no_register, body.tanggal || todayWib(), niks[0], user.id, h.jenis, h.nama, h.nik || h.ketua_nik, h.jenis_kelamin || h.ketua_jenis_kelamin,
    h.alamat, h.kelurahan, h.kecamatan, h.ketua_nik, h.ketua_jenis_kelamin, h.ketua_alamat, h.ketua_kelurahan, h.ketua_kecamatan,
    '', 0, '', body.penerima[0].asnaf, body.penerima.length, body.perihal, body.program, body.surat_rekomendasi, body.keterangan,
    'aa', // written out, not left to the column default: a database made before the statuses were renamed has the old default
  ];
  // mustahik_id points at the first recipient, whose row the upserts have just written
  const marks = columns.map((c) => (c === 'mustahik_id' ? '(SELECT id FROM mustahik WHERE nik = ?)' : '?')).join(', ');
  const now = nowIso();
  const statements = body.penerima.map((p) => [MUSTAHIK_UPSERT, [...MUSTAHIK_KEYS.map((k) => p[k]), user.id, now]]);
  statements.push([`INSERT INTO permohonan (${columns.join(', ')}) VALUES (${marks}) RETURNING id, no_register`, values]);
  const link = '(SELECT id FROM permohonan WHERE no_register = ?)';
  for (const n of niks) statements.push([`INSERT OR IGNORE INTO penerima_manfaat (permohonan_id, mustahik_id) VALUES (${link}, (SELECT id FROM mustahik WHERE nik = ?))`, [body.no_register, n]]);
  const results = await db.batch(statements);
  return json(results[body.penerima.length][0], 201);
}

async function detailPermohonanData(db, id, user) {
  const [rows, moderasi, files, penerima] = await db.batch([
    ['SELECT * FROM permohonan WHERE id = ?', [id]],
    ['SELECT id, role, decision, nominal, catatan, user_name, created_at FROM moderasi WHERE permohonan_id = ? ORDER BY id', [id]],
    ['SELECT id, category, kind, filename, mime, size, uploader_name, created_at FROM attachments WHERE permohonan_id = ? ORDER BY id', [id]],
    [`SELECT ${MUSTAHIK_COLUMNS} FROM penerima_manfaat pm JOIN mustahik ON mustahik.id = pm.mustahik_id WHERE pm.permohonan_id = ? ORDER BY mustahik.nama COLLATE NOCASE`, [id]],
  ]);
  if (!rows.length) fail(404, 'Permohonan tidak ditemukan.');
  return { ...rows[0], moderasi, attachments: files, penerima, can: can(user, rows[0]) };
}
const detailPermohonan = async ({ db, params, user }) => json(await detailPermohonanData(db, params.id, user));

const EDITABLE_FIELDS = ['perihal', 'program', 'keterangan', 'surat_rekomendasi'];
async function updatePermohonan({ db, req, params, user }) {
  need(user, 'permohonan.buat', 'penyaluran.isi');
  const id = params.id;
  const b = await bodyOf(req);
  const p = await getPermohonan(db, id);
  const allowed = can(user, p);
  const changes = {};
  if ('perihal' in b && b.perihal != null) changes.perihal = text(b, 'perihal');
  if ('program' in b && b.program != null) changes.program = text(b, 'program', { max: 1000 });
  if ('keterangan' in b) changes.keterangan = optText(b, 'keterangan', 5000);
  if ('surat_rekomendasi' in b) changes.surat_rekomendasi = optText(b, 'surat_rekomendasi');
  if ('jenis_dana' in b && b.jenis_dana != null) changes.jenis_dana = text(b, 'jenis_dana', { max: 1000 });
  if ('tanggal_penyaluran' in b && b.tanggal_penyaluran != null) changes.tanggal_penyaluran = pattern(b, 'tanggal_penyaluran', DATE_RE, 'format YYYY-MM-DD');
  await checkProgram(db, changes.program);
  const details = Object.fromEntries(Object.entries(changes).filter(([k]) => EDITABLE_FIELDS.includes(k)));
  const distribution = Object.fromEntries(Object.entries(changes).filter(([k]) => k === 'jenis_dana' || k === 'tanggal_penyaluran'));
  if (Object.keys(details).length && !has(user, 'permohonan.buat')) fail(403, 'Anda tidak memiliki akses untuk tindakan ini.');
  if (Object.keys(distribution).length && !has(user, 'penyaluran.isi')) fail(403, 'Anda tidak memiliki akses untuk tindakan ini.');
  if (Object.keys(details).length && !allowed.edit) fail(409, 'Data permohonan tidak dapat diubah setelah moderasi dimulai.');
  if (Object.keys(distribution).length && !allowed.distribute) fail(409, 'Data penyaluran hanya dapat diisi setelah ACC Ketua.');
  if (distribution.jenis_dana && !(await db.query('SELECT 1 FROM jenis_dana WHERE nama = ?', [distribution.jenis_dana])).length) invalid('Jenis dana tidak dikenal');
  const updates = { ...details, ...distribution };
  if (Object.keys(updates).length) {
    await db.batch([[`UPDATE permohonan SET ${Object.keys(updates).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(updates), id]], refresh(id)]);
  }
  return json(await detailPermohonanData(db, id, user));
}

async function saveAssessment({ db, req, params, user }) {
  need(user, 'assessment.isi');
  const b = await bodyOf(req);
  if (typeof b.catatan !== 'string') invalid('catatan: wajib diisi');
  if (b.catatan.length > 10000) invalid('catatan: terlalu panjang (maksimal 10000 karakter)');
  if (!can(user, await getPermohonan(db, params.id)).assess) fail(409, 'Asesmen tidak dapat diubah setelah keputusan Ketua.');
  await db.batch([['UPDATE permohonan SET catatan_assessment = ? WHERE id = ?', [b.catatan.trim() || null, params.id]], refresh(params.id)]);
  return json(await detailPermohonanData(db, params.id, user));
}

async function moderate({ db, req, params, user }) {
  need(user, 'moderasi.wakil', 'moderasi.ketua');
  const b = await bodyOf(req);
  const decision = oneOf(b, 'decision', ['rekomendasi', 'acc', 'tolak']);
  let nominalIn = null;
  if (b.nominal != null) {
    if (!Number.isInteger(b.nominal) || b.nominal <= 0 || b.nominal > 100000000000) invalid('nominal: harus bilangan bulat positif');
    nominalIn = b.nominal;
  }
  const catatanIn = optText(b, 'catatan', 5000);
  const p = await getPermohonan(db, params.id);
  // which stage the decision is at follows from what was decided: a rekomendasi is the Wakil's, an ACC is the Ketua's,
  // a rejection is made at the stage the permohonan is in
  let stage = moderationStage(user, p.status);
  if (decision === 'rekomendasi') stage = has(user, 'moderasi.wakil') && WAKIL_MODERATABLE.has(p.status) ? 'wakil' : null;
  else if (decision === 'acc') stage = has(user, 'moderasi.ketua') && KETUA_MODERATABLE.has(p.status) ? 'ketua' : null;
  if (!stage) fail(409, 'Permohonan ini belum atau tidak lagi dapat dimoderasi oleh Anda.');
  let nominal = null;
  if (decision === 'tolak') {
    if (!catatanIn) invalid('Alasan penolakan wajib diisi.');
  } else {
    if (!nominalIn) invalid('Nominal wajib diisi.');
    nominal = nominalIn;
  }
  await db.batch([
    ['INSERT INTO moderasi (permohonan_id, role, decision, nominal, catatan, user_id, user_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [params.id, stage, decision, nominal, catatanIn, user.id, user.name, nowIso()]],
    refresh(params.id),
  ]);
  return json(await detailPermohonanData(db, params.id, user));
}

// ─── attachments ──────────────────────────────────────────────────────────────
function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function upload({ db, req, params, user }) {
  let form;
  try { form = await req.formData(); } catch { return invalid('Isi permintaan harus berupa formulir unggahan.'); }
  const category = form.get('category');
  const file = form.get('file');
  if (!(category in ATTACHMENT_PERMISSION)) invalid('category: pilihan tidak valid');
  if (!file || typeof file === 'string') invalid('file: wajib diisi');
  need(user, ATTACHMENT_PERMISSION[category]);
  if (!can(user, await getPermohonan(db, params.id))[ATTACHMENT_RIGHT[category]]) fail(409, 'Berkas tidak dapat ditambahkan pada tahap ini.');
  const mime = file.type || '';
  let kind;
  if (MEDIA_TYPES.has(mime)) kind = 'media';
  else if (DOCUMENT_TYPES.has(mime)) kind = 'dokumen';
  else fail(415, 'Format berkas tidak didukung. Gunakan JPG, PNG, WEBP, PDF, DOC(X) atau XLS(X).');
  if (file.size > MAX_UPLOAD_BYTES) fail(413, 'Ukuran berkas maksimal 4 MB.');
  const data = new Uint8Array(await file.arrayBuffer());
  if (!data.length) invalid('Berkas kosong.');
  const encoded = toBase64(data);
  const created = (await db.query(
    'INSERT INTO attachments (permohonan_id, category, kind, filename, mime, size, uploaded_by, uploader_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)' +
    ' RETURNING id, category, kind, filename, mime, size, uploader_name, created_at',
    [params.id, category, kind, (file.name || 'berkas').slice(0, 200), mime, data.length, user.id, user.name, nowIso()],
  ))[0];
  const chunks = [];
  for (let i = 0; i < encoded.length; i += CHUNK_CHARS) chunks.push(encoded.slice(i, i + CHUNK_CHARS));
  try {
    await db.batch([...chunks.map((c, i) => ['INSERT INTO attachment_chunks (attachment_id, idx, data) VALUES (?, ?, ?)', [created.id, i, c]]), refresh(params.id)]);
  } catch (e) {
    await db.batch([['DELETE FROM attachment_chunks WHERE attachment_id = ?', [created.id]], ['DELETE FROM attachments WHERE id = ?', [created.id]]]);
    throw e;
  }
  return json(created, 201);
}

async function download({ db, params }) {
  const [metaRows, chunks] = await db.batch([
    ['SELECT filename, mime FROM attachments WHERE id = ?', [params.id]],
    ['SELECT data FROM attachment_chunks WHERE attachment_id = ? ORDER BY idx', [params.id]],
  ]);
  if (!metaRows.length) fail(404, 'Berkas tidak ditemukan.');
  const { filename, mime } = metaRows[0];
  const bytes = Uint8Array.from(atob(chunks.map((c) => c.data).join('')), (c) => c.charCodeAt(0));
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '');
  return new Response(bytes, {
    headers: {
      'Content-Type': mime,
      'Content-Disposition': `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'private, max-age=86400, immutable',
    },
  });
}

async function deleteAttachment({ db, params, user }) {
  need(user, 'permohonan.buat', 'assessment.isi', 'penyaluran.isi');
  const rows = await db.query('SELECT permohonan_id, category FROM attachments WHERE id = ?', [params.id]);
  if (!rows.length) fail(404, 'Berkas tidak ditemukan.');
  const { permohonan_id: pid, category } = rows[0];
  need(user, ATTACHMENT_PERMISSION[category]);
  if (!can(user, await getPermohonan(db, pid))[ATTACHMENT_RIGHT[category]]) fail(409, 'Berkas tidak dapat dihapus pada tahap ini.');
  await db.batch([['DELETE FROM attachment_chunks WHERE attachment_id = ?', [params.id]], ['DELETE FROM attachments WHERE id = ?', [params.id]], refresh(pid)]);
  return noContent();
}

// ─── mustahik ─────────────────────────────────────────────────────────────────
async function listMustahik({ db, q }) {
  const where = ['1 = 1'];
  const params = [];
  const search = (q.get('q') || '').trim();
  if (search) {
    params.push(like(search));
    where.push("(nama LIKE ?1 ESCAPE '\\' OR nik LIKE ?1 ESCAPE '\\' OR alamat LIKE ?1 ESCAPE '\\' OR kelurahan LIKE ?1 ESCAPE '\\' OR kecamatan LIKE ?1 ESCAPE '\\' OR pekerjaan LIKE ?1 ESCAPE '\\')");
  }
  const asnaf = q.get('asnaf');
  if (asnaf) { params.push(asnaf); where.push(`asnaf = ?${params.length}`); }
  const page = int(q.get('page'), 1);
  const [perPage, offset] = pageArgs(page, int(q.get('per_page'), 20));
  const clause = where.join(' AND ');
  const [count, items] = await db.batch([
    [`SELECT COUNT(*) n FROM mustahik WHERE ${clause}`, params],
    [`SELECT ${MUSTAHIK_COLUMNS}, (SELECT COUNT(*) FROM penerima_manfaat pm WHERE pm.mustahik_id = mustahik.id) permohonan_count FROM mustahik WHERE ${clause} ORDER BY nama COLLATE NOCASE LIMIT ${perPage} OFFSET ${offset}`, params],
  ]);
  return json({ items, total: count[0].n, page, per_page: perPage });
}

async function mustahikByNik({ db, params }) {
  const rows = await db.query(`SELECT ${MUSTAHIK_COLUMNS} FROM mustahik WHERE mustahik.nik = ?`, [params.nik]);
  if (!rows.length) fail(404, 'Mustahik tidak ditemukan.');
  return json(rows[0]);
}

async function createMustahik({ db, req, user }) {
  need(user, 'mustahik.kelola');
  const d = mustahikIn(await bodyOf(req));
  await checkAsnaf(db, [d.asnaf]);
  const keys = Object.keys(d);
  const rows = await db.query(`INSERT INTO mustahik (${keys.join(', ')}, source, created_by) VALUES (${keys.map(() => '?').join(', ')}, 'manual', ?) RETURNING id`, [...keys.map((k) => d[k]), user.id]);
  return json(rows[0], 201);
}

async function detailMustahikData(db, id) {
  const [rows, permohonan] = await db.batch([
    [`SELECT ${MUSTAHIK_COLUMNS} FROM mustahik WHERE mustahik.id = ?`, [id]],
    [`SELECT ${LIST_COLUMNS} FROM permohonan WHERE id IN (SELECT permohonan_id FROM penerima_manfaat WHERE mustahik_id = ?) ORDER BY tanggal DESC, id DESC`, [id]],
  ]);
  if (!rows.length) fail(404, 'Mustahik tidak ditemukan.');
  return { ...rows[0], permohonan };
}
const detailMustahik = async ({ db, params }) => json(await detailMustahikData(db, params.id));

async function updateMustahik({ db, req, params, user }) {
  need(user, 'mustahik.kelola');
  const b = await bodyOf(req);
  const c = {};
  const required = { nama: 'text', alamat: 'text', kelurahan: 'text', kecamatan: 'text', pekerjaan: 'text', asnaf: 'text' };
  for (const k of Object.keys(required)) if (k in b && b[k] != null) c[k] = text(b, k);
  if ('nik' in b && b.nik != null) c.nik = pattern(b, 'nik', NIK_RE, 'harus 16 digit');
  if ('jenis_kelamin' in b && b.jenis_kelamin != null) c.jenis_kelamin = oneOf(b, 'jenis_kelamin', JENIS_KELAMIN);
  if ('tanggal_lahir' in b && b.tanggal_lahir != null) c.tanggal_lahir = pattern(b, 'tanggal_lahir', DATE_RE, 'format YYYY-MM-DD');
  if ('tempat_lahir' in b) c.tempat_lahir = b.tempat_lahir == null ? null : String(b.tempat_lahir);
  if ('kontak' in b && b.kontak != null) c.kontak = text(b, 'kontak', { min: 6, max: 30 });
  if ('penghasilan' in b && b.penghasilan != null) {
    if (!Number.isInteger(b.penghasilan) || b.penghasilan < 0) invalid('penghasilan: harus bilangan bulat tidak negatif');
    c.penghasilan = b.penghasilan;
  }
  for (const k of ['domisili_alamat', 'domisili_kelurahan', 'domisili_kecamatan', 'usaha_alamat', 'usaha_kelurahan', 'usaha_kecamatan']) {
    if (k in b) c[k] = b[k] == null ? null : String(b[k]).slice(0, 500);
  }
  await checkAsnaf(db, [c.asnaf]);
  if (Object.keys(c).length) {
    await db.query(`UPDATE mustahik SET ${Object.keys(c).map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...Object.values(c), nowIso(), params.id]);
  }
  return json(await detailMustahikData(db, params.id));
}

// ─── master data: jenis dana, asnaf, program (read by everyone, changed by the Admin) ─────────────────────────────
function masterData(table, label, usedBy, order) {
  const name = (b) => {
    const v = text(b, 'nama', { max: 80 }).split(/\s+/).join(' ');
    return v;
  };
  return {
    list: async ({ db }) => json(await db.query(`SELECT id, nama, (${usedBy.count}) dipakai FROM ${table} ORDER BY ${order}`)),
    create: async ({ db, req, user }) => {
      needAdmin(user);
      const nama = name(await bodyOf(req));
      if ((await db.query(`SELECT 1 FROM ${table} WHERE nama = ?`, [nama])).length) fail(409, `${label} ini sudah ada.`);
      return json((await db.query(`INSERT INTO ${table} (nama) VALUES (?) RETURNING id, nama`, [nama]))[0], 201);
    },
    remove: async ({ db, params, user }) => {
      needAdmin(user);
      const rows = await db.query(`SELECT nama FROM ${table} WHERE id = ?`, [params.id]);
      if (!rows.length) fail(404, `${label} tidak ditemukan.`);
      for (const sql of usedBy.exists) {
        if ((await db.query(sql, [rows[0].nama])).length) fail(409, `${label} ini sedang dipakai${usedBy.by} dan tidak dapat dihapus.`);
      }
      await db.query(`DELETE FROM ${table} WHERE id = ?`, [params.id]);
      return noContent();
    },
  };
}
const jenisDana = masterData('jenis_dana', 'Jenis dana', { count: 'SELECT COUNT(*) FROM permohonan p WHERE p.jenis_dana = jenis_dana.nama', exists: ['SELECT 1 FROM permohonan WHERE jenis_dana = ? LIMIT 1'], by: ' permohonan' }, 'nama COLLATE NOCASE');
const asnaf = masterData('asnaf', 'Asnaf', { count: 'SELECT COUNT(*) FROM mustahik m WHERE m.asnaf = asnaf.nama', exists: ['SELECT 1 FROM mustahik WHERE asnaf = ? LIMIT 1', 'SELECT 1 FROM permohonan WHERE asnaf = ? LIMIT 1'], by: '' }, 'id');
const program = masterData('program', 'Program', { count: 'SELECT COUNT(*) FROM permohonan p WHERE p.program = program.nama', exists: ['SELECT 1 FROM permohonan WHERE program = ? LIMIT 1'], by: ' permohonan' }, 'id');

// ─── users ────────────────────────────────────────────────────────────────────
/** Only an Admin may make an Admin, change one, or demote one; otherwise managing users would be a way to become Admin. */
function onlyAdminTouchesAdmin(user, ...roles) {
  if (roles.includes('admin') && user.role !== 'admin') fail(403, 'Hanya Admin yang dapat mengelola akun Admin.');
}
const listUsers = async ({ db, user }) => {
  needAdmin(user);
  return json(await db.query(`SELECT ${USER_COLUMNS} FROM users ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'ketua' THEN 1 WHEN 'wakil' THEN 2 ELSE 3 END, name COLLATE NOCASE`));
};
async function createUser({ db, req, user }) {
  needAdmin(user);
  const b = await bodyOf(req);
  const username = String(b.username ?? '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) invalid('username: 3-30 karakter (huruf kecil, angka, titik, garis)');
  const name = text(b, 'name', { min: 2, max: 100 });
  const role = oneOf(b, 'role', Object.keys(ROLES));
  if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 100) invalid('password: 8-100 karakter');
  onlyAdminTouchesAdmin(user, role);
  if ((await db.query('SELECT 1 FROM users WHERE username = ?', [username])).length) fail(409, 'Username sudah digunakan.');
  const rows = await db.query(`INSERT INTO users (username, name, role, password_hash) VALUES (?, ?, ?, ?) RETURNING ${USER_COLUMNS}`, [username, name, role, await hashPassword(b.password)]);
  return json(rows[0], 201);
}
async function userRow(db, id) {
  const rows = await db.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, [id]);
  if (!rows.length) fail(404, 'User tidak ditemukan.');
  return rows[0];
}
const detailUser = async ({ db, params, user }) => { needAdmin(user); return json(await userRow(db, params.id)); };
async function updateUser({ db, req, params, user }) {
  needAdmin(user);
  const current = await userRow(db, params.id);
  const b = await bodyOf(req);
  const updates = {};
  let role = null;
  if (b.name != null) updates.name = text(b, 'name', { min: 2, max: 100 });
  if (b.role != null) { role = oneOf(b, 'role', Object.keys(ROLES)); updates.role = role; }
  if (b.password != null) {
    if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 100) invalid('password: 8-100 karakter');
    updates.password_hash = await hashPassword(b.password);
  }
  onlyAdminTouchesAdmin(user, current.role, role);
  if (role && role !== current.role && params.id === user.id) fail(409, 'Peran akun sendiri tidak dapat diubah.');
  if (Object.keys(updates).length) await db.query(`UPDATE users SET ${Object.keys(updates).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(updates), params.id]);
  return json(await userRow(db, params.id));
}

// ─── ijin: permissions per group, and exceptions per user ─────────────────────
async function rolePermissionMap(db) {
  const byRole = Object.fromEntries(Object.keys(ROLES).map((r) => [r, new Set()]));
  for (const row of await db.query('SELECT role, permission FROM role_permissions')) (byRole[row.role] ||= new Set()).add(row.permission);
  for (const [role, locked] of Object.entries(LOCKED_PERMISSIONS)) for (const p of locked) byRole[role].add(p);
  return Object.fromEntries(Object.entries(byRole).map(([r, set]) => [r, [...set].filter((p) => ALL_PERMISSIONS.includes(p)).sort()]));
}
function checkPermissionCodes(codes) {
  const unknown = [...new Set(codes)].filter((c) => !ALL_PERMISSIONS.includes(c)).sort();
  if (unknown.length) invalid(`Ijin tidak dikenal: ${unknown.join(', ')}`);
}
async function izinData(db) {
  return {
    roles: Object.entries(ROLES).map(([code, label]) => ({ code, label, locked: LOCKED_PERMISSIONS[code] || [] })),
    katalog: PERMISSION_CATALOG.map(([code, label, section]) => ({ code, label, section })),
    role_permissions: await rolePermissionMap(db),
    users: await db.query('SELECT id, username, name, role FROM users ORDER BY name COLLATE NOCASE'),
  };
}
const getIzin = async ({ db, user }) => { needAdmin(user); return json(await izinData(db)); };
async function putRolePermissions({ db, req, params, user }) {
  needAdmin(user);
  if (!(params.role in ROLES)) fail(404, 'Grup tidak ditemukan.');
  const b = await bodyOf(req);
  if (!Array.isArray(b.permissions) || b.permissions.some((p) => typeof p !== 'string')) invalid('permissions: harus berupa daftar');
  checkPermissionCodes(b.permissions);
  const wanted = [...new Set([...b.permissions, ...(LOCKED_PERMISSIONS[params.role] || [])])].sort();
  await db.batch([['DELETE FROM role_permissions WHERE role = ?', [params.role]], ...wanted.map((p) => ['INSERT INTO role_permissions (role, permission) VALUES (?, ?)', [params.role, p]])]);
  return json(await izinData(db));
}
async function userIzinData(db, id) {
  const target = await loadAccess(db, id);
  if (!target) fail(404, 'User tidak ditemukan.');
  const overrides = Object.fromEntries((await db.query('SELECT permission, effect FROM user_permissions WHERE user_id = ?', [id])).map((r) => [r.permission, r.effect]));
  return {
    user: { id: target.id, username: target.username, name: target.name, role: target.role },
    role_permissions: (await rolePermissionMap(db))[target.role] || [],
    overrides,
    permissions: [...target.perms].sort(),
  };
}
const getUserIzin = async ({ db, params, user }) => { needAdmin(user); return json(await userIzinData(db, params.id)); };
async function putUserIzin({ db, req, params, user }) {
  needAdmin(user);
  const target = await loadAccess(db, params.id);
  if (!target) fail(404, 'User tidak ditemukan.');
  const b = await bodyOf(req);
  if (!isObject(b.overrides) || Object.values(b.overrides).some((e) => e !== 'allow' && e !== 'deny')) invalid('overrides: nilai harus allow atau deny');
  checkPermissionCodes(Object.keys(b.overrides));
  const locked = LOCKED_PERMISSIONS[target.role] || [];
  const rows = Object.entries(b.overrides).filter(([p]) => !locked.includes(p));
  await db.batch([['DELETE FROM user_permissions WHERE user_id = ?', [params.id]], ...rows.map(([p, e]) => ['INSERT INTO user_permissions (user_id, permission, effect) VALUES (?, ?, ?)', [params.id, p, e]])]);
  return json(await userIzinData(db, params.id));
}

// ─── routes ───────────────────────────────────────────────────────────────────
// [method, path with :params, handler, public?]. :id is a number; others are text.
const ROUTES = [
  ['GET', '/', async () => json({ ok: true, service: 'pendis-baznas' }), true],
  ['POST', '/auth/login', login, true],
  ['GET', '/auth/me', async ({ user }) => json(publicUser(user))],
  ['GET', '/meta', meta],
  ['GET', '/dashboard', dashboard],
  ['GET', '/dashboard/charts', dashboardCharts],
  ['GET', '/permohonan', listPermohonan],
  ['POST', '/permohonan', createPermohonan],
  ['GET', '/permohonan/counts', permohonanCounts],
  ['GET', '/permohonan/check-register', checkRegister],
  ['GET', '/pemohon/nik/:nik', pemohonByNik],
  ['GET', '/permohonan/:id', detailPermohonan],
  ['PATCH', '/permohonan/:id', updatePermohonan],
  ['PUT', '/permohonan/:id/assessment', saveAssessment],
  ['POST', '/permohonan/:id/moderasi', moderate],
  ['POST', '/permohonan/:id/attachments', upload],
  ['GET', '/attachments/:id', download],
  ['DELETE', '/attachments/:id', deleteAttachment],
  ['GET', '/mustahik', listMustahik],
  ['POST', '/mustahik', createMustahik],
  ['GET', '/mustahik/nik/:nik', mustahikByNik],
  ['GET', '/mustahik/:id', detailMustahik],
  ['PATCH', '/mustahik/:id', updateMustahik],
  ['GET', '/jenis-dana', jenisDana.list], ['POST', '/jenis-dana', jenisDana.create], ['DELETE', '/jenis-dana/:id', jenisDana.remove],
  ['GET', '/asnaf', asnaf.list], ['POST', '/asnaf', asnaf.create], ['DELETE', '/asnaf/:id', asnaf.remove],
  ['GET', '/program', program.list], ['POST', '/program', program.create], ['DELETE', '/program/:id', program.remove],
  ['GET', '/users', listUsers],
  ['POST', '/users', createUser],
  ['GET', '/users/:id', detailUser],
  ['PATCH', '/users/:id', updateUser],
  ['GET', '/izin', getIzin],
  ['PUT', '/izin/roles/:role', putRolePermissions],
  ['GET', '/izin/users/:id', getUserIzin],
  ['PUT', '/izin/users/:id', putUserIzin],
].map(([method, path, handler, isPublic]) => {
  const names = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, n) => { names.push(n); return n === 'id' ? '(\\d+)' : '([^/]+)'; }) + '/?$');
  return { method, re, names, handler, isPublic: !!isPublic };
});

function corsHeaders(env, req) {
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get('Origin') || '';
  const h = {
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization,Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowed.includes('*')) h['Access-Control-Allow-Origin'] = '*';
  else if (allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

/** A database error that means "already exists" becomes a clear message, as the Python backend did. */
function databaseError(e) {
  const m = String(e && e.message);
  if (m.includes('UNIQUE')) {
    if (m.includes('no_register')) return new HttpError(409, 'No. Register sudah digunakan.');
    if (m.includes('nik')) return new HttpError(409, 'NIK sudah terdaftar.');
    if (m.includes('jenis_dana')) return new HttpError(409, 'Jenis dana ini sudah ada.');
    if (m.includes('asnaf')) return new HttpError(409, 'Asnaf ini sudah ada.');
    if (m.includes('username')) return new HttpError(409, 'Username sudah digunakan.');
    if (m.includes('program')) return new HttpError(409, 'Program ini sudah ada.');
  }
  return null;
}

export async function handle(req, env) {
  const url = new URL(req.url);
  let path = url.pathname;
  if (path === '/api' || path.startsWith('/api/')) path = path.slice(4) || '/'; // both /permohonan and /api/permohonan work
  for (const r of ROUTES) {
    const m = r.method === req.method && path.match(r.re);
    if (!m) continue;
    const params = {};
    r.names.forEach((n, i) => { params[n] = n === 'id' ? Number(m[i + 1]) : decodeURIComponent(m[i + 1]); });
    const db = makeDb(env);
    let user = null;
    if (!r.isPublic) {
      const header = req.headers.get('Authorization') || '';
      const token = header.replace(/^Bearer\s+/i, '').trim();
      const payload = token ? await readToken(env, token) : null;
      user = payload ? await loadAccess(db, payload.uid) : null;
      if (!user) fail(401, 'Sesi berakhir. Silakan masuk kembali.');
    }
    return r.handler({ env, db, req, url, user, params, q: url.searchParams });
  }
  return fail(404, 'Halaman tidak ditemukan.');
}

export default {
  async fetch(req, env) {
    const cors = corsHeaders(env, req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res;
    try {
      res = await handle(req, env);
    } catch (e) {
      const err = e instanceof HttpError ? e : databaseError(e);
      if (err) res = json({ detail: err.detail }, err.status);
      else {
        console.error(e && e.stack ? e.stack : e);
        res = json({ detail: 'Terjadi kesalahan pada database. Coba lagi.' }, 500);
      }
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
};
