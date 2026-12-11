# Pencatat cycle time

[English](README.md) | **Bahasa Indonesia**

Aplikasi time study line compound untuk HP. Bisa dipasang ke layar utama, tetap jalan tanpa sinyal, dan data dikirim ke Google Sheets lewat Apps Script.

## Isi folder

| File | Fungsi |
| --- | --- |
| index.html | Aplikasinya |
| manifest.webmanifest | Supaya bisa dipasang seperti aplikasi |
| sw.js | Supaya tetap terbuka tanpa sinyal |
| icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png | Ikon aplikasi |
| apps-script/Code.gs | Penerima data di Google Sheets, **tidak perlu diunggah ke GitHub** |

## Langkah 1, siapkan Google Sheets

1. Unggah `Panduan Time Study Line Compound.xlsx` ke Google Drive, buka dengan Google Sheets, lalu pilih File, Simpan sebagai Google Spreadsheet.
2. Di sheet **Input Data**, hapus isi sel kuning baris 5 sampai 7 (data contoh). Jangan hapus kolom rumus abu abu.
3. Pilih Ekstensi, Apps Script. Hapus isi `Code.gs` bawaan, tempel isi `apps-script/Code.gs`.
4. Ganti `GANTI_DENGAN_KODE_RAHASIA_KAMU` dengan kode buatanmu sendiri, lalu simpan.
5. Pilih Terapkan, Deployment baru, jenis **Aplikasi web**:
   - Jalankan sebagai: **Saya**
   - Yang memiliki akses: **Siapa saja**
6. Izinkan akses saat diminta, lalu salin **URL aplikasi web** (berakhiran `/exec`).

"Siapa saja" diperlukan supaya HP bisa mengirim data tanpa login Google. Yang bisa menulis ke Sheet hanya yang tahu kode rahasia.

Kalau nanti `Code.gs` diubah: Terapkan, Kelola deployment, edit, pilih Versi baru. URL-nya tetap sama.

## Langkah 2, unggah ke GitHub Pages

1. Buat repository baru di GitHub, misalnya `cycle-time`, set **Public** (GitHub Pages gratis untuk repo publik).
2. Unggah semua file di folder ini **kecuali folder apps-script** (Add file, Upload files).
3. Buka Settings, Pages. Di Source pilih **Deploy from a branch**, branch `main`, folder `/ (root)`, Save.
4. Tunggu 1 sampai 2 menit. Alamatnya: `https://USERNAME.github.io/cycle-time/`

Repo publik aman: URL Web App dan kode rahasia tidak ada di file, hanya tersimpan di HP.

## Langkah 3, pasang di HP

1. Buka alamat GitHub Pages tadi di Chrome (Android) atau Safari (iPhone).
2. Android: menu titik tiga, **Instal aplikasi** atau Tambahkan ke layar utama. iPhone: tombol Bagikan, **Tambahkan ke Layar Utama**.
3. Buka aplikasinya, masuk tab **Pengaturan**, isi URL Web App dan kode rahasia, pencet **Simpan dan tes**.
4. Pencet **Minta simpan permanen** supaya data di HP tidak dihapus otomatis.

## Line 3 dengan dan tanpa callender

- Tipe injection memakai callender: titik Tipisin, timer open mill, roll, dan Masuk Callender tetap dipakai.
- Tipe non injection (centang Pakai callender dimatikan): sleeting dilakukan di open mill. Titik yang dicatat Masuk Open Mill, Mulai Potong Sleeting, Ujung Depan Masuk Conveyor, Ujung Belakang Keluar Open Mill, lalu conveyor dan packing.
- Durasi Open Mill non injection dihitung sampai Mulai Potong Sleeting, dan Durasi Callender diganti Durasi Sleeting.

## Cara data masuk ke Sheet

- Data dikirim otomatis beberapa detik setelah ada perubahan, dan saat sinyal kembali. Status di pojok kanan atas: "Terkirim", "belum terkirim", atau "Offline, menunggu". Pencet status itu untuk kirim sekarang.
- Satu pengamatan = satu blok baris di Input Data, diawali satu baris kosong sebagai pemisah supaya Jarak antar Batch tidak menyambung ke pengamatan lain.
- Kolom **AL (ID App)** dipakai aplikasi untuk menimpa blok yang sama saat data dikirim ulang. Jangan diubah.
- Batch yang ditandai "Ada batch terlewat sebelum ini" otomatis diberi satu baris kosong di depannya.
- Menghapus pengamatan di Riwayat juga mengosongkan bloknya di Sheet.
- Template punya rumus sampai baris 204. Kalau penuh, aplikasi memberi pesan, lalu buat file baru dari template.

## Kalau mengubah aplikasi

Naikkan angka `VERSION` di `sw.js` (misalnya `ct-1.0.1`) dan `VER` di `index.html`, lalu unggah ulang. HP akan memakai versi baru setelah aplikasi ditutup dan dibuka lagi.
