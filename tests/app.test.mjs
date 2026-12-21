// Tes aplikasi di browser: alur pencatatan, salinan Excel, dan sinkron ke server Apps Script palsu.
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import fs from 'node:fs';
import { startStatic, startMock } from './helpers.mjs';

let app, mock, browser, ctx, page;
const wait = ms => new Promise(r => setTimeout(r, ms));

before(async () => {
  app = await startStatic();
  mock = await startMock();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await app?.close();
  await mock?.close();
});
beforeEach(async () => {
  mock.log.length = 0;
  mock.mode.slowTipe = mock.mode.failTipe = '';
  // Konteks baru = HP baru: penyimpanan kosong, service worker tidak dipakai supaya selalu memuat file terbaru
  ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.goto(app.url);
});
afterEach(async () => {
  assert.deepEqual(page.errors, [], 'tidak ada error JavaScript');
  await ctx.close();
});

async function connect(secret = 'k') {
  await page.click('[data-tab=atur]');
  await page.fill('#cfg-url', mock.url);
  await page.fill('#cfg-sec', secret);
  await page.click('#cfg-save');
  await page.waitForFunction(() => /Tersambung|Belum/.test(document.querySelector('#cfg-msg').textContent));
  await page.click('[data-tab=catat]');
}
async function observation(line, tipe, { pn = '1', noCallender = false, kg = '', sz = [] } = {}) {
  if (!(await page.isVisible('#setup'))) await page.click('#b-new');
  await page.selectOption('#f-line', line);
  await page.click('#b-setup');
  await page.fill('[data-f=tipe]', tipe);
  await page.fill('[data-f=pn]', pn);
  if (kg) await page.fill('[data-f=kg]', kg);
  for (const [k, [t, l]] of sz.entries()) { await page.fill(`[data-sz="${k}:t"]`, t); await page.fill(`[data-sz="${k}:l"]`, l); }
  if (noCallender) await page.uncheck('[data-f=cal]');
  await page.click('[data-a=meta]');
}
async function tapAll() {
  const names = [];
  while (!(await page.isDisabled('#b-next'))) {
    names.push((await page.innerText('#nx')).split(', ').slice(1).join(', '));
    await page.click('#b-next');
  }
  return names;
}
const deleted = () => page.evaluate(() => JSON.parse(localStorage.getItem('ct2.deleted') || '[]').length);
const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(200); } return false; };

test('langkah pengamatan: line wajib dipilih dan terkunci setelah ada pencetan', async () => {
  assert.ok(await page.isVisible('#setup'));
  assert.ok(!(await page.isVisible('#dock')), 'tombol Pencet belum muncul');
  await page.click('#b-setup');
  assert.match(await page.innerText('#toast'), /Pilih line/);
  await observation('Line 1', 'TN 7052');
  assert.equal(await page.locator('#b-ubah').count(), 1, 'Ubah ada sebelum ada pencetan');
  await page.click('#b-next');
  assert.equal(await page.locator('#b-ubah').count(), 0, 'Ubah hilang setelah ada pencetan');
});

test('urutan titik Line 1 dan Line 3 tanpa callender', async () => {
  await observation('Line 1', 'A');
  const l1 = await tapAll();
  assert.equal(l1[0], 'Loading');
  assert.ok(l1.includes('Masuk Callender') && l1.includes('Bikin Roll'));
  assert.ok(!l1.includes('Transfer Selesai'), 'Transfer Selesai opsional, tidak masuk urutan wajib');
  assert.equal(l1.at(-1), 'Packing Selesai');

  await observation('Line 3', 'B', { pn: '2', noCallender: true });
  const l3 = await tapAll();
  assert.ok(!l3.includes('Masuk Callender P/N 1') && !l3.includes('Bikin Roll'), 'tanpa callender dan roll');
  assert.ok(l3.includes('Start Timer Open Mill') && l3.includes('Timer Open Mill Kelar'), 'timer open mill tetap ada');
  assert.ok(l3.includes('Mulai Potong Sleeting P/N 2') && l3.includes('Ujung Belakang Keluar Open Mill P/N 2'), 'sleeting per P/N');
});

test('salinan Excel punya kolom sesuai template', async () => {
  await observation('Line 1', 'A');
  await page.click('#b-next');
  await page.click('[data-tab=riwayat]');
  await page.click('[data-h=tog]');
  await page.click('[data-h=open]');
  await page.click('#b-copyh');
  const [head] = (await page.evaluate(() => navigator.clipboard.readText())).split('\n');
  const h = head.split('\t');
  assert.equal(h.length, 29);
  assert.deepEqual([h[0], h[7], h[8], h[13], h[27], h[28]], ['No', 'Ukuran', 'Sirine Open Mill', 'Transfer Selesai', 'Catatan', 'Jumlah Setting Pisau']);
});

test('data terkirim ke Sheet setelah dipencet', async () => {
  await connect();
  await observation('Line 1', 'KIRIM');
  await page.click('#b-next');
  assert.ok(await until(() => mock.log.some(x => x.action === 'upsert' && x.tipe === 'KIRIM')));
  assert.ok(await until(async () => /Terkirim/.test(await page.innerText('#sync'))));
});

test('pengamatan yang balasan kirimnya hilang tetap dihapus dari Sheet', { timeout: 90000 }, async () => {
  await connect();
  mock.mode.slowTipe = 'HANTU';
  await observation('Line 1', 'HANTU');
  await page.click('#b-next');
  assert.ok(await until(() => mock.log.some(x => x.tipe === 'HANTU')));
  await page.click('[data-tab=riwayat]');
  await page.click('[data-h=tog]');
  await page.click('[data-h=del]');
  await page.click('[data-h=del]');
  assert.equal(await deleted(), 1, 'perintah hapus masuk antrean');
  await wait(21000);
  mock.mode.slowTipe = '';
  await page.click('#sync');
  assert.ok(await until(async () => (await deleted()) === 0), 'antrean hapus terkirim');
  assert.ok(mock.log.some(x => x.action === 'delete'));
});

test('satu pengamatan yang ditolak tidak menahan pengamatan lain', async () => {
  await connect();
  mock.mode.failTipe = 'RUSAK';
  await observation('Line 1', 'RUSAK');
  await page.click('#b-next');
  await observation('Line 2', 'BAGUS');
  await page.click('#b-next');
  assert.ok(await until(() => mock.log.some(x => x.tipe === 'BAGUS')), 'pengamatan BAGUS tetap dikirim');
  await page.click('[data-tab=atur]');
  assert.ok(await until(async () => /penuh/.test(await page.innerText('#cfg-msg'))));
});

test('pengamatan yang dikosongkan dihapus dari Sheet', async () => {
  await connect();
  await observation('Line 1', 'KOSONG');
  await page.click('#b-next');
  assert.ok(await until(async () => /Terkirim/.test(await page.innerText('#sync'))));
  await page.click('[data-a=delb]');
  await page.click('[data-a=delb]');
  assert.ok(await until(() => mock.log.some(x => x.action === 'delete')));
});

test('gagal simpan di HP terlihat dan hilang setelah pulih', async () => {
  await observation('Line 1', 'A');
  await page.evaluate(() => { window.__set = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('penuh'); }; });
  await page.click('#b-next');
  assert.ok(await page.isVisible('#saveerr'));
  assert.match(await page.innerText('#sync'), /Gagal simpan/);
  await page.evaluate(() => { Storage.prototype.setItem = window.__set; });
  await page.click('#b-next');
  assert.ok(!(await page.isVisible('#saveerr')));
});

test('setting pisau dicatat per kejadian', async () => {
  await connect();
  await page.selectOption('#f-line', 'Line 3');
  await page.click('#b-setup');
  await page.fill('[data-f=tipe]', 'PISAU');
  await page.fill('[data-f=pn]', '2');
  await page.fill('[data-sz="1:t"]', '3');
  await page.fill('[data-sz="1:l"]', '500');
  await page.click('[data-a=meta]');
  await page.click('[data-a=grp] >> nth=2').catch(() => {});
  for (let i = 0; i < 2; i++) {
    await page.click('[data-a=spstart][data-pn="2"]');
    await wait(1100);
    await page.click('[data-a=spstop]');
  }
  assert.equal(await page.locator('.spc').count(), 2);
  assert.ok(await until(() => mock.log.some(x => x.action === 'upsert' && (x.body.knives || []).length === 2)));
  const k = mock.log.filter(x => x.action === 'upsert').at(-1).body.knives[0];
  assert.equal(k.values[4], 2, 'untuk P/N 2');
  assert.equal(k.values[5], '3x500', 'ukuran ikut P/N 2');
});

test('urungkan pencetan terakhir dari notifikasi', async () => {
  await observation('Line 1', 'A');
  await page.click('#b-next');
  assert.match(await page.innerText('#toast'), /Loading .* tercatat/);
  await page.click('#b-undo');
  assert.equal(await page.innerText('#nx').then(t => t.split(', ')[1]), 'Loading', 'Loading kosong lagi');
  assert.equal(await page.locator('.pt[data-k="load"] .stamp').innerText(), 'Pencet');
});

test('ringkasan hanya menampilkan durasi yang sudah terisi', async () => {
  await observation('Line 1', 'A');
  const labels = async () => page.locator('.tile span').allInnerTexts();
  assert.deepEqual(await labels(), ['Batch berurutan']);
  for (let i = 0; i < 4; i++) await page.click('#b-next');
  assert.ok((await labels()).includes('Kneader'), 'Kneader muncul setelah Loading sampai Conveyor dicatat');
});

test('notifikasi urungkan muncul di atas tombol bawah, bukan menutupi jam', async () => {
  await observation('Line 1', 'A');
  await page.click('#b-next');
  const t = await page.locator('#toast').boundingBox();
  const d = await page.locator('#dock').boundingBox();
  assert.ok(t.y + t.height <= d.y, 'notifikasi berada di atas dock');
  assert.ok(t.y > 740 / 2, 'notifikasi di separuh bawah layar');
});

test('urungkan sirine yang membuat batch baru ikut menghapus batch itu', async () => {
  await observation('Line 1', 'A');
  await page.click('#b-sir');
  await wait(5200);
  const count = () => page.locator('#btabs [data-i]:not([data-i=new])').count();
  assert.equal(await count(), 1);
  await page.click('#b-sir');
  assert.equal(await count(), 2, 'sirine kedua membuat B2');
  await page.click('#b-undo');
  assert.equal(await count(), 1, 'B2 kosong ikut hilang');
});

test('Transfer Selesai opsional muncul di bar bawah setelah Conveyor', async () => {
  await observation('Line 1', 'A');
  for (let i = 0; i < 3; i++) await page.click('#b-next');
  assert.ok(!(await page.isVisible('#b-tsel')), 'belum muncul sebelum Conveyor');
  await page.click('#b-next');
  assert.ok(await page.isVisible('#b-tsel'));
  assert.equal((await page.innerText('#nx')).split(', ')[1], 'Masuk Open Mill', 'yang disorot tetap Masuk Open Mill');
  await page.click('#b-tsel');
  assert.ok(!(await page.isVisible('#b-tsel')));
  await page.click('#b-next');
  assert.ok((await page.locator('.tile span').allInnerTexts()).includes('Transfer'), 'total Transfer muncul setelah Masuk Open Mill');
  await page.click('[data-tid=tr]');
  const det = await page.innerText('.tdet');
  assert.ok(det.includes('Karet nyangkut') && det.includes('Transfer'));
  const groups = await page.locator('[data-a=grp] span:first-child').allInnerTexts();
  assert.deepEqual(groups.map(g => g.replace(/^[▸▾] /, '')), ['Kneader', 'Open Mill', 'Callender', 'Packing']);
});

async function manualLoading(jam) {
  await page.click('.pt[data-k=load] [data-a=more]');
  await page.fill('.pt[data-k=load] [data-a=man]', jam);
  await page.click('.pt[data-k=load] [data-a=mansave]');
}

test('jam manual tidak masuk Catatan, dikirim sebagai tanda kolom kuning', async () => {
  await connect();
  await observation('Line 1', 'MAN');
  await page.click('#b-next');
  await manualLoading('08:39:32');
  assert.ok(await until(() => mock.log.some(x => x.action === 'upsert' && x.body.rows.at(-1).manual.length)));
  const r = mock.log.filter(x => x.action === 'upsert').at(-1).body.rows.at(-1);
  assert.deepEqual(r.manual, [9], 'kolom J (Loading)');
  assert.equal(r.values[9], '08:39:32');
  assert.doesNotMatch(r.values[27], /manual/i);
});

test('riwayat: tombol baru muncul setelah pengamatan dipencet, lalu unduh Excel', async () => {
  await observation('Line 1', 'XL');
  await page.click('#b-next');
  await page.click('#b-next');
  await manualLoading('08:39:32');
  await page.click('[data-tab=riwayat]');
  assert.equal(await page.locator('[data-h=xlsx]').count(), 0, 'tertutup dulu');
  await page.click('[data-h=tog]');
  assert.ok(await page.isVisible('[data-h=xlsx]'));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-h=xlsx]')]);
  assert.match(dl.suggestedFilename(), /\.xlsx$/);
  const buf = fs.readFileSync(await dl.path());
  assert.equal(buf.readUInt32LE(0), 0x04034b50, 'file zip');
  const txt = buf.toString('utf8');
  for (const n of ['Input Data', 'Ukuran PN', 'Setting Pisau', 'Rincian Durasi', 'Rincian PN']) assert.ok(txt.includes('name="' + n + '"'));
  assert.match(txt, /<c r="J5" s="4">/, 'Loading manual berwarna kuning');
  assert.match(txt, /<c r="K5" s="3">/, 'Start Timer Kneader dipencet biasa, tanpa warna');
  assert.match(txt, /<c r="AD5" t="inlineStr"><is><t xml:space="preserve">[^<]+:[^<]+<\/t>/, 'ID Batch di kolom AD');
  assert.match(txt, /<c r="I5" s="5"><f>IF\(AND\(ISNUMBER\('Input Data'!J5\),ISNUMBER\('Input Data'!K5\)\),'Input Data'!K5-'Input Data'!J5,&quot;&quot;\)<\/f>/, 'rumus Loading di Rincian Durasi');
  assert.match(txt, /fullCalcOnLoad="1"/);
  await page.click('[data-h=tog]');
  assert.equal(await page.locator('[data-h=xlsx]').count(), 0, 'tertutup lagi');
});

test('kotak ringkasan bisa dipencet untuk melihat rincian', async () => {
  await observation('Line 1', 'R');
  for (let i = 0; i < 4; i++) await page.click('#b-next');
  assert.equal(await page.locator('.tdet').count(), 0);
  await page.click('[data-tid=kn]');
  const t = await page.innerText('.tdet');
  assert.match(t, /Rincian Kneader/);
  for (const x of ['Loading', 'Proses kneader', 'Keluarin karet']) assert.ok(t.includes(x), x);
  await page.click('[data-tid=kn]');
  assert.equal(await page.locator('.tdet').count(), 0, 'tertutup lagi');
});

test('aplikasi yang dilanjutkan pindah sendiri ke versi baru walau cache browser masih lama', { timeout: 60000 }, async () => {
  const os = await import('node:os');
  const path = await import('node:path');
  const { ROOT } = await import('./helpers.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-'));
  for (const f of fs.readdirSync(ROOT)) if (/\.(html|js|webmanifest|png)$/.test(f)) fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  // Seperti GitHub Pages: browser boleh menyimpan file 10 menit
  const srv = await startStatic(dir, { 'Cache-Control': 'max-age=600' });
  const c2 = await browser.newContext({ viewport: { width: 360, height: 740 } });
  try {
    const pg = await c2.newPage();
    await pg.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
    await pg.goto(srv.url);
    await pg.waitForFunction(() => navigator.serviceWorker.controller);
    await pg.reload();
    await pg.waitForFunction(() => navigator.serviceWorker.controller);
    const lama = await pg.evaluate(() => document.querySelector('#ver').textContent);
    for (const f of ['index.html', 'sw.js']) {
      const p = path.join(dir, f);
      fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/VER='[\d.]+'/, "VER='9.9.9'").replace(/ct-[\d.]+/, 'ct-9.9.9'));
    }
    // Aplikasi kembali tampil tanpa dibuka ulang
    await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await pg.waitForFunction(() => document.querySelector('#ver') && document.querySelector('#ver').textContent === 'Versi 9.9.9', null, { timeout: 20000 });
    assert.notEqual(lama, 'Versi 9.9.9');
  } finally {
    await c2.close();
    await srv.close();
  }
});

test('dibuka ulang dengan data yang sudah ada: tidak error, versi dan pengaturan tampil', async () => {
  await connect();
  await observation('Line 3', 'ULANG', { pn: '2' });
  for (let i = 0; i < 12; i++) await page.click('#b-next');
  await page.reload();
  await page.waitForTimeout(500);
  assert.deepEqual(page.errors, [], 'tidak ada error saat dibuka dengan data lama');
  await page.click('[data-tab=atur]');
  assert.match(await page.innerText('#ver'), /^Versi \d/);
  assert.equal(await page.inputValue('#cfg-sec'), 'k', 'kode rahasia tetap yang tersimpan');
});

async function sampaiKe(teks) {
  for (let i = 0; i < 40 && !(await page.innerText('#nx')).includes(teks); i++) await page.click('#b-next');
}
const pencet = k => page.click(`.pt[data-k="${k}"] [data-a=stamp]`);

test('2 P/N: timbang dan kg per P/N, urutan bebas, baris ukuran urut jam', async () => {
  await connect();
  await observation('Line 3', 'KG', { pn: '2', kg: '50', sz: [['4', '400'], ['3', '300']] });
  await sampaiKe('Masuk Callender');
  await page.click('[data-a=tbstart][data-pn="2"]');
  await page.waitForTimeout(1100);
  await page.click('[data-a=tbstop][data-pn="2"]');
  await page.fill('[data-kgp="1"]', '20');
  await page.fill('[data-kgp="0"]', '25');
  await page.locator('[data-kgp="0"]').blur();
  assert.match(await page.innerText('.kgw'), /45 tidak sama dengan kg\/batch 50/);
  await page.fill('[data-kgp="0"]', '30');
  await page.locator('[data-kgp="0"]').blur();
  assert.equal(await page.locator('.kgw').count(), 0, 'peringatan hilang kalau jumlahnya pas');
  // P/N 2 duluan
  await pencet('mcal#2');
  assert.match(await page.innerText('#nx'), /P\/N 1/, 'P/N yang terlewat disarankan berikutnya');
  await page.waitForTimeout(1100);
  await pencet('ubc#2');
  await page.waitForTimeout(1100);
  await pencet('mcal#1');
  await page.waitForTimeout(1100);
  await pencet('ubc#1');
  assert.equal(await page.locator('.pt .wr').count(), 0, 'tidak ada peringatan urutan antar P/N');
  assert.ok(await until(() => { const u = mock.log.filter(x => x.action === 'upsert').at(-1); return u && u.body.sizes.length === 2 && u.body.sizes[1].values[12]; }));
  const u = mock.log.filter(x => x.action === 'upsert').at(-1).body;
  const [a, b] = u.sizes;
  assert.equal(a.values[4], 2, 'P/N 2 di baris pertama karena mulai duluan');
  assert.equal(a.values[7], '20');
  assert.ok(a.values[9] && a.values[10], 'jam timbang P/N 2');
  assert.equal(b.values[7], '30');
  assert.equal(b.values[9], '', 'P/N 1 tidak ditimbang');
  const row = u.rows.at(-1).values;
  assert.equal(row[20], a.values[11], 'Masuk Callender = mulai paling awal');
  assert.equal(row[24], b.values[12], 'Ujung Belakang Masuk Conveyor = selesai paling akhir');
});

test('1 P/N: tidak ada timbang, kg ikut kg/batch', async () => {
  await connect();
  await observation('Line 3', 'SATU', { kg: '48' });
  await sampaiKe('Masuk Callender');
  assert.equal(await page.locator('[data-a=tbstart]').count(), 0);
  await page.click('#b-next');
  const cari = () => mock.log.filter(x => x.action === 'upsert' && x.body.sizes.some(z => z.values[2] === 'SATU')).at(-1);
  assert.ok(await until(() => cari()), 'baris ukuran terkirim');
  const sz = cari().body.sizes[0].values;
  assert.equal(sz.length, 13);
  assert.equal(sz[7], '48');
});

test('dua batch jalan bareng: satu tombol per batch, pencetan masuk ke batch yang benar', async () => {
  await connect();
  await observation('Line 1', 'DUA');
  await page.click('#b-sir'); // Sirine B1
  for (let i = 0; i < 4; i++) await page.click('#b-next'); // B1 sampai Conveyor
  await page.click('#b-sir'); // B2 dibuat dari Sirine
  const gos = page.locator('#gos .go');
  assert.equal(await gos.count(), 2);
  const label = await gos.allInnerTexts();
  assert.match(label[0], /^B1\s*Masuk Open Mill/, 'batch lama di atas');
  assert.match(label[1], /^B2\s*Loading/);
  assert.equal(await page.innerText('#btabs button.on'), 'B1', 'tab tetap B1 setelah Sirine');
  // Tombol opsional memakai nama batch dan hanya untuk batch di tahap itu
  assert.deepEqual((await page.locator('#opts button').allInnerTexts()).map(t => t.replace(/\s+/g, ' ')), ['B1 · Transfer Selesai']);
  // Pencet tombol B2 saat tab B1 terbuka
  await gos.nth(1).click();
  assert.equal(await page.innerText('#btabs button.on'), 'B1', 'tab tidak pindah');
  assert.match(await page.innerText('#toast'), /^B2, Loading/);
  await page.click('#b-next'); // tombol B1 = tab aktif
  assert.match(await page.innerText('#toast'), /^B1, Masuk Open Mill/);
  assert.deepEqual((await page.locator('#opts button').allInnerTexts()).map(t => t.replace(/\s+/g, ' ')), ['B1 · Tipisin'], 'Transfer Selesai hilang, Tipisin B1 muncul');
  const kirim = () => mock.log.filter(x => x.action === 'upsert').at(-1);
  assert.ok(await until(() => { const u = kirim(); return u && u.body.rows.filter(r => r.values[4] === 'DUA').length === 2 && u.body.rows.at(-1).values[9] && u.body.rows.filter(r => r.values[4] === 'DUA')[0].values[14]; }));
  const rows = kirim().body.rows.filter(r => r.values[4] === 'DUA');
  assert.ok(rows[0].values[14], 'Masuk Open Mill tercatat di baris B1');
  assert.equal(rows[1].values[14], '', 'tidak tercatat di baris B2');
  assert.ok(rows[1].values[9], 'Loading tercatat di baris B2');
});

test('batch selesai: tempatnya tetap beberapa detik lalu hilang, tombol lain tidak bergeser saat itu', async () => {
  await observation('Line 1', 'SELESAI');
  await page.click('#b-sir');
  for (let i = 0; i < 30 && !(await page.innerText('#nx')).includes('Packing Selesai'); i++) await page.click('#b-next');
  await page.click('#b-sir');
  const gos = page.locator('#gos .go');
  await gos.nth(0).click(); // B1 Packing Selesai
  assert.equal(await gos.count(), 2, 'tempat B1 masih ada');
  assert.match(await gos.nth(0).innerText(), /B1\s*selesai/);
  assert.ok(await gos.nth(0).isDisabled());
  await page.waitForFunction(() => document.querySelectorAll('#gos .go').length === 1, null, { timeout: 5000 });
  assert.equal(await page.innerText('#gos .go'), 'Pencet', 'tinggal satu batch: tampilan biasa');
});

test('riwayat: pengamatan kosong dibuang, tidak ada tulisan NaN', async () => {
  await connect();
  await observation('Line 1', 'ISI');
  await page.click('#b-next');
  await page.click('#b-new'); // pengamatan kosong 1
  await page.click('#b-new'); // pengamatan kosong 2, yang ini sedang dibuka
  await page.click('[data-tab=riwayat]');
  const teks = await page.innerText('#hist');
  assert.doesNotMatch(teks, /NaN/);
  assert.equal(await page.locator('#hist .hcard').count(), 2, 'yang berisi dan yang sedang dibuka');
  assert.match(teks, /Belum ada isinya/);
});
