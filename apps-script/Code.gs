/**
 * Penerima data aplikasi Pencatat cycle time.
 * Tempel file ini di Apps Script milik Google Sheets template time study,
 * ganti KODE_RAHASIA, lalu deploy sebagai Web App.
 *
 * Cara kerja:
 * Satu pengamatan di aplikasi = satu blok baris di setiap sheet tujuan.
 * Sheet input hanya berisi data mentah dari aplikasi, tanpa rumus:
 *   "Input Data": satu baris per batch kneader, kolom A sampai AC, ID Batch di kolom AD.
 *     Setiap blok diawali satu baris pemisah kosong, supaya rumus Jarak antar Batch
 *     tidak menyambung ke pengamatan lain.
 *   "Ukuran PN": satu baris per P/N, kolom A sampai M (termasuk kg dan jam timbang), ID Batch di N, ID P/N di O.
 *     Baris satu batch dikirim urut jam mulai, jadi jeda antar P/N mengikuti urutan sebenarnya.
 *   "Setting Pisau": satu baris per kali setting pisau, kolom A sampai H, ID Batch di I, ID Setting di J.
 * Semua perhitungan ada di sheet "Rincian Durasi" (baris sama dengan Input Data)
 * dan "Rincian PN" (baris sama dengan Ukuran PN). Isinya dibuat oleh fungsi
 * pasangRincian di bawah, dari daftar RINCIAN yang sama dengan yang dipakai aplikasi
 * untuk file Unduh Excel.
 * Kolom ID dipakai untuk menimpa blok yang sama saat data dikirim ulang.
 * Jam yang diisi manual di aplikasi diberi warna kuning (WARNA_MANUAL).
 * Warna kuning ini dikembalikan ke warna sel isian (WARNA_ISIAN) kalau jamnya
 * diganti pencetan biasa. Warna lain di sheet tidak disentuh.
 *
 * Pindah dari versi dengan sheet rincian tapi belum ada kg per P/N:
 * 1. Tempel file ini, isi KODE_RAHASIA, simpan.
 * 2. Deploy, Manage deployments, edit, Version: New version, Deploy.
 *    Sampai langkah 3 selesai, versi ini menolak data (data tertahan aman di HP).
 * 3. Pilih fungsi pasangKg di atas editor, pencet Run.
 *
 * Pindah dari versi lama (rumus masih di Input Data), cukup pasangRincian (kolom kg ikut dipasang):
 * 1. Matikan dulu sambungan Sheets di aplikasi.
 * 2. Tempel file ini, isi KODE_RAHASIA, simpan.
 * 3. Pilih fungsi pasangRincian di atas editor, pencet Run, izinkan aksesnya.
 * 4. Deploy, Manage deployments, edit, Version: New version, Deploy.
 * 5. Sambungkan lagi aplikasinya.
 */

const KODE_RAHASIA = 'GANTI_DENGAN_KODE_RAHASIA_KAMU';
const WARNA_MANUAL = '#ffe066';
const WARNA_ISIAN = '#fff2cc';
const CATATAN_UKURAN = 'Satu baris untuk satu P/N, diisi otomatis oleh aplikasi, urut jam mulai. kg dan jam timbang hanya untuk batch lebih dari 1 P/N (1 P/N: kg = kg/batch). Mulai dan Selesai adalah Masuk Callender dan Ujung Belakang Masuk Conveyor (callender), atau Mulai Potong Sleeting dan Ujung Belakang Keluar Open Mill (sleeting). Durasi ada di sheet Rincian PN, baris yang sama.';

const TUJUAN = {
  batch: { sheet: 'Input Data', barisAwal: 5, jmlKolom: 29, kolomId: 30, pemisah: true, kolomTanggal: 2, batas: { sheet: 'Rincian Durasi', kolom: 8 } },
  ukuran: { sheet: 'Ukuran PN', barisAwal: 5, jmlKolom: 13, kolomIdBatch: 14, kolomId: 15, pemisah: false, kolomTanggal: 1, batas: { sheet: 'Rincian PN', kolom: 7 } },
  pisau: { sheet: 'Setting Pisau', barisAwal: 5, jmlKolom: 8, kolomIdBatch: 9, kolomId: 10, pemisah: false, kolomTanggal: 1, batas: { baris: 404 } }
};

/*RINCIAN*/
// Daftar kolom perhitungan. Sama persis dengan yang ada di aplikasi (index.html).
// {r} = baris ini, {p} = baris sebelumnya. t: d tanggal, m durasi menit:detik.
const RINCIAN = (function () {
  const I = "'Input Data'!", U = "'Ukuran PN'!", SP = "'Setting Pisau'!", RP = "'Rincian PN'!";
  const ada = (s, c) => 'IF(' + s + c + '{r}="","",' + s + c + '{r})';
  const sel = (a, b) => 'IF(AND(ISNUMBER(' + I + a + '{r}),ISNUMBER(' + I + b + '{r})),' + I + b + '{r}-' + I + a + '{r},"")';
  const pn = c => 'IF(' + I + 'AD{r}="","",IF(COUNTIFS(' + RP + '$O$5:$O$404,' + I + 'AD{r},' + RP + '$' + c + '$5:$' + c + '$404,">=0")=0,"",SUMIFS(' + RP + '$' + c + '$5:$' + c + '$404,' + RP + '$O$5:$O$404,' + I + 'AD{r})))';
  return {
    durasi: {
      sheet: 'Rincian Durasi', sumber: 'Input Data', awal: 5, akhir: 204,
      catatan: 'Satu baris untuk satu batch, nomor barisnya sama dengan Input Data. Semua kolom berisi rumus, jangan diisi tangan. Huruf di judul kolom adalah kolom jam di Input Data, misalnya J = Loading.',
      kolom: [
        { k: 'no', h: 'No', f: ada(I, 'A') },
        { k: 'tgl', h: 'Tanggal', f: ada(I, 'B'), t: 'd' },
        { k: 'sesi', h: 'Sesi', f: ada(I, 'C') },
        { k: 'line', h: 'Line', f: ada(I, 'D') },
        { k: 'tipe', h: 'Tipe', f: ada(I, 'E') },
        { k: 'kg', h: 'kg/batch', f: ada(I, 'F') },
        { k: 'jpn', h: 'Jumlah P/N', f: ada(I, 'G') },
        { k: 'kneader', h: 'Kneader total (J → M)', f: sel('J', 'M'), t: 'm', g: 'Kneader' },
        { k: 'loading', h: 'Loading (J → K)', f: sel('J', 'K'), t: 'm', g: 'Kneader' },
        { k: 'proses', h: 'Proses kneader (K → L)', f: sel('K', 'L'), t: 'm', g: 'Kneader' },
        { k: 'keluar', h: 'Keluarin karet (L → M)', f: sel('L', 'M'), t: 'm', g: 'Kneader' },
        { k: 'transferTotal', h: 'Transfer total (M → O)', f: sel('M', 'O'), t: 'm', g: 'Transfer' },
        { k: 'transfer', h: 'Transfer (M → N, kalau N kosong M → O)', f: 'IF(ISNUMBER(' + I + 'M{r}),IF(ISNUMBER(' + I + 'N{r}),' + I + 'N{r}-' + I + 'M{r},IF(ISNUMBER(' + I + 'O{r}),' + I + 'O{r}-' + I + 'M{r},"")),"")', t: 'm', g: 'Transfer' },
        { k: 'nyangkut', h: 'Karet nyangkut (N → O)', f: sel('N', 'O'), t: 'm', g: 'Transfer' },
        { k: 'om', h: 'Open Mill total (O → T, sleeting O → V)', f: 'IF(ISNUMBER(' + I + 'O{r}),IF(ISNUMBER(' + I + 'T{r}),' + I + 'T{r}-' + I + 'O{r},IF(ISNUMBER(' + I + 'V{r}),' + I + 'V{r}-' + I + 'O{r},"")),"")', t: 'm', g: 'Open Mill' },
        { k: 'tipisin', h: 'Tipisin (O → P)', f: sel('O', 'P'), t: 'm', g: 'Open Mill' },
        { k: 'naik', h: 'Naikin karet ke stock blender (P → Q, tanpa tipisin O → Q)', f: 'IF(ISNUMBER(' + I + 'Q{r}),IF(ISNUMBER(' + I + 'P{r}),' + I + 'Q{r}-' + I + 'P{r},IF(ISNUMBER(' + I + 'O{r}),' + I + 'Q{r}-' + I + 'O{r},"")),"")', t: 'm', g: 'Open Mill' },
        { k: 'milling', h: 'Milling + timer (Q → R)', f: sel('Q', 'R'), t: 'm', g: 'Open Mill' },
        { k: 'potong', h: 'Potong karet stock blender (R → S)', f: sel('R', 'S'), t: 'm', g: 'Open Mill' },
        { k: 'roll', h: 'Bikin roll (S → T)', f: sel('S', 'T'), t: 'm', g: 'Open Mill' },
        { k: 'kesleeting', h: 'Sampai mulai potong sleeting (R → V)', f: sel('R', 'V'), t: 'm', g: 'Open Mill' },
        { k: 'cal', h: 'Callender total (U → Y)', f: sel('U', 'Y'), t: 'm', g: 'Callender' },
        { k: 'calDepan', h: 'Callender sampai ujung depan keluar (U → W)', f: sel('U', 'W'), t: 'm', g: 'Callender' },
        { k: 'calSisa', h: 'Callender sisa lembaran (W → Y)', f: sel('W', 'Y'), t: 'm', g: 'Callender' },
        { k: 'sl', h: 'Sleeting total (V → X)', f: sel('V', 'X'), t: 'm', g: 'Sleeting' },
        { k: 'slDepan', h: 'Sleeting sampai ujung depan keluar (V → W)', f: sel('V', 'W'), t: 'm', g: 'Sleeting' },
        { k: 'slSisa', h: 'Sleeting sisa lembaran (W → X)', f: sel('W', 'X'), t: 'm', g: 'Sleeting' },
        { k: 'pnDurasi', h: 'Jumlah durasi P/N (dari Rincian PN)', f: pn('H'), t: 'm', g: 'Per P/N' },
        { k: 'pnJeda', h: 'Jeda antar P/N (setting pisau + lain lain)', f: pn('I'), t: 'm', g: 'Per P/N' },
        { k: 'pnPisau', h: 'Setting pisau', f: pn('J'), t: 'm', g: 'Per P/N' },
        { k: 'pnLain', h: 'Lain lain (jalan, dsb)', f: pn('L'), t: 'm', g: 'Per P/N' },
        { k: 'pnTimbang', h: 'Penimbangan (total)', f: pn('M'), t: 'm', g: 'Per P/N' },
        { k: 'off', h: 'Batch off sampai packing total (W → AA)', f: sel('W', 'AA'), t: 'm', g: 'Batch off sampai packing' },
        { k: 'conveyor', h: 'Di conveyor (W → Z)', f: sel('W', 'Z'), t: 'm', g: 'Batch off sampai packing' },
        { k: 'packing', h: 'Packing (Z → AA)', f: sel('Z', 'AA'), t: 'm', g: 'Batch off sampai packing' },
        { k: 'jarak', h: 'Jarak antar batch (O batch ini dikurangi O batch sebelumnya)', f: 'IF(AND(ISNUMBER(' + I + 'O{r}),ISNUMBER(' + I + 'O{p}),' + I + 'B{r}=' + I + 'B{p},' + I + 'C{r}=' + I + 'C{p},' + I + 'D{r}=' + I + 'D{p}),' + I + 'O{r}-' + I + 'O{p},"")', t: 'm', g: 'Cycle line' },
        { k: 'jarakTipe', h: 'Jarak antar batch tipe sama', f: 'IF(AND(ISNUMBER(AJ{r}),' + I + 'E{r}=' + I + 'E{p}),AJ{r},"")', t: 'm', g: 'Cycle line' },
        { k: 'kgPrev', h: 'kg batch sebelumnya', f: 'IF(ISNUMBER(AJ{r}),' + I + 'F{p},"")', g: 'Cycle line' },
        { k: 'sirine', h: 'Selisih Loading dan Sirine (I → J)', f: sel('I', 'J'), t: 'm' },
        { k: 'id', h: 'ID Batch', f: ada(I, 'AD') }
      ]
    },
    pn: {
      sheet: 'Rincian PN', sumber: 'Ukuran PN', awal: 5, akhir: 404,
      catatan: 'Satu baris untuk satu P/N, nomor barisnya sama dengan Ukuran PN. Baris satu batch urut jam mulai. Semua kolom berisi rumus. Setting pisau diambil dari sheet Setting Pisau dengan ID Batch dan nomor P/N yang sama.',
      kolom: [
        { k: 'tgl', h: 'Tanggal', f: ada(U, 'A'), t: 'd' },
        { k: 'line', h: 'Line', f: ada(U, 'B') },
        { k: 'tipe', h: 'Tipe', f: ada(U, 'C') },
        { k: 'batch', h: 'Batch', f: ada(U, 'D') },
        { k: 'pn', h: 'P/N ke', f: ada(U, 'E') },
        { k: 'proses', h: 'Proses', f: ada(U, 'I') },
        { k: 'kg', h: 'kg', f: ada(U, 'H') },
        { k: 'durasi', h: 'Durasi P/N (Mulai → Selesai)', f: 'IF(AND(ISNUMBER(' + U + 'L{r}),ISNUMBER(' + U + 'M{r})),' + U + 'M{r}-' + U + 'L{r},"")', t: 'm' },
        { k: 'jeda', h: 'Jeda dari P/N sebelumnya (Selesai sebelumnya → Mulai)', f: 'IF(AND(ISNUMBER(' + U + 'L{r}),ISNUMBER(' + U + 'M{p}),' + U + 'N{r}<>"",' + U + 'N{r}=' + U + 'N{p}),' + U + 'L{r}-' + U + 'M{p},"")', t: 'm' },
        { k: 'pisau', h: 'Setting pisau (total)', f: 'IF(' + U + 'N{r}="","",SUMPRODUCT((' + SP + '$I$5:$I$404=' + U + 'N{r})*(' + SP + '$E$5:$E$404=' + U + 'E{r})*ISNUMBER(' + SP + '$G$5:$G$404)*ISNUMBER(' + SP + '$H$5:$H$404),' + SP + '$H$5:$H$404-' + SP + '$G$5:$G$404))', t: 'm' },
        { k: 'jmlPisau', h: 'Jumlah setting pisau', f: 'IF(' + U + 'N{r}="","",COUNTIFS(' + SP + '$I$5:$I$404,' + U + 'N{r},' + SP + '$E$5:$E$404,' + U + 'E{r}))' },
        { k: 'lain', h: 'Lain lain (jeda dikurangi setting pisau)', f: 'IF(AND(ISNUMBER(I{r}),ISNUMBER(J{r})),I{r}-J{r},"")', t: 'm' },
        { k: 'timbang', h: 'Durasi timbang (Timbang mulai → Timbang selesai)', f: 'IF(AND(ISNUMBER(' + U + 'J{r}),ISNUMBER(' + U + 'K{r})),' + U + 'K{r}-' + U + 'J{r},"")', t: 'm' },
        { k: 'kgMenit', h: 'kg per menit (kg / Durasi P/N)', f: 'IF(AND(ISNUMBER(G{r}),ISNUMBER(H{r})),IF(H{r}>0,G{r}/(H{r}*1440),""),"")', t: 'k' },
        { k: 'idBatch', h: 'ID Batch', f: ada(U, 'N') },
        { k: 'id', h: 'ID P/N', f: ada(U, 'O') }
      ]
    }
  };
})();
/*/RINCIAN*/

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
    for (const t of [TUJUAN.batch, TUJUAN.ukuran, TUJUAN.pisau]) {
      if (!ss.getSheetByName(t.sheet)) return out({ ok: false, error: 'Sheet "' + t.sheet + '" tidak ditemukan' });
    }
    for (const n of [RINCIAN.durasi.sheet, RINCIAN.pn.sheet]) {
      if (!ss.getSheetByName(n)) return out({ ok: false, error: 'Sheet "' + n + '" belum ada. Jalankan fungsi pasangRincian di Apps Script dulu.' });
    }
    const shB = ss.getSheetByName(TUJUAN.batch.sheet);
    const shU = ss.getSheetByName(TUJUAN.ukuran.sheet);
    const shP = ss.getSheetByName(TUJUAN.pisau.sheet);
    const salah = cekSusunan(shB, shU, shP);
    if (salah) return out({ ok: false, error: salah });
    if (d.action === 'ping') return out({ ok: true });

    if (d.action === 'delete') {
      hapusBlok(shB, TUJUAN.batch, d.sid);
      hapusBlok(shU, TUJUAN.ukuran, d.sid);
      hapusBlok(shP, TUJUAN.pisau, d.sid);
      return out({ ok: true });
    }

    if (d.action === 'upsert') {
      const batch = (d.rows || []).map(r => ({ id: r.key, nilai: ubahBatch(r.values), manual: r.manual || [] }));
      const ukuran = (d.sizes || []).map(r => { const u = ukuranBaru(r); return { id: r.key, idBatch: r.batchKey, nilai: ubahUkuran(u.values), manual: u.manual }; });
      const pisau = (d.knives || []).map(r => ({ id: r.key, idBatch: r.batchKey, nilai: ubahPisau(r.values) }));
      // Cek muat dulu di ketiga sheet sebelum menulis apa pun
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

// Pastikan kolom sheet sesuai versi ini sebelum menulis, supaya data tidak masuk ke kolom yang salah
function cekSusunan(shB, shU, shP) {
  const cek = [[shB, 4, TUJUAN.batch.kolomId, 'ID Batch'], [shU, 4, 8, 'kg'], [shU, 4, TUJUAN.ukuran.kolomIdBatch, 'ID Batch'], [shU, 4, TUJUAN.ukuran.kolomId, 'ID P/N'], [shP, 4, TUJUAN.pisau.kolomIdBatch, 'ID Batch']];
  for (const [sh, r, c, isi] of cek) {
    const v = String(sh.getRange(r, c).getValue()).trim();
    if (v !== isi) return 'Susunan sheet ' + sh.getName() + ' belum sesuai versi ini (' + hurufKolom(c) + r + ' berisi "' + v + '", seharusnya "' + isi + '"). Jalankan fungsi pasangKg di Apps Script.';
  }
  return '';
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

// Ukuran PN: 0 Tanggal, 1 Line, 2 Tipe, 3 Batch, 4 P/N ke, 5 Tebal, 6 Lebar, 7 kg, 8 Proses,
// 9 Timbang mulai, 10 Timbang selesai, 11 Mulai, 12 Selesai
function ubahUkuran(v) {
  return v.map((x, j) => {
    if (x === '' || x === null || x === undefined) return '';
    if (j === 0) return serialTanggal(x);
    if (j >= 3 && j <= 7) return angka(x);
    if (j >= 9 && j <= 12) { const p = String(x).split(':').map(Number); return (p[0] * 3600 + p[1] * 60 + (p[2] || 0)) / 86400; }
    return typeof x === 'string' ? teks(x) : x;
  });
}
// Aplikasi versi lama mengirim 10 kolom tanpa kg dan jam timbang: disusun ke 13 kolom
function ukuranBaru(r) {
  const v = r.values || [];
  if (v.length !== 10) return { values: v, manual: r.manual || [] };
  return { values: [v[0], v[1], v[2], v[3], v[4], v[5], v[6], '', v[7], '', '', v[8], v[9]], manual: (r.manual || []).map(j => j + 3) };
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

// Baris terakhir yang boleh diisi: sampai baris terakhir rumus di sheet rincian, atau batas tetap
function barisTerakhir(t) {
  if (t.batas.baris) return t.batas.baris;
  const sh = SpreadsheetApp.getActive().getSheetByName(t.batas.sheet);
  const n = sh.getMaxRows() - t.barisAwal + 1;
  const f = sh.getRange(t.barisAwal, t.batas.kolom, n, 1).getFormulas();
  for (let i = f.length - 1; i >= 0; i--) if (f[i][0]) return t.barisAwal + i;
  return t.barisAwal - 1;
}

function bacaIsi(sh, t) {
  const akhir = Math.max(barisTerakhir(t), sh.getLastRow(), t.barisAwal);
  const h = akhir - t.barisAwal + 1;
  const data = sh.getRange(t.barisAwal, 1, h, t.jmlKolom).getValues();
  const ids = sh.getRange(t.barisAwal, t.kolomId, h, 1).getValues().map(r => String(r[0] || ''));
  return { h, data, ids };
}

function terisi(isi, i) {
  if (i >= isi.h) return false;
  return isi.ids[i] !== '' || isi.data[i].some(v => v !== '' && v !== null);
}

// Kuning tanda manual dikembalikan ke warna sel isian, warna lain dibiarkan
function bersihkanKuning(sh, r0, n, kol) {
  const rg = sh.getRange(r0, 1, n, kol);
  const bg = rg.getBackgrounds();
  let ubah = false;
  const baru = bg.map(r => r.map(c => {
    if (String(c).toLowerCase() === WARNA_MANUAL) { ubah = true; return WARNA_ISIAN; }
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

  const batas = barisTerakhir(t);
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
    const asal = t.batas.sheet ? 'rumus di sheet ' + t.batas.sheet + ' hanya sampai baris ' + batas : 'batasnya baris ' + batas;
    return { ok: false, error: 'Sheet ' + t.sheet + ' penuh: data butuh sampai baris ' + barisAkhir + ', ' + asal + '. Buat file baru atau perpanjang rumusnya.' };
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
  // Tandai jam manual dengan kuning, sisa kuning lama di blok ini dikembalikan ke warna isian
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
    if (!man && kuning) { ubah = true; return WARNA_ISIAN; }
    return c;
  }));
  if (ubah || ada) rg.setBackgrounds(baru);
}

/* ---------- pasang sheet rincian (sekali jalan) ---------- */

// Huruf kolom dari nomor (1 = A)
function hurufKolom(n) {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = (n - m - 1) / 26; }
  return s;
}
function kolomRincian(bagian, k) {
  const i = RINCIAN[bagian].kolom.findIndex(c => c.k === k);
  if (i < 0) throw new Error('Kolom ' + k + ' tidak ada');
  return hurufKolom(i + 1);
}

// Kolom durasi lama di Input Data dan penggantinya di Rincian Durasi
const PINDAH_HASIL = { AD: 'kneader', AE: 'transfer', AF: 'nyangkut', AG: 'om', AH: 'cal', AI: 'sl', AJ: 'off', AK: 'jarak', AL: 'jarakTipe', AM: 'kgPrev', AN: 'sirine' };

/** Ganti rujukan 'Input Data'!$AD$5:$AD$204 dan sejenisnya ke kolom yang sama di Rincian Durasi. */
function ubahRumusHasil(f) {
  return String(f).replace(/'Input Data'!(\$?)(A[D-N])(\$?)(\d+)(?::(\$?)(A[D-N])(\$?)(\d+))?/g, (m, a1, c1, b1, r1, a2, c2, b2, r2) => {
    const s = "'" + RINCIAN.durasi.sheet + "'!" + a1 + kolomRincian('durasi', PINDAH_HASIL[c1]) + b1 + r1;
    return c2 ? s + ':' + a2 + kolomRincian('durasi', PINDAH_HASIL[c2]) + b2 + r2 : s;
  });
}

// Tulis judul, rumus, format, dan lebar kolom sheet rincian dari daftar RINCIAN
function tulisRincian(sh, bagian) {
  const R = RINCIAN[bagian];
  const n = R.kolom.length, baris = R.akhir - R.awal + 1;
  if (sh.getMaxColumns() < n) sh.insertColumnsAfter(sh.getMaxColumns(), n - sh.getMaxColumns());
  if (sh.getMaxRows() < R.akhir) sh.insertRowsAfter(sh.getMaxRows(), R.akhir - sh.getMaxRows());
  sh.getRange(1, 1).setValue(R.catatan);
  sh.getRange(4, 1, 1, n).setValues([R.kolom.map(c => c.h)]).setFontWeight('bold').setBackground('#d9e1f2').setWrap(true).setVerticalAlignment('top');
  const rumus = [];
  for (let r = R.awal; r <= R.akhir; r++) {
    rumus.push(R.kolom.map(c => '=' + c.f.replace(/\{r\}/g, r).replace(/\{p\}/g, r - 1)));
  }
  sh.getRange(R.awal, 1, baris, n).setFormulas(rumus).setBackground('#ededed');
  R.kolom.forEach((c, j) => {
    const fmt = c.t === 'd' ? 'dd/mm/yyyy' : c.t === 'm' ? '[m]:ss' : c.t === 'k' ? '0.0' : 'General';
    sh.getRange(R.awal, j + 1, baris, 1).setNumberFormat(fmt);
    sh.setColumnWidth(j + 1, c.t === 'm' ? 120 : c.k === 'id' || c.k === 'idBatch' ? 220 : 90);
  });
  sh.setFrozenRows(4);
}

function isiSheetRincian(ss, bagian, sebelum) {
  const sh = ss.insertSheet(RINCIAN[bagian].sheet, sebelum);
  tulisRincian(sh, bagian);
  return sh;
}

/**
 * Jalankan sekali dari editor Apps Script untuk pindah dari versi lama.
 * Memindahkan semua rumus dari Input Data, Ukuran PN, dan Setting Pisau ke
 * sheet Rincian Durasi dan Rincian PN. Data mentah tidak disentuh.
 */
function pasangRincian() {
  const ss = SpreadsheetApp.getActive();
  if (ss.getSheetByName(RINCIAN.durasi.sheet) || ss.getSheetByName(RINCIAN.pn.sheet)) {
    throw new Error('Sheet rincian sudah ada, tidak ada yang diubah.');
  }
  const shB = ss.getSheetByName('Input Data'), shU = ss.getSheetByName('Ukuran PN'), shP = ss.getSheetByName('Setting Pisau'), shH = ss.getSheetByName('Hasil');
  if (!shB || !shU || !shP) throw new Error('Sheet Input Data, Ukuran PN, atau Setting Pisau tidak ditemukan.');
  const cek = (sh, a1, isi) => {
    const v = String(sh.getRange(a1).getValue()).trim();
    if (v !== isi) throw new Error('Susunan ' + sh.getName() + ' tidak sesuai: ' + a1 + ' berisi "' + v + '", seharusnya "' + isi + '". Tidak ada yang diubah.');
  };
  cek(shB, 'AD4', 'Durasi Kneader (mnt:dtk)');
  cek(shB, 'AN4', 'Selisih Loading dan Sirine (mnt:dtk)');
  cek(shB, 'AO4', 'ID App');
  cek(shU, 'K4', 'Durasi P/N (mnt:dtk)');
  cek(shU, 'S4', 'ID Batch');
  cek(shU, 'T4', 'ID App');
  cek(shP, 'I4', 'Durasi (mnt:dtk)');
  cek(shP, 'J4', 'ID Batch');

  // 1. Simpan rumus Hasil yang baru sebelum kolom lama dihapus
  const ubahH = [];
  if (shH) {
    const rg = shH.getDataRange(), f = rg.getFormulas();
    f.forEach((row, i) => row.forEach((x, j) => {
      if (x && x.indexOf("'Input Data'!") >= 0) {
        const y = ubahRumusHasil(x);
        if (y !== x) ubahH.push([i + 1, j + 1, y]);
      }
    }));
  }
  // 2. Hapus kolom rumus lama. Kolom ID ikut bergeser ke kiri.
  shP.deleteColumns(9, 1);
  shU.deleteColumns(11, 8);
  shB.deleteColumns(30, 11);
  shB.getRange('AD4').setValue('ID Batch');
  shP.getRange('J4').setValue('ID Setting');
  // Kolom kg dan jam timbang di Ukuran PN, sama dengan hasil pasangKg. ID Batch dan ID P/N jadi kolom N dan O.
  shU.insertColumnsBefore(8, 1);
  shU.insertColumnsAfter(9, 2);
  shU.getRange('O4').setValue('ID P/N');
  shU.getRange('H4').setValue('kg');
  shU.getRange('J4').setValue('Timbang mulai');
  shU.getRange('K4').setValue('Timbang selesai');
  shU.getRange(5, 8, 400, 1).setNumberFormat('General').setBackground(WARNA_ISIAN);
  shU.getRange(5, 10, 400, 2).setNumberFormat('hh:mm:ss').setBackground(WARNA_ISIAN);
  // 3. Sheet rincian
  // getIndex dimulai dari 1, insertSheet dari 0: jadi sheet baru masuk tepat setelah Setting Pisau
  isiSheetRincian(ss, 'pn', shP.getIndex());
  isiSheetRincian(ss, 'durasi', shP.getIndex());
  // 4. Hasil mengambil dari Rincian Durasi
  ubahH.forEach(([r, c, y]) => shH.getRange(r, c).setFormula(y));
  // 5. Keterangan
  shB.getRange('A1').setValue('Diisi otomatis oleh aplikasi, satu baris untuk satu batch kneader. Sel kuning terang adalah jam yang diisi manual. Durasi ada di sheet Rincian Durasi, baris yang sama.');
  shU.getRange('A1').setValue(CATATAN_UKURAN);
  shP.getRange('A1').setValue('Satu baris untuk satu kali setting pisau, diisi otomatis oleh aplikasi. Untuk P/N ke menunjukkan P/N yang akan diproses setelah setting. Durasinya dijumlah per P/N di sheet Rincian PN.');
  const shG = ss.getSheetByName('Panduan');
  if (shG) {
    const ganti = (a1, lama, baru) => { if (String(shG.getRange(a1).getValue()) === lama) shG.getRange(a1).setValue(baru); };
    ganti('B11', 'Template untuk memasukkan data per batch. Durasi dihitung otomatis', 'Data mentah per batch dari aplikasi: jam tiap titik, catatan, dan ID Batch');
    ganti('B12', 'Satu baris per P/N: ukuran, jam mulai dan selesai, durasi P/N, jeda antar P/N, dan durasi batch-nya', 'Data mentah per P/N: ukuran, jam mulai dan selesai, ID Batch, dan ID P/N');
    ganti('B13', 'Satu baris per kali setting pisau sleeting: untuk P/N ke berapa, ukuran, mulai, selesai, dan durasinya', 'Data mentah per kali setting pisau: untuk P/N ke berapa, ukuran, mulai, selesai, dan ID Batch');
    ganti('B14', 'Ringkasan per tipe dan per line, dihitung otomatis dari Input Data', 'Ringkasan per tipe dan per line, dihitung otomatis dari Rincian Durasi');
  }
  const pesan = 'Selesai: ' + ubahH.length + ' rumus Hasil dipindah ke Rincian Durasi.';
  console.log(pesan);
  return pesan;
}

/**
 * Jalankan sekali dari editor Apps Script setelah pasangRincian, untuk menambah kg per P/N dan jam timbang.
 * Ukuran PN dapat kolom kg (H), Timbang mulai (J), dan Timbang selesai (K). Kolom di kanannya bergeser.
 * Rincian Durasi dapat kolom Penimbangan (total), rujukan di sheet Hasil ikut bergeser otomatis.
 * Rincian PN ditulis ulang. Data mentah tidak disentuh.
 */
function pasangKg() {
  const ss = SpreadsheetApp.getActive();
  const shU = ss.getSheetByName('Ukuran PN'), shD = ss.getSheetByName(RINCIAN.durasi.sheet), shR = ss.getSheetByName(RINCIAN.pn.sheet);
  if (!shU || !shD || !shR) throw new Error('Sheet Ukuran PN, Rincian Durasi, atau Rincian PN tidak ditemukan. Jalankan pasangRincian dulu.');
  if (String(shU.getRange('H4').getValue()).trim() === 'kg') throw new Error('Kolom kg sudah ada, tidak ada yang diubah.');
  const cek = (sh, a1, isi) => {
    const v = String(sh.getRange(a1).getValue()).trim();
    if (v !== isi) throw new Error('Susunan ' + sh.getName() + ' tidak sesuai: ' + a1 + ' berisi "' + v + '", seharusnya "' + isi + '". Tidak ada yang diubah.');
  };
  cek(shU, 'H4', 'Proses');
  cek(shU, 'K4', 'ID Batch');
  cek(shU, 'L4', 'ID P/N');
  cek(shD, 'AE4', 'Lain lain (jalan, dsb)');
  cek(shD, 'AF4', 'Batch off sampai packing total (W → AA)');
  // 1. Kolom baru. Semua perubahan susunan dulu, baru isi.
  shU.insertColumnsBefore(8, 1);
  shU.insertColumnsAfter(9, 2);
  shD.insertColumnsAfter(31, 1);
  // 2. Judul dan format kolom baru di Ukuran PN
  shU.getRange('H4').setValue('kg');
  shU.getRange('J4').setValue('Timbang mulai');
  shU.getRange('K4').setValue('Timbang selesai');
  shU.getRange(5, 8, 400, 1).setNumberFormat('General').setBackground(WARNA_ISIAN);
  shU.getRange(5, 10, 400, 2).setNumberFormat('hh:mm:ss').setBackground(WARNA_ISIAN);
  // 3. Rumus rincian ditulis ulang sesuai susunan baru
  tulisRincian(shR, 'pn');
  tulisRincian(shD, 'durasi');
  shU.getRange('A1').setValue(CATATAN_UKURAN);
  const pesan = 'Selesai: kolom kg dan jam timbang dipasang.';
  console.log(pesan);
  return pesan;
}

