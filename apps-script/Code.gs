/**
 * Penerima data aplikasi Pencatat cycle time.
 * Tempel file ini di Apps Script milik Google Sheets template time study,
 * ganti KODE_RAHASIA, lalu deploy sebagai Web App.
 *
 * Cara kerja:
 * Satu pengamatan di aplikasi = satu blok baris di setiap sheet tujuan.
 * Sheet input hanya berisi data mentah dari aplikasi, tanpa rumus:
 *   "Input Data": satu baris per batch kneader, kolom A sampai AD, ID Batch di kolom AE.
 *     Kolom AC "Tidak dihitung" berisi proses yang ditandai tidak dihitung di aplikasi,
 *     misalnya "Transfer, Jarak". Angkanya tetap ada di Rincian Durasi (berwarna merah),
 *     tapi tidak ikut dihitung di sheet Hasil.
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
 * Pindah dari versi yang sudah punya kolom kg per P/N tapi belum ada kolom Tidak dihitung:
 * 1. Tempel file ini, isi KODE_RAHASIA, simpan.
 * 2. Deploy, Manage deployments, edit, Version: New version, Deploy.
 *    Sampai langkah 3 selesai, versi ini menolak data (data tertahan aman di HP).
 * 3. Pilih fungsi pasangTidakDihitung di atas editor, pencet Run.
 *
 * Pindah dari versi dengan sheet rincian tapi belum ada kg per P/N: jalankan pasangKg lalu pasangTidakDihitung.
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
  batch: { sheet: 'Input Data', barisAwal: 5, jmlKolom: 30, kolomId: 31, pemisah: true, kolomTanggal: 2, batas: { sheet: 'Rincian Durasi', kolom: 8 } },
  ukuran: { sheet: 'Ukuran PN', barisAwal: 5, jmlKolom: 13, kolomIdBatch: 14, kolomId: 15, pemisah: false, kolomTanggal: 1, batas: { sheet: 'Rincian PN', kolom: 7 } },
  mb: { sheet: 'MB Input Data', barisAwal: 5, jmlKolom: 21, kolomId: 22, pemisah: true, kolomTanggal: 2, batas: { sheet: 'MB Rincian Durasi', kolom: 9 } },
  pisau: { sheet: 'Setting Pisau', barisAwal: 5, jmlKolom: 8, kolomIdBatch: 9, kolomId: 10, pemisah: false, kolomTanggal: 1, batas: { baris: 404 } }
};

// Kolom A sampai U sheet MB Input Data (masterbatch), sama persis dengan HEAD_MB di aplikasi. ID Batch di kolom V.
const KOLOM_MB = ['No', 'Tanggal', 'Sesi', 'Tipe', 'kg/batch', 'Target berat tumpukan (kg)', 'Awal type', 'Akhir type',
  'Batch Masuk', 'Timer Mulai', 'Timer Selesai', 'Mulai Potong', 'Masuk Anti Tack',
  'Lepas dari Roll', 'Masuk Cutting', 'Keluar Cutting',
  'Operator Selesai', 'Karet jatuh', 'Jam karet jatuh', 'Catatan', 'Tidak dihitung'];

/*RINCIAN*/
// Daftar kolom perhitungan. Sama persis dengan yang ada di aplikasi (index.html).
// {r} = baris ini, {p} = baris sebelumnya. t: d tanggal, m durasi menit:detik.
const RINCIAN = (function () {
  const I = "'Input Data'!", U = "'Ukuran PN'!", SP = "'Setting Pisau'!", RP = "'Rincian PN'!";
  const ada = (s, c) => 'IF(' + s + c + '{r}="","",' + s + c + '{r})';
  const sel = (a, b) => 'IF(AND(ISNUMBER(' + I + a + '{r}),ISNUMBER(' + I + b + '{r})),' + I + b + '{r}-' + I + a + '{r},"")';
  const M = "'MB Input Data'!";
  const selM = (a, b) => 'IF(AND(ISNUMBER(' + M + a + '{r}),ISNUMBER(' + M + b + '{r})),' + M + b + '{r}-' + M + a + '{r},"")';
  const pn = c => 'IF(' + I + 'AE{r}="","",IF(COUNTIFS(' + RP + '$O$5:$O$404,' + I + 'AE{r},' + RP + '$' + c + '$5:$' + c + '$404,">=0")=0,"",SUMIFS(' + RP + '$' + c + '$5:$' + c + '$404,' + RP + '$O$5:$O$404,' + I + 'AE{r})))';
  return {
    durasi: {
      sheet: 'Rincian Durasi', sumber: 'Input Data', awal: 5, akhir: 204,
      catatan: 'Satu baris untuk satu batch, nomor barisnya sama dengan Input Data. Semua kolom berisi rumus, jangan diisi tangan. Huruf di judul kolom adalah kolom jam di Input Data, misalnya J = Loading. Angka berwarna merah tidak dihitung (lihat kolom Tidak dihitung).',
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
        { k: 'jarak', h: 'Jarak antar batch (J Loading batch ini dikurangi J batch sebelumnya)', f: 'IF(AND(ISNUMBER(' + I + 'J{r}),ISNUMBER(' + I + 'J{p}),' + I + 'B{r}=' + I + 'B{p},' + I + 'C{r}=' + I + 'C{p},' + I + 'D{r}=' + I + 'D{p}),' + I + 'J{r}-' + I + 'J{p},"")', t: 'm', g: 'Cycle line' },
        { k: 'jarakTipe', h: 'Jarak antar batch tipe sama', f: 'IF(AND(ISNUMBER(AJ{r}),' + I + 'E{r}=' + I + 'E{p}),AJ{r},"")', t: 'm', g: 'Cycle line' },
        { k: 'kgPrev', h: 'kg batch sebelumnya', f: 'IF(ISNUMBER(AJ{r}),' + I + 'F{p},"")', g: 'Cycle line' },
        { k: 'sirine', h: 'Selisih Loading dan Sirine (I → J)', f: sel('I', 'J'), t: 'm' },
        { k: 'id', h: 'ID Batch', f: ada(I, 'AE') },
        { k: 'tidak', h: 'Tidak dihitung', f: ada(I, 'AC') }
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
    },
    mb: {
      sheet: 'MB Rincian Durasi', sumber: 'MB Input Data', awal: 5, akhir: 204,
      catatan: 'Masterbatch, satu baris untuk satu batch yang masuk open mill, nomor barisnya sama dengan MB Input Data. Semua kolom berisi rumus, jangan diisi tangan. Durasi dalam menit:detik.',
      kolom: [
        { k: 'no', h: 'No', f: ada(M, 'A') },
        { k: 'tgl', h: 'Tanggal', f: ada(M, 'B'), t: 'd' },
        { k: 'sesi', h: 'Sesi', f: ada(M, 'C') },
        { k: 'tipe', h: 'Tipe', f: ada(M, 'D') },
        { k: 'kg', h: 'kg/batch', f: ada(M, 'E') },
        { k: 'target', h: 'Target berat tumpukan (kg)', f: ada(M, 'F') },
        { k: 'awal', h: 'Awal type', f: ada(M, 'G') },
        { k: 'akhir', h: 'Akhir type', f: ada(M, 'H') },
        { k: 'om', h: 'Open Mill total (I → N)', f: selM('I', 'N'), t: 'm', g: 'Open Mill' },
        { k: 'omKePotong', h: 'Batch masuk sampai mulai potong (I → L)', f: selM('I', 'L'), t: 'm', g: 'Open Mill' },
        { k: 'omTimer', h: 'Batch masuk sampai timer mulai (I → J)', f: selM('I', 'J'), t: 'm', g: 'Open Mill' },
        { k: 'timer', h: 'Timer (J → K)', f: selM('J', 'K'), t: 'm', g: 'Open Mill' },
        { k: 'omPotong', h: 'Timer selesai sampai mulai potong (K → L)', f: selM('K', 'L'), t: 'm', g: 'Open Mill' },
        { k: 'omAnti', h: 'Mulai potong sampai masuk anti tack (L → M)', f: selM('L', 'M'), t: 'm', g: 'Open Mill' },
        { k: 'omSisa', h: 'Masuk anti tack sampai lepas dari roll (M → N)', f: selM('M', 'N'), t: 'm', g: 'Open Mill' },
        { k: 'conv', h: 'Conveyor (M → O)', f: selM('M', 'O'), t: 'm', g: 'Conveyor' },
        { k: 'cut', h: 'Cutting dan timbang total (O → Q)', f: selM('O', 'Q'), t: 'm', g: 'Cutting dan timbang' },
        { k: 'mesin', h: 'Mesin cutting (O → P)', f: selM('O', 'P'), t: 'm', g: 'Cutting dan timbang' },
        { k: 'opr', h: 'Operator setelah mesin selesai (P → Q)', f: selM('P', 'Q'), t: 'm', g: 'Cutting dan timbang' },
        { k: 'cycle', h: 'Cycle line (I batch ini dikurangi I batch sebelumnya, bukan awal type)', f: 'IF(AND(ISNUMBER(' + M + 'I{r}),ISNUMBER(' + M + 'I{p}),' + M + 'G{r}=""),' + M + 'I{r}-' + M + 'I{p},"")', t: 'm', g: 'Cycle line' },
        { k: 'omTunggu', h: 'Open mill menunggu batch (I batch ini dikurangi N batch sebelumnya)', f: 'IF(AND(ISNUMBER(' + M + 'I{r}),ISNUMBER(' + M + 'N{p}),' + M + 'G{r}=""),' + M + 'I{r}-' + M + 'N{p},"")', t: 'm', g: 'Cycle line' },
        { k: 'cutTunggu', h: 'Cutting menunggu karet (O batch ini dikurangi Q batch sebelumnya)', f: 'IF(AND(ISNUMBER(' + M + 'O{r}),ISNUMBER(' + M + 'Q{p})),' + M + 'O{r}-' + M + 'Q{p},"")', t: 'm', g: 'Cycle line' },
        { k: 'karet', h: 'Karet jatuh (kali)', f: ada(M, 'R') },
        { k: 'id', h: 'ID Batch', f: ada(M, 'V') },
        { k: 'tidak', h: 'Tidak dihitung', f: ada(M, 'U') }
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
    // Masterbatch punya sheet sendiri, sheet compound tidak disentuh
    if (d.action === 'upsertMB') {
      const shM = ss.getSheetByName(TUJUAN.mb.sheet);
      if (!shM || !ss.getSheetByName(RINCIAN.mb.sheet)) return out({ ok: false, error: 'Sheet masterbatch belum ada. Jalankan fungsi pasangMasterbatch di Apps Script.' });
      const salahM = cekSusunanMB(shM);
      if (salahM) return out({ ok: false, error: salahM });
      const mb = (d.rows || []).map(r => ({ id: r.key, nilai: ubahMB(r.values), manual: r.manual || [] }));
      const rM = rencana(shM, TUJUAN.mb, d.sid, mb.length);
      if (!rM.ok) return out(rM);
      tulis(shM, TUJUAN.mb, d.sid, rM, mb);
      return out({ ok: true, baris: rM.r0, jumlah: mb.length });
    }
    if (d.action === 'delete') {
      const shM = ss.getSheetByName(TUJUAN.mb.sheet);
      if (shM && !cekSusunanMB(shM)) hapusBlok(shM, TUJUAN.mb, d.sid);
    }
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
      const batch = (d.rows || []).map(r => ({ id: r.key, nilai: ubahBatch(batchBaru(r.values)), manual: r.manual || [] }));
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
  const cek = [[shB, 4, TUJUAN.batch.kolomId, 'ID Batch'], [shB, 4, 29, 'Tidak dihitung'], [shU, 4, 8, 'kg'], [shU, 4, TUJUAN.ukuran.kolomIdBatch, 'ID Batch'], [shU, 4, TUJUAN.ukuran.kolomId, 'ID P/N'], [shP, 4, TUJUAN.pisau.kolomIdBatch, 'ID Batch']];
  for (const [sh, r, c, isi] of cek) {
    const v = String(sh.getRange(r, c).getValue()).trim();
    if (v !== isi) return 'Susunan sheet ' + sh.getName() + ' belum sesuai versi ini (' + hurufKolom(c) + r + ' berisi "' + v + '", seharusnya "' + isi + '"). Jalankan fungsi ' + (hurufKolom(c) + r === 'AC4' || sh.getName() === 'Input Data' ? 'pasangTidakDihitung' : 'pasangKg') + ' di Apps Script.';
  }
  return '';
}

function cekSusunanMB(sh) {
  const cek = [[4, TUJUAN.mb.kolomId, 'ID Batch'], [4, 21, 'Tidak dihitung'], [4, 9, 'Batch Masuk']];
  for (const [r, c, isi] of cek) {
    const v = String(sh.getRange(r, c).getValue()).trim();
    if (v !== isi) return 'Susunan sheet ' + sh.getName() + ' belum sesuai versi ini (' + hurufKolom(c) + r + ' berisi "' + v + '", seharusnya "' + isi + '").';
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
// 8 sampai 26 jam titik pengamatan, 27 Catatan, 28 Tidak dihitung, 29 Jumlah Setting Pisau
function ubahBatch(v) {
  return v.map((x, j) => {
    if (x === '' || x === null || x === undefined) return '';
    if (j === 1) return serialTanggal(x);
    if (j === 0 || j === 5 || j === 6 || j === 29) return angka(x);
    if (j >= 8 && j <= 26) { const p = String(x).split(':').map(Number); return (p[0] * 3600 + p[1] * 60 + (p[2] || 0)) / 86400; }
    return typeof x === 'string' ? teks(x) : x;
  });
}

// MB Input Data: 0 No, 1 Tanggal, 4 kg/batch, 5 Target, 8 sampai 16 jam titik, 17 Karet jatuh
function ubahMB(v) {
  return (v || []).map((x, j) => {
    if (x === '' || x === null || x === undefined) return '';
    if (j === 1) return serialTanggal(x);
    if (j === 0 || j === 4 || j === 5 || j === 17) return angka(x);
    if (j >= 8 && j <= 16) { const p = String(x).split(':').map(Number); return (p[0] * 3600 + p[1] * 60 + (p[2] || 0)) / 86400; }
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
// Aplikasi versi lama mengirim 29 kolom tanpa Tidak dihitung: disisipkan kolom kosong
function batchBaru(v) {
  v = v || [];
  return v.length === 29 ? v.slice(0, 28).concat([''], v.slice(28)) : v;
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
  shP.getRange('J4').setValue('ID Setting');
  // Kolom Tidak dihitung setelah Catatan, sama dengan hasil pasangTidakDihitung. ID Batch jadi kolom AE.
  shB.insertColumnsAfter(28, 1);
  shB.getRange('AC4').setValue('Tidak dihitung');
  shB.getRange('AE4').setValue('ID Batch');
  shB.getRange(5, 29, 200, 1).setNumberFormat('General').setBackground(WARNA_ISIAN);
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
  // 4. Hasil mengambil dari Rincian Durasi, tanpa angka yang ditandai tidak dihitung
  pasangWarnaTidak(ss.getSheetByName(RINCIAN.durasi.sheet));
  ubahH.forEach(([r, c, y]) => shH.getRange(r, c).setFormula(tambahTanda(y)));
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

/* ---------- tidak dihitung ---------- */

// Kata di kolom Tidak dihitung untuk tiap kelompok kolom Rincian Durasi
const TANDA_GRUP = { 'Kneader': ['Kneader'], 'Transfer': ['Transfer'], 'Open Mill': ['Open Mill'], 'Callender': ['Callender'], 'Sleeting': ['Sleeting'], 'Per P/N': ['Callender', 'Sleeting'], 'Batch off sampai packing': ['Packing'], 'Cycle line': ['Jarak'] };
function tandaKolom(c) {
  if (c.k === 'sirine') return ['Kneader'];
  return TANDA_GRUP[c.g] || [];
}
const WARNA_TIDAK = '#f8cbad';

// Warna merah otomatis untuk angka yang ditandai tidak dihitung
function pasangWarnaTidak(sh) {
  const R = RINCIAN.durasi, tid = kolomRincian('durasi', 'tidak'), n = R.akhir - R.awal + 1;
  const kata = {};
  R.kolom.forEach((c, j) => tandaKolom(c).forEach(t => { (kata[t] = kata[t] || []).push(j + 1); }));
  const aturan = sh.getConditionalFormatRules().filter(a => !a.getBooleanCondition || !a.getBooleanCondition() || String((a.getBooleanCondition().getCriteriaValues() || [])[0] || '').indexOf('$' + tid + R.awal + ')') < 0);
  Object.keys(kata).forEach(t => {
    aturan.push(SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=ISNUMBER(SEARCH("' + t + '",$' + tid + R.awal + '))')
      .setBackground(WARNA_TIDAK)
      .setRanges(kata[t].map(j => sh.getRange(R.awal, j, n, 1)))
      .build());
  });
  sh.setConditionalFormatRules(aturan);
}

/** Tambahkan syarat "tidak ditandai" ke rumus Hasil yang mengambil dari Rincian Durasi. */
function tambahTanda(f) {
  f = String(f);
  if (f.indexOf('SEARCH(') >= 0) return f;
  const R = RINCIAN.durasi, tid = kolomRincian('durasi', 'tidak');
  const kunci = {};
  R.kolom.forEach((c, j) => { kunci[hurufKolom(j + 1)] = c; });
  const rentang = n => "'" + R.sheet + "'!$" + tid + '$' + R.awal + ':$' + tid + '$' + n;
  const satu = h => { const c = kunci[h], t = c ? tandaKolom(c) : []; return t.length === 1 ? t[0] : null; };
  f = f.replace(/ISNUMBER\('Rincian Durasi'!\$([A-Z]+)\$\d+:\$\1\$(\d+)\)/g, (m, h, n) => {
    const t = satu(h);
    return t ? m + '*ISERROR(SEARCH("' + t + '",' + rentang(n) + '))' : m;
  });
  f = f.replace(/SUMIFS\('Rincian Durasi'!\$([A-Z]+)\$\d+:\$\1\$(\d+)((?:,[^,()]+,[^,()]+)*)\)/g, (m, h, n, sisa) => {
    const t = satu(h);
    return t ? m.slice(0, -1) + ',' + rentang(n) + ',"<>*' + t + '*")' : m;
  });
  return f;
}

/**
 * Jalankan sekali dari editor Apps Script setelah pasangKg.
 * Input Data dapat kolom Tidak dihitung (AC) setelah Catatan, kolom di kanannya bergeser.
 * Rincian Durasi ditulis ulang: Jarak antar batch dari Loading ke Loading, kolom Tidak dihitung,
 * dan warna merah. Rumus Hasil tidak menghitung angka yang ditandai. Data mentah tidak disentuh.
 */
function pasangTidakDihitung() {
  const ss = SpreadsheetApp.getActive();
  const shB = ss.getSheetByName('Input Data'), shD = ss.getSheetByName(RINCIAN.durasi.sheet), shH = ss.getSheetByName('Hasil');
  if (!shB || !shD) throw new Error('Sheet Input Data atau Rincian Durasi tidak ditemukan.');
  if (String(shB.getRange('AC4').getValue()).trim() === 'Tidak dihitung') throw new Error('Kolom Tidak dihitung sudah ada, tidak ada yang diubah.');
  const cek = (sh, a1, isi) => {
    const v = String(sh.getRange(a1).getValue()).trim();
    if (v !== isi) throw new Error('Susunan ' + sh.getName() + ' tidak sesuai: ' + a1 + ' berisi "' + v + '", seharusnya "' + isi + '". Tidak ada yang diubah.');
  };
  cek(shB, 'AB4', 'Catatan');
  cek(shB, 'AC4', 'Jumlah Setting Pisau');
  cek(shB, 'AD4', 'ID Batch');
  cek(shD, 'AN4', 'ID Batch');
  // 1. Simpan rumus Hasil yang baru
  const ubahH = [];
  if (shH) {
    shH.getDataRange().getFormulas().forEach((row, i) => row.forEach((x, j) => {
      if (x && x.indexOf("'Rincian Durasi'!") >= 0) { const y = tambahTanda(x); if (y !== x) ubahH.push([i + 1, j + 1, y]); }
    }));
  }
  // 2. Kolom baru di Input Data
  shB.insertColumnsAfter(28, 1);
  shB.getRange('AC4').setValue('Tidak dihitung');
  shB.getRange(5, 29, 200, 1).setNumberFormat('General').setBackground(WARNA_ISIAN);
  // 3. Rincian Durasi ditulis ulang, lalu warna merah
  tulisRincian(shD, 'durasi');
  pasangWarnaTidak(shD);
  // 4. Hasil
  ubahH.forEach(([r, c, y]) => shH.getRange(r, c).setFormula(y));
  // 5. Panduan
  const ganti = (n, a1, lama, baru) => { const sh = ss.getSheetByName(n); if (sh && String(sh.getRange(a1).getValue()) === lama) sh.getRange(a1).setValue(baru); };
  ganti('2 Titik Pengamatan', 'D13', 'Awal Durasi Kneader', 'Awal Durasi Kneader, Jarak antar Batch');
  ganti('2 Titik Pengamatan', 'D18', 'Akhir Durasi Karet Nyangkut, awal Durasi Open Mill, Jarak antar Batch', 'Akhir Durasi Karet Nyangkut, awal Durasi Open Mill');
  ganti('4 Olah Data', 'B12', 'Masuk Open Mill batch ini dikurangi Masuk Open Mill batch sebelumnya, hanya kalau Tanggal, Sesi, dan Line sama', 'Loading batch ini dikurangi Loading batch sebelumnya, hanya kalau Tanggal, Sesi, dan Line sama');
  shB.getRange('A1').setValue('Diisi otomatis oleh aplikasi, satu baris untuk satu batch kneader. Sel kuning terang adalah jam yang diisi manual. Kolom Tidak dihitung berisi proses yang tidak ikut dihitung. Durasi ada di sheet Rincian Durasi, baris yang sama.');
  const pesan = 'Selesai: kolom Tidak dihitung dipasang, ' + ubahH.length + ' rumus Hasil disesuaikan.';
  console.log(pesan);
  return pesan;
}

/* ---------- sheet Hasil ---------- */

/**
 * Jalankan dari editor Apps Script untuk menyusun ulang sheet Hasil.
 * Line dan Tipe terisi otomatis dari Input Data. Tabel Per tipe memanjang ke bawah (100 baris),
 * tabel Per line ada di sebelah kanannya dengan jeda 3 kolom, keterangan di atas.
 * Angka dihitung dengan rumus yang sama seperti sebelumnya: median, dan angka yang ditandai tidak dihitung dilewati.
 * Jam kerja efektif per hari yang sudah diisi tetap dipakai. Data di sheet lain tidak disentuh.
 */
const HASIL = { baris: 100, mulai: 14, kolomLine: 18 };
function pasangHasil() {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName('Hasil') || ss.insertSheet('Hasil');
  if (!ss.getSheetByName(RINCIAN.durasi.sheet)) throw new Error('Sheet Rincian Durasi belum ada. Jalankan pasangRincian dulu.');
  // Jam kerja per hari: ambil dari susunan lama atau baru
  let jam = 8;
  [['A4', 'C4']].forEach(([l, v]) => { if (String(sh.getRange(l).getValue()).indexOf('Jam kerja') === 0 && Number(sh.getRange(v).getValue()) > 0) jam = Number(sh.getRange(v).getValue()); });
  const R = RINCIAN.durasi, a = HASIL.mulai, z = HASIL.mulai + HASIL.baris - 1;
  const ID = "'Input Data'!", RD = "'" + R.sheet + "'!";
  const rg = (q, h) => q + '$' + h + '$5:$' + h + '$204';
  const tid = rg(RD, kolomRincian('durasi', 'tidak'));
  const med = (k, r) => {
    const col = rg(RD, kolomRincian('durasi', k)), tok = tandaKolom(R.kolom.find(c => c.k === k))[0];
    return '=IF($A' + r + '="","",ARRAYFORMULA(IFERROR(MEDIAN(IF((' + rg(ID, 'D') + '=$A' + r + ')*(' + rg(ID, 'E') + '=$B' + r + ')*ISNUMBER(' + col + ')' +
      (tok ? '*ISERROR(SEARCH("' + tok + '",' + tid + '))' : '') + ',' + col + ')),"")))';
  };
  const kolom = [
    ['Line', null], ['Tipe', null],
    ['kg/batch', r => '=IF($A' + r + '="","",IFERROR(AVERAGEIFS(' + rg(ID, 'F') + ',' + rg(ID, 'D') + ',$A' + r + ',' + rg(ID, 'E') + ',$B' + r + '),""))', '0'],
    ['Jumlah batch', r => '=IF($A' + r + '="","",COUNTIFS(' + rg(ID, 'D') + ',$A' + r + ',' + rg(ID, 'E') + ',$B' + r + '))', '0'],
    ['Jarak antar Batch (mnt:dtk)', r => med('jarakTipe', r), '[m]:ss'],
    ['Batch/jam', r => '=IF(N(E' + r + ')=0,"",1/(E' + r + '*24))', '0.0'],
    ['Kapasitas (kg/jam)', r => '=IF(OR(F' + r + '="",C' + r + '=""),"",F' + r + '*C' + r + ')', '0'],
    ['Durasi Kneader (mnt:dtk)', r => med('kneader', r), '[m]:ss'],
    ['Durasi Transfer (mnt:dtk)', r => med('transfer', r), '[m]:ss'],
    ['Durasi Karet Nyangkut (mnt:dtk)', r => med('nyangkut', r), '[m]:ss'],
    ['Durasi Open Mill (mnt:dtk)', r => med('om', r), '[m]:ss'],
    ['Durasi Callender (mnt:dtk)', r => med('cal', r), '[m]:ss'],
    ['Durasi Sleeting (mnt:dtk)', r => med('sl', r), '[m]:ss'],
    ['Durasi Batch Off sampai Packing (mnt:dtk)', r => med('off', r), '[m]:ss'],
    ['Selisih Loading dan Sirine (mnt:dtk)', r => med('sirine', r), '[m]:ss']
  ];
  const L = HASIL.kolomLine, hl = c => hurufKolom(L + 1 + c);
  const kolomL = [
    ['Line', null],
    ['Kapasitas, rata rata tipe (kg/jam)', r => '=IF($' + hl(0) + r + '="","",IFERROR(AVERAGEIFS($G$' + a + ':$G$' + z + ',$A$' + a + ':$A$' + z + ',$' + hl(0) + r + '),""))', '#,##0'],
    ['Output per hari, rata rata tipe (kg)', r => '=IF(' + hl(1) + r + '="","",' + hl(1) + r + '*$C$4)', '#,##0'],
    ['Kapasitas, lintas tipe (kg/jam)', r => '=IF($' + hl(0) + r + '="","",IFERROR(SUMIFS(' + rg(RD, kolomRincian('durasi', 'kgPrev')) + ',' + rg(ID, 'D') + ',$' + hl(0) + r + ',' + tid + ',"<>*Jarak*")/(SUMIFS(' + rg(RD, kolomRincian('durasi', 'jarak')) + ',' + rg(ID, 'D') + ',$' + hl(0) + r + ',' + tid + ',"<>*Jarak*")*24),""))', '#,##0'],
    ['Output per hari, lintas tipe (kg)', r => '=IF(' + hl(3) + r + '="","",' + hl(3) + r + '*$C$4)', '#,##0']
  ];
  sh.clear();
  sh.setFrozenRows(0);
  const butuhKolom = L + kolomL.length;
  if (sh.getMaxColumns() < butuhKolom) sh.insertColumnsAfter(sh.getMaxColumns(), butuhKolom - sh.getMaxColumns());
  if (sh.getMaxRows() < z) sh.insertRowsAfter(sh.getMaxRows(), z - sh.getMaxRows());
  sh.getRange('A1').setValue('Hasil').setFontWeight('bold').setFontSize(14);
  sh.getRange('A2').setValue('Line dan Tipe terisi otomatis dari Input Data. Semua kolom terhitung otomatis, jangan diisi tangan.');
  sh.getRange('A4').setValue('Jam kerja efektif per hari');
  sh.getRange('C4').setValue(jam).setBackground(WARNA_ISIAN);
  sh.getRange('D4').setValue('jam (contoh 07.00 sampai 16.00, istirahat 1 jam)');
  sh.getRange('A6').setValue('Keterangan').setFontWeight('bold');
  sh.getRange(7, 1, 4, 1).setValues([
    ['Rata rata tipe: dipakai untuk line yang tipenya tetap. Kapasitas line = rata rata kapasitas tipe di tabel Per tipe.'],
    ['Lintas tipe: dipakai untuk line yang sering ganti tipe. Total kg batch dibagi total jarak antar batch, dikali 60, jadi waktu ganti tipe ikut terhitung.'],
    ['Jarak antar Batch (Loading ke Loading) dan semua durasi di tabel Per tipe memakai median. Angka yang ditandai tidak dihitung dilewati.'],
    ['Kalau hasilnya kosong, berarti datanya belum cukup (misalnya hanya 1 batch untuk tipe itu).']
  ]);
  sh.getRange(a - 2, 1).setValue('Per tipe').setFontWeight('bold');
  sh.getRange(a - 2, L + 1).setValue('Per line').setFontWeight('bold');
  const judul = (c0, k) => sh.getRange(a - 1, c0, 1, k.length).setValues([k.map(x => x[0])]).setFontWeight('bold').setBackground('#d9e1f2').setWrap(true).setVerticalAlignment('middle').setHorizontalAlignment('center');
  judul(1, kolom);
  judul(L + 1, kolomL);
  sh.setRowHeight(a - 1, 48);
  // Daftar otomatis: line dan tipe unik, urut per line
  sh.getRange(a, 1).setFormula('=IFERROR(SORT(UNIQUE(FILTER(' + ID + 'D5:E204,(' + ID + 'D5:D204<>"")*(' + ID + 'E5:E204<>""))),1,TRUE),"")');
  sh.getRange(a, L + 1).setFormula('=IFERROR(SORT(UNIQUE(FILTER(' + ID + 'D5:D204,' + ID + 'D5:D204<>""))),"")');
  const isi = (c0, daftar, n) => daftar.forEach(([, f, fmt], j) => {
    if (!f) return;
    const rumus = [];
    for (let r = a; r < a + n; r++) rumus.push([f(r)]);
    sh.getRange(a, c0 + j, n, 1).setFormulas(rumus).setNumberFormat(fmt);
  });
  isi(1, kolom, HASIL.baris);
  isi(L + 1, kolomL, 10);
  sh.getRange(a, 1, HASIL.baris, kolom.length).setBackground('#ededed');
  sh.getRange(a, L + 1, 10, kolomL.length).setBackground('#ededed');
  sh.setColumnWidth(1, 90); sh.setColumnWidth(2, 190);
  for (let c = 3; c <= kolom.length; c++) sh.setColumnWidth(c, 95);
  for (let c = kolom.length + 1; c <= L; c++) sh.setColumnWidth(c, 30);
  sh.setColumnWidth(L + 1, 90);
  for (let c = L + 2; c <= L + kolomL.length; c++) sh.setColumnWidth(c, 120);
  sh.setFrozenRows(a - 1);
  const pesan = 'Selesai: sheet Hasil disusun ulang, Per tipe ' + HASIL.baris + ' baris, Per line di kolom ' + hurufKolom(L + 1) + '.';
  console.log(pesan);
  return pesan;
}

/* ---------- masterbatch (sekali jalan) ---------- */

/**
 * Jalankan sekali dari editor Apps Script sebelum memakai masterbatch.
 * Membuat sheet MB Input Data, MB Rincian Durasi, dan MB Hasil. Sheet compound tidak disentuh.
 */
function pasangMasterbatch() {
  const ss = SpreadsheetApp.getActive();
  for (const n of [TUJUAN.mb.sheet, RINCIAN.mb.sheet, 'MB Hasil']) {
    if (ss.getSheetByName(n)) throw new Error('Sheet ' + n + ' sudah ada, tidak ada yang diubah.');
  }
  const R = RINCIAN.mb, n = R.akhir - R.awal + 1;
  // 1. MB Input Data: data mentah dari aplikasi
  const shM = ss.insertSheet(TUJUAN.mb.sheet);
  const nk = KOLOM_MB.length + 1;
  if (shM.getMaxColumns() < nk) shM.insertColumnsAfter(shM.getMaxColumns(), nk - shM.getMaxColumns());
  if (shM.getMaxRows() < R.akhir) shM.insertRowsAfter(shM.getMaxRows(), R.akhir - shM.getMaxRows());
  shM.getRange('A1').setValue('Masterbatch, diisi otomatis oleh aplikasi, satu baris untuk satu batch yang masuk open mill. Sel kuning terang adalah jam yang diisi manual.');
  shM.getRange('A2').setValue('Satu lembaran dari open mill dianggap satu batch Banbury. Durasi ada di sheet MB Rincian Durasi, baris yang sama.');
  shM.getRange(4, 1, 1, nk).setValues([KOLOM_MB.concat(['ID Batch'])]).setFontWeight('bold').setBackground('#d9e1f2').setWrap(true).setVerticalAlignment('top');
  shM.getRange(R.awal, 1, n, KOLOM_MB.length).setBackground(WARNA_ISIAN);
  shM.getRange(R.awal, 2, n, 1).setNumberFormat('dd/mm/yyyy');
  shM.getRange(R.awal, 9, n, 9).setNumberFormat('hh:mm:ss');
  shM.setColumnWidth(nk, 220);
  shM.setFrozenRows(4);
  // 2. MB Rincian Durasi: rumus
  const shD = ss.insertSheet(R.sheet);
  tulisRincian(shD, 'mb');
  pasangWarnaTidakMB(shD);
  // 3. MB Hasil: median per tipe
  pasangHasilMB(ss.insertSheet('MB Hasil'));
  const pesan = 'Selesai: sheet ' + TUJUAN.mb.sheet + ', ' + R.sheet + ', dan MB Hasil dibuat.';
  console.log(pesan);
  return pesan;
}

// Warna merah untuk angka masterbatch yang ditandai tidak dihitung. Kata di kolom Tidak dihitung sama dengan nama kelompok.
function pasangWarnaTidakMB(sh) {
  const R = RINCIAN.mb, tid = kolomRincian('mb', 'tidak'), n = R.akhir - R.awal + 1, kata = {};
  R.kolom.forEach((c, j) => { if (c.g) (kata[c.g] = kata[c.g] || []).push(j + 1); });
  const aturan = sh.getConditionalFormatRules();
  Object.keys(kata).forEach(t => {
    aturan.push(SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=ISNUMBER(SEARCH("' + t + '",$' + tid + R.awal + '))')
      .setBackground(WARNA_TIDAK)
      .setRanges(kata[t].map(j => sh.getRange(R.awal, j, n, 1)))
      .build());
  });
  sh.setConditionalFormatRules(aturan);
}

const HASIL_MB = { mulai: 5, baris: 50 };
function pasangHasilMB(sh) {
  const R = RINCIAN.mb, a = HASIL_MB.mulai, z = a + HASIL_MB.baris - 1;
  const RD = "'" + R.sheet + "'!", rg = k => RD + '$' + kolomRincian('mb', k) + '$' + R.awal + ':$' + kolomRincian('mb', k) + '$' + R.akhir;
  const lembar = { 'Open Mill': 1, 'Conveyor': 1, 'Cutting dan timbang': 1 };
  const med = (k, r) => {
    const c = R.kolom.find(x => x.k === k), tok = c.g;
    return '=IF($A' + r + '="","",ARRAYFORMULA(IFERROR(MEDIAN(IF((' + rg('tipe') + '=$A' + r + ')*ISNUMBER(' + rg(k) + ')' +
      (tok ? '*ISERROR(SEARCH("' + tok + '",' + rg('tidak') + '))' : '') + (lembar[tok] ? '*(' + rg('akhir') + '="")' : '') + ',' + rg(k) + ')),"")))';
  };
  const kolom = [
    ['Tipe', null],
    ['Jumlah batch', r => '=IF($A' + r + '="","",SUMPRODUCT((' + rg('tipe') + '=$A' + r + ')*ISNUMBER(' + rg('no') + ')))', '0'],
    ['kg/batch', r => '=IF($A' + r + '="","",ARRAYFORMULA(IFERROR(MEDIAN(IF((' + rg('tipe') + '=$A' + r + ')*ISNUMBER(' + rg('kg') + '),' + rg('kg') + ')),"")))', '0.##'],
    ['Cycle line (mnt:dtk)', r => med('cycle', r), '[m]:ss'],
    ['Batch/jam', r => '=IF(N(D' + r + ')=0,"",1/(D' + r + '*24))', '0.0'],
    ['Kapasitas (kg/jam)', r => '=IF(OR(E' + r + '="",C' + r + '=""),"",E' + r + '*C' + r + ')', '0'],
    ['Open Mill (mnt:dtk)', r => med('om', r), '[m]:ss'],
    ['Conveyor (mnt:dtk)', r => med('conv', r), '[m]:ss'],
    ['Cutting dan timbang (mnt:dtk)', r => med('cut', r), '[m]:ss'],
    ['Mesin cutting (mnt:dtk)', r => med('mesin', r), '[m]:ss'],
    ['Open mill menunggu batch (mnt:dtk)', r => med('omTunggu', r), '[m]:ss'],
    ['Cutting menunggu karet (mnt:dtk)', r => med('cutTunggu', r), '[m]:ss'],
    ['Karet jatuh per batch', r => '=IF($A' + r + '="","",ARRAYFORMULA(IFERROR(AVERAGE(IF((' + rg('tipe') + '=$A' + r + ')*ISNUMBER(' + rg('karet') + '),' + rg('karet') + ')),"")))', '0.0']
  ];
  if (sh.getMaxColumns() < kolom.length) sh.insertColumnsAfter(sh.getMaxColumns(), kolom.length - sh.getMaxColumns());
  if (sh.getMaxRows() < z) sh.insertRowsAfter(sh.getMaxRows(), z - sh.getMaxRows());
  sh.getRange('A1').setValue('Hasil masterbatch').setFontWeight('bold').setFontSize(14);
  sh.getRange('A2').setValue('Tipe terisi otomatis dari MB Rincian Durasi. Semua angka median, angka yang ditandai tidak dihitung dilewati. Open Mill, Conveyor, dan Cutting tidak memakai batch akhir type. Cycle line sama dengan CT Banbury.');
  sh.getRange(a - 1, 1, 1, kolom.length).setValues([kolom.map(x => x[0])]).setFontWeight('bold').setBackground('#d9e1f2').setWrap(true).setVerticalAlignment('middle').setHorizontalAlignment('center');
  sh.setRowHeight(a - 1, 48);
  sh.getRange(a, 1).setFormula('=IFERROR(SORT(UNIQUE(FILTER(' + RD + 'D' + R.awal + ':D' + R.akhir + ',(' + RD + 'D' + R.awal + ':D' + R.akhir + '<>"")*ISNUMBER(' + RD + 'A' + R.awal + ':A' + R.akhir + ')))),"")');
  kolom.forEach(([, f, fmt], j) => {
    if (!f) return;
    const rumus = [];
    for (let r = a; r <= z; r++) rumus.push([f(r)]);
    sh.getRange(a, j + 1, HASIL_MB.baris, 1).setFormulas(rumus).setNumberFormat(fmt);
  });
  sh.getRange(a, 1, HASIL_MB.baris, kolom.length).setBackground('#ededed');
  sh.setColumnWidth(1, 190);
  for (let c = 2; c <= kolom.length; c++) sh.setColumnWidth(c, 105);
  sh.setFrozenRows(a - 1);
}

/**
 * Jalankan sekali kalau sheet masterbatch dibuat dengan versi 1.16.0.
 * Menambah kolom "Batch masuk sampai mulai potong" di MB Rincian Durasi (kolom J) dan membuat ulang MB Hasil.
 * MB Input Data tidak disentuh, jadi data yang sudah ada tetap.
 */
function pasangMBMulaiPotong() {
  const ss = SpreadsheetApp.getActive(), R = RINCIAN.mb;
  const shM = ss.getSheetByName(TUJUAN.mb.sheet), shD = ss.getSheetByName(R.sheet), shH = ss.getSheetByName('MB Hasil');
  if (!shM || !shD || !shH) throw new Error('Sheet masterbatch belum lengkap. Jalankan pasangMasterbatch dulu.');
  const j = R.kolom.findIndex(c => c.k === 'omKePotong') + 1;
  const ada = String(shD.getRange(4, j).getValue()).trim();
  if (ada === R.kolom[j - 1].h) throw new Error('Kolom ' + ada + ' sudah ada, tidak ada yang diubah.');
  if (ada !== R.kolom[j].h) throw new Error('Susunan ' + R.sheet + ' tidak dikenal (' + hurufKolom(j) + '4 berisi "' + ada + '"), tidak ada yang diubah.');
  // 1. MB Rincian Durasi: sisipkan kolom, tulis ulang semua judul dan rumus, pasang ulang warna merah
  shD.insertColumnBefore(j);
  tulisRincian(shD, 'mb');
  shD.setConditionalFormatRules([]);
  pasangWarnaTidakMB(shD);
  // 2. MB Hasil hanya berisi rumus, dibuat ulang di posisi yang sama
  const pos = shH.getIndex();
  ss.deleteSheet(shH);
  pasangHasilMB(ss.insertSheet('MB Hasil', pos - 1));
  const pesan = 'Selesai: kolom ' + R.kolom[j - 1].h + ' ditambah di ' + R.sheet + ' kolom ' + hurufKolom(j) + ', MB Hasil dibuat ulang. MB Input Data tidak diubah.';
  console.log(pesan);
  return pesan;
}
