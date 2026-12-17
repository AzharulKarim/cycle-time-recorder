// Alat bantu tes: server statis untuk aplikasi, server Apps Script palsu, dan sheet tiruan untuk Code.gs.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.md': 'text/markdown' };

/** Menyajikan folder aplikasi seperti GitHub Pages. */
export function startStatic(root = ROOT, extra = {}) {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(root, p);
    if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', ...extra });
    fs.createReadStream(file).pipe(res);
  });
  return listen(server);
}

/**
 * Server pengganti Web App Apps Script.
 * mode.slowTipe: tulis tapi tidak membalas sampai lewat batas waktu aplikasi.
 * mode.failTipe: balas ok:false untuk pengamatan dengan tipe ini.
 */
export function startMock() {
  const log = [];
  const mode = { slowTipe: '', failTipe: '' };
  const server = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') { res.writeHead(204, cors()); res.end(); return; }
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', async () => {
      const d = JSON.parse(body);
      const tipe = d.rows && d.rows.length ? d.rows[d.rows.length - 1].values[4] : '';
      log.push({ action: d.action, sid: d.sid, tipe, body: d });
      if (mode.slowTipe && tipe === mode.slowTipe) await new Promise(r => setTimeout(r, 25000));
      const ok = d.secret === 'k' && !(mode.failTipe && tipe === mode.failTipe);
      try {
        res.writeHead(200, { ...cors(), 'Content-Type': 'application/json' });
        res.end(JSON.stringify(ok ? { ok: true } : { ok: false, error: d.secret !== 'k' ? 'Kode rahasia salah' : 'Sheet Input Data penuh' }));
      } catch (e) { /* koneksi sudah ditutup aplikasi */ }
    });
  });
  return listen(server).then(s => Object.assign(s, { log, mode }));
}

function cors() {
  return { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
}

function listen(server) {
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    resolve({ url: `http://127.0.0.1:${port}/`, close: () => new Promise(r => { server.closeAllConnections?.(); server.close(r); }) });
  }));
}

/** Sheet tiruan secukupnya untuk Code.gs: nilai, rumus di kolom tertentu, dan ukuran tetap. */
export function mockSheet(rows, cols, formulaCol, lastFormulaRow) {
  const V = [...Array(rows + 1)].map(() => Array(cols + 1).fill(''));
  const F = [...Array(rows + 1)].map(() => Array(cols + 1).fill(''));
  const BG = [...Array(rows + 1)].map(() => Array(cols + 1).fill('#ffffff'));
  for (let r = 5; r <= lastFormulaRow; r++) F[r][formulaCol] = '=rumus';
  return {
    V, BG,
    getMaxRows: () => rows,
    getLastRow: () => lastFormulaRow,
    getName: () => 'mock',
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValue: () => V[r][c],
      getValues: () => [...Array(nr)].map((_, i) => V[r + i].slice(c, c + nc)),
      getFormulas: () => [...Array(nr)].map((_, i) => F[r + i].slice(c, c + nc)),
      setValues: v => {
        if (v.length !== nr || v[0].length !== nc) throw new Error(`ukuran ${v.length}x${v[0].length} tidak sama dengan ${nr}x${nc}`);
        v.forEach((row, i) => row.forEach((x, j) => { V[r + i][c + j] = x; }));
      },
      clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) V[r + i][c + j] = ''; },
      getValue: () => V[r][c],
      setValue: x => { V[r][c] = x; },
      setNumberFormat: () => {},
      getBackgrounds: () => [...Array(nr)].map((_, i) => BG[r + i].slice(c, c + nc)),
      setBackgrounds: v => v.forEach((row, i) => row.forEach((x, j) => { BG[r + i][c + j] = x === null ? '#ffffff' : x; }))
    })
  };
}

/** Menjalankan Code.gs di dalam konteks tiruan Apps Script. */
export function loadCodeGs(sheets) {
  const src = fs.readFileSync(path.join(ROOT, 'apps-script', 'Code.gs'), 'utf8')
    .replace("'GANTI_DENGAN_KODE_RAHASIA_KAMU'", "'k'");
  const ctx = {
    SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheets[n] || null }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { createTextOutput: t => ({ setMimeType: () => t }), MimeType: { JSON: 'json' } }
  };
  vm.createContext(ctx);
  vm.runInContext(src + '\nthis.doPost = doPost; this.ubahBatch = ubahBatch;', ctx);
  const post = d => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ secret: 'k', ...d }) } }));
  return { post, ctx };
}
