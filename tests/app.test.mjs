// Tes aplikasi di browser: alur pencatatan, salinan Excel, dan sinkron ke server Apps Script palsu.
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import fs from 'node:fs';
import { startStatic, startMock } from './helpers.mjs';

let app, mock, browser, ctx, page;
const wait = ms => new Promise(r => setTimeout(r, ms));
// Pencetan di bar bawah seperti tangan manusia: lewat dari jeda pencet dobel (600 ms) sejak pencetan sebelumnya
const tekan = async sel => { await page.clock.fastForward(650); await page.click(sel); };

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
  // Jam palsu yang tetap berjalan, supaya tes bisa melewati jeda pencet dobel 600 ms tanpa menunggu sungguhan
  await page.clock.install();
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
    await tekan('#b-next');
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
  await tekan('#b-next');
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
  await tekan('#b-next');
  await page.click('[data-tab=riwayat]');
  await page.click('[data-h=tog]');
  await page.click('[data-h=open]');
  await page.click('#b-copyh');
  const [head] = (await page.evaluate(() => navigator.clipboard.readText())).split('\n');
  const h = head.split('\t');
  assert.equal(h.length, 30);
  assert.deepEqual([h[0], h[7], h[8], h[13], h[27], h[28], h[29]], ['No', 'Ukuran', 'Sirine Open Mill', 'Transfer Selesai', 'Catatan', 'Tidak dihitung', 'Jumlah Setting Pisau']);
});

test('data terkirim ke Sheet setelah dipencet', async () => {
  await connect();
  await observation('Line 1', 'KIRIM');
  await tekan('#b-next');
  assert.ok(await until(() => mock.log.some(x => x.action === 'upsert' && x.tipe === 'KIRIM')));
  assert.ok(await until(async () => /Terkirim/.test(await page.innerText('#sync'))));
});

test('pengamatan yang balasan kirimnya hilang tetap dihapus dari Sheet', { timeout: 90000 }, async () => {
  await connect();
  mock.mode.slowTipe = 'HANTU';
  await observation('Line 1', 'HANTU');
  await tekan('#b-next');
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
  await tekan('#b-next');
  await observation('Line 2', 'BAGUS');
  await tekan('#b-next');
  assert.ok(await until(() => mock.log.some(x => x.tipe === 'BAGUS')), 'pengamatan BAGUS tetap dikirim');
  await page.click('[data-tab=atur]');
  assert.ok(await until(async () => /penuh/.test(await page.innerText('#cfg-msg'))));
});

test('pengamatan yang dikosongkan dihapus dari Sheet', async () => {
  await connect();
  await observation('Line 1', 'KOSONG');
  await tekan('#b-next');
  assert.ok(await until(async () => /Terkirim/.test(await page.innerText('#sync'))));
  await page.click('[data-a=delb]');
  await page.click('[data-a=delb]');
  assert.ok(await until(() => mock.log.some(x => x.action === 'delete')));
});

test('gagal simpan di HP terlihat dan hilang setelah pulih', async () => {
  await observation('Line 1', 'A');
  await page.evaluate(() => { window.__set = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('penuh'); }; });
  await tekan('#b-next');
  assert.ok(await page.isVisible('#saveerr'));
  assert.match(await page.innerText('#sync'), /Gagal simpan/);
  await page.evaluate(() => { Storage.prototype.setItem = window.__set; });
  await tekan('#b-next');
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
  await tekan('#b-next');
  assert.match(await page.innerText('#toast'), /Loading .* tercatat/);
  await page.click('#b-undo');
  assert.equal(await page.innerText('#nx').then(t => t.split(', ')[1]), 'Loading', 'Loading kosong lagi');
  assert.equal(await page.locator('.pt[data-k="load"] .stamp').innerText(), 'Pencet');
});

test('ringkasan hanya menampilkan durasi yang sudah terisi', async () => {
  await observation('Line 1', 'A');
  const labels = async () => page.locator('.tile span').allInnerTexts();
  assert.deepEqual(await labels(), ['Batch berurutan']);
  for (let i = 0; i < 4; i++) await tekan('#b-next');
  assert.ok((await labels()).includes('Kneader'), 'Kneader muncul setelah Loading sampai Conveyor dicatat');
});

test('notifikasi urungkan muncul di atas tombol bawah, bukan menutupi jam', async () => {
  await observation('Line 1', 'A');
  await tekan('#b-next');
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
  for (let i = 0; i < 3; i++) await tekan('#b-next');
  assert.ok(!(await page.isVisible('#b-tsel')), 'belum muncul sebelum Conveyor');
  await tekan('#b-next');
  assert.ok(await page.isVisible('#b-tsel'));
  assert.equal((await page.innerText('#nx')).split(', ')[1], 'Masuk Open Mill', 'yang disorot tetap Masuk Open Mill');
  await tekan('#b-tsel');
  assert.ok(!(await page.isVisible('#b-tsel')));
  await tekan('#b-next');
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
  await tekan('#b-next');
  await manualLoading('08:39:32');
  assert.ok(await until(() => mock.log.some(x => x.action === 'upsert' && x.body.rows.at(-1).manual.length)));
  const r = mock.log.filter(x => x.action === 'upsert').at(-1).body.rows.at(-1);
  assert.deepEqual(r.manual, [9], 'kolom J (Loading)');
  assert.equal(r.values[9], '08:39:32');
  assert.doesNotMatch(r.values[27], /manual/i);
});

test('riwayat: tombol baru muncul setelah pengamatan dipencet, lalu unduh Excel', async () => {
  await observation('Line 1', 'XL');
  await tekan('#b-next');
  await tekan('#b-next');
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
  assert.match(txt, /<c r="AE5" t="inlineStr"><is><t xml:space="preserve">[^<]+:[^<]+<\/t>/, 'ID Batch di kolom AE');
  assert.match(txt, /<c r="I5" s="5"><f>IF\(AND\(ISNUMBER\('Input Data'!J5\),ISNUMBER\('Input Data'!K5\)\),'Input Data'!K5-'Input Data'!J5,&quot;&quot;\)<\/f>/, 'rumus Loading di Rincian Durasi');
  assert.match(txt, /fullCalcOnLoad="1"/);
  await page.click('[data-h=tog]');
  assert.equal(await page.locator('[data-h=xlsx]').count(), 0, 'tertutup lagi');
});

test('kotak ringkasan bisa dipencet untuk melihat rincian', async () => {
  await observation('Line 1', 'R');
  for (let i = 0; i < 4; i++) await tekan('#b-next');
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
  for (let i = 0; i < 12; i++) await tekan('#b-next');
  await page.reload();
  await page.waitForTimeout(500);
  assert.deepEqual(page.errors, [], 'tidak ada error saat dibuka dengan data lama');
  await page.click('[data-tab=atur]');
  assert.match(await page.innerText('#ver'), /^Versi \d/);
  assert.equal(await page.inputValue('#cfg-sec'), 'k', 'kode rahasia tetap yang tersimpan');
});

async function sampaiKe(teks) {
  for (let i = 0; i < 40 && !(await page.innerText('#nx')).includes(teks); i++) await tekan('#b-next');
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
  await tekan('#b-next');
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
  for (let i = 0; i < 4; i++) await tekan('#b-next'); // B1 sampai Conveyor
  await page.click('#b-sir'); // B2 dibuat dari Sirine
  const gos = page.locator('#gos .go');
  assert.equal(await gos.count(), 2);
  const label = await gos.allInnerTexts();
  assert.match(label[0], /^B1\s*Masuk Open Mill/, 'batch lama di atas');
  assert.match(label[1], /^B2\s*Loading/);
  assert.equal(await page.innerText('#btabs button.on'), 'B1', 'tab tetap B1 setelah Sirine');
  // Tombol opsional ada di baris batch-nya sendiri, nama batch di aria-label, hanya untuk batch di tahap itu
  const opsi = async () => page.locator('[data-opt]').evaluateAll(l => l.map(x => [x.getAttribute('aria-label'), x.closest('.gorow').querySelector('.go .bt').textContent]));
  assert.deepEqual(await opsi(), [['B1, Transfer Selesai', 'B1']]);
  // Pencet tombol B2 saat tab B1 terbuka
  await page.clock.fastForward(650); await gos.nth(1).click();
  assert.equal(await page.innerText('#btabs button.on'), 'B1', 'tab tidak pindah');
  assert.match(await page.innerText('#toast'), /^B2, Loading/);
  await tekan('#b-next'); // tombol B1 = tab aktif
  assert.match(await page.innerText('#toast'), /^B1, Masuk Open Mill/);
  assert.deepEqual(await opsi(), [['B1, Tipisin', 'B1']], 'Transfer Selesai hilang, Tipisin B1 muncul');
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
  for (let i = 0; i < 30 && !(await page.innerText('#nx')).includes('Packing Selesai'); i++) await tekan('#b-next');
  await page.click('#b-sir');
  const gos = page.locator('#gos .go');
  await page.clock.fastForward(650); await gos.nth(0).click(); // B1 Packing Selesai
  assert.equal(await gos.count(), 2, 'tempat B1 masih ada');
  assert.match(await gos.nth(0).innerText(), /B1\s*selesai/);
  assert.ok(await gos.nth(0).isDisabled());
  await page.waitForFunction(() => document.querySelectorAll('#gos .go').length === 1, null, { timeout: 5000 });
  assert.equal(await page.innerText('#gos .go'), 'Pencet', 'tinggal satu batch: tampilan biasa');
});

test('riwayat: pengamatan kosong dibuang, tidak ada tulisan NaN', async () => {
  await connect();
  await observation('Line 1', 'ISI');
  await tekan('#b-next');
  await page.click('#b-new'); // pengamatan kosong 1
  await page.click('#b-new'); // pengamatan kosong 2, yang ini sedang dibuka
  await page.click('[data-tab=riwayat]');
  const teks = await page.innerText('#hist');
  assert.doesNotMatch(teks, /NaN/);
  assert.equal(await page.locator('#hist .hcard').count(), 2, 'yang berisi dan yang sedang dibuka');
  assert.match(teks, /Belum ada isinya/);
});

/* ---------- sheet Laporan ---------- */
// Baca isi file .xlsx (zip tanpa kompresi) jadi { nama file: isi }
function bacaZip(buf) {
  const out = {};
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const n = buf.readUInt32LE(i + 18), ln = buf.readUInt16LE(i + 26), lx = buf.readUInt16LE(i + 28);
    const nama = buf.toString('utf8', i + 30, i + 30 + ln);
    out[nama] = buf.toString('utf8', i + 30 + ln + lx, i + 30 + ln + lx + n);
    i += 30 + ln + lx + n;
  }
  return out;
}
// Sel per sheet: { A1: { v, f, t } }
function sel(xml) {
  const c = {};
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const isi = m[3] || '', f = isi.match(/<f[^>]*>([\s\S]*?)<\/f>/), v = isi.match(/<v>([\s\S]*?)<\/v>/), t = isi.match(/<t[^>]*>([\s\S]*?)<\/t>/);
    c[m[1]] = { f: f && f[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'), v: v ? v[1] : null, t: t ? t[1] : null };
  }
  return c;
}
async function unduhLaporan() {
  await page.click('[data-tab=riwayat]');
  await page.locator('[data-h=tog]').first().click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-h=xlsx]')]);
  const z = bacaZip(fs.readFileSync(await dl.path()));
  return { z, lap: sel(z['xl/worksheets/sheet1.xml']), inp: sel(z['xl/worksheets/sheet2.xml']) };
}
// Baris di Laporan yang kolom A-nya berisi teks tertentu (dicari mulai baris tertentu)
const barisLap = (lap, teks, dari = 1) => { for (let r = dari; r < 80; r++) if (lap['A' + r] && lap['A' + r].t === teks) return r; return null; };
// Hitungan manual dari jam di Input Data (pecahan hari)
const jam = (inp, k, r) => (inp[k + r] && inp[k + r].v != null ? Number(inp[k + r].v) : null);
function selisih(inp, a, b) {
  const out = [];
  for (let r = 5; inp['AE' + r]; r++) { const x = jam(inp, a, r), y = jam(inp, b, r); if (x != null && y != null) out.push(y - x); }
  return out;
}
const rata = a => a.reduce((x, y) => x + y, 0) / a.length;
const dekat = (a, b, pesan) => assert.ok(Math.abs(Number(a) - b) < 1e-9, pesan + ': ' + a + ' vs ' + b);
async function pakaiJam() {
  await page.clock.setSystemTime(new Date('2026-12-21T08:00:00'));
  await page.reload();
}
async function majuPencet(kali, detik = 37) {
  for (let i = 0; i < kali; i++) { if (await page.locator('#b-next.fin').count()) break; await page.clock.fastForward(detik * 1000); await page.click('#b-next'); }
}

// Kolom data di tabel Laporan: median selalu kolom B (1 P/N atau semua), kolom G untuk lebih dari 1 P/N
const blokTipe = (lap, tipe) => { for (let r = 1; r < 400; r++) if (lap['A' + r] && lap['A' + r].t && lap['A' + r].t.startsWith(tipe + ' (')) return r; return null; };
const cariSetelah = (lap, teks, dari) => barisLap(lap, teks, dari);
function cekRumusLaporan(lap) {
  for (const [ref, c] of Object.entries(lap)) {
    if (!c.f) continue;
    assert.doesNotMatch(c.f, /MINIFS|MAXIFS|\bLET\(|FILTER\(/, 'fungsi yang tidak ada di Excel lama: ' + ref);
    assert.notEqual(c.v, '#DIV/0!', ref);
  }
}
// Median manual dari jam di Input Data, untuk baris dengan tipe tertentu
const median = a => { const b = a.slice().sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
function nilaiTipe(inp, tipe, a, b, saring = () => true) {
  const out = [];
  for (let r = 5; inp['AE' + r]; r++) if (inp['E' + r] && inp['E' + r].t === tipe && saring(r)) { const x = jam(inp, a, r), y = jam(inp, b, r); if (x != null && y != null) out.push(y - x); }
  return out;
}

test('Laporan: satu batch saja', async () => {
  await pakaiJam();
  await observation('Line 1', 'TIPE A');
  await page.click('#b-sir');
  await majuPencet(30);
  const { z, lap, inp } = await unduhLaporan();
  assert.match(z['xl/workbook.xml'], /<sheets><sheet name="Laporan" sheetId="1"/, 'Laporan paling depan');
  const x1 = z['xl/worksheets/sheet1.xml'];
  assert.match(x1, /tabSelected="1"/);
  assert.match(x1, /orientation="landscape" fitToWidth="1" fitToHeight="0"/);
  assert.match(x1, /showGridLines="0"/);
  assert.equal(lap.A1.t, 'Laporan Time Study');
  assert.equal(lap.B6.v, '1', 'jumlah batch');
  const blok = blokTipe(lap, 'TIPE A');
  assert.ok(blok, 'blok TIPE A');
  const kn = nilaiTipe(inp, 'TIPE A', 'J', 'M'), r = cariSetelah(lap, 'Kneader', blok);
  dekat(lap['B' + r].v, kn[0], 'median');
  dekat(lap['C' + r].v, kn[0], 'rata rata');
  assert.equal(lap['F' + r].v, '1');
  assert.match(lap['B' + r].f, /MEDIAN\(IF\(/);
  assert.match(x1, new RegExp('<c r="B' + r + '" s="18"><f t="array" ref="B' + r + '">'), 'rumus array, median berwarna biru');
  for (const sub of ['Loading', 'Proses kneader', 'Keluarin karet']) assert.ok(cariSetelah(lap, sub, blok), sub);
  const om = cariSetelah(lap, 'Open Mill', blok);
  dekat(lap['B' + om].v, nilaiTipe(inp, 'TIPE A', 'O', 'T')[0], 'open mill 1 P/N');
  assert.equal(lap['G' + om].v, null, 'tidak ada batch lebih dari 1 P/N');
  const j = cariSetelah(lap, 'Jarak antar batch', blok);
  assert.equal(lap['B' + j].t, 'Belum ada data');
  assert.equal(barisLap(lap, 'Sleeting'), null, 'proses tanpa data tidak tampil');
  assert.ok(barisLap(lap, 'Tidak ada'), 'tidak ada batch yang tidak dihitung');
  cekRumusLaporan(lap);
  assert.match(z['xl/worksheets/sheet2.xml'], /<autoFilter ref="A4:AE5"\/>/, 'filter di baris judul Input Data');
});

test('Laporan: beberapa tipe dihitung terpisah, jarak dari Loading ke Loading', async () => {
  await pakaiJam();
  await observation('Line 1', 'TIPE A');
  await page.click('#b-sir');
  await majuPencet(10);
  await page.clock.fastForward(20000);
  await page.click('#b-sir'); // B2 tipe A
  await page.click('#btabs [data-i="1"]');
  await majuPencet(10, 43);
  await page.clock.fastForward(20000);
  await page.click('#b-sir'); // B3 tipe B
  await page.click('#btabs [data-i="2"]');
  await page.click('[data-a=meta]');
  await page.fill('[data-f=tipe]', 'TIPE B');
  await page.click('[data-a=meta]');
  await majuPencet(5, 41);
  for (const i of [0, 1, 2]) { await page.click(`#btabs [data-i="${i}"]`); await majuPencet(30); }
  const { lap, inp } = await unduhLaporan();
  const a = blokTipe(lap, 'TIPE A'), b = blokTipe(lap, 'TIPE B');
  assert.ok(a && b && b > a);
  assert.equal(lap['A' + a].t, 'TIPE A (2 batch)');
  for (const [blok, nama] of [[a, 'TIPE A'], [b, 'TIPE B']]) {
    const r = cariSetelah(lap, 'Kneader', blok);
    dekat(lap['B' + r].v, median(nilaiTipe(inp, nama, 'J', 'M')), 'median kneader ' + nama);
    assert.match(lap['B' + r].f, new RegExp('="' + nama + '"'));
  }
  const ja = cariSetelah(lap, 'Jarak antar batch', a);
  dekat(lap['B' + ja].v, jam(inp, 'J', 6) - jam(inp, 'J', 5), 'jarak = Loading B2 dikurangi Loading B1');
  const jb = cariSetelah(lap, 'Jarak antar batch', b);
  assert.equal(lap['B' + jb].t, 'Belum ada data', 'pergantian tipe tidak dihitung');
  const ring = barisLap(lap, 'Ringkasan median per tipe');
  assert.equal(lap['A' + (ring + 3)].t, 'TIPE A');
  assert.equal(lap['A' + (ring + 4)].t, 'TIPE B');
  cekRumusLaporan(lap);
});

test('Laporan: 1 P/N dan lebih dari 1 P/N berdampingan dengan selisih', async () => {
  await pakaiJam();
  await observation('Line 1', 'TIPE A');
  await page.click('#b-sir');
  await majuPencet(10);
  await page.click('#b-sir'); // B2
  await page.click('#btabs [data-i="1"]');
  await page.click('[data-a=meta]');
  await page.fill('[data-f=pn]', '2');
  await page.click('[data-a=meta]');
  await majuPencet(40, 53);
  await page.click('#btabs [data-i="0"]');
  await majuPencet(30);
  const { lap, inp, z } = await unduhLaporan();
  const blok = blokTipe(lap, 'TIPE A');
  const om = cariSetelah(lap, 'Open Mill', blok);
  const satu = jam(inp, 'T', 5) - jam(inp, 'O', 5), dua = jam(inp, 'T', 6) - jam(inp, 'O', 6);
  dekat(lap['B' + om].v, satu, '1 P/N di kiri');
  dekat(lap['G' + om].v, dua, 'lebih dari 1 P/N di kanan');
  const sec = Math.round(Math.abs(dua - satu) * 86400);
  assert.equal(lap['L' + om].v, (dua - satu < 0 ? '-' : '+') + Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'), 'selisih');
  assert.match(z['xl/worksheets/sheet1.xml'], new RegExp('<c r="G' + om + '" s="18"'), 'median kanan berwarna biru');
  assert.ok(cariSetelah(lap, 'Durasi P/N', blok), 'rincian khusus lebih dari 1 P/N');
  cekRumusLaporan(lap);
});

test('Laporan: line tanpa callender (sleeting)', async () => {
  await pakaiJam();
  await observation('Line 3', 'TIPE S', { noCallender: true });
  await page.click('#b-sir');
  await majuPencet(30);
  const { lap, inp } = await unduhLaporan();
  const blok = blokTipe(lap, 'TIPE S');
  assert.equal(cariSetelah(lap, 'Callender', blok), null);
  const r = cariSetelah(lap, 'Sleeting', blok);
  dekat(lap['B' + r].v, nilaiTipe(inp, 'TIPE S', 'V', 'X')[0], 'sleeting');
  dekat(lap['B' + cariSetelah(lap, 'Open Mill', blok)].v, nilaiTipe(inp, 'TIPE S', 'O', 'V')[0], 'open mill sampai mulai potong sleeting');
  cekRumusLaporan(lap);
});

test('Laporan: jam belum lengkap dan jam manual', async () => {
  await pakaiJam();
  await observation('Line 1', 'TIPE C');
  await page.click('#b-sir');
  await majuPencet(3);
  await page.click('.pt[data-k=load] [data-a=more]');
  await page.fill('.pt[data-k=load] [data-a=man]', '08:00:10');
  await page.click('.pt[data-k=load] [data-a=mansave]');
  await majuPencet(1);
  const { lap, inp } = await unduhLaporan();
  const blok = blokTipe(lap, 'TIPE C');
  dekat(lap['B' + cariSetelah(lap, 'Kneader', blok)].v, nilaiTipe(inp, 'TIPE C', 'J', 'M')[0], 'kneader');
  assert.equal(cariSetelah(lap, 'Transfer', blok), null);
  const m = cariSetelah(lap, 'Mulai Open Mill: 1 P/N dibandingkan lebih dari 1 P/N', blok);
  assert.equal(lap['A' + (m + 3)].t, 'Belum ada data');
  assert.ok(barisLap(lap, 'e. Ada 1 jam yang diisi manual (sel kuning di sheet Input Data dan Ukuran PN).'));
  cekRumusLaporan(lap);
});

test('tidak dihitung: tombol ⊘ per proses, terkirim ke Sheet, dilewati di Laporan, merah di Rincian Durasi', async () => {
  await connect();
  await pakaiJam();
  await observation('Line 1', 'TIPE A');
  await page.click('#b-sir');
  await majuPencet(10);
  await page.click('#b-sir');
  await page.click('#btabs [data-i="1"]');
  await majuPencet(30, 49);
  // B2: Transfer dan Jarak tidak dihitung
  await page.click('[data-a=exg][data-g=om]');
  await page.click('[data-a=ext][data-t="Transfer"]');
  await page.fill('[data-exnote]', 'Karet nyangkut di conveyor');
  await page.click('[data-a=exg][data-g=kn]');
  await page.click('[data-a=ext][data-t="Jarak"]');
  assert.ok(await page.locator('[data-a=exg][data-g=kn].on').count(), 'ikon ⊘ merah');
  assert.match(await page.innerText('#btabs [data-i="1"]'), /⊘/);
  await page.click('#btabs [data-i="0"]');
  await majuPencet(30);
  const kirim = () => mock.log.filter(x => x.action === 'upsert').at(-1);
  assert.ok(await until(() => { const u = kirim(); return u && u.body.rows.some(r => r.values[28] === 'Jarak, Transfer'); }));
  const rB2 = kirim().body.rows.find(r => r.values[28] === 'Jarak, Transfer');
  assert.match(rB2.values[27], /Karet nyangkut di conveyor/, 'alasan masuk Catatan');
  const { lap, inp, z } = await unduhLaporan();
  const blok = blokTipe(lap, 'TIPE A');
  const tr = cariSetelah(lap, 'Transfer', blok);
  assert.equal(lap['F' + tr].v, '1', 'Transfer B2 tidak dihitung');
  dekat(lap['B' + tr].v, jam(inp, 'O', 5) - jam(inp, 'M', 5), 'hanya Transfer B1');
  assert.equal(lap['F' + cariSetelah(lap, 'Kneader', blok)].v, '2', 'Kneader B2 tetap dihitung');
  assert.equal(lap['B' + cariSetelah(lap, 'Jarak antar batch', blok)].t, 'Belum ada data', 'jarak B1 ke B2 ditandai');
  const td = barisLap(lap, 'Batch tidak dihitung');
  assert.deepEqual(['A', 'B', 'C'].map(c => lap[c + (td + 2)].t), ['B2', 'TIPE A', 'Jarak, Transfer']);
  assert.match(lap['D' + (td + 2)].t, /Karet nyangkut/);
  assert.equal(inp['AC6'].t, 'Jarak, Transfer', 'kolom Tidak dihitung di Input Data');
  const rd = z['xl/worksheets/sheet5.xml'];
  assert.match(rd, /<conditionalFormatting sqref="[^"]*L5:L6[^"]*"><cfRule type="expression" dxfId="0" priority="\d+"><formula>ISNUMBER\(SEARCH\((?:"|&quot;)Transfer(?:"|&quot;),\$AO5\)\)<\/formula>/);
  cekRumusLaporan(lap);
});

test('pencet dobel di bar bawah: batch yang sama diabaikan 600 ms, batch lain tetap tercatat', async () => {
  await pakaiJam();
  await observation('Line 1', 'DOBEL');
  await page.click('#b-sir'); // Sirine B1
  await majuPencet(3); // B1: Loading, Start Timer Kneader, Mulai Keluarkan Karet
  await page.clock.fastForward(5000);
  await page.click('#b-sir'); // B2 dibuat dari Sirine
  await page.clock.fastForward(5000);
  const data = () => page.evaluate(() => { const S = JSON.parse(localStorage.getItem('ct2.sessions')); const s = S[localStorage.getItem('ct2.current')]; return s.batches.map(b => b.t); });
  const t0 = await page.evaluate(() => Date.now());
  await page.click('#b-next'); // B1: Conveyor
  await page.clock.fastForward(120);
  await page.click('#b-next'); // pencetan kedua 120 ms kemudian, harus diabaikan
  const tsel = page.locator('[data-opt$=":tsel"]');
  if (await tsel.count()) await tsel.click(); // tombol opsional batch yang sama juga diabaikan
  await page.locator('#gos .go').nth(1).click(); // B2: Loading, tetap tercatat
  const [b1, b2] = await data();
  assert.ok(b1.conv && b1.conv.t, 'Conveyor B1 tercatat');
  assert.ok(b1.conv.t - t0 < 100, 'jam Conveyor dari pencetan pertama');
  assert.ok(!(b1.mom && b1.mom.t), 'Masuk Open Mill tidak ikut tercatat');
  assert.ok(!(b1.tsel && b1.tsel.t), 'Transfer Selesai tidak ikut tercatat');
  assert.ok(b2.load && b2.load.t, 'Loading B2 tetap tercatat');
  const conv = b1.conv.t;
  await page.clock.fastForward(700);
  await page.click('#b-next'); // lewat 600 ms: tercatat lagi
  const [c1] = await data();
  assert.ok(c1.mom && c1.mom.t, 'setelah 600 ms Masuk Open Mill tercatat');
  assert.equal(c1.conv.t, conv, 'jam Conveyor tidak berubah');
});

test('pencet dobel Sirine: satu jam, tidak ada batch tambahan, jedanya terpisah dari tombol batch', async () => {
  await pakaiJam();
  await observation('Line 1', 'SIRDOBEL');
  const data = () => page.evaluate(() => { const S = JSON.parse(localStorage.getItem('ct2.sessions')); const s = S[localStorage.getItem('ct2.current')]; return s.batches.map(b => b.t); });
  await page.click('#b-sir'); // Sirine B1
  const sir = (await data())[0].sir.t;
  await page.clock.fastForward(120);
  await page.click('#b-sir'); // pencetan kedua 120 ms kemudian, diabaikan
  let d = await data();
  assert.equal(d.length, 1, 'tidak ada batch tambahan');
  assert.equal(d[0].sir.t, sir, 'jam Sirine dari pencetan pertama');
  await page.click('#b-next'); // tombol batch langsung bisa setelah Sirine
  assert.ok((await data())[0].load, 'Loading B1 tercatat tepat setelah Sirine');
  await page.clock.fastForward(700);
  await page.click('#b-next'); // B1: Start Timer Kneader
  await page.click('#b-sir'); // Sirine langsung bisa setelah tombol batch
  d = await data();
  assert.ok(d[0].stk, 'Start Timer Kneader B1 tercatat');
  assert.equal(d.length, 2, 'Sirine kedua membuat B2');
  assert.ok(d[1].sir, 'Sirine B2 tercatat');
});

test('urungkan langsung menghapus jeda pencet dobel, untuk tombol batch dan Sirine', async () => {
  await pakaiJam();
  await observation('Line 1', 'URUNG');
  const data = () => page.evaluate(() => { const S = JSON.parse(localStorage.getItem('ct2.sessions')); const s = S[localStorage.getItem('ct2.current')]; return s.batches.map(b => b.t); });
  await page.click('#b-sir'); // Sirine B1
  await page.clock.fastForward(5000);
  await page.click('#b-next'); // B1: Loading
  await page.click('#b-undo');
  assert.ok(!(await data())[0].load, 'Loading diurungkan');
  await page.click('#b-next'); // langsung dipencet ulang, tanpa menunggu 600 ms
  assert.ok((await data())[0].load, 'Loading tercatat lagi setelah Urungkan');
  await page.clock.fastForward(5000);
  await page.click('#b-sir'); // Sirine membuat B2
  assert.equal((await data()).length, 2);
  await page.click('#b-undo');
  assert.equal((await data()).length, 1, 'B2 hilang setelah Urungkan');
  await page.click('#b-sir'); // langsung dipencet ulang
  const d = await data();
  assert.equal(d.length, 2, 'Sirine tercatat lagi setelah Urungkan');
  assert.ok(d[1].sir, 'Sirine B2 tercatat');
});

/* ---------- masterbatch ---------- */
async function mulaiMB(tipe = 'MB 01', { kg = '110', tgt = '50', awal = true, timer = true } = {}) {
  await page.selectOption('#f-proc', 'mb');
  assert.ok(await page.isHidden('#w-line'), 'masterbatch tidak memilih line');
  await page.click('#b-setup');
  assert.match(await page.innerText('#setsum'), /Masterbatch/);
  await page.fill('[data-f=tipe]', tipe);
  await page.fill('[data-f=kg]', kg);
  await page.fill('[data-f=tgt]', tgt);
  if (timer) await page.check('[data-f=timer]');
  if (awal) await page.check('[data-f=awal]');
  await page.click('[data-a=meta]');
}
const dataMB = () => page.evaluate(() => { const S = JSON.parse(localStorage.getItem('ct2.sessions')); return S[localStorage.getItem('ct2.current')]; });

test('masterbatch: awal type, batch masuk, urutan bebas, karet jatuh, dikirim ke sheet masterbatch', async () => {
  await pakaiJam();
  await connect();
  await mulaiMB();
  assert.equal(await page.innerText('#b-sir'), 'Batch masuk B1');
  await page.click('#b-sir'); // B1 awal type: cuma Batch Masuk
  let s = await dataMB();
  assert.ok(s.batches[0].mb && s.batches[0].t.mmsk, 'B1 masuk tercatat');
  await page.clock.fastForward(360000);
  await page.click('#b-sir'); // B2
  assert.match(await page.innerText('#nx'), /B2, Timer Mulai/);
  for (let i = 0; i < 4; i++) await tekan('#b-next'); // timer mulai sampai masuk anti tack
  assert.match(await page.innerText('#nx'), /Lepas dari Roll/);
  await page.clock.fastForward(5000);
  await page.click('[data-opt$=":mcm"]'); // masuk mesin cutting lebih dulu
  assert.match(await page.innerText('#nx'), /Lepas dari Roll/, 'yang terlewat didahulukan');
  await tekan('#b-next');
  assert.match(await page.innerText('#nx'), /Keluar Cutting/);
  await page.click('[data-opt$=":kj"]');
  await page.clock.fastForward(700);
  await page.click('[data-opt$=":kj"]');
  assert.match(await page.innerText('[data-opt$=":kj"]'), /· 2/);
  await page.click('#b-undo');
  assert.match(await page.innerText('[data-opt$=":kj"]'), /· 1/, 'Urungkan menghapus satu');
  await page.clock.fastForward(700);
  await page.click('[data-opt$=":kj"]');
  await tekan('#b-next');
  await tekan('#b-next');
  s = await dataMB();
  const b2 = s.batches[1];
  assert.deepEqual(Object.keys(b2.t).sort(), ['mat', 'mck', 'mcm', 'mlr', 'mmsk', 'mop', 'mpt', 'mtm', 'mts']);
  assert.ok(b2.t.mcm.t < b2.t.mlr.t, 'masuk cutting dicatat sebelum lepas dari roll');
  assert.equal(b2.kj.length, 2);
  assert.ok(await until(() => mock.log.some(x => x.action === 'upsertMB' && x.body.rows.length === 2 && x.body.rows[1].values[16])));
  assert.ok(!mock.log.some(x => x.action === 'upsert' && x.sid === s.id), 'tidak dikirim ke sheet compound');
  const rows = mock.log.filter(x => x.action === 'upsertMB').at(-1).body.rows;
  assert.equal(rows[0].values.length, 21);
  assert.deepEqual(rows[0].values.slice(3, 9), ['MB 01', '110', '50', 'Ya', '', '08:00:00']);
  assert.equal(rows[0].values[9], '', 'awal type tidak punya timer');
  assert.equal(rows[1].values[17], 2, 'jumlah karet jatuh');
  assert.equal(rows[1].values[18].split(', ').length, 2);
  // ringkasan per batch di HP
  await page.click('#btabs [data-i="1"]');
  const kotak = (await page.locator('.tile span').allInnerTexts()).join('|');
  for (const l of ['Open Mill', 'Conveyor', 'Cutting dan timbang', 'Cycle line', 'Karet jatuh']) assert.ok(kotak.includes(l), l);
});

test('masterbatch: Excel dengan nama baru, sheet masterbatch, dan Laporan per tipe', async () => {
  await pakaiJam();
  await mulaiMB('MB 01', { awal: false });
  for (let k = 0; k < 3; k++) {
    if (k) await page.clock.fastForward(300000);
    await page.click('#b-sir');
    await page.click('#btabs [data-i="' + k + '"]');
    for (let i = 0; i < 8; i++) await tekan('#b-next');
  }
  await page.click('[data-tab=riwayat]');
  await page.locator('[data-h=tog]').first().click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-h=xlsx]')]);
  assert.equal(dl.suggestedFilename(), 'Masterbatch ' + (await dataMB()).date + ' 0800.xlsx');
  const z = bacaZip(fs.readFileSync(await dl.path()));
  for (const n of ['Laporan', 'MB Input Data', 'MB Rincian Durasi']) assert.ok(z['xl/workbook.xml'].includes('name="' + n + '"'), n);
  assert.ok(!z['xl/workbook.xml'].includes('name="Ukuran PN"'), 'tanpa sheet compound');
  const lap = sel(z['xl/worksheets/sheet1.xml']);
  const r = barisLap(lap, 'Cycle line (CT Banbury)');
  assert.ok(r, 'baris cycle line ada');
  assert.match(lap['B' + r].f, /MEDIAN\(IF\(.*'MB Rincian Durasi'!\$T\$5:\$T\$7/);
  assert.ok(lap['B' + r].v, 'nilai tersimpan');
  const inp = sel(z['xl/worksheets/sheet2.xml']);
  const cyc = [6, 7].map(q => Number(inp['I' + q].v) - Number(inp['I' + (q - 1)].v)).sort((a, b) => a - b);
  dekat(lap['B' + r].v, (cyc[0] + cyc[1]) / 2, 'median cycle line dari jam Batch Masuk');
  assert.ok(barisLap(lap, 'Kapasitas'), 'blok kapasitas');
  assert.equal(inp['V4'].t, 'ID Batch');
});

test('nama file Excel compound: proses, line, tanggal, jam mulai pengamatan', async () => {
  await pakaiJam();
  await observation('Line 1', 'NAMA');
  await page.clock.fastForward(90000);
  await tekan('#b-next');
  await page.click('[data-tab=riwayat]');
  await page.locator('[data-h=tog]').first().click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-h=xlsx]')]);
  assert.equal(dl.suggestedFilename(), 'Compound Line 1 ' + (await dataMB()).date + ' 0801.xlsx');
});

test('masterbatch tanpa timer: bawaan 7 titik, Pakai timer menambah Timer Mulai dan Timer Selesai, terbawa ke batch berikutnya', async () => {
  await pakaiJam();
  await mulaiMB('MB 01', { awal: false, timer: false });
  const nama = async () => (await page.locator('.pt .nm').allInnerTexts()).map(t => t.split('\n')[0].trim());
  assert.deepEqual(await nama(), ['Batch Masuk', 'Mulai Potong', 'Masuk Anti Tack', 'Lepas dari Roll'], 'kelompok Open Mill tanpa timer');
  assert.match((await page.locator('.gh').allInnerTexts()).join('|'), /Open Mill\s*0\/4.*Cutting dan Timbang\s*0\/3/s, 'total 7 titik');
  await page.click('#b-sir');
  await page.clock.fastForward(60000);
  await tekan('#b-next');
  let s = await dataMB();
  assert.ok(s.batches[0].t.mpt && !s.batches[0].t.mtm, 'langsung ke Mulai Potong');
  await page.click('#btabs [data-i="0"]');
  await page.click('[data-a=meta]');
  await page.check('[data-f=timer]');
  await page.click('[data-a=meta]');
  assert.ok((await nama()).includes('Timer Mulai') && (await nama()).includes('Timer Selesai'));
  await page.click('#btabs [data-i="new"]');
  s = await dataMB();
  assert.equal(s.batches[1].timer, true, 'pilihan timer terbawa ke batch baru');
  await page.click('#btabs [data-i="0"]');
  await tekan('#b-next'); // Masuk Anti Tack
  await tekan('#b-next'); // Lepas dari Roll
  await page.click('[data-a=tsum]');
  await page.click('[data-tid=om]');
  assert.match(await page.innerText('.tdet'), /Batch masuk sampai mulai potong/);
});
