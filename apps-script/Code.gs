/**
 * Penerima data aplikasi Pencatat cycle time.
 * Tempel file ini di Apps Script milik Google Sheets template time study,
 * ganti KODE_RAHASIA, lalu deploy sebagai Web App.
 *
 * Cara kerja:
 * Satu pengamatan di aplikasi = satu blok baris di setiap sheet tujuan.
 * Sheet "Input Data": satu baris per batch kneader, kolom A sampai AC, ID di kolom AO.
 *   Setiap blok diawali satu baris pemisah kosong, supaya rumus Jarak antar Batch
 *   tidak menyambung ke pengamatan lain.
 * Sheet "Ukuran PN": satu baris per P/N, kolom A sampai J (ukuran dan jam mulai
 *   dan selesai per P/N), ID Batch di kolom S, ID baris di kolom T. Tanpa baris pemisah.
 * Sheet "Setting Pisau": satu baris per kali setting pisau, kolom A sampai H,
 *   ID Batch di kolom J, ID baris di kolom K. Tanpa baris pemisah.
 * Kolom ID dipakai untuk menimpa blok yang sama saat data dikirim ulang.
 * Jam yang diisi manual di aplikasi diberi warna kuning (WARNA_MANUAL).
 * Warna kuning ini dibersihkan lagi kalau jamnya diganti pencetan biasa.
 * Warna lain di sheet tidak disentuh.
 */

const KODE_RAHASIA = 'GANTI_DENGAN_KODE_RAHASIA_KAMU';
const WARNA_MANUAL = '#ffe066';

const TUJUAN = {
  batch: { sheet: 'Input Data', barisAwal: 5, jmlKolom: 29, kolomId: 41, kolomRumus: 30, pemisah: true, kolomTanggal: 2 },
  ukuran: { sheet: 'Ukuran PN', barisAwal: 5, jmlKolom: 10, kolomId: 20, kolomRumus: 11, pemisah: false, kolomTanggal: 1, kolomIdBatch: 19 },
  pisau: { sheet: 'Setting Pisau', barisAwal: 5, jmlKolom: 8, kolomId: 11, kolomRumus: 9, pemisah: false, kolomTanggal: 1, kolomIdBatch: 10 }
};

function doGet() {
  return out({ ok: true, info: 'Pencatat cycle time aktif' });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.secret !== KODE_RAHASIA) return out({ ok: false, error: 'Kode rahasia salah' });
    const ss = SpreadsheetApp.getActive();
    const shB = ss.getSheetByName(TUJUAN.batch.sheet);
    const shU = ss.getSheetByName(TUJUAN.ukuran.sheet);
    const shP = ss.getSheetByName(TUJUAN.pisau.sheet);
    if (!shB) return out({ ok: false, error: 'Sheet "' + TUJUAN.batch.sheet + '" tidak ditemukan' });
    if (!shU) return out({ ok: false, error: 'Sheet "' + TUJUAN.ukuran.sheet + '" tidak ditemukan' });
    if (!shP) return out({ ok: false, error: 'Sheet "' + TUJUAN.pisau.sheet + '" tidak ditemukan' });
    if (d.action === 'ping') return out({ ok: true });

    if (d.action === 'delete') {
      hapusBlok(shB, TUJUAN.batch, d.sid);
      hapusBlok(shU, TUJUAN.ukuran, d.sid);
      hapusBlok(shP, TUJUAN.pisau, d.sid);
      return out({ ok: true });
    }

    if (d.action === 'upsert') {
      const batch = (d.rows || []).map(r => ({ id: r.key, nilai: ubahBatch(r.values), manual: r.manual || [] }));
      const ukuran = (d.sizes || []).map(r => ({ id: r.key, idBatch: r.batchKey, nilai: ubahUkuran(r.values), manual: r.manual || [] }));
      const pisau = (d.knives || []).map(r => ({ id: r.key, idBatch: r.batchKey, nilai: ubahPisau(r.values) }));
      // Cek muat dulu di kedua sheet sebelum menulis apa pun
      const rB = rencana(shB, TUJUAN.batch, d.sid, batch.length);
      if (!rB.ok) return out(rB);
      const rU = rencana(shU, TUJUAN.ukuran, d.sid, ukuran.length);
      if (!rU.ok) return out(rU);
      const rP = rencana(shP, TUJUAN.pisau, d.sid, pisau.length);
      if (!rP.ok) return out(rP);
      tulis(shB, TUJUAN.batch, d.sid, rB, batch);
      tulis(shU, TUJUAN.ukuran, d.sid, rU, ukuran);
      tulis(shP, TUJUAN.pisau, d.sid, rP, pisau);
      return out({ ok: true, baris: rB.r0, jumlah: batch.length, ukuran: ukuran.length, pisau: pisau.length });
    }
    return out({ ok: false, error: 'Aksi tidak dikenal' });
  } catch (err) {
    return out({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- konversi nilai ---------- */

// Tanggal ditulis sebagai nomor seri hari, jadi tidak bergeser karena zona waktu
function serialTanggal(x) {
  const p = String(x).split('-').map(Number);
  return Date.UTC(p[0], p[1] - 1, p[2]) / 86400000 + 25569;
}
// Teks yang diawali = + - @ diberi tanda petik di depan supaya Sheets membacanya sebagai teks, bukan rumus
function teks(x) {
  const t = String(x);
  return /^[=+\-@]/.test(t) ? "'" + t : t;
}
function angka(x) {
  const n = Number(String(x).replace(',', '.'));
  return isNaN(n) ? teks(x) : n;
}

// Input Data: 0 No, 1 Tanggal, 2 Sesi, 3 Line, 4 Tipe, 5 kg/batch, 6 Jumlah P/N, 7 Ukuran,
// 8 sampai 26 jam titik pengamatan, 27 Catatan, 28 Jumlah Setting Pisau
function ubahBatch(v) {
  return v.map((x, j) => {
    if (x === '' || x === null || x === undefined) return '';
    if (j === 1) return serialTanggal(x);
    if (j === 0 || j === 5 || j === 6 || j === 28) return angka(x);
    if (j >= 8 && j <= 26) { const p = String(x).split(':').map(Number); return (p[0] * 3600 + p[1] * 60 + (p[2] || 0)) / 86400; }
    return typeof x === 'string' ? teks(x) : x;
  });
}

// Ukuran PN: 0 Tanggal, 1 Line, 2 Tipe, 3 Batch, 4 P/N ke, 5 Tebal, 6 Lebar, 7 Proses, 8 Mulai, 9 Selesai
function ubahUkuran(v) {
  return v.map((x, j) => {
    if (x === '' || x === null || x === undefined) return '';
    if (j === 0) return serialTanggal(x);
    if (j >= 3 && j <= 6) return angka(x);
    if (j === 8 || j === 9) { const p = String(x).split(':').map(Number); return (p[0] * 3600 + p[1] * 60 + (p[2] || 0)) / 86400; }
    return typeof x === 'string' ? teks(x) : x;
  });
}

// Setting Pisau: 0 Tanggal, 1 Line, 2 Tipe, 3 Batch, 4 Untuk P/N ke, 5 Ukuran, 6 Mulai, 7 Selesai
function ubahPisau(v) {
  return v.map((x, j) => {
    if (x === '' || x === null || x === undefined) return '';
    if (j === 0) return serialTanggal(x);
    if (j === 3 || j === 4) return angka(x);
    if (j === 6 || j === 7) { const p = String(x).split(':').map(Number); return (p[0] * 3600 + p[1] * 60 + (p[2] || 0)) / 86400; }
    return teks(x);
  });
}

/* ---------- blok per sheet ---------- */

function barisRumusTerakhir(sh, t) {
  const n = sh.getMaxRows() - t.barisAwal + 1;
  const f = sh.getRange(t.barisAwal, t.kolomRumus, n, 1).getFormulas();
  for (let i = f.length - 1; i >= 0; i--) if (f[i][0]) return t.barisAwal + i;
  return t.barisAwal - 1;
}

function bacaIsi(sh, t) {
  const akhir = Math.max(barisRumusTerakhir(sh, t), sh.getLastRow(), t.barisAwal);
  const h = akhir - t.barisAwal + 1;
  const data = sh.getRange(t.barisAwal, 1, h, t.jmlKolom).getValues();
  const ids = sh.getRange(t.barisAwal, t.kolomId, h, 1).getValues().map(r => String(r[0] || ''));
  return { h, data, ids };
}

function terisi(isi, i) {
  if (i >= isi.h) return false;
  return isi.ids[i] !== '' || isi.data[i].some(v => v !== '' && v !== null);
}

// Hanya menghapus warna kuning tanda manual, warna lain dibiarkan
function bersihkanKuning(sh, r0, n, kol) {
  const rg = sh.getRange(r0, 1, n, kol);
  const bg = rg.getBackgrounds();
  let ubah = false;
  const baru = bg.map(r => r.map(c => {
    if (String(c).toLowerCase() === WARNA_MANUAL) { ubah = true; return null; }
    return c;
  }));
  if (ubah) rg.setBackgrounds(baru);
}

function kosongkanBaris(sh, t, i) {
  bersihkanKuning(sh, t.barisAwal + i, 1, t.jmlKolom);
  sh.getRange(t.barisAwal + i, 1, 1, t.jmlKolom).clearContent();
  sh.getRange(t.barisAwal + i, t.kolomId).clearContent();
  if (t.kolomIdBatch) sh.getRange(t.barisAwal + i, t.kolomIdBatch).clearContent();
}

function hapusBlok(sh, t, sid) {
  const isi = bacaIsi(sh, t);
  const pre = sid + ':';
  isi.ids.forEach((k, i) => { if (k.indexOf(pre) === 0) kosongkanBaris(sh, t, i); });
}

/** Tentukan baris mulai. Belum menulis apa pun. */
function rencana(sh, t, sid, jumlah) {
  if (!jumlah) return { ok: true, kosong: true };
  const pre = sid + ':';
  const perlu = jumlah + (t.pemisah ? 1 : 0);
  const isi = bacaIsi(sh, t);
  const lama = [];
  isi.ids.forEach((k, i) => { if (k.indexOf(pre) === 0) lama.push(i); });

  let mulai = -1;
  if (lama.length) {
    // Pakai lagi posisi lama kalau baris setelahnya masih kosong atau milik pengamatan yang sama
    const s0 = Math.min.apply(null, lama);
    let muat = true;
    for (let i = s0; i < s0 + perlu; i++) {
      if (terisi(isi, i) && isi.ids[i].indexOf(pre) !== 0) { muat = false; break; }
    }
    if (muat) mulai = s0;
  }
  lama.forEach(i => { isi.ids[i] = ''; isi.data[i] = []; });

  const batas = barisRumusTerakhir(sh, t);
  if (mulai < 0) {
    // Utamakan setelah data terakhir supaya urut waktu, kalau tidak muat cari celah kosong
    let akhir = -1;
    for (let i = 0; i < isi.h; i++) if (terisi(isi, i)) akhir = i;
    mulai = akhir + 1;
    if (t.barisAwal + mulai + perlu - 1 > batas) {
      let kosong = 0;
      for (let i = 0; i <= batas - t.barisAwal; i++) {
        kosong = terisi(isi, i) ? 0 : kosong + 1;
        if (kosong === perlu) { mulai = i - perlu + 1; break; }
      }
    }
  }
  const barisAkhir = t.barisAwal + mulai + perlu - 1;
  if (barisAkhir > batas) {
    return { ok: false, error: 'Sheet ' + t.sheet + ' penuh: data butuh sampai baris ' + barisAkhir + ', rumus hanya sampai baris ' + batas + '. Buat file baru atau perpanjang rumusnya.' };
  }
  return { ok: true, r0: t.barisAwal + mulai, perlu };
}

function tulis(sh, t, sid, r, baris) {
  hapusBlok(sh, t, sid);
  if (r.kosong) return;
  const nilai = [], id = [], idBatch = [];
  if (t.pemisah) { nilai.push(new Array(t.jmlKolom).fill('')); id.push([sid + ':pemisah']); idBatch.push(['']); }
  baris.forEach(b => { nilai.push(b.nilai); id.push([b.id]); idBatch.push([b.idBatch || '']); });
  sh.getRange(r.r0, 1, r.perlu, t.jmlKolom).setValues(nilai);
  sh.getRange(r.r0, t.kolomId, r.perlu, 1).setValues(id);
  if (t.kolomIdBatch) sh.getRange(r.r0, t.kolomIdBatch, r.perlu, 1).setValues(idBatch);
  sh.getRange(r.r0, t.kolomTanggal, r.perlu, 1).setNumberFormat('dd/mm/yyyy');
  // Tandai jam manual dengan kuning, sisa kuning lama di blok ini dibersihkan
  const awal = t.pemisah ? 1 : 0;
  const ada = baris.some(b => b.manual && b.manual.length);
  const rg = sh.getRange(r.r0, 1, r.perlu, t.jmlKolom);
  const bg = rg.getBackgrounds();
  let ubah = false;
  const baru = bg.map((row, i) => row.map((c, j) => {
    const b = baris[i - awal];
    const man = !!(b && b.manual && b.manual.indexOf(j) >= 0);
    const kuning = String(c).toLowerCase() === WARNA_MANUAL;
    if (man && !kuning) { ubah = true; return WARNA_MANUAL; }
    if (!man && kuning) { ubah = true; return null; }
    return c;
  }));
  if (ubah || ada) rg.setBackgrounds(baru);
}
