// Tes Code.gs dengan sheet tiruan: tidak butuh akun Google.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mockSheet, loadCodeGs } from './helpers.mjs';
import fs from 'node:fs';
import vm from 'node:vm';

// Kolom sesuai template: Input Data isian A..AD (AC Tidak dihitung), ID Batch di AE. Ukuran PN isian A..M (kg di H), ID Batch N, ID P/N O.
// Setting Pisau isian A..H, ID Batch I, ID Setting J. Rumus ada di Rincian Durasi (kolom H) dan Rincian PN (kolom G).
const ID_B = 31, ID_U = 15, ID_P = 10;

function setup(rumusSampai = 25, rincian = true) {
  const B = mockSheet(40, 34, 0, 0);
  const U = mockSheet(40, 17, 0, 0);
  const P = mockSheet(410, 12, 0, 0);
  B.V[4][29] = 'Tidak dihitung';
  B.V[4][31] = 'ID Batch';
  Object.assign(U.V[4], { 8: 'kg', 14: 'ID Batch', 15: 'ID P/N' });
  P.V[4][9] = 'ID Batch';
  const sheets = { 'Input Data': B, 'Ukuran PN': U, 'Setting Pisau': P };
  if (rincian) {
    sheets['Rincian Durasi'] = mockSheet(40, 42, 8, rumusSampai);
    sheets['Rincian PN'] = mockSheet(40, 14, 7, rumusSampai);
  }
  const { post, ctx } = loadCodeGs(sheets);
  return { B, U, P, post, ctx };
}

const batchRow = (sid, i, tipe = 'TN', catatan = '') => ({
  key: `${sid}:b${i}`,
  values: [i + 1, '2026-12-14', 'Pagi', 'Line 3', tipe, '50', '1', '4x400', ...Array(19).fill('08:00:00'), catatan, 0]
});
const upsert = (sid, n, extra = {}) => ({ action: 'upsert', sid, rows: [...Array(n)].map((_, i) => batchRow(sid, i)), sizes: [], knives: [], ...extra });
const ids = (S, col) => S.V.slice(5, 20).map(r => r[col]);
// Tiruan pembuat aturan warna Apps Script
const aturanTiruan = () => { const a = { whenFormulaSatisfied: f => ((a.f = f), a), setBackground: w => ((a.w = w), a), setRanges: r => ((a.r = r), a), build: () => a }; return a; };

test('ping dan kode rahasia', () => {
  const { post } = setup();
  assert.equal(post({ action: 'ping' }).ok, true);
  assert.equal(post({ action: 'ping', secret: 'salah' }).ok, false);
});

test('satu pengamatan jadi satu blok dengan baris pemisah', () => {
  const { B, post } = setup();
  assert.equal(post(upsert('A', 2)).ok, true);
  assert.deepEqual(ids(B, ID_B).slice(0, 3), ['A:pemisah', 'A:b0', 'A:b1']);
  assert.equal(B.V[5][1], '', 'baris pemisah kosong');
  assert.equal(B.V[6][1], 1);
  assert.equal(typeof B.V[6][2], 'number', 'tanggal ditulis sebagai nomor seri');
});

test('kirim ulang menimpa blok yang sama, tidak dobel', () => {
  const { B, post } = setup();
  post(upsert('A', 2));
  post(upsert('A', 2));
  assert.equal(ids(B, ID_B).filter(x => String(x).startsWith('A:')).length, 3);
});

test('blok yang bertambah dipindah utuh kalau terhalang pengamatan lain', () => {
  const { B, post } = setup();
  post(upsert('A', 2));
  post(upsert('B', 1));
  post(upsert('A', 3));
  const a = ids(B, ID_B).filter(x => String(x).startsWith('A:'));
  assert.deepEqual(a, ['A:pemisah', 'A:b0', 'A:b1', 'A:b2']);
  assert.ok(ids(B, ID_B).includes('B:b0'), 'pengamatan B tidak tersentuh');
});

test('hapus mengosongkan ketiga sheet', () => {
  const { B, U, P, post } = setup();
  post(upsert('A', 1, {
    sizes: [{ key: 'A:b0:pn1', batchKey: 'A:b0', values: ['2026-12-14', 'Line 3', 'TN', 1, 1, '4', '400', 'Callender', '08:00:00', '08:01:00'] }],
    knives: [{ key: 'A:b0:sp1', batchKey: 'A:b0', values: ['2026-12-14', 'Line 3', 'TN', 1, 1, '4x400', '07:58:00', '07:59:00'] }]
  }));
  assert.ok(ids(U, ID_U).includes('A:b0:pn1'));
  assert.ok(ids(P, ID_P).includes('A:b0:sp1'));
  assert.equal(post({ action: 'delete', sid: 'A' }).ok, true);
  for (const [S, col] of [[B, ID_B], [U, ID_U], [P, ID_P]]) assert.equal(ids(S, col).filter(Boolean).length, 0);
});

test('teks berawalan = + - @ disimpan sebagai teks', () => {
  const { ctx } = setup();
  const v = ctx.ubahBatch([1, '2026-12-14', 'Pagi', 'Line 3', '=HYPERLINK("x")', '=1+1', '1', '@4x400', ...Array(19).fill(''), '-catatan', 0]);
  assert.equal(v[4], `'=HYPERLINK("x")`);
  assert.equal(v[5], `'=1+1`);
  assert.equal(v[7], `'@4x400`);
  assert.equal(v[27], `'-catatan`);
});

test('sheet penuh ditolak tanpa menulis apa pun', () => {
  const { B, post } = setup(7);
  const r = post(upsert('A', 5));
  assert.equal(r.ok, false);
  assert.match(r.error, /penuh/);
  assert.equal(ids(B, ID_B).filter(Boolean).length, 0);
});

test('jam manual diberi kuning, kuning hilang saat diganti, warna lain tidak disentuh', () => {
  const { B, U, post } = setup();
  const kuning = '#ffe066';
  B.BG[6][11] = '#ff0000';
  const row = { ...batchRow('A', 0), manual: [8] };
  const size = { key: 'A:b0:pn1', batchKey: 'A:b0', values: ['2026-12-14', 'Line 3', 'TN', 1, 1, '4', '400', '25', 'Callender', '', '', '08:00:00', '08:01:00'], manual: [12] };
  assert.equal(post({ action: 'upsert', sid: 'A', rows: [row], sizes: [size], knives: [] }).ok, true);
  assert.equal(B.BG[6][9], kuning, 'Input Data kolom I');
  assert.equal(B.BG[6][10], '#ffffff');
  assert.equal(U.BG[5][13], kuning, 'Ukuran PN kolom M (Selesai)');
  post({ action: 'upsert', sid: 'A', rows: [batchRow('A', 0)], sizes: [], knives: [] });
  assert.equal(B.BG[6][9], '#fff2cc', 'kuning dikembalikan ke warna sel isian');
  assert.equal(U.BG[5][13], '#fff2cc', 'baris ukuran yang hilang ikut bersih');
  assert.equal(B.BG[6][11], '#ff0000', 'warna lain tetap');
  post({ action: 'upsert', sid: 'A', rows: [row], sizes: [], knives: [] });
  post({ action: 'delete', sid: 'A' });
  assert.equal(B.BG[6][9], '#fff2cc', 'hapus pengamatan ikut membersihkan kuning');
});

test('menolak menulis kalau sheet rincian belum dipasang', () => {
  const { B, post } = setup(25, false);
  const r = post(upsert('A', 1));
  assert.equal(r.ok, false);
  assert.match(r.error, /pasangRincian/);
  assert.equal(ids(B, ID_B).filter(Boolean).length, 0);
});

test('daftar rumus RINCIAN di Code.gs sama persis dengan di aplikasi', () => {
  const blok = f => { const s = fs.readFileSync(f, 'utf8'); return s.slice(s.indexOf('/*RINCIAN*/'), s.indexOf('/*/RINCIAN*/')); };
  assert.equal(blok(new URL('../index.html', import.meta.url)), blok(new URL('../apps-script/Code.gs', import.meta.url)));
});

test('rujukan kolom di dalam RINCIAN menunjuk kolom yang benar', () => {
  const { ctx } = setup();
  const k = (b, x) => vm.runInContext(`kolomRincian('${b}','${x}')`, ctx);
  assert.equal(k('durasi', 'jarak'), 'AJ', 'jarakTipe dan kgPrev memakai AJ');
  assert.equal(k('durasi', 'kneader'), 'H', 'batas Code.gs kolom 8');
  assert.deepEqual(['kg', 'durasi', 'jeda', 'pisau', 'lain', 'timbang', 'idBatch'].map(x => k('pn', x)), ['G', 'H', 'I', 'J', 'L', 'M', 'O']);
});

test('pasangRincian: cek susunan, pindah rumus Hasil, hapus kolom lama, tidak jalan dua kali', () => {
  const ops = [];
  const isi = { 'Input Data': { AD4: 'Durasi Kneader (mnt:dtk)', AN4: 'Selisih Loading dan Sirine (mnt:dtk)', AO4: 'ID App' },
    'Ukuran PN': { K4: 'Durasi P/N (mnt:dtk)', S4: 'ID Batch', T4: 'ID App' }, 'Setting Pisau': { I4: 'Durasi (mnt:dtk)', J4: 'ID Batch' } };
  const hasil = [['', "=MEDIAN('Input Data'!$AD$5:$AD$204)"], ["=SUMIFS('Input Data'!$AM$5:$AM$204,'Input Data'!$D$5:$D$204,A21)", '=1+1']];
  const urutan = ['Input Data', 'Ukuran PN', 'Setting Pisau', 'Hasil'];
  const sheet = n => ({
    getName: () => n, getIndex: () => urutan.indexOf(n) + 1, getMaxColumns: () => 26, getMaxRows: () => 1000,
    insertColumnsAfter: (c, m) => ops.push(['sisip', n, 'setelah', c, m]), insertColumnsBefore: (c, m) => ops.push(['sisip', n, 'sebelum', c, m]), insertRowsAfter() {}, setColumnWidth() {}, setFrozenRows() {},
    getConditionalFormatRules: () => [], setConditionalFormatRules: a => ops.push(['warna', n, a.length]),
    deleteColumns: (c, m) => ops.push(['hapus', n, c, m]),
    getDataRange: () => ({ getFormulas: () => hasil }),
    getRange: (a, c) => { const r = { getValue: () => (isi[n] || {})[a] || '', setValue: v => (ops.push(['isi', n, a, v]), r), setValues: () => r, setFormulas: () => r,
      setFormula: v => (ops.push(['rumus', n, a, c, v]), r), setNumberFormat: () => r, setFontWeight: () => r, setBackground: () => r, setWrap: () => r, setVerticalAlignment: () => r }; return r; }
  });
  const S = {};
  const ss = { getSheetByName: n => urutan.includes(n) ? (S[n] ||= sheet(n)) : null, insertSheet: (n, i) => { urutan.splice(i, 0, n); ops.push(['sheet', n, i]); return (S[n] = sheet(n)); } };
  const src = fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
  const c = { SpreadsheetApp: { getActive: () => ss, newConditionalFormatRule: aturanTiruan } };
  vm.createContext(c);
  vm.runInContext(src, c);
  isi['Ukuran PN'].S4 = 'salah';
  assert.throws(() => vm.runInContext('pasangRincian()', c), /tidak sesuai/);
  assert.equal(ops.length, 0, 'susunan beda: tidak ada yang diubah');
  isi['Ukuran PN'].S4 = 'ID Batch';
  vm.runInContext('pasangRincian()', c);
  assert.deepEqual(ops.filter(o => o[0] === 'hapus'), [['hapus', 'Setting Pisau', 9, 1], ['hapus', 'Ukuran PN', 11, 8], ['hapus', 'Input Data', 30, 11]]);
  assert.deepEqual(urutan, ['Input Data', 'Ukuran PN', 'Setting Pisau', 'Rincian Durasi', 'Rincian PN', 'Hasil']);
  const rumus = ops.filter(o => o[0] === 'rumus').map(o => o[4]);
  assert.deepEqual(rumus, ["=MEDIAN('Rincian Durasi'!$H$5:$H$204)", "=SUMIFS('Rincian Durasi'!$AL$5:$AL$204,'Input Data'!$D$5:$D$204,A21,'Rincian Durasi'!$AO$5:$AO$204,\"<>*Jarak*\")"]);
  assert.deepEqual(ops.filter(o => o[0] === 'sisip' && o[1] === 'Input Data'), [['sisip', 'Input Data', 'setelah', 28, 1]], 'kolom Tidak dihitung ikut dipasang');
  assert.ok(ops.some(o => o[0] === 'warna' && o[1] === 'Rincian Durasi' && o[2] === 7), 'warna merah untuk 7 kata');
  assert.deepEqual(ops.filter(o => o[0] === 'sisip' && o[1] === 'Ukuran PN'), [['sisip', 'Ukuran PN', 'sebelum', 8, 1], ['sisip', 'Ukuran PN', 'setelah', 9, 2]], 'kolom kg dan timbang ikut dipasang');
  assert.ok(ops.some(o => o[0] === 'isi' && o[1] === 'Input Data' && o[2] === 'AE4' && o[3] === 'ID Batch'));
  assert.throws(() => vm.runInContext('pasangRincian()', c), /sudah ada/);
});

test('menolak menulis kalau susunan kolom belum sesuai (pasangKg belum dijalankan)', () => {
  const { U, post } = setup();
  U.V[4][8] = 'Proses';
  const r = post(upsert('A', 1));
  assert.equal(r.ok, false);
  assert.match(r.error, /pasangKg/);
});

test('kiriman aplikasi lama (10 kolom ukuran) disusun ke kolom baru', () => {
  const { U, post } = setup();
  const size = { key: 'A:b0:pn1', batchKey: 'A:b0', values: ['2026-12-14', 'Line 3', 'TN', 1, 1, '4', '400', 'Callender', '08:00:00', '08:01:00'], manual: [9] };
  assert.equal(post({ action: 'upsert', sid: 'A', rows: [batchRow('A', 0)], sizes: [size], knives: [] }).ok, true);
  assert.equal(U.V[5][8], '', 'kg kosong');
  assert.equal(U.V[5][9], 'Callender');
  assert.ok(Math.abs(U.V[5][12] - 8 / 24) < 1e-9, 'Mulai di kolom L');
  assert.equal(U.BG[5][13], '#ffe066', 'tanda manual ikut pindah ke kolom M');
  assert.equal(U.V[5][14], 'A:b0');
});

test('kg dan jam timbang ditulis ke kolomnya', () => {
  const { U, post } = setup();
  const size = { key: 'A:b0:pn2', batchKey: 'A:b0', values: ['2026-12-14', 'Line 3', 'TN', 1, 2, '4', '400', '25,5', 'Callender', '07:50:00', '07:52:00', '08:00:00', '08:01:00'] };
  assert.equal(post({ action: 'upsert', sid: 'A', rows: [batchRow('A', 0)], sizes: [size], knives: [] }).ok, true);
  assert.equal(U.V[5][8], 25.5);
  assert.ok(Math.abs(U.V[5][10] - (7 * 60 + 50) / 1440) < 1e-9);
  assert.equal(U.V[5][15], 'A:b0:pn2');
});

test('pasangKg: sisip kolom, tulis ulang rincian, tidak jalan dua kali', () => {
  const ops = [];
  const isi = { 'Ukuran PN': { H4: 'Proses', K4: 'ID Batch', L4: 'ID P/N' }, 'Rincian Durasi': { AE4: 'Lain lain (jalan, dsb)', AF4: 'Batch off sampai packing total (W → AA)' }, 'Rincian PN': {} };
  const sheet = n => ({
    getName: () => n, getMaxColumns: () => 50, getMaxRows: () => 1000, insertRowsAfter() {}, setColumnWidth() {}, setFrozenRows() {},
    insertColumnsBefore: (c, m) => ops.push(['sisip', n, 'sebelum', c, m]), insertColumnsAfter: (c, m) => ops.push(['sisip', n, 'setelah', c, m]),
    getRange: (a, c) => { const r = { getValue: () => (isi[n] || {})[a] || '', setValue: v => { ops.push(['isi', n, a, v]); if (typeof a === 'string') (isi[n] ||= {})[a] = v; return r; }, setValues: () => r,
      setFormulas: v => (ops.push(['rumus', n, v.length, v[0].length]), r), setNumberFormat: () => r, setFontWeight: () => r, setBackground: () => r, setWrap: () => r, setVerticalAlignment: () => r }; return r; }
  });
  const S = {};
  const ss = { getSheetByName: n => n in isi ? (S[n] ||= sheet(n)) : null };
  const c = { SpreadsheetApp: { getActive: () => ss } };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), c);
  vm.runInContext('pasangKg()', c);
  assert.deepEqual(ops.filter(o => o[0] === 'sisip'), [['sisip', 'Ukuran PN', 'sebelum', 8, 1], ['sisip', 'Ukuran PN', 'setelah', 9, 2], ['sisip', 'Rincian Durasi', 'setelah', 31, 1]]);
  assert.deepEqual(ops.filter(o => o[0] === 'rumus'), [['rumus', 'Rincian PN', 400, 16], ['rumus', 'Rincian Durasi', 200, 41]]);
  assert.throws(() => vm.runInContext('pasangKg()', c), /sudah ada/);
});

test('kolom Tidak dihitung ditulis dari kiriman 30 kolom', () => {
  const { B, post } = setup();
  const row = batchRow('A', 0);
  row.values = [...row.values.slice(0, 28), 'Transfer, Jarak', 0];
  assert.equal(post({ action: 'upsert', sid: 'A', rows: [row], sizes: [], knives: [] }).ok, true);
  assert.equal(B.V[6][29], 'Transfer, Jarak');
  assert.equal(B.V[6][30], 0, 'Jumlah Setting Pisau di AD');
  assert.equal(B.V[6][31], 'A:b0');
});

test('kiriman aplikasi lama (29 kolom) tetap masuk ke kolom yang benar', () => {
  const { B, post } = setup();
  assert.equal(post(upsert('A', 1)).ok, true);
  assert.equal(B.V[6][29], '', 'Tidak dihitung kosong');
  assert.equal(B.V[6][30], 0);
  assert.equal(B.V[6][31], 'A:b0');
});

test('menolak menulis kalau kolom Tidak dihitung belum dipasang', () => {
  const { B, post } = setup();
  B.V[4][29] = 'Jumlah Setting Pisau';
  const r = post(upsert('A', 1));
  assert.equal(r.ok, false);
  assert.match(r.error, /pasangTidakDihitung/);
});

test('rumus Hasil tidak menghitung angka yang ditandai, dan tidak dobel kalau dijalankan lagi', () => {
  const { ctx } = setup();
  const t = f => vm.runInContext('tambahTanda(' + JSON.stringify(f) + ')', ctx);
  const med = "=IFERROR(MEDIAN(IF(('Input Data'!$D$5:$D$204=$A8)*ISNUMBER('Rincian Durasi'!$H$5:$H$204),'Rincian Durasi'!$H$5:$H$204)),\"\")";
  const a = t(med);
  assert.match(a, /ISNUMBER\('Rincian Durasi'!\$H\$5:\$H\$204\)\*ISERROR\(SEARCH\("Kneader",'Rincian Durasi'!\$AO\$5:\$AO\$204\)\)/);
  assert.equal(t(a), a);
  assert.match(t("=MEDIAN(IF(ISNUMBER('Rincian Durasi'!$O$5:$O$204),1))"), /"Open Mill"/);
  assert.match(t("=MEDIAN(IF(ISNUMBER('Rincian Durasi'!$AK$5:$AK$204),1))"), /"Jarak"/);
});

test('pasangTidakDihitung: sisip kolom, tulis ulang Rincian Durasi, warna merah, Hasil, tidak jalan dua kali', () => {
  const ops = [];
  const isi = { 'Input Data': { AB4: 'Catatan', AC4: 'Jumlah Setting Pisau', AD4: 'ID Batch' }, 'Rincian Durasi': { AN4: 'ID Batch' }, 'Hasil': {} };
  const hasil = [["=IFERROR(MEDIAN(IF(ISNUMBER('Rincian Durasi'!$AK$5:$AK$204),'Rincian Durasi'!$AK$5:$AK$204)),\"\")", '=1+1']];
  const sheet = n => ({
    getName: () => n, getMaxColumns: () => 50, getMaxRows: () => 1000, insertRowsAfter() {}, setColumnWidth() {}, setFrozenRows() {},
    insertColumnsBefore: (c, m) => ops.push(['sisip', n, 'sebelum', c, m]), insertColumnsAfter: (c, m) => ops.push(['sisip', n, 'setelah', c, m]),
    getConditionalFormatRules: () => [], setConditionalFormatRules: a => ops.push(['warna', n, a.map(x => x.f)]),
    getDataRange: () => ({ getFormulas: () => hasil }),
    getRange: (a, c) => { const r = { getValue: () => (isi[n] || {})[a] || '', setValue: v => { ops.push(['isi', n, a, v]); if (typeof a === 'string') (isi[n] ||= {})[a] = v; return r; }, setValues: () => r,
      setFormulas: v => (ops.push(['rumus', n, v.length, v[0].length, v[0]]), r), setFormula: v => (ops.push(['rumusHasil', n, a, c, v]), r), setNumberFormat: () => r, setFontWeight: () => r, setBackground: () => r, setWrap: () => r, setVerticalAlignment: () => r }; return r; }
  });
  const S = {};
  const ss = { getSheetByName: n => n in isi ? (S[n] ||= sheet(n)) : null };
  const c = { SpreadsheetApp: { getActive: () => ss, newConditionalFormatRule: aturanTiruan } };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), c);
  vm.runInContext('pasangTidakDihitung()', c);
  assert.deepEqual(ops.filter(o => o[0] === 'sisip'), [['sisip', 'Input Data', 'setelah', 28, 1]]);
  const rd = ops.find(o => o[0] === 'rumus' && o[1] === 'Rincian Durasi');
  assert.equal(rd[3], 41);
  assert.match(rd[4][35], /'Input Data'!J5-'Input Data'!J4/, 'jarak dari Loading ke Loading');
  assert.equal(rd[4][40], '=IF(\'Input Data\'!AC5="","",\'Input Data\'!AC5)', 'kolom Tidak dihitung');
  const w = ops.find(o => o[0] === 'warna');
  assert.ok(w[2].includes('=ISNUMBER(SEARCH("Transfer",$AO5))'));
  const h = ops.find(o => o[0] === 'rumusHasil');
  assert.match(h[4], /SEARCH\("Jarak"/);
  assert.ok(ops.some(o => o[0] === 'isi' && o[2] === 'AC4' && o[3] === 'Tidak dihitung'));
  assert.throws(() => vm.runInContext('pasangTidakDihitung()', c), /sudah ada/);
});

test('pasangHasil: Per tipe ke bawah 100 baris, Per line di kanan dengan jeda 3 kolom, Line dan Tipe otomatis', () => {
  const ops = [];
  const isi = { 'Hasil': { A4: 'Jam kerja efektif per hari', C4: 7.5 }, 'Rincian Durasi': {} };
  const sheet = n => ({
    getName: () => n, getMaxColumns: () => 26, getMaxRows: () => 1000, insertRowsAfter() {}, insertColumnsAfter() {}, setColumnWidth() {}, setRowHeight() {},
    clear: () => ops.push(['bersih', n]), setFrozenRows: k => ops.push(['beku', k]),
    getRange: (a, c, nr = 1, nc = 1) => { const r = { getValue: () => (isi[n] || {})[a], setValue: v => (ops.push(['isi', a, c, v]), r), setValues: v => (ops.push(['isiBanyak', a, c, v]), r),
      setFormula: v => (ops.push(['rumus', a, c, v]), r), setFormulas: v => (ops.push(['rumusKolom', a, c, v]), r), setNumberFormat: () => r, setFontWeight: () => r, setFontSize: () => r, setBackground: () => r, setWrap: () => r,
      setVerticalAlignment: () => r, setHorizontalAlignment: () => r }; return r; }
  });
  const S = {};
  const ss = { getSheetByName: n => n in isi ? (S[n] ||= sheet(n)) : null };
  const c = { SpreadsheetApp: { getActive: () => ss }, console: { log() {} } };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), c);
  vm.runInContext('pasangHasil()', c);
  assert.ok(ops.some(o => o[0] === 'bersih'));
  assert.ok(ops.some(o => o[0] === 'isi' && o[1] === 'C4' && o[3] === 7.5), 'jam kerja yang sudah diisi tetap dipakai');
  const judul = ops.filter(o => o[0] === 'isiBanyak' && o[1] === 13);
  assert.equal(judul[0][2], 1);
  assert.equal(judul[0][3][0][0], 'Line');
  assert.equal(judul[1][2], 19, 'Per line mulai kolom S: kolom P, Q, R kosong');
  const auto = ops.filter(o => o[0] === 'rumus');
  assert.match(auto[0][3], /SORT\(UNIQUE\(FILTER\('Input Data'!D5:E204/);
  assert.equal(auto[1][2], 19);
  const kolom = ops.filter(o => o[0] === 'rumusKolom');
  const jarak = kolom.find(o => o[2] === 5);
  assert.equal(jarak[3].length, 100, 'Per tipe 100 baris');
  assert.match(jarak[3][0][0], /^=IF\(\$A14="","",ARRAYFORMULA\(IFERROR\(MEDIAN\(IF\(/);
  assert.match(jarak[3][0][0], /SEARCH\("Jarak"/);
  const kapLine = kolom.find(o => o[2] === 20);
  assert.match(kapLine[3][0][0], /AVERAGEIFS\(\$G\$14:\$G\$113,\$A\$14:\$A\$113,\$S14\)/);
  assert.ok(ops.some(o => o[0] === 'beku' && o[1] === 13));
});

/* ---------- masterbatch ---------- */
function setupMB(pasang = true) {
  const { B, U, P } = setup();
  const sheets = { 'Input Data': B, 'Ukuran PN': U, 'Setting Pisau': P, 'Rincian Durasi': mockSheet(40, 42, 8, 25), 'Rincian PN': mockSheet(40, 14, 7, 25) };
  let M = null;
  if (pasang) {
    M = mockSheet(40, 23, 0, 0);
    Object.assign(M.V[4], { 9: 'Batch Masuk', 21: 'Tidak dihitung', 22: 'ID Batch' });
    sheets['MB Input Data'] = M;
    sheets['MB Rincian Durasi'] = mockSheet(40, 25, 9, 25);
  }
  const { post } = loadCodeGs(sheets);
  return { B, M, post };
}
const mbRow = (sid, i, awal = '') => ({ key: `${sid}:m${i}`, values: [i + 1, '2026-12-24', 'Pagi', 'MB 01', '110', '50', awal, '', '08:00:00', ...Array(8).fill(awal ? '' : '08:01:00'), 2, '08:00:30, 08:00:40', '', ''] });

test('masterbatch: ditulis ke MB Input Data saja, sheet compound tidak disentuh', () => {
  const { B, M, post } = setupMB();
  const sebelum = JSON.stringify(B.V);
  const r = post({ action: 'upsertMB', sid: 'X', rows: [mbRow('X', 0, 'Ya'), mbRow('X', 1)] });
  assert.equal(r.ok, true, r.error);
  assert.equal(JSON.stringify(B.V), sebelum, 'Input Data compound tetap');
  assert.deepEqual(ids(M, 22).slice(0, 3), ['X:pemisah', 'X:m0', 'X:m1']);
  assert.equal(M.V[6][7], 'Ya', 'awal type di kolom G');
  assert.equal(typeof M.V[6][2], 'number', 'tanggal nomor seri');
  assert.equal(M.V[7][9], 8 / 24, 'jam jadi pecahan hari');
  assert.equal(M.V[7][18], 2, 'karet jatuh angka');
  assert.equal(post({ action: 'upsertMB', sid: 'X', rows: [mbRow('X', 0, 'Ya'), mbRow('X', 1)] }).ok, true);
  assert.equal(ids(M, 22).filter(x => String(x).startsWith('X:')).length, 3, 'kirim ulang tidak dobel');
  assert.equal(post({ action: 'delete', sid: 'X' }).ok, true);
  assert.equal(ids(M, 22).filter(x => String(x).startsWith('X:')).length, 0, 'hapus juga mengosongkan blok masterbatch');
});

test('masterbatch: menolak kalau pasangMasterbatch belum dijalankan', () => {
  const { post } = setupMB(false);
  const r = post({ action: 'upsertMB', sid: 'X', rows: [mbRow('X', 0)] });
  assert.equal(r.ok, false);
  assert.match(r.error, /pasangMasterbatch/);
  assert.equal(post({ action: 'delete', sid: 'X' }).ok, true, 'hapus tetap jalan tanpa sheet masterbatch');
});

test('masterbatch: judul kolom Code.gs sama dengan aplikasi, rujukan RINCIAN.mb benar', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const pm = vm.runInNewContext('(' + html.match(/const PM=(\[[\s\S]*?\]);/)[1] + ')');
  const c = { console: { log() {} } };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8') + '\nthis.K = KOLOM_MB; this.R = RINCIAN; this.T = TUJUAN;', c);
  assert.equal(JSON.stringify(c.K.slice(8, 17)), JSON.stringify(pm.map(p => p.n)));
  assert.equal(c.K.length, c.T.mb.jmlKolom);
  const huruf = n => String.fromCharCode(64 + n);
  const k = {}; c.R.mb.kolom.forEach((x, j) => { k[x.k] = x; });
  assert.match(k.om.f, /'MB Input Data'!N\{r\}-'MB Input Data'!I\{r\}/, 'Open Mill I sampai N');
  assert.match(k.cut.f, /Q\{r\}-'MB Input Data'!O\{r\}/, 'Cutting O sampai Q');
  assert.match(k.id.f, new RegExp("'MB Input Data'!" + huruf(c.T.mb.kolomId)));
  assert.match(k.tidak.f, /'MB Input Data'!U\{r\}/);
  assert.equal(c.K[20], 'Tidak dihitung');
});

test('pasangMasterbatch: membuat tiga sheet masterbatch, tidak jalan dua kali', () => {
  const ops = [], ada = { 'Input Data': 1 };
  const sheet = n => { const sh = {
    getName: () => n, getMaxColumns: () => 26, getMaxRows: () => 1000, insertRowsAfter() {}, insertColumnsAfter() {}, setColumnWidth() {}, setRowHeight() {}, setFrozenRows() {},
    getConditionalFormatRules: () => [], setConditionalFormatRules: a => ops.push(['warna', n, a.length]),
    getRange: (a, c, nr = 1, nc = 1) => { const r = new Proxy({}, { get: (_, m) => (...x) => { ops.push([m, n, a, c, x[0]]); return r; } }); return r; } };
    return sh; };
  const S = {};
  const ss = { getSheetByName: n => S[n] || (ada[n] ? sheet(n) : null), insertSheet: n => (S[n] = sheet(n)) };
  const c = { SpreadsheetApp: { getActive: () => ss, newConditionalFormatRule: aturanTiruan }, console: { log() {} } };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), c);
  vm.runInContext('pasangMasterbatch()', c);
  assert.deepEqual(Object.keys(S), ['MB Input Data', 'MB Rincian Durasi', 'MB Hasil']);
  const judul = ops.find(o => o[0] === 'setValues' && o[1] === 'MB Input Data' && o[2] === 4)[4][0];
  assert.equal(judul.length, 22);
  assert.equal(judul[21], 'ID Batch');
  const rumus = ops.find(o => o[0] === 'setFormulas' && o[1] === 'MB Rincian Durasi')[4];
  assert.equal(rumus.length, 200);
  assert.match(rumus[0][8], /^=IF\(AND\(ISNUMBER\('MB Input Data'!I5\)/);
  assert.ok(ops.some(o => o[0] === 'warna' && o[1] === 'MB Rincian Durasi' && o[2] === 4), 'warna merah untuk 4 kelompok');
  const auto = ops.find(o => o[0] === 'setFormula' && o[1] === 'MB Hasil');
  assert.match(auto[4], /SORT\(UNIQUE\(FILTER\('MB Rincian Durasi'!D5:D204/);
  const cyc = ops.find(o => o[0] === 'setFormulas' && o[1] === 'MB Hasil' && o[3] === 4)[4];
  assert.match(cyc[0][0], /SEARCH\("Cycle line"/);
  const om = ops.find(o => o[0] === 'setFormulas' && o[1] === 'MB Hasil' && o[3] === 7)[4];
  assert.match(om[0][0], /\$H\$5:\$H\$204=""/, 'Open Mill tanpa batch akhir type');
  assert.throws(() => vm.runInContext('pasangMasterbatch()', c), /sudah ada/);
});

test('pasangMBMulaiPotong: sisip kolom di MB Rincian Durasi, MB Hasil dibuat ulang, MB Input Data tidak disentuh', () => {
  const ops = [], S = {}, judulJ = { v: 'Batch masuk sampai timer mulai (I → J)' };
  const sheet = (n, i) => ({
    getName: () => n, getIndex: () => i, getMaxColumns: () => 26, getMaxRows: () => 1000, insertRowsAfter() {}, insertColumnsAfter() {}, setColumnWidth() {}, setRowHeight() {}, setFrozenRows() {},
    insertColumnBefore: c => ops.push(['sisip', n, c]), getConditionalFormatRules: () => [], setConditionalFormatRules: a => ops.push(['warna', n, a.length]),
    getRange: (a, c) => { const r = new Proxy({}, { get: (_, m) => m === 'getValue' ? () => (n === 'MB Rincian Durasi' && a === 4 && c === 10 ? judulJ.v : '') : (...x) => { ops.push([m, n, a, c, x[0]]); return r; } }); return r; } });
  ['MB Input Data', 'MB Rincian Durasi', 'MB Hasil'].forEach((n, i) => { S[n] = sheet(n, i + 14); });
  const ss = { getSheetByName: n => S[n] || null, deleteSheet: sh => { ops.push(['hapus', sh.getName()]); delete S[sh.getName()]; }, insertSheet: (n, i) => { ops.push(['baru', n, i]); return (S[n] = sheet(n, i + 1)); } };
  const c = { SpreadsheetApp: { getActive: () => ss, newConditionalFormatRule: aturanTiruan }, console: { log() {} } };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), c);
  vm.runInContext('pasangMBMulaiPotong()', c);
  assert.ok(ops.some(o => o[0] === 'sisip' && o[1] === 'MB Rincian Durasi' && o[2] === 10), 'kolom J disisipkan');
  assert.ok(!ops.some(o => o[1] === 'MB Input Data'), 'MB Input Data tidak disentuh');
  assert.ok(ops.some(o => o[0] === 'hapus' && o[1] === 'MB Hasil') && ops.some(o => o[0] === 'baru' && o[1] === 'MB Hasil' && o[2] === 15), 'MB Hasil dibuat ulang di posisi sama');
  const rumus = ops.find(o => o[0] === 'setFormulas' && o[1] === 'MB Rincian Durasi')[4];
  assert.match(rumus[0][9], /'MB Input Data'!L5-'MB Input Data'!I5/, 'kolom J: Batch Masuk sampai Mulai Potong');
  assert.match(rumus[0][19], /'MB Input Data'!I5-'MB Input Data'!I4/, 'cycle line pindah ke kolom T');
  judulJ.v = 'Batch masuk sampai mulai potong (I → L)';
  assert.throws(() => vm.runInContext('pasangMBMulaiPotong()', c), /sudah ada/);
});
