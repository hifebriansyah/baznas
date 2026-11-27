"""Pendis BAZNAS API (FastAPI). Deployed as a Vercel Python Function, see api/index.py."""

from __future__ import annotations

import base64
import os
from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal, Optional

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field, field_validator, model_validator

from . import constants as C
from .auth import hash_password, issue_token, read_token, verify_password
from .db import DatabaseError, get_db

WIB = timezone(timedelta(hours=7))
PER_PAGE_MAX = 100

app = FastAPI(title="Pendis BAZNAS API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("ALLOWED_ORIGINS", "https://baznas.situs.id,http://localhost,http://127.0.0.1,http://localhost:5173,http://127.0.0.1:5173").split(","),
    allow_methods=["*"],
    allow_headers=["Authorization", "Content-Type"],
    max_age=86400,
)


@app.middleware("http")
async def strip_api_prefix(request: Request, call_next):
    # Vercel routes everything to api/index; accept both /permohonan and /api/permohonan.
    path = request.scope["path"]
    if path == "/api" or path.startswith("/api/"):
        request.scope["path"] = path[4:] or "/"
    return await call_next(request)


@app.exception_handler(DatabaseError)
async def database_error(_: Request, exc: DatabaseError):
    if "UNIQUE" in str(exc) and "no_register" in str(exc):
        return JSONResponse({"detail": "No. Register sudah digunakan."}, status_code=409)
    if "UNIQUE" in str(exc) and "nik" in str(exc):
        return JSONResponse({"detail": "NIK sudah terdaftar."}, status_code=409)
    if "UNIQUE" in str(exc) and "jenis_dana" in str(exc):
        return JSONResponse({"detail": "Jenis dana ini sudah ada."}, status_code=409)
    if "UNIQUE" in str(exc) and "asnaf" in str(exc):
        return JSONResponse({"detail": "Asnaf ini sudah ada."}, status_code=409)
    if "UNIQUE" in str(exc) and "username" in str(exc):
        return JSONResponse({"detail": "Username sudah digunakan."}, status_code=409)
    if "UNIQUE" in str(exc) and "program" in str(exc):
        return JSONResponse({"detail": "Program ini sudah ada."}, status_code=409)
    return JSONResponse({"detail": "Terjadi kesalahan pada database. Coba lagi."}, status_code=500)


# ---------- auth ----------


def load_access(user_id: int) -> Optional[dict]:
    """The user as stored now (role and name), with the permissions that apply to them: the group's, then the
    user's own exceptions (always allow / always deny), then the ones a group can never lose. One round trip."""
    rows, role_perms, overrides = get_db().batch(
        [
            ("SELECT id, username, name, role FROM users WHERE id = ?", [user_id]),
            ("SELECT permission FROM role_permissions WHERE role = (SELECT role FROM users WHERE id = ?1)", [user_id]),
            ("SELECT permission, effect FROM user_permissions WHERE user_id = ?", [user_id]),
        ]
    )
    if not rows:
        return None
    user = rows[0]
    perms = {r["permission"] for r in role_perms}
    for o in overrides:
        (perms.add if o["effect"] == "allow" else perms.discard)(o["permission"])
    perms |= set(C.LOCKED_PERMISSIONS.get(user["role"], []))
    return {**user, "perms": perms & set(C.ALL_PERMISSIONS)}


def public_user(u: dict) -> dict:
    return {"id": u["id"], "username": u["username"], "name": u["name"], "role": u["role"], "permissions": sorted(u["perms"])}


def current_user(authorization: Annotated[Optional[str], Header()] = None) -> dict:
    token = authorization.removeprefix("Bearer ").strip() if authorization else ""
    payload = read_token(token) if token else None
    user = load_access(payload["uid"]) if payload else None
    if not user:
        raise HTTPException(401, "Sesi berakhir. Silakan masuk kembali.")
    return user


User = Annotated[dict, Depends(current_user)]


def has(user: dict, permission: str) -> bool:
    return permission in user["perms"]


def need_admin(user: dict) -> None:
    """The Administratif part (master data, users, ijin) belongs to the Admin role alone; it is not a permission to hand out."""
    if user["role"] != "admin":
        raise HTTPException(403, "Hanya Admin yang dapat mengakses bagian Administratif.")


def need(user: dict, *permissions: str) -> None:
    """Allow when the user has any one of the permissions."""
    if not any(p in user["perms"] for p in permissions):
        raise HTTPException(403, "Anda tidak memiliki akses untuk tindakan ini.")


class LoginIn(BaseModel):
    username: str
    password: str


@app.post("/auth/login")
def login(body: LoginIn):
    rows = get_db().query("SELECT * FROM users WHERE username = ?", [body.username.strip().lower()])
    if not rows or not verify_password(body.password, rows[0]["password_hash"]):
        raise HTTPException(401, "Username atau kata sandi salah.")
    user = {k: rows[0][k] for k in ("id", "username", "name", "role")}
    return {"token": issue_token(user), "user": public_user(load_access(user["id"]))}


@app.get("/auth/me")
def me(user: User):
    return public_user(user)


# ---------- helpers ----------


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def today_wib() -> str:
    return datetime.now(WIB).strftime("%Y-%m-%d")


def like(q: str) -> str:
    return "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def page_args(page: int, per_page: int) -> tuple[int, int]:
    per_page = max(1, min(per_page, PER_PAGE_MAX))
    return per_page, (max(page, 1) - 1) * per_page


# Status, nominal rekomendasi and nominal ACC are always derived from the data, never set directly.
REFRESH_SQL = """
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
"""


def refresh(permohonan_id: int) -> tuple[str, list]:
    return REFRESH_SQL, [permohonan_id, now_iso()]


def moderation_stage(user: dict, status: str) -> Optional[str]:
    """The stage ("wakil" or "ketua") this user may decide at for a permohonan in this status, or None. The Ketua stage wins when
    the user may act at both."""
    if has(user, "moderasi.ketua") and status in C.KETUA_MODERATABLE:
        return "ketua"
    if has(user, "moderasi.wakil") and status in C.WAKIL_MODERATABLE:
        return "wakil"
    return None


def decisions(user: dict, status: str) -> list[str]:
    """The decisions this user may make on a permohonan in this status."""
    out = []
    if has(user, "moderasi.wakil") and status in C.WAKIL_MODERATABLE:
        out.append("rekomendasi")
    if has(user, "moderasi.ketua") and status in C.KETUA_MODERATABLE:
        out.append("acc")
    if moderation_stage(user, status):
        out.append("tolak")
    return out


def can(user: dict, p: dict) -> dict:
    status = p["status"]
    options = decisions(user, status)
    return {
        "edit": has(user, "permohonan.buat") and status in C.EDITABLE,
        "assess": has(user, "assessment.isi") and status in C.ASSESSABLE,
        "moderate": bool(options),
        "decisions": options,
        "distribute": has(user, "penyaluran.isi") and status in C.DISTRIBUTABLE,
    }


def get_permohonan(permohonan_id: int) -> dict:
    rows = get_db().query("SELECT * FROM permohonan WHERE id = ?", [permohonan_id])
    if not rows:
        raise HTTPException(404, "Permohonan tidak ditemukan.")
    return rows[0]


# ---------- validation models ----------

NIK = Annotated[str, Field(pattern=r"^\d{16}$")]
Text = Annotated[str, Field(min_length=1, max_length=500)]


DATE = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]
Kontak = Annotated[str, Field(min_length=6, max_length=30)]
Optional500 = Optional[Annotated[str, Field(max_length=500)]]


def check_asnaf(names) -> None:
    """Every asnaf used must be in the master list (the asnaf page); a name is checked against the database, not a fixed list."""
    wanted = {n for n in names if n}
    if not wanted:
        return
    known = {r["nama"].lower() for r in get_db().query("SELECT nama FROM asnaf")}
    unknown = sorted(n for n in wanted if n.lower() not in known)
    if unknown:
        raise HTTPException(422, f"Jenis asnaf tidak dikenal: {', '.join(unknown)}")


def check_program(name: Optional[str]) -> None:
    """The program must be in the master list (the program page)."""
    if name and not get_db().query("SELECT 1 FROM program WHERE nama = ?", [name]):
        raise HTTPException(422, f"Program tidak dikenal: {name}")


def blank_to_none(v):
    return (v or "").strip() or None


class MustahikFields(BaseModel):
    """The person data shared by a mustahik and a penerima manfaat: three addresses, only the KTP one is required."""

    nik: NIK
    nama: Text
    jenis_kelamin: Literal["Laki-laki", "Perempuan"]
    tanggal_lahir: DATE
    kontak: Kontak
    pekerjaan: Text
    asnaf: str
    alamat: Text
    kelurahan: Text
    kecamatan: Text
    domisili_alamat: Optional500 = None
    domisili_kelurahan: Optional500 = None
    domisili_kecamatan: Optional500 = None
    usaha_alamat: Optional500 = None
    usaha_kelurahan: Optional500 = None
    usaha_kecamatan: Optional500 = None

    @field_validator("nama", "alamat", "kelurahan", "kecamatan", "pekerjaan", "kontak")
    @classmethod
    def strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Wajib diisi")
        return v

    @field_validator("domisili_alamat", "domisili_kelurahan", "domisili_kecamatan", "usaha_alamat", "usaha_kelurahan", "usaha_kecamatan")
    @classmethod
    def optional_strip(cls, v):
        return blank_to_none(v)


MUSTAHIK_KEYS = list(MustahikFields.model_fields)


class MustahikIn(MustahikFields):
    tempat_lahir: Optional[Annotated[str, Field(max_length=100)]] = None


class PemohonIn(BaseModel):
    """Perorangan: the applicant is a person (nik, jenis_kelamin, address).
    Lembaga: the applicant is an institution (nama, address) and its head is described by the ketua_* fields."""

    jenis: Literal["perorangan", "lembaga"]
    nama: Text
    nik: Optional[NIK] = None
    jenis_kelamin: Optional[Literal["Laki-laki", "Perempuan"]] = None
    alamat: Text
    kelurahan: Text
    kecamatan: Text
    ketua_nik: Optional[NIK] = None
    ketua_jenis_kelamin: Optional[Literal["Laki-laki", "Perempuan"]] = None
    ketua_alamat: Optional500 = None
    ketua_kelurahan: Optional500 = None
    ketua_kecamatan: Optional500 = None

    @model_validator(mode="after")
    def required_by_kind(self):
        needed = ("nik", "jenis_kelamin") if self.jenis == "perorangan" else ("ketua_nik", "ketua_jenis_kelamin", "ketua_alamat", "ketua_kelurahan", "ketua_kecamatan")
        missing = [k for k in needed if not getattr(self, k)]
        if missing:
            raise ValueError("Wajib diisi: " + ", ".join(missing))
        return self


class PermohonanIn(BaseModel):
    no_register: Annotated[str, Field(min_length=1, max_length=40)]
    tanggal: Optional[DATE] = None
    pemohon: PemohonIn
    surat_rekomendasi: Optional500 = None
    perihal: Text
    program: str
    keterangan: Optional[Annotated[str, Field(max_length=5_000)]] = None
    penerima: Annotated[list[MustahikFields], Field(min_length=1, max_length=300)]

    @field_validator("no_register")
    @classmethod
    def clean_register(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Wajib diisi")
        return v


# What can still be changed on a permohonan after it was registered (who it is for stays as registered).
EDITABLE_FIELDS = ("perihal", "program", "keterangan", "surat_rekomendasi")


class PermohonanPatch(BaseModel):
    perihal: Optional[Text] = None
    program: Optional[str] = None
    keterangan: Optional[Annotated[str, Field(max_length=5_000)]] = None
    surat_rekomendasi: Optional500 = None
    jenis_dana: Optional[str] = None
    tanggal_penyaluran: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class MustahikPatch(BaseModel):
    nama: Optional[Text] = None
    nik: Optional[NIK] = None
    jenis_kelamin: Optional[Literal["Laki-laki", "Perempuan"]] = None
    tempat_lahir: Optional[str] = None
    tanggal_lahir: Optional[DATE] = None
    alamat: Optional[Text] = None
    kelurahan: Optional[Text] = None
    kecamatan: Optional[Text] = None
    domisili_alamat: Optional500 = None
    domisili_kelurahan: Optional500 = None
    domisili_kecamatan: Optional500 = None
    usaha_alamat: Optional500 = None
    usaha_kelurahan: Optional500 = None
    usaha_kecamatan: Optional500 = None
    pekerjaan: Optional[Text] = None
    penghasilan: Optional[Annotated[int, Field(ge=0)]] = None
    kontak: Optional[Kontak] = None
    asnaf: Optional[str] = None


class UserIn(BaseModel):
    username: Annotated[str, Field(pattern=r"^[a-z0-9._-]{3,30}$")]
    name: Annotated[str, Field(min_length=2, max_length=100)]
    role: Literal["admin", "amil", "wakil", "ketua"]
    password: Annotated[str, Field(min_length=8, max_length=100)]

    @field_validator("username", mode="before")
    @classmethod
    def lower(cls, v):
        return v.strip().lower() if isinstance(v, str) else v


class UserPatch(BaseModel):
    name: Optional[Annotated[str, Field(min_length=2, max_length=100)]] = None
    role: Optional[Literal["admin", "amil", "wakil", "ketua"]] = None
    password: Optional[Annotated[str, Field(min_length=8, max_length=100)]] = None


class RolePermissionsIn(BaseModel):
    permissions: list[str]


class UserPermissionsIn(BaseModel):
    overrides: dict[str, Literal["allow", "deny"]]


class JenisDanaIn(BaseModel):
    nama: Annotated[str, Field(min_length=1, max_length=80)]

    @field_validator("nama")
    @classmethod
    def strip(cls, v: str) -> str:
        v = " ".join(v.split())
        if not v:
            raise ValueError("Wajib diisi")
        return v


class AssessmentIn(BaseModel):
    catatan: Annotated[str, Field(max_length=10_000)]


class ModerasiIn(BaseModel):
    decision: Literal["rekomendasi", "acc", "tolak"]
    nominal: Optional[Annotated[int, Field(gt=0, le=100_000_000_000)]] = None
    catatan: Optional[Annotated[str, Field(max_length=5_000)]] = None


# ---------- meta and dashboard ----------


@app.get("/")
def health():
    return {"ok": True, "service": "pendis-baznas"}


@app.get("/meta")
def meta(_: User):
    db = get_db()
    kec, kel, lembaga, kerja, dana, asnaf, program = db.batch(
        [
            ("SELECT DISTINCT kecamatan v FROM mustahik ORDER BY 1 LIMIT 200", []),
            ("SELECT DISTINCT kelurahan v FROM mustahik ORDER BY 1 LIMIT 300", []),
            ("SELECT DISTINCT lembaga_referrer v FROM permohonan WHERE COALESCE(lembaga_referrer, '') <> '' ORDER BY 1 LIMIT 200", []),
            ("SELECT DISTINCT pekerjaan v FROM mustahik ORDER BY 1 LIMIT 200", []),
            ("SELECT nama v FROM jenis_dana ORDER BY nama COLLATE NOCASE", []),
            ("SELECT nama v FROM asnaf ORDER BY id", []),
            ("SELECT nama v FROM program ORDER BY id", []),
        ]
    )
    values = lambda rows: [r["v"] for r in rows]  # noqa: E731
    return {
        "roles": C.ROLES,
        "status": C.STATUS,
        "asnaf": values(asnaf),
        "program": values(program),
        "jenis_dana": values(dana),
        "jenis_kelamin": C.JENIS_KELAMIN,
        "suggestions": {"kecamatan": values(kec), "kelurahan": values(kel), "lembaga_referrer": values(lembaga), "pekerjaan": values(kerja)},
    }


# The queue on the dashboard: the statuses waiting for what this user is allowed to do.
INBOX_BY_PERMISSION = [("assessment.isi", ["aa"]), ("penyaluran.isi", ["ds"]), ("moderasi.wakil", ["mw"]), ("moderasi.ketua", ["mk", "dtw"])]


def inbox_statuses(user: dict) -> list[str]:
    return [s for perm, statuses in INBOX_BY_PERMISSION if has(user, perm) for s in statuses] or ["__none__"]


@app.get("/dashboard")
def dashboard(user: User):
    inbox = inbox_statuses(user)
    marks = ",".join("?" * len(inbox))
    by_status, totals, by_program, recent, waiting, mustahik = get_db().batch(
        [
            ("SELECT status, COUNT(*) n FROM permohonan GROUP BY status", []),
            (
                "SELECT COUNT(*) n,"
                " COALESCE(SUM(CASE WHEN status IN ('ds','ar') THEN nominal_acc END), 0) disetujui,"
                " COALESCE(SUM(CASE WHEN status = 'ar' THEN nominal_acc END), 0) disalurkan,"
                " COALESCE(SUM(CASE WHEN status IN ('ds','ar') THEN jumlah_pm END), 0) penerima"
                " FROM permohonan",
                [],
            ),
            (
                "SELECT program, COUNT(*) n, COALESCE(SUM(CASE WHEN status IN ('ds','ar') THEN nominal_acc END), 0) nominal"
                " FROM permohonan GROUP BY program ORDER BY nominal DESC, n DESC",
                [],
            ),
            ("SELECT id, no_register, tanggal, nama, program, perihal, status, nominal_acc, nominal_rekomendasi, updated_at FROM permohonan ORDER BY updated_at DESC LIMIT 6", []),
            (
                f"SELECT id, no_register, tanggal, nama, program, perihal, status, nominal_acc, nominal_rekomendasi FROM permohonan"
                f" WHERE status IN ({marks}) ORDER BY tanggal, id LIMIT 6",
                inbox,
            ),
            ("SELECT COUNT(*) n FROM mustahik", []),
        ]
    )
    waiting_count = sum(r["n"] for r in by_status if r["status"] in inbox)
    return {
        "by_status": {r["status"]: r["n"] for r in by_status},
        "totals": {**totals[0], "mustahik": mustahik[0]["n"]},
        "by_program": by_program,
        "recent": recent,
        "inbox": {"statuses": inbox, "count": waiting_count, "items": waiting},
    }


# One row per person helped in a finished (disalurkan) permohonan; the ACC amount is shared equally between them.
CHART_BASE = """
WITH x AS (
  SELECT p.program, m.asnaf, m.kecamatan, substr(p.tanggal_penyaluran, 1, 7) bulan,
         CAST(COALESCE(p.nominal_acc, 0) AS REAL) / (SELECT COUNT(*) FROM penerima_manfaat c WHERE c.permohonan_id = p.id) nominal
  FROM permohonan p
  JOIN penerima_manfaat pm ON pm.permohonan_id = p.id
  JOIN mustahik m ON m.id = pm.mustahik_id
  WHERE p.status = 'ar' AND substr(p.tanggal_penyaluran, 1, 4) = ?
)
"""
CHART_PAIRS = {
    "program_bulan": ("bulan", "program"),
    "asnaf_bulan": ("bulan", "asnaf"),
    "program_kecamatan": ("kecamatan", "program"),
    "asnaf_kecamatan": ("kecamatan", "asnaf"),
}


@app.get("/dashboard/charts")
def dashboard_charts(_: User, tahun: str = ""):
    db = get_db()
    years = [r["y"] for r in db.query("SELECT DISTINCT substr(tanggal_penyaluran, 1, 4) y FROM permohonan WHERE status = 'ar' AND tanggal_penyaluran IS NOT NULL ORDER BY 1 DESC")]
    current = today_wib()[:4]
    year = tahun if tahun.isdigit() and len(tahun) == 4 else (current if current in years or not years else years[0])
    results = db.batch(
        [
            (f"{CHART_BASE} SELECT {cat} k, {ser} s, COUNT(*) n, CAST(ROUND(SUM(nominal)) AS INTEGER) nominal FROM x GROUP BY 1, 2 ORDER BY 1, 2", [year])
            for cat, ser in CHART_PAIRS.values()
        ]
    )
    return {"tahun": year, "tahun_list": years or [year], **dict(zip(CHART_PAIRS, results))}


# ---------- permohonan ----------

LIST_COLUMNS = "id, no_register, tanggal, pemohon_jenis, nama, nik, program, perihal, status, nominal_rekomendasi, nominal_acc, jumlah_pm, created_at, updated_at"
SORTS = {"tanggal": "tanggal DESC, id DESC", "-tanggal": "tanggal ASC, id ASC", "nominal": "COALESCE(nominal_acc, nominal_rekomendasi, 0) DESC, id DESC"}


@app.get("/permohonan")
def list_permohonan(
    _: User,
    q: str = "",
    status: str = "",
    program: str = "",
    sort: str = "tanggal",
    page: int = 1,
    per_page: Annotated[int, Query(alias="per_page")] = 20,
):
    where, params = ["1 = 1"], []
    if q.strip():
        where.append("(no_register LIKE ?1 ESCAPE '\\' OR nama LIKE ?1 ESCAPE '\\' OR nik LIKE ?1 ESCAPE '\\' OR program LIKE ?1 ESCAPE '\\' OR perihal LIKE ?1 ESCAPE '\\')")
        params.append(like(q.strip()))
    statuses = [s for s in status.split(",") if s in C.STATUS]
    if statuses:
        start = len(params) + 1
        where.append(f"status IN ({','.join(f'?{start + i}' for i in range(len(statuses)))})")
        params += statuses
    if program:
        params.append(program)
        where.append(f"program = ?{len(params)}")
    per_page, offset = page_args(page, per_page)
    clause = " AND ".join(where)
    count, items = get_db().batch(
        [
            (f"SELECT COUNT(*) n FROM permohonan WHERE {clause}", params),
            (f"SELECT {LIST_COLUMNS} FROM permohonan WHERE {clause} ORDER BY {SORTS.get(sort, SORTS['tanggal'])} LIMIT {per_page} OFFSET {offset}", params),
        ]
    )
    return {"items": items, "total": count[0]["n"], "page": page, "per_page": per_page}


MUSTAHIK_UPSERT_KEYS = [k for k in MUSTAHIK_KEYS if k != "nik"]
# A person already in the registry is updated with what was typed (the form was auto-filled from it), never duplicated.
MUSTAHIK_UPSERT = (
    f"INSERT INTO mustahik ({', '.join(MUSTAHIK_KEYS)}, source, created_by) VALUES ({', '.join('?' for _ in MUSTAHIK_KEYS)}, 'permohonan', ?)"
    f" ON CONFLICT (nik) DO UPDATE SET {', '.join(f'{k} = excluded.{k}' for k in MUSTAHIK_UPSERT_KEYS)}, updated_at = ?"
)


@app.get("/permohonan/counts")
def permohonan_counts(_: User):
    """How many permohonan are in each status; shown beside the status links in the sidebar."""
    rows = get_db().query("SELECT status, COUNT(*) n FROM permohonan GROUP BY status")
    return {"by_status": {r["status"]: r["n"] for r in rows}, "total": sum(r["n"] for r in rows)}


@app.get("/permohonan/check-register")
def check_register(_: User, no_register: str = ""):
    rows = get_db().query("SELECT 1 FROM permohonan WHERE no_register = ? LIMIT 1", [no_register.strip()])
    return {"exists": bool(rows)}


@app.get("/pemohon/nik/{nik}")
def pemohon_by_nik(nik: str, _: User):
    """What is already known about an applicant (or the head of an institution) from earlier permohonan, to auto-fill the form."""
    rows = get_db().query(
        "SELECT pemohon_jenis, nama, jenis_kelamin, alamat, kelurahan, kecamatan, ketua_jenis_kelamin, ketua_alamat, ketua_kelurahan, ketua_kecamatan"
        " FROM permohonan WHERE nik = ? OR ketua_nik = ? ORDER BY id DESC LIMIT 1",
        [nik, nik],
    )
    if not rows:
        raise HTTPException(404, "Data pemohon tidak ditemukan.")
    r = rows[0]
    if r["pemohon_jenis"] == "lembaga":
        return {"jenis_kelamin": r["ketua_jenis_kelamin"], "alamat": r["ketua_alamat"], "kelurahan": r["ketua_kelurahan"], "kecamatan": r["ketua_kecamatan"]}
    return {k: r[k] for k in ("nama", "jenis_kelamin", "alamat", "kelurahan", "kecamatan")}


@app.post("/permohonan", status_code=201)
def create_permohonan(body: PermohonanIn, user: User):
    need(user, "permohonan.buat")
    check_asnaf(p.asnaf for p in body.penerima)
    check_program(body.program)
    niks = [p.nik for p in body.penerima]
    if len(set(niks)) != len(niks):
        dupes = sorted({n for n in niks if niks.count(n) > 1})
        raise HTTPException(422, f"NIK penerima manfaat ganda: {', '.join(dupes)}")
    if get_db().query("SELECT 1 FROM permohonan WHERE no_register = ?", [body.no_register]):
        raise HTTPException(409, "No. Register sudah digunakan.")

    h = body.pemohon
    columns = [
        "no_register", "tanggal", "mustahik_id", "created_by", "pemohon_jenis", "nama", "nik", "jenis_kelamin", "alamat", "kelurahan", "kecamatan",
        "ketua_nik", "ketua_jenis_kelamin", "ketua_alamat", "ketua_kelurahan", "ketua_kecamatan",
        "pekerjaan", "penghasilan", "kontak", "asnaf", "jumlah_pm", "perihal", "program", "surat_rekomendasi", "keterangan",
        "status",
    ]
    values = [
        body.no_register, body.tanggal or today_wib(), None, user["id"], h.jenis, h.nama, h.nik or h.ketua_nik, h.jenis_kelamin or h.ketua_jenis_kelamin,
        h.alamat, h.kelurahan, h.kecamatan, h.ketua_nik, h.ketua_jenis_kelamin, h.ketua_alamat, h.ketua_kelurahan, h.ketua_kecamatan,
        "", 0, "", body.penerima[0].asnaf, len(body.penerima), body.perihal, body.program, blank_to_none(body.surat_rekomendasi), blank_to_none(body.keterangan),
        # written out, not left to the column default: a database made before the statuses were renamed still has the old default
        "aa",
    ]
    # mustahik_id points at the first recipient, whose row the upserts above have just written.
    marks = ", ".join("(SELECT id FROM mustahik WHERE nik = ?)" if c == "mustahik_id" else "?" for c in columns)
    insert_values = [niks[0] if c == "mustahik_id" else v for c, v in zip(columns, values)]
    now = now_iso()
    statements = [(MUSTAHIK_UPSERT, [getattr(p, k) for k in MUSTAHIK_KEYS] + [user["id"], now]) for p in body.penerima]
    statements.append((f"INSERT INTO permohonan ({', '.join(columns)}) VALUES ({marks}) RETURNING id, no_register", insert_values))
    link = "(SELECT id FROM permohonan WHERE no_register = ?)"
    statements += [(f"INSERT OR IGNORE INTO penerima_manfaat (permohonan_id, mustahik_id) VALUES ({link}, (SELECT id FROM mustahik WHERE nik = ?))", [body.no_register, n]) for n in niks]
    results = get_db().batch(statements)
    return results[len(body.penerima)][0]


@app.get("/permohonan/{permohonan_id}")
def detail_permohonan(permohonan_id: int, user: User):
    rows, moderasi, files, penerima = get_db().batch(
        [
            ("SELECT * FROM permohonan WHERE id = ?", [permohonan_id]),
            ("SELECT id, role, decision, nominal, catatan, user_name, created_at FROM moderasi WHERE permohonan_id = ? ORDER BY id", [permohonan_id]),
            ("SELECT id, category, kind, filename, mime, size, uploader_name, created_at FROM attachments WHERE permohonan_id = ? ORDER BY id", [permohonan_id]),
            (
                f"SELECT {MUSTAHIK_COLUMNS} FROM penerima_manfaat pm JOIN mustahik ON mustahik.id = pm.mustahik_id WHERE pm.permohonan_id = ? ORDER BY mustahik.nama COLLATE NOCASE",
                [permohonan_id],
            ),
        ]
    )
    if not rows:
        raise HTTPException(404, "Permohonan tidak ditemukan.")
    p = rows[0]
    return {**p, "moderasi": moderasi, "attachments": files, "penerima": penerima, "can": can(user, p)}


@app.patch("/permohonan/{permohonan_id}")
def update_permohonan(permohonan_id: int, body: PermohonanPatch, user: User):
    need(user, "permohonan.buat", "penyaluran.isi")
    p = get_permohonan(permohonan_id)
    allowed = can(user, p)
    changes = body.model_dump(exclude_unset=True)
    check_program(changes.get("program"))
    details = {k: v for k, v in changes.items() if k in EDITABLE_FIELDS}
    distribution = {k: v for k, v in changes.items() if k in ("jenis_dana", "tanggal_penyaluran")}
    if details and not has(user, "permohonan.buat"):
        raise HTTPException(403, "Anda tidak memiliki akses untuk tindakan ini.")
    if distribution and not has(user, "penyaluran.isi"):
        raise HTTPException(403, "Anda tidak memiliki akses untuk tindakan ini.")
    if details and not allowed["edit"]:
        raise HTTPException(409, "Data permohonan tidak dapat diubah setelah moderasi dimulai.")
    if distribution and not allowed["distribute"]:
        raise HTTPException(409, "Data penyaluran hanya dapat diisi setelah ACC Ketua.")
    if distribution.get("jenis_dana") and not get_db().query("SELECT 1 FROM jenis_dana WHERE nama = ?", [distribution["jenis_dana"]]):
        raise HTTPException(422, "Jenis dana tidak dikenal")
    if not changes:
        return detail_permohonan(permohonan_id, user)
    for key in ("keterangan", "surat_rekomendasi"):
        if key in details:
            details[key] = blank_to_none(details[key])
    updates = {**details, **distribution}
    sets = ", ".join(f"{k} = ?" for k in updates)
    get_db().batch([(f"UPDATE permohonan SET {sets} WHERE id = ?", [*updates.values(), permohonan_id]), refresh(permohonan_id)])
    return detail_permohonan(permohonan_id, user)


@app.put("/permohonan/{permohonan_id}/assessment")
def save_assessment(permohonan_id: int, body: AssessmentIn, user: User):
    need(user, "assessment.isi")
    if not can(user, get_permohonan(permohonan_id))["assess"]:
        raise HTTPException(409, "Asesmen tidak dapat diubah setelah keputusan Ketua.")
    get_db().batch([("UPDATE permohonan SET catatan_assessment = ? WHERE id = ?", [body.catatan.strip() or None, permohonan_id]), refresh(permohonan_id)])
    return detail_permohonan(permohonan_id, user)


@app.post("/permohonan/{permohonan_id}/moderasi")
def moderate(permohonan_id: int, body: ModerasiIn, user: User):
    need(user, "moderasi.wakil", "moderasi.ketua")
    p = get_permohonan(permohonan_id)
    # which stage the decision is at follows from what was decided: a rekomendasi is the Wakil's, an ACC is the Ketua's,
    # a rejection is made at the stage the permohonan is in
    stage = moderation_stage(user, p["status"])
    if body.decision == "rekomendasi":
        stage = "wakil" if has(user, "moderasi.wakil") and p["status"] in C.WAKIL_MODERATABLE else None
    elif body.decision == "acc":
        stage = "ketua" if has(user, "moderasi.ketua") and p["status"] in C.KETUA_MODERATABLE else None
    if stage is None:
        raise HTTPException(409, "Permohonan ini belum atau tidak lagi dapat dimoderasi oleh Anda.")
    catatan = (body.catatan or "").strip() or None
    if body.decision == "tolak":
        if not catatan:
            raise HTTPException(422, "Alasan penolakan wajib diisi.")
        nominal = None
    else:
        if not body.nominal:
            raise HTTPException(422, "Nominal wajib diisi.")
        nominal = body.nominal
    get_db().batch(
        [
            (
                "INSERT INTO moderasi (permohonan_id, role, decision, nominal, catatan, user_id, user_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                [permohonan_id, stage, body.decision, nominal, catatan, user["id"], user["name"], now_iso()],
            ),
            refresh(permohonan_id),
        ]
    )
    return detail_permohonan(permohonan_id, user)


# ---------- attachments ----------

# Which action of can() allows adding or removing a file of each category, and which permission that takes.
ATTACHMENT_RIGHT = {"assessment": "assess", "penyaluran": "distribute", "permohonan": "edit"}
ATTACHMENT_PERMISSION = {"assessment": "assessment.isi", "penyaluran": "penyaluran.isi", "permohonan": "permohonan.buat"}


@app.post("/permohonan/{permohonan_id}/attachments", status_code=201)
async def upload(permohonan_id: int, user: User, category: Annotated[Literal["assessment", "penyaluran", "permohonan"], Form()], file: Annotated[UploadFile, File()]):
    need(user, ATTACHMENT_PERMISSION[category])
    allowed = can(user, get_permohonan(permohonan_id))
    if not allowed[ATTACHMENT_RIGHT[category]]:
        raise HTTPException(409, "Berkas tidak dapat ditambahkan pada tahap ini.")
    mime = file.content_type or ""
    if mime in C.MEDIA_TYPES:
        kind = "media"
    elif mime in C.DOCUMENT_TYPES:
        kind = "dokumen"
    else:
        raise HTTPException(415, "Format berkas tidak didukung. Gunakan JPG, PNG, WEBP, PDF, DOC(X) atau XLS(X).")
    data = await file.read()
    if len(data) > C.MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Ukuran berkas maksimal 4 MB.")
    if not data:
        raise HTTPException(422, "Berkas kosong.")
    encoded = base64.b64encode(data).decode()
    db = get_db()
    created = db.query(
        "INSERT INTO attachments (permohonan_id, category, kind, filename, mime, size, uploaded_by, uploader_name, created_at)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, category, kind, filename, mime, size, uploader_name, created_at",
        [permohonan_id, category, kind, (file.filename or "berkas")[:200], mime, len(data), user["id"], user["name"], now_iso()],
    )[0]
    chunks = [encoded[i : i + C.CHUNK_CHARS] for i in range(0, len(encoded), C.CHUNK_CHARS)]
    try:
        db.batch([*(("INSERT INTO attachment_chunks (attachment_id, idx, data) VALUES (?, ?, ?)", [created["id"], i, c]) for i, c in enumerate(chunks)), refresh(permohonan_id)])
    except DatabaseError:
        db.batch([("DELETE FROM attachment_chunks WHERE attachment_id = ?", [created["id"]]), ("DELETE FROM attachments WHERE id = ?", [created["id"]])])
        raise
    return created


@app.get("/attachments/{attachment_id}")
def download(attachment_id: int, _: User):
    meta_rows, chunks = get_db().batch(
        [
            ("SELECT filename, mime FROM attachments WHERE id = ?", [attachment_id]),
            ("SELECT data FROM attachment_chunks WHERE attachment_id = ? ORDER BY idx", [attachment_id]),
        ]
    )
    if not meta_rows:
        raise HTTPException(404, "Berkas tidak ditemukan.")
    filename = meta_rows[0]["filename"].replace('"', "")
    return Response(
        base64.b64decode("".join(c["data"] for c in chunks)),
        media_type=meta_rows[0]["mime"],
        headers={"Content-Disposition": f'inline; filename="{filename}"', "Cache-Control": "private, max-age=86400, immutable"},
    )


@app.delete("/attachments/{attachment_id}", status_code=204)
def delete_attachment(attachment_id: int, user: User):
    need(user, "permohonan.buat", "assessment.isi", "penyaluran.isi")
    rows = get_db().query("SELECT permohonan_id, category FROM attachments WHERE id = ?", [attachment_id])
    if not rows:
        raise HTTPException(404, "Berkas tidak ditemukan.")
    permohonan_id, category = rows[0]["permohonan_id"], rows[0]["category"]
    need(user, ATTACHMENT_PERMISSION[category])
    if not can(user, get_permohonan(permohonan_id))[ATTACHMENT_RIGHT[category]]:
        raise HTTPException(409, "Berkas tidak dapat dihapus pada tahap ini.")
    get_db().batch(
        [
            ("DELETE FROM attachment_chunks WHERE attachment_id = ?", [attachment_id]),
            ("DELETE FROM attachments WHERE id = ?", [attachment_id]),
            refresh(permohonan_id),
        ]
    )
    return Response(status_code=204)


# ---------- mustahik ----------

MUSTAHIK_COLUMNS = (
    "mustahik.id, mustahik.nik, mustahik.nama, mustahik.jenis_kelamin, mustahik.tempat_lahir, mustahik.tanggal_lahir, mustahik.alamat, mustahik.kelurahan, mustahik.kecamatan,"
    " mustahik.domisili_alamat, mustahik.domisili_kelurahan, mustahik.domisili_kecamatan, mustahik.usaha_alamat, mustahik.usaha_kelurahan, mustahik.usaha_kecamatan,"
    " mustahik.pekerjaan, mustahik.penghasilan, mustahik.kontak, mustahik.asnaf, mustahik.source, mustahik.created_at"
)


@app.get("/mustahik")
def list_mustahik(_: User, q: str = "", asnaf: str = "", page: int = 1, per_page: int = 20):
    where, params = ["1 = 1"], []
    if q.strip():
        params.append(like(q.strip()))
        where.append(
            "(nama LIKE ?1 ESCAPE '\\' OR nik LIKE ?1 ESCAPE '\\' OR alamat LIKE ?1 ESCAPE '\\' OR kelurahan LIKE ?1 ESCAPE '\\'"
            " OR kecamatan LIKE ?1 ESCAPE '\\' OR pekerjaan LIKE ?1 ESCAPE '\\')"
        )
    if asnaf:
        params.append(asnaf)
        where.append(f"asnaf = ?{len(params)}")
    per_page, offset = page_args(page, per_page)
    clause = " AND ".join(where)
    count, items = get_db().batch(
        [
            (f"SELECT COUNT(*) n FROM mustahik WHERE {clause}", params),
            (
                f"SELECT {MUSTAHIK_COLUMNS}, (SELECT COUNT(*) FROM penerima_manfaat pm WHERE pm.mustahik_id = mustahik.id) permohonan_count"
                f" FROM mustahik WHERE {clause} ORDER BY nama COLLATE NOCASE LIMIT {per_page} OFFSET {offset}",
                params,
            ),
        ]
    )
    return {"items": items, "total": count[0]["n"], "page": page, "per_page": per_page}


@app.get("/mustahik/nik/{nik}")
def mustahik_by_nik(nik: str, _: User):
    rows = get_db().query(f"SELECT {MUSTAHIK_COLUMNS} FROM mustahik WHERE mustahik.nik = ?", [nik])
    if not rows:
        raise HTTPException(404, "Mustahik tidak ditemukan.")
    return rows[0]


@app.post("/mustahik", status_code=201)
def create_mustahik(body: MustahikIn, user: User):
    need(user, "mustahik.kelola")
    check_asnaf([body.asnaf])
    d = body.model_dump()
    d["tempat_lahir"] = blank_to_none(d["tempat_lahir"])
    keys = list(d)
    return get_db().query(
        f"INSERT INTO mustahik ({', '.join(keys)}, source, created_by) VALUES ({', '.join('?' for _ in keys)}, 'manual', ?) RETURNING id",
        [d[k] for k in keys] + [user["id"]],
    )[0]


@app.get("/mustahik/{mustahik_id}")
def detail_mustahik(mustahik_id: int, _: User):
    rows, permohonan = get_db().batch(
        [
            (f"SELECT {MUSTAHIK_COLUMNS} FROM mustahik WHERE mustahik.id = ?", [mustahik_id]),
            (
                f"SELECT {LIST_COLUMNS} FROM permohonan WHERE id IN (SELECT permohonan_id FROM penerima_manfaat WHERE mustahik_id = ?) ORDER BY tanggal DESC, id DESC",
                [mustahik_id],
            ),
        ]
    )
    if not rows:
        raise HTTPException(404, "Mustahik tidak ditemukan.")
    return {**rows[0], "permohonan": permohonan}


@app.patch("/mustahik/{mustahik_id}")
def update_mustahik(mustahik_id: int, body: MustahikPatch, user: User):
    need(user, "mustahik.kelola")
    changes = body.model_dump(exclude_unset=True)
    check_asnaf([changes.get("asnaf")])
    if changes:
        sets = ", ".join(f"{k} = ?" for k in changes)
        get_db().query(f"UPDATE mustahik SET {sets}, updated_at = ? WHERE id = ?", [*changes.values(), now_iso(), mustahik_id])
    return detail_mustahik(mustahik_id, user)


# ---------- jenis dana ----------


@app.get("/jenis-dana")
def list_jenis_dana(_: User):
    return get_db().query(
        "SELECT id, nama, (SELECT COUNT(*) FROM permohonan p WHERE p.jenis_dana = jenis_dana.nama) dipakai FROM jenis_dana ORDER BY nama COLLATE NOCASE"
    )


@app.post("/jenis-dana", status_code=201)
def create_jenis_dana(body: JenisDanaIn, user: User):
    need_admin(user)
    if get_db().query("SELECT 1 FROM jenis_dana WHERE nama = ?", [body.nama]):
        raise HTTPException(409, "Jenis dana ini sudah ada.")
    return get_db().query("INSERT INTO jenis_dana (nama) VALUES (?) RETURNING id, nama", [body.nama])[0]


@app.delete("/jenis-dana/{jenis_dana_id}", status_code=204)
def delete_jenis_dana(jenis_dana_id: int, user: User):
    need_admin(user)
    rows = get_db().query("SELECT nama FROM jenis_dana WHERE id = ?", [jenis_dana_id])
    if not rows:
        raise HTTPException(404, "Jenis dana tidak ditemukan.")
    if get_db().query("SELECT 1 FROM permohonan WHERE jenis_dana = ? LIMIT 1", [rows[0]["nama"]]):
        raise HTTPException(409, "Jenis dana ini sedang dipakai permohonan dan tidak dapat dihapus.")
    get_db().query("DELETE FROM jenis_dana WHERE id = ?", [jenis_dana_id])
    return Response(status_code=204)


# ---------- asnaf ----------


@app.get("/asnaf")
def list_asnaf(_: User):
    return get_db().query("SELECT id, nama, (SELECT COUNT(*) FROM mustahik m WHERE m.asnaf = asnaf.nama) dipakai FROM asnaf ORDER BY id")


@app.post("/asnaf", status_code=201)
def create_asnaf(body: JenisDanaIn, user: User):
    need_admin(user)
    if get_db().query("SELECT 1 FROM asnaf WHERE nama = ?", [body.nama]):
        raise HTTPException(409, "Asnaf ini sudah ada.")
    return get_db().query("INSERT INTO asnaf (nama) VALUES (?) RETURNING id, nama", [body.nama])[0]


@app.delete("/asnaf/{asnaf_id}", status_code=204)
def delete_asnaf(asnaf_id: int, user: User):
    need_admin(user)
    rows = get_db().query("SELECT nama FROM asnaf WHERE id = ?", [asnaf_id])
    if not rows:
        raise HTTPException(404, "Asnaf tidak ditemukan.")
    nama = rows[0]["nama"]
    if get_db().query("SELECT 1 FROM mustahik WHERE asnaf = ? LIMIT 1", [nama]) or get_db().query("SELECT 1 FROM permohonan WHERE asnaf = ? LIMIT 1", [nama]):
        raise HTTPException(409, "Asnaf ini sedang dipakai dan tidak dapat dihapus.")
    get_db().query("DELETE FROM asnaf WHERE id = ?", [asnaf_id])
    return Response(status_code=204)


# ---------- program ----------


@app.get("/program")
def list_program(_: User):
    return get_db().query("SELECT id, nama, (SELECT COUNT(*) FROM permohonan p WHERE p.program = program.nama) dipakai FROM program ORDER BY id")


@app.post("/program", status_code=201)
def create_program(body: JenisDanaIn, user: User):
    need_admin(user)
    if get_db().query("SELECT 1 FROM program WHERE nama = ?", [body.nama]):
        raise HTTPException(409, "Program ini sudah ada.")
    return get_db().query("INSERT INTO program (nama) VALUES (?) RETURNING id, nama", [body.nama])[0]


@app.delete("/program/{program_id}", status_code=204)
def delete_program(program_id: int, user: User):
    need_admin(user)
    rows = get_db().query("SELECT nama FROM program WHERE id = ?", [program_id])
    if not rows:
        raise HTTPException(404, "Program tidak ditemukan.")
    if get_db().query("SELECT 1 FROM permohonan WHERE program = ? LIMIT 1", [rows[0]["nama"]]):
        raise HTTPException(409, "Program ini sedang dipakai permohonan dan tidak dapat dihapus.")
    get_db().query("DELETE FROM program WHERE id = ?", [program_id])
    return Response(status_code=204)


# ---------- user and izin (Ketua only) ----------

USER_COLUMNS = "id, username, name, role, created_at"


def only_admin_touches_admin(user: dict, *roles) -> None:
    """Only an Admin may make an Admin, change one, or demote one; otherwise managing users would be a way to become Admin."""
    if "admin" in roles and user["role"] != "admin":
        raise HTTPException(403, "Hanya Admin yang dapat mengelola akun Admin.")


@app.get("/users")
def list_users(user: User):
    need_admin(user)
    return get_db().query(f"SELECT {USER_COLUMNS} FROM users ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'ketua' THEN 1 WHEN 'wakil' THEN 2 ELSE 3 END, name COLLATE NOCASE")


@app.post("/users", status_code=201)
def create_user(body: UserIn, user: User):
    need_admin(user)
    only_admin_touches_admin(user, body.role)
    if get_db().query("SELECT 1 FROM users WHERE username = ?", [body.username]):
        raise HTTPException(409, "Username sudah digunakan.")
    return get_db().query(
        f"INSERT INTO users (username, name, role, password_hash) VALUES (?, ?, ?, ?) RETURNING {USER_COLUMNS}",
        [body.username, body.name.strip(), body.role, hash_password(body.password)],
    )[0]


@app.get("/users/{user_id}")
def detail_user(user_id: int, user: User):
    need_admin(user)
    rows = get_db().query(f"SELECT {USER_COLUMNS} FROM users WHERE id = ?", [user_id])
    if not rows:
        raise HTTPException(404, "User tidak ditemukan.")
    return rows[0]


@app.patch("/users/{user_id}")
def update_user(user_id: int, body: UserPatch, user: User):
    need_admin(user)
    current = detail_user(user_id, user)
    changes = body.model_dump(exclude_unset=True)
    only_admin_touches_admin(user, current["role"], changes.get("role"))
    if "role" in changes and changes["role"] != current["role"] and user_id == user["id"]:
        raise HTTPException(409, "Peran akun sendiri tidak dapat diubah.")
    updates = {}
    if changes.get("name"):
        updates["name"] = changes["name"].strip()
    if changes.get("role"):
        updates["role"] = changes["role"]
    if changes.get("password"):
        updates["password_hash"] = hash_password(changes["password"])
    if updates:
        sets = ", ".join(f"{k} = ?" for k in updates)
        get_db().query(f"UPDATE users SET {sets} WHERE id = ?", [*updates.values(), user_id])
    return detail_user(user_id, user)




# ---------- ijin: permissions per group, and exceptions per user (izin.kelola) ----------


def role_permission_map() -> dict[str, list[str]]:
    by_role: dict[str, set[str]] = {r: set() for r in C.ROLES}
    for row in get_db().query("SELECT role, permission FROM role_permissions"):
        by_role.setdefault(row["role"], set()).add(row["permission"])
    for role, locked in C.LOCKED_PERMISSIONS.items():
        by_role[role] |= set(locked)
    return {r: sorted(p & set(C.ALL_PERMISSIONS)) for r, p in by_role.items()}


def check_permission_codes(codes) -> None:
    unknown = sorted(set(codes) - set(C.ALL_PERMISSIONS))
    if unknown:
        raise HTTPException(422, f"Ijin tidak dikenal: {', '.join(unknown)}")


@app.get("/izin")
def get_izin(user: User):
    need_admin(user)
    return {
        "roles": [{"code": code, "label": label, "locked": C.LOCKED_PERMISSIONS.get(code, [])} for code, label in C.ROLES.items()],
        "katalog": [{"code": c, "label": label, "section": section} for c, label, section in C.PERMISSION_CATALOG],
        "role_permissions": role_permission_map(),
        "users": get_db().query("SELECT id, username, name, role FROM users ORDER BY name COLLATE NOCASE"),
    }


@app.put("/izin/roles/{role}")
def put_role_permissions(role: str, body: RolePermissionsIn, user: User):
    need_admin(user)
    if role not in C.ROLES:
        raise HTTPException(404, "Grup tidak ditemukan.")
    check_permission_codes(body.permissions)
    wanted = sorted(set(body.permissions) | set(C.LOCKED_PERMISSIONS.get(role, [])))
    get_db().batch(
        [("DELETE FROM role_permissions WHERE role = ?", [role]), *[("INSERT INTO role_permissions (role, permission) VALUES (?, ?)", [role, p]) for p in wanted]]
    )
    return get_izin(user)


@app.get("/izin/users/{user_id}")
def get_user_izin(user_id: int, user: User):
    need_admin(user)
    target = load_access(user_id)
    if not target:
        raise HTTPException(404, "User tidak ditemukan.")
    overrides = {r["permission"]: r["effect"] for r in get_db().query("SELECT permission, effect FROM user_permissions WHERE user_id = ?", [user_id])}
    return {
        "user": {k: target[k] for k in ("id", "username", "name", "role")},
        "role_permissions": role_permission_map().get(target["role"], []),
        "overrides": overrides,
        "permissions": sorted(target["perms"]),
    }


@app.put("/izin/users/{user_id}")
def put_user_izin(user_id: int, body: UserPermissionsIn, user: User):
    need_admin(user)
    target = load_access(user_id)
    if not target:
        raise HTTPException(404, "User tidak ditemukan.")
    check_permission_codes(body.overrides)
    locked = set(C.LOCKED_PERMISSIONS.get(target["role"], []))
    rows = [(p, e) for p, e in body.overrides.items() if p not in locked]
    get_db().batch(
        [("DELETE FROM user_permissions WHERE user_id = ?", [user_id]), *[("INSERT INTO user_permissions (user_id, permission, effect) VALUES (?, ?, ?)", [user_id, p, e]) for p, e in rows]]
    )
    return get_user_izin(user_id, user)
