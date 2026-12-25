# Cycle Time Recorder

[English](README.md) | **Bahasa Indonesia**

Aplikasi pencatat time study untuk HP. Bisa dipasang ke layar utama seperti aplikasi, tetap jalan tanpa sinyal, dan data dikirim ke Google Sheets lewat Google Apps Script.

> Aplikasi ini dibuat untuk satu proses produksi tertentu. Titik pengamatan, nama line, dan susunan spreadsheet mengikuti proses tersebut. Kalau mau dipakai di tempat lain, sesuaikan dulu dengan kondisi nyata pabrik masing masing sebelum mengambil data.

## Yang dibutuhkan

- Akun GitHub (untuk hosting GitHub Pages)
- Akun Google (untuk Google Sheets dan Apps Script)
- HP Android dengan Chrome, atau iPhone dengan Safari

## Cara pasang

### 1. Google Sheets

1. Siapkan Google Sheet dengan sheet input yang kolomnya sesuai dengan data yang dikirim aplikasi.
2. Buka **Ekstensi, Apps Script**, tempel isi [`apps-script/Code.gs`](apps-script/Code.gs), lalu ganti `GANTI_DENGAN_KODE_RAHASIA_KAMU` dengan kode rahasia buatanmu sendiri.
3. Sheet perhitungan dibuat oleh fungsi `pasangRincian` di `Code.gs`. Pilih fungsi itu di editor, pencet **Jalankan** sekali, lalu izinkan aksesnya. Fungsi ini menolak jalan kalau susunan sheet tidak sesuai atau sheet perhitungan sudah ada. Kalau sheet perhitungan sudah dipasang dengan versi sebelumnya, jalankan `pasangKg` sekali untuk menambah kolom kg dan jam timbang per P/N, lalu `pasangTidakDihitung` untuk kolom Tidak dihitung. Fungsi `pasangHasil` menyusun sheet Hasil dengan daftar line dan tipe otomatis. Untuk mencatat proses kedua dengan sheet sendiri, jalankan `pasangMasterbatch` sekali; fungsi ini hanya menambah sheet baru. Kalau sheet itu dibuat dengan versi 1.16.0, jalankan `pasangMBMulaiPotong` sekali untuk menambah satu kolom rincian.
4. Pilih **Terapkan, Deployment baru**, jenis **Aplikasi web**: jalankan sebagai **Saya**, akses **Siapa saja**. Salin URL yang berakhiran `/exec`.

Akses "Siapa saja" diperlukan supaya HP bisa mengirim data tanpa login Google. Data hanya diterima kalau kode rahasianya benar. Setiap kali script diubah, buat **Versi baru** di Kelola deployment supaya perubahannya berlaku. URL-nya tetap sama.

### 2. Hosting

1. Unggah file aplikasi ke repository GitHub.
2. Buka **Settings, Pages**, pilih **Deploy from a branch**, branch `main`, folder `/ (root)`.

### 3. HP

1. Buka alamat GitHub Pages di Chrome (Android) atau Safari (iPhone).
2. Pilih **Instal aplikasi** (Android) atau **Tambahkan ke Layar Utama** (iPhone).
3. Buka aplikasi dari layar utama, masuk tab **Pengaturan**, isi URL Web App dan kode rahasia, lalu pencet **Simpan dan tes**.
4. Pencet **Minta simpan permanen** supaya data di HP tidak dihapus otomatis.

URL Web App dan kode rahasia hanya tersimpan di HP, tidak ada di repository ini. `Code.gs` di sini adalah template: kode rahasianya masih tulisan pengganti dan tidak menyimpan link spreadsheet apa pun.

## Tes otomatis

Folder `tests` mengecek aplikasi di browser sungguhan dengan server Apps Script palsu, dan mengecek `Code.gs` dengan sheet tiruan. Tidak perlu akun Google.

```
cd tests
npm install
npx playwright install chromium
npm test
```

Jalankan sebelum push perubahan. Waktunya sekitar satu menit.

## Update aplikasi

Naikkan angka `VERSION` di `sw.js` dan `VER` di `index.html`, lalu push. Kalau `apps-script/Code.gs` diubah, tempel lagi di editor Apps Script dan buat **Versi baru** di deployment. HP memakai versi baru setelah aplikasi dibuka sekali, ditutup, lalu dibuka lagi.
