"""Database access: Cloudflare D1 over its REST API, or a local SQLite file for development and tests.

Both backends expose the same two calls:
- ``query(sql, params)`` returns the rows of one statement as dicts.
- ``batch([(sql, params), ...])`` runs statements in one transaction and returns the rows of each.
"""

from __future__ import annotations

import os
import sqlite3
import threading
from pathlib import Path
from typing import Any, Sequence

import httpx

from . import constants as C

Params = Sequence[Any]
Statement = tuple[str, Params]

SCHEMA = (Path(__file__).parent / "schema.sql").read_text()


class DatabaseError(RuntimeError):
    pass


# Columns added after the first release. SQLite has no "ADD COLUMN IF NOT EXISTS", so migrate() checks first.
NEW_COLUMNS: dict[str, list[tuple[str, str]]] = {
    "mustahik": [
        ("domisili_alamat", "TEXT"),
        ("domisili_kelurahan", "TEXT"),
        ("domisili_kecamatan", "TEXT"),
        ("usaha_alamat", "TEXT"),
        ("usaha_kelurahan", "TEXT"),
        ("usaha_kecamatan", "TEXT"),
    ],
    "permohonan": [
        ("pemohon_jenis", "TEXT NOT NULL DEFAULT 'perorangan'"),
        ("ketua_nik", "TEXT"),
        ("ketua_jenis_kelamin", "TEXT"),
        ("ketua_alamat", "TEXT"),
        ("ketua_kelurahan", "TEXT"),
        ("ketua_kecamatan", "TEXT"),
        ("surat_rekomendasi", "TEXT"),
        ("keterangan", "TEXT"),
    ],
}

DEFAULT_ASNAF = ["Fakir", "Miskin", "Gharim", "Fisabilillah", "Mualaf", "Riqob", "Ibnu Sabil", "Bukan Asnaf"]
DEFAULT_PROGRAM = ["Cianjur Makmur", "Cianjur Takwa", "Cianjur Cerdas", "Cianjur Sehat", "Cianjur Peduli"]
DEFAULT_JENIS_DANA = ["Zakat", "Infak Terikat", "Infak Tidak Terikat", "Dana Sosial Keagamaan Lainnya", "CSR"]


class D1:
    def __init__(self, account_id: str, database_id: str, token: str):
        self.url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/d1/database/{database_id}/query"
        self.client = httpx.Client(headers={"Authorization": f"Bearer {token}"}, timeout=30)

    def _post(self, body: dict) -> list[dict]:
        response = self.client.post(self.url, json=body)
        data = response.json()
        if not data.get("success"):
            messages = "; ".join(e.get("message", "") for e in data.get("errors", []))
            raise DatabaseError(messages or f"D1 HTTP {response.status_code}")
        return data["result"]

    def query(self, sql: str, params: Params = ()) -> list[dict]:
        return self._post({"sql": sql, "params": list(params)})[0]["results"]

    def batch(self, statements: list[Statement]) -> list[list[dict]]:
        result = self._post({"batch": [{"sql": sql, "params": list(params)} for sql, params in statements]})
        return [r["results"] for r in result]


class LocalSQLite:
    def __init__(self, path: str):
        self.lock = threading.Lock()
        self.conn = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(SCHEMA)
        migrate(self)

    def _run(self, cur: sqlite3.Cursor, sql: str, params: Params) -> list[dict]:
        cur.execute(sql, list(params))
        return [dict(r) for r in cur.fetchall()] if cur.description else []

    def query(self, sql: str, params: Params = ()) -> list[dict]:
        return self.batch([(sql, params)])[0]

    def batch(self, statements: list[Statement]) -> list[list[dict]]:
        with self.lock:
            cur = self.conn.cursor()
            cur.execute("BEGIN")
            try:
                results = [self._run(cur, sql, params) for sql, params in statements]
            except sqlite3.Error as e:
                cur.execute("ROLLBACK")
                raise DatabaseError(str(e)) from e
            cur.execute("COMMIT")
            return results


_db: D1 | LocalSQLite | None = None


def get_db() -> D1 | LocalSQLite:
    global _db
    if _db is None:
        database_id = os.environ.get("D1_DATABASE_ID")
        if database_id:
            _db = D1(os.environ["CLOUDFLARE_ACCOUNT_ID"], database_id, os.environ["CLOUDFLARE_API_TOKEN"])
        else:
            _db = LocalSQLite(os.environ.get("SQLITE_PATH", "pendis.db"))
    return _db


def set_db(db: D1 | LocalSQLite | None) -> None:
    global _db
    _db = db


def migrate(db: "D1 | LocalSQLite") -> None:
    """Bring a database made by an older release up to date. Safe to run again; run it before deploying new code."""
    for table, columns in NEW_COLUMNS.items():
        have = {r["name"] for r in db.query(f"PRAGMA table_info({table})")}
        for name, ddl in columns:
            if name not in have:
                db.query(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}")

    # A CHECK constraint cannot be edited in SQLite, and rebuilding a table that other tables point to fails when foreign keys are
    # enforced (as on D1). So a column whose allowed values grew is replaced in place: add a column with the wider check, copy the
    # values, drop the old column, give the new one the old name. No table is dropped, and rows and ids stay.
    row = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'attachments'")
    if row and "'permohonan'" not in row[0]["sql"]:
        db.batch(
            [
                ("DROP INDEX IF EXISTS attachments_permohonan", []),
                ("ALTER TABLE attachments ADD COLUMN category_new TEXT NOT NULL DEFAULT 'assessment' CHECK (category_new IN ('assessment', 'penyaluran', 'permohonan'))", []),
                ("UPDATE attachments SET category_new = category", []),
                ("ALTER TABLE attachments DROP COLUMN category", []),
                ("ALTER TABLE attachments RENAME COLUMN category_new TO category", []),
                ("CREATE INDEX IF NOT EXISTS attachments_permohonan ON attachments (permohonan_id, category)", []),
            ]
        )

    # users.role and moderasi.role must allow the current names ('admin' for users, 'wakil' instead of the old 'waka2' for both).
    # Same method as above: a new column with the new check, the old values copied across (waka2 becomes wakil), the old column dropped.
    row = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    if row and "'wakil'" not in row[0]["sql"]:
        db.batch(
            [
                ("ALTER TABLE users ADD COLUMN role_new TEXT NOT NULL DEFAULT 'amil' CHECK (role_new IN ('admin', 'amil', 'wakil', 'ketua'))", []),
                ("UPDATE users SET role_new = CASE role WHEN 'waka2' THEN 'wakil' ELSE role END", []),
                ("ALTER TABLE users DROP COLUMN role", []),
                ("ALTER TABLE users RENAME COLUMN role_new TO role", []),
            ]
        )
    row = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'moderasi'")
    if row and "'wakil'" not in row[0]["sql"]:
        db.batch(
            [
                ("DROP INDEX IF EXISTS moderasi_permohonan", []),
                ("ALTER TABLE moderasi ADD COLUMN role_new TEXT NOT NULL DEFAULT 'ketua' CHECK (role_new IN ('wakil', 'ketua'))", []),
                ("UPDATE moderasi SET role_new = CASE role WHEN 'waka2' THEN 'wakil' ELSE role END", []),
                ("ALTER TABLE moderasi DROP COLUMN role", []),
                ("ALTER TABLE moderasi RENAME COLUMN role_new TO role", []),
                ("CREATE INDEX IF NOT EXISTS moderasi_permohonan ON moderasi (permohonan_id, role)", []),
            ]
        )

    # The same rename in the data that is not a constrained column. Each statement does nothing once it has been applied.
    db.batch(
        [
            ("UPDATE role_permissions SET role = 'wakil' WHERE role = 'waka2'", []),
            ("UPDATE role_permissions SET permission = 'moderasi.wakil' WHERE permission = 'moderasi.waka'", []),
            ("UPDATE user_permissions SET permission = 'moderasi.wakil' WHERE permission = 'moderasi.waka'", []),
            ("UPDATE permohonan SET status = 'ditolak_wakil' WHERE status = 'ditolak_waka'", []),
            # the Ketua's rejection is "ditolak_ketua", to go with "ditolak_wakil" (it used to be plain "ditolak")
            ("UPDATE permohonan SET status = 'ditolak_ketua' WHERE status = 'ditolak'", []),
            # the statuses are the codes of the workflow (aa, mw, mk, dtw, ds, dtk, ar). The first statement renames the original names,
            # the second the codes of the previous release (maa, mrk, mpk, dsk, arsip); each does nothing once applied, and none renames twice
            (
                "UPDATE permohonan SET status = CASE status"
                " WHEN 'diajukan' THEN 'aa' WHEN 'assessment' THEN 'rw' WHEN 'rekomendasi' THEN 'pk'"
                " WHEN 'ditolak_wakil' THEN 'dtw' WHEN 'acc' THEN 'ds' WHEN 'ditolak_ketua' THEN 'dtk' WHEN 'selesai' THEN 'ar' ELSE status END"
                " WHERE status IN ('diajukan', 'assessment', 'rekomendasi', 'ditolak_wakil', 'acc', 'ditolak_ketua', 'selesai')",
                [],
            ),
            (
                "UPDATE permohonan SET status = CASE status WHEN 'maa' THEN 'aa' WHEN 'mrk' THEN 'rw' WHEN 'mpk' THEN 'pk' WHEN 'dsk' THEN 'ds' WHEN 'arsip' THEN 'ar' ELSE status END"
                " WHERE status IN ('maa', 'mrk', 'mpk', 'dsk', 'arsip')",
                [],
            ),
            # RW and PK became MW (Moderasi wakil) and MK (Moderasi ketua)
            (
                "UPDATE permohonan SET status = CASE status WHEN 'rw' THEN 'mw' WHEN 'pk' THEN 'mk' ELSE status END WHERE status IN ('rw', 'pk')",
                [],
            ),
            # master data, users and ijin are for the Admin role alone now: no group or user keeps a permission for them
            ("DELETE FROM role_permissions WHERE permission IN ('master.kelola', 'user.kelola', 'izin.kelola')", []),
            ("DELETE FROM user_permissions WHERE permission IN ('master.kelola', 'user.kelola', 'izin.kelola')", []),
            # the demo account follows its group's name (the account switcher signs in as the username of each role)
            ("UPDATE users SET username = 'wakil' WHERE username = 'waka2' AND NOT EXISTS (SELECT 1 FROM users WHERE username = 'wakil')", []),
        ]
    )

    # Every existing permohonan was for one person: link them, so old data shows up in the new many-recipients model.
    db.query(
        "INSERT OR IGNORE INTO penerima_manfaat (permohonan_id, mustahik_id)"
        " SELECT id, mustahik_id FROM permohonan p WHERE NOT EXISTS (SELECT 1 FROM penerima_manfaat x WHERE x.permohonan_id = p.id)"
    )
    if not db.query("SELECT 1 FROM jenis_dana LIMIT 1"):
        db.batch([("INSERT OR IGNORE INTO jenis_dana (nama) VALUES (?)", [n]) for n in DEFAULT_JENIS_DANA])
    if not db.query("SELECT 1 FROM asnaf LIMIT 1"):
        db.batch([("INSERT OR IGNORE INTO asnaf (nama) VALUES (?)", [n]) for n in DEFAULT_ASNAF])
    # Any asnaf an existing record already uses (an older spelling such as "Riqab") is kept in the list, so no record is left
    # pointing at a name that is not there.
    db.query(
        "INSERT OR IGNORE INTO asnaf (nama) SELECT DISTINCT asnaf FROM mustahik WHERE COALESCE(asnaf, '') <> ''"
        " UNION SELECT DISTINCT asnaf FROM permohonan WHERE COALESCE(asnaf, '') <> ''"
    )
    if not db.query("SELECT 1 FROM program LIMIT 1"):
        db.batch([("INSERT OR IGNORE INTO program (nama) VALUES (?)", [n]) for n in DEFAULT_PROGRAM])
    db.query("INSERT OR IGNORE INTO program (nama) SELECT DISTINCT program FROM permohonan WHERE COALESCE(program, '') <> ''")
    if not db.query("SELECT 1 FROM role_permissions LIMIT 1"):
        db.batch([("INSERT OR IGNORE INTO role_permissions (role, permission) VALUES (?, ?)", [r, p]) for r, perms in C.DEFAULT_ROLE_PERMISSIONS.items() for p in perms])
