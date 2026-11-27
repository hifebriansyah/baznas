# Daftar Revisi Aplikasi (BAZNAS System Management)

---

## 1. Halaman Login (`login.JPG`)
1. Ubah wording `"masuk ke aplikasi"` menjadi `"masuk"`.
2. Hilangkan akses cepat akun peran.
3. Ubah wording `"Aplikasi Pendistribusian BAZNAS"` menjadi `"BAZNAS System Management"`.
4. Hilangkan wording `"Sistem Informasi Permohonan, Assessment, Moderasi Pimpinan & Penyaluran Mustahik"`.

---

## 2. Halaman Utama / Dashboard (`homepage.png`)
1. Ubah wording `"Dashboard Pendistribusian"` menjadi `"Dashboard"`.
2. Hilangkan wording `"Ringkasan eksekutif permohonan bantuan, moderasi pimpinan, dan penyaluran mustahik"`.
3. Hilangkan tombol **Kelola Permohonan**.
4. Ubah wording `"Basis Data Mustahik"` menjadi `"Jumlah Mustahik"`.
5. Ganti wording `"Terdaftar berdasarkan NIK unik"` menjadi `"Berdasarkan Permohonan dan Pendaftaran Manual"`.
6. Hilangkan card simulasi peran (POV).
7. Tambahkan grafik **jumlah penyaluran berdasarkan program setiap bulannya**.
8. Tambahkan grafik **jumlah penyaluran berdasarkan asnaf setiap bulannya**.
9. Tambahkan grafik **jumlah penyaluran berdasarkan program vs kecamatannya**.
10. Tambahkan grafik **jumlah penyaluran berdasarkan asnaf vs kecamatannya**.

---

## 3. Halaman Buat Permohonan (`create permohonan.JPG`)
1. **No. Register** tidak dibuat otomatis, melainkan *input manual* (berikan notifikasi error apabila nomor yang diinput sudah ada).
2. Form dibagi menjadi 3 tahap (referensi: `referensi create permohonan.JPG`):
   - Tahap Data Pemohon
   - Tahap Data Penerima Manfaat
   - Tahap Data Permohonan
3. **Tahap Data Pemohon:**
   Dibagi menjadi 2 kategori: **Perorangan** / **Lembaga**.
   - **Perorangan:**
     - NIK Pemohon (16 digit) *(autofill apabila sudah pernah ada datanya)*
     - Nama
     - Jenis Kelamin
     - Nama Jalan/Kampung/Gang
     - Kelurahan/Desa
     - Kecamatan
   - **Lembaga:**
     - Nama Lembaga
     - Nama Jalan/Kampung/Gang Lembaga
     - Kelurahan/Desa Lembaga
     - Kecamatan Lembaga
     - NIK Ketua Lembaga *(autofill apabila sudah pernah ada datanya)*
     - Jenis Kelamin Ketua Lembaga
     - Nama Jalan/Kampung/Gang Ketua Lembaga
     - Kelurahan/Desa Ketua Lembaga
     - Kecamatan Ketua Lembaga
4. **Tahap Data Penerima Manfaat:**
   *Fitur tambahan: Fungsi tambah dan hapus data penerima manfaat (referensi: `tambah pm.JPG`), tombol unduh template (`*.xlsx`, referensi: `REFERENSI TEMPLATE.xlsx`), serta tombol upload data bulky dengan file `*.xlsx`.*
   - NIK (16 digit) *(autofill apabila sudah pernah ada datanya)*
   - Nama
   - Jenis Kelamin
   - Tanggal Lahir
   - Kontak (WhatsApp)
   - Pekerjaan
   - Jenis Asnaf *(Fakir, Miskin, Gharim, Fisabilillah, Mualaf, Riqob, Ibnu Sabil, Bukan Asnaf)*
   - **Alamat:**
     - **Alamat KTP:** Nama Jalan/Kampung/Gang, Kelurahan/Desa, Kecamatan
     - **Alamat Domisili** *(checkbox autofill apabila sama dengan alamat KTP)*: Nama Jalan/Kampung/Gang, Kelurahan/Desa, Kecamatan
     - **Alamat Pekerjaan/Usaha** *(checkbox autofill apabila sama dengan alamat KTP)*: Nama Jalan/Kampung/Gang, Kelurahan/Desa, Kecamatan
5. **Tahap Data Permohonan:**
   - No. Register *(tidak dibuat otomatis, input manual, beri notifikasi error apabila nomor yang diinput sudah ada)*
   - Surat Rekomendasi
   - Perihal
   - Program *(Cianjur Sehat, Cianjur Cerdas, Cianjur Peduli, Cianjur Makmur, Cianjur Takwa)*
   - Keterangan/Catatan *(free text)*
   - Upload Files

---

## 4. Halaman Detail Permohonan (`detail permohonan.png`)
Menampilkan informasi berikut:
- No. Register
- Tanggal
- Pemohon *(Data Perorangan/Lembaga)*
- Penerima Manfaat *(menampilkan jumlah orang, terdapat tombol detail yang membuka halaman baru berisi tabel daftar penerima manfaat yang dapat diunduh dalam format `*.xlsx`)*
- Perihal
- Program
- Assessment
- Moderasi Wakil Ketua II
- Moderasi Ketua
- Jenis Dana *(dropdown, terdapat halaman khusus untuk menambahkan kategori jenis dana)*
- Tanggal Penyaluran
- Dokumentasi Penyaluran

---

## 5. Halaman Tambah Mustahik (`create mustahik.JPG`)
Form input terdiri dari:
- NIK (16 digit) *(Notifikasi error apabila sudah pernah ada datanya)*
- Nama
- Jenis Kelamin
- Tanggal Lahir
- Kontak (WhatsApp)
- Pekerjaan
- Jenis Asnaf *(Fakir, Miskin, Gharim, Fisabilillah, Mualaf, Riqob, Ibnu Sabil, Bukan Asnaf)*
- **Alamat:**
  - **Alamat KTP:** Nama Jalan/Kampung/Gang, Kelurahan/Desa, Kecamatan
  - **Alamat Domisili** *(checkbox autofill apabila sama dengan alamat KTP)*: Nama Jalan/Kampung/Gang, Kelurahan/Desa, Kecamatan
  - **Alamat Pekerjaan/Usaha** *(checkbox autofill apabila sama dengan alamat KTP)*: Nama Jalan/Kampung/Gang, Kelurahan/Desa, Kecamatan

---

## 6. Catatan Umum & Panduan UI/UX (Note)
- **Loading State:** Adakan *loading state* ketika data belum terbuka.
- **Font Guide:** Gotham Family
