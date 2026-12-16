// Tes Code.gs dengan sheet tiruan: tidak butuh akun Google.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mockSheet, loadCodeGs } from './helpers.mjs';

// Kolom sesuai template: Input Data isian A..AC, rumus mulai AD, ID di AO.
// Ukuran PN isian A..J, rumus mulai K, ID Batch S, ID T. Setting Pisau isian A..H, rumus I, ID Batch J, ID K.
const ID_B = 41, ID_U = 20, ID_P = 11;

function setup(rumusSampai = 25) {
  const B = mockSheet(40, 45, 30, rumusSampai);
  const U = mockSheet(40, 22, 11, rumusSampai);
  const P = mockSheet(40, 12, 9, rumusSampai);
  const { post, ctx } = loadCodeGs({ 'Input Data': B, 'Ukuran PN': U, 'Setting Pisau': P });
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
  assert.equal(B.BG[6][9], '#ffffff', 'kuning dibersihkan');
  assert.equal(U.BG[5][10], '#ffffff', 'baris ukuran yang hilang ikut bersih');
  assert.equal(B.BG[6][11], '#ff0000', 'warna lain tetap');
  post({ action: 'upsert', sid: 'A', rows: [row], sizes: [], knives: [] });
  post({ action: 'delete', sid: 'A' });
  assert.equal(B.BG[6][9], '#ffffff', 'hapus pengamatan ikut membersihkan kuning');
});
