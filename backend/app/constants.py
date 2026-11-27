"""Reference data shared by validation and the /meta endpoint."""

ROLES = {"admin": "Admin", "amil": "Amil", "wakil": "Wakil", "ketua": "Ketua"}

JENIS_KELAMIN = ["Laki-laki", "Perempuan"]

JENIS_DANA = ["Zakat", "Infak Terikat", "Infak Tidak Terikat", "Dana Sosial Keagamaan Lainnya", "CSR"]

# The flow of a permohonan; a status is the code (the short form shown in tables) and its full name (shown in the menu).
#   aa  waiting for the Amil's assessment         rw  waiting for the Wakil's recommendation
#   pk  waiting for the Ketua's decision          ds  approved by the Ketua
#   dtw  rejected by the Wakil                     dtk  rejected by the Ketua
#   ar  finished: approved, and the distribution is documented
STATUS = {
    "aa": "Asesmen amil",
    "rw": "Rekomendasi wakil",
    "pk": "Persetujuan ketua",
    "dtw": "Ditolak wakil",
    "ds": "Disetujui",
    "dtk": "Ditolak ketua",
    "ar": "Arsip",
}

# Which statuses allow which action (enforced in main.can and mirrored by the `can` flags sent to the web app).
EDITABLE = {"aa", "rw"}
ASSESSABLE = {"aa", "rw", "pk", "dtw"}
WAKIL_MODERATABLE = {"rw", "pk", "dtw"}
KETUA_MODERATABLE = {"pk", "dtw", "ds", "dtk"}
DISTRIBUTABLE = {"ds", "ar"}

MEDIA_TYPES = {"image/jpeg", "image/png", "image/webp"}
DOCUMENT_TYPES = {
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}
MAX_UPLOAD_BYTES = 4 * 1024 * 1024  # Vercel Functions accept request bodies up to 4.5 MB
CHUNK_CHARS = 900_000  # base64 characters per row, well under D1's 2 MB row limit

# The permissions an administrator can give (managing master data, users and ijin is not among them: that is for the Admin role alone) to a group (role) or, as an exception, to one user: (code, label, section).
PERMISSION_CATALOG = [
    ("permohonan.buat", "Membuat dan mengubah permohonan", "Permohonan"),
    ("assessment.isi", "Mengisi asesmen lapangan", "Permohonan"),
    ("moderasi.wakil", "Memberi rekomendasi atau menolak (tahap Wakil)", "Permohonan"),
    ("moderasi.ketua", "Memberi ACC atau menolak (tahap Ketua)", "Permohonan"),
    ("penyaluran.isi", "Mengisi penyaluran dan dokumentasinya", "Permohonan"),
    ("mustahik.kelola", "Mendaftarkan dan mengubah mustahik", "Mustahik"),
]
ALL_PERMISSIONS = [code for code, _, _ in PERMISSION_CATALOG]

# What each group may do until an administrator changes it: the rules the app had before the ijin could be edited.
DEFAULT_ROLE_PERMISSIONS = {
    "amil": ["permohonan.buat", "assessment.isi", "penyaluran.isi", "mustahik.kelola"],
    "wakil": ["moderasi.wakil"],
    "ketua": ["moderasi.ketua"],
}  # admin is not listed: it always has every permission (see LOCKED_PERMISSIONS)

# Permissions a group always has, whatever is ticked. Admin has all of them, so somebody can always manage users and ijin.
LOCKED_PERMISSIONS = {"admin": ALL_PERMISSIONS}
