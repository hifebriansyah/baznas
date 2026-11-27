# Pendis BAZNAS — Aplikasi Pendistribusian ZIS

Aplikasi web pendistribusian zakat, infak, dan sedekah (ZIS) untuk mendukung operasional Amil, Wakil, dan Ketua.

- **Web App (GitHub Pages + Cloudflare):** [https://baznas.situs.id](https://baznas.situs.id)
- **UI Component Library (Storybook):** [https://baznas.situs.id/storybook/](https://baznas.situs.id/storybook/)
- **Backend API (Cloudflare Worker):** [https://api-baznas.situs.id](https://api-baznas.situs.id) (`worker/api.js`; alamat cadangan `baznas-api.hifebriansyah.workers.dev`)
- **Database:** Cloudflare D1 (`baznas`, ID `17ac6602-09bf-43f7-ab31-38f072914b6a`)

## Fitur Utama (Sesuai PRD & Wireframe)

1. **Dashboard & Antrean Tugas Peran:** KPI permohonan, dana disetujui, dana tersalurkan, jumlah mustahik, antrean sesuai peran, dan empat grafik penyaluran (program per bulan, asnaf per bulan, program per kecamatan, asnaf per kecamatan) dengan pilihan tahun dan ukuran Penerima / Nominal. Satu penyaluran = satu penerima manfaat pada permohonan berstatus Arsip; nominal ACC dibagi rata ke penerimanya.
2. **Tambah Permohonan (halaman 3 tahap, bukan pop-up):** (1) Pemohon: Perorangan atau Lembaga, NIK mengisi data otomatis bila pernah ada; (2) Penerima Manfaat: banyak orang, tambah/hapus, unduh template `.xlsx`, unggah `.xlsx` massal, NIK yang sudah ada mengisi form dari data Mustahik, tiga alamat (KTP, domisili, pekerjaan/usaha, dua terakhir bisa "sama dengan KTP"); (3) Permohonan: No. Register diisi manual (dicek unik), surat rekomendasi, perihal, program, keterangan, unggah berkas. Pencarian cepat serta filter status & program ada di daftarnya.
3. **Asesmen Lapangan:** Penyimpanan catatan survei (`Simpan` / `Ubah`) serta unggah, pratinjau, unduh, dan hapus berkas **Dokumen** & **Media**.
4. **Moderasi Berjenjang 2 Tingkat:**
   - **Wakil:** Memberikan **Rekomendasi** (beserta nominal & catatan) atau **Tolak** (beserta alasan).
   - **Ketua:** Memberikan keputusan akhir **ACC** (beserta nominal & catatan) atau **Tolak** (beserta alasan), termasuk kemampuan menganulir penolakan tingkat pertama.
5. **Riwayat Moderasi (Append-Only Audit Log):** Mencatat seluruh riwayat keputusan beserta stempel waktu WIB dan mendukung pembaruan keputusan (*Update Rekomendasi*, *Update ACC*, *Update Tolak*) tanpa menghapus jejak sebelumnya.
6. **Penyaluran & Dokumentasi:** Pemilihan Jenis Dana (kategori dikelola di halaman **Master Data > Jenis Dana** (`/master/jenis-dana`): tambah, hapus bila belum dipakai), Tanggal Penyaluran, dan unggah bukti serah terima penyaluran yang otomatis memindahkan permohonan ke **Arsip**.
7. **Basis Data Mustahik:** Halaman **Tambah Mustahik** (NIK yang sudah ada ditolak) dan profil dengan tiga alamat; setiap penerima manfaat otomatis masuk ke sini. Asnaf dipilih dari daftar master (bawaan: Fakir, Miskin, Gharim, Fisabilillah, Mualaf, Riqob, Ibnu Sabil, Bukan Asnaf).
8. **Menu sidebar 3 tingkat:** bagian (Pendistribusian, Administratif) > item dengan ikon > sub-item. Permohonan punya *Tambah* (hanya yang berijin), *Semua*, dan pintasan per tahap dengan nama penuh: **Asesmen amil**, **Moderasi wakil**, **Moderasi ketua** (ada angkanya), **Disetujui** (ada angkanya), **Ditolak** (gabungan ditolak wakil dan ditolak ketua) dan **Arsip**. Filter status mengikuti alamat halaman. Mustahik dan User masing-masing satu menu; tombol tambah (ikon **+** bulat) ada di halaman tabelnya. Bagian **Administratif** (Master Data, User, Ijin) hanya untuk peran **Admin**: tidak tampil bagi peran lain, halamannya mengalihkan ke dashboard, dan servernya menolak (403). Daftar Program, Asnaf dan Jenis Dana tetap bisa dibaca semua user karena formulir memerlukannya.
9. **Grup dan Ijin (seperti proyek `ecg`):** empat grup: **Admin, Amil, Wakil, Ketua**. Halaman **Ijin** berisi kotak centang ijin per grup (tersimpan otomatis) dan pengecualian per user (Ikuti grup / Selalu izinkan / Selalu tolak). Admin terkunci: selalu punya semua ijin. Ijin yang dapat diatur: membuat permohonan, asesmen, rekomendasi, ACC, penyaluran, mustahik (mengelola master data, user dan ijin tidak termasuk, itu hanya Admin). Bawaan: Amil = membuat permohonan, asesmen, penyaluran, mustahik; Wakil = rekomendasi; Ketua = ACC. Hanya Admin yang dapat membuat atau mengubah akun Admin. Peran dan ijin dibaca dari database di setiap permintaan, jadi perubahan langsung berlaku.
10. **Master Data:** tiga daftar yang dikelola di sidebar > Master Data, yaitu **Program**, **Asnaf** dan **Jenis Dana** (`/master/program`, `/master/asnaf`, `/master/jenis-dana`). Semua formulir, filter, dan unggahan Excel membacanya dari database; nama baru bisa ditambah, nama yang sudah dipakai tidak bisa dihapus. Migrasi mengisi daftar bawaan dan menyertakan nama lama yang sudah dipakai data (mis. "Riqab"), jadi tidak ada data yang kehilangan acuan.
11. **Simulasi Peran (POV Switcher):** Pengalih peran satu klik di tombol profil (kiri bawah) (**Amil**, **Wakil**, **Ketua**) untuk menguji seluruh alur.
12. **Tampilan (rev-1, `look and feel.JPG`):** hanya sidebar terang (logo di atas, menu, tombol profil di bawah seperti proyek `ecg`) dan konten, tanpa bilah atas; latar abu muda, kartu putih berbingkai tipis, tabel lega tanpa teks penjelas. Tidak ada formulir pop-up: semua formulir berupa halaman. Semua halaman punya loading state. Warna hijau merek dan abu netral ada di `app/styles/app.css` (skala `emerald-*` dan `slate-*` didefinisikan ulang, jadi semua halaman ikut). Font: Gotham diutamakan (berlisensi, belum ada berkasnya di proyek), cadangannya Montserrat.

## Alur Status

Status ditetapkan otomatis dari data, tidak diisi manual. Tabel menampilkan singkatannya (arahkan kursor untuk nama penuh); menu dan halaman detail memakai nama penuh.

| Kode | Nama | Artinya |
|---|---|---|
| `aa` | Asesmen amil | Baru dibuat, asesmen belum diisi |
| `mw` | Moderasi wakil | Asesmen terisi; Wakil memutuskan |
| `mk` | Moderasi ketua | Wakil merekomendasikan; Ketua memutuskan |
| `ds` | Disetujui | ACC Ketua; penyaluran belum lengkap |
| `dtw` | Ditolak wakil | Wakil menolak; Ketua tetap bisa memutuskan |
| `dtk` | Ditolak ketua | Ketua menolak |
| `ar` | Arsip | Sudah di-ACC dan penyaluran terdokumentasi (jenis dana, tanggal, dan minimal satu berkas) |

## Akun Peran

Layar login tidak lagi punya akses cepat per peran dan kolomnya kosong; ketik salah satu akun di bawah.

| Peran | Username | Kata Sandi |
|---|---|---|
| Amil | `amil` | `baznas123` |
| Wakil | `wakil` | `baznas123` |
| Ketua | `ketua` | `baznas123` |

## Pengembangan Lokal

```bash
npm install
npm run dev          # Menjalankan frontend di http://localhost:5173
npm run storybook    # Menjalankan Storybook di http://localhost:6006
npm run typecheck    # Pemeriksaan tipe React Router + TypeScript
npm run lint         # Pemeriksaan ESLint
npm run build        # Build produksi ke build/client
npm run build:local  # Build untuk Apache lokal di http://localhost/for-fun/baznas/ (BASE_PATH=/for-fun/baznas/, plus Storybook)
```

## Backend & Migrasi

API-nya adalah **Cloudflare Worker** di `worker/api.js` (satu berkas, JavaScript, tanpa langkah build), membaca dan menulis D1 `baznas` lewat binding. Alamat, nama, binding D1 dan variabel ada di `worker/api.jsonc`.

```bash
python3 scripts/deploy_worker.py     # unggah Worker, binding D1, rahasia AUTH_SECRET, alamat workers.dev dan domain api-baznas.situs.id
```

Kunci Cloudflare dibaca dari `../.env` (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`). Token masuk dan format kata sandi tetap sama (HMAC-SHA256 dan PBKDF2-SHA256 100.000 putaran, batas Workers), jadi sesi dan akun lama tetap berlaku.

Skema dan data tetap dikelola skrip Python di `backend/` (Worker tidak memigrasi database). Perubahan skema (tabel `penerima_manfaat`, `jenis_dana`, `asnaf`, `program`, `role_permissions`, `user_permissions`, peran `admin`, kolom alamat domisili/usaha, jenis pemohon, kategori berkas `permohonan`, kode status `mw`/`mk`) **harus dimigrasi sebelum deploy Worker**:

```bash
cd backend
python -m app.migrate        # D1 bila D1_DATABASE_ID diisi, kalau tidak SQLite lokal
```

Aman dijalankan berulang. Data lama dipertahankan: setiap permohonan lama otomatis punya satu penerima manfaat. Kolom `attachments.category` dan `users.role` diperlebar di tempat (tanpa menghapus tabel), data dan id tetap. Tetap ekspor D1 dulu (`wrangler d1 export`).

Setelah deploy, buat akun Admin pertama (tanpa itu tidak ada yang bisa mengelola user dan ijin):

```bash
ADMIN_PASSWORD='...' python -m app.create_admin admin "Nama Lengkap"
```

Menjalankan API lokal untuk pengembangan (Node 22+, SQLite, tanpa Cloudflare):

```bash
cd backend
AUTH_SECRET=dev SQLITE_PATH=/tmp/pendis.db .venv/bin/python -c "from app.seed import seed_data; seed_data()"
cd .. && AUTH_SECRET=dev SQLITE_PATH=/tmp/pendis.db node worker/dev.mjs   # http://localhost:8787
VITE_API_URL=http://localhost:8787 npm run build:local                   # frontend yang memakai API lokal
```
