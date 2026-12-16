// Tes Code.gs dengan sheet tiruan: tidak butuh akun Google.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mockSheet, loadCodeGs } from './helpers.mjs';
import fs from 'node:fs';
import vm from 'node:vm';

// Kolom sesuai template: Input Data isian A..AC, ID Batch di AD. Ukuran PN isian A..J, ID Batch K, ID P/N L.
// Setting Pisau isian A..H, ID Batch I, ID Setting J. Rumus ada di Rincian Durasi (kolom H) dan Rincian PN (kolom G).
const ID_B = 30, ID_U = 12, ID_P = 10;

function setup(rumusSampai = 25, rincian = true) {
  const B = mockSheet(40, 32, 0, 0);
  const U = mockSheet(40, 14, 0, 0);
  const P = mockSheet(410, 12, 0, 0);
  const sheets = { 'Input Data': B, 'Ukuran PN': U, 'Setting Pisau': P };
  if (rincian) {
    sheets['Rincian Durasi'] = mockSheet(40, 40, 8, rumusSampai);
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
  const size = { key: 'A:b0:pn1', batchKey: 'A:b0', values: ['2026-12-14', 'Line 3', 'TN', 1, 1, '4', '400', 'Callender', '08:00:00', '08:01:00'], manual: [9] };
  assert.equal(post({ action: 'upsert', sid: 'A', rows: [row], sizes: [size], knives: [] }).ok, true);
  assert.equal(B.BG[6][9], kuning, 'Input Data kolom I');
  assert.equal(B.BG[6][10], '#ffffff');
  assert.equal(U.BG[5][10], kuning, 'Ukuran PN kolom J');
  post({ action: 'upsert', sid: 'A', rows: [batchRow('A', 0)], sizes: [], knives: [] });
  assert.equal(B.BG[6][9], '#fff2cc', 'kuning dikembalikan ke warna sel isian');
  assert.equal(U.BG[5][10], '#fff2cc', 'baris ukuran yang hilang ikut bersih');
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
  assert.equal(k('durasi', 'jarak'), 'AI', 'jarakTipe dan kgPrev memakai AI');
  assert.equal(k('durasi', 'kneader'), 'H', 'batas Code.gs kolom 8');
  assert.deepEqual(['durasi', 'jeda', 'pisau', 'lain', 'idBatch'].map(x => k('pn', x)), ['G', 'H', 'I', 'K', 'L']);
});

test('pasangRincian: cek susunan, pindah rumus Hasil, hapus kolom lama, tidak jalan dua kali', () => {
  const ops = [];
  const isi = { 'Input Data': { AD4: 'Durasi Kneader (mnt:dtk)', AN4: 'Selisih Loading dan Sirine (mnt:dtk)', AO4: 'ID App' },
    'Ukuran PN': { K4: 'Durasi P/N (mnt:dtk)', S4: 'ID Batch', T4: 'ID App' }, 'Setting Pisau': { I4: 'Durasi (mnt:dtk)', J4: 'ID Batch' } };
  const hasil = [['', "=MEDIAN('Input Data'!$AD$5:$AD$204)"], ["=SUMIFS('Input Data'!$AM$5:$AM$204,'Input Data'!$D$5:$D$204,A21)", '=1+1']];
  const urutan = ['Input Data', 'Ukuran PN', 'Setting Pisau', 'Hasil'];
  const sheet = n => ({
    getName: () => n, getIndex: () => urutan.indexOf(n) + 1, getMaxColumns: () => 26, getMaxRows: () => 1000,
    insertColumnsAfter() {}, insertRowsAfter() {}, setColumnWidth() {}, setFrozenRows() {},
    deleteColumns: (c, m) => ops.push(['hapus', n, c, m]),
    getDataRange: () => ({ getFormulas: () => hasil }),
    getRange: (a, c) => { const r = { getValue: () => (isi[n] || {})[a] || '', setValue: v => (ops.push(['isi', n, a, v]), r), setValues: () => r, setFormulas: () => r,
      setFormula: v => (ops.push(['rumus', n, a, c, v]), r), setNumberFormat: () => r, setFontWeight: () => r, setBackground: () => r, setWrap: () => r, setVerticalAlignment: () => r }; return r; }
  });
  const S = {};
  const ss = { getSheetByName: n => urutan.includes(n) ? (S[n] ||= sheet(n)) : null, insertSheet: (n, i) => { urutan.splice(i, 0, n); ops.push(['sheet', n, i]); return (S[n] = sheet(n)); } };
  const src = fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
  const c = { SpreadsheetApp: { getActive: () => ss } };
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
  assert.deepEqual(rumus, ["=MEDIAN('Rincian Durasi'!$H$5:$H$204)", "=SUMIFS('Rincian Durasi'!$AK$5:$AK$204,'Input Data'!$D$5:$D$204,A21)"]);
  assert.ok(ops.some(o => o[0] === 'isi' && o[1] === 'Input Data' && o[2] === 'AD4' && o[3] === 'ID Batch'));
  assert.throws(() => vm.runInContext('pasangRincian()', c), /sudah ada/);
});
