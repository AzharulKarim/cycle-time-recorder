// Naikkan angka versi ini setiap kali file aplikasi diubah, supaya HP mengambil versi baru.
const VERSION = 'ct-1.15.2';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];
// Huruf Barlow disimpan di repo. Kalau gagal diambil, aplikasi tetap terpasang dan memakai huruf bawaan HP.
const FONTS = [400, 500, 600, 700].map(w => './fonts/barlow-latin-' + w + '-normal.woff2');

self.addEventListener('install', e => {
  // cache: 'reload' supaya file baru diambil dari server, bukan dari cache browser yang mungkin masih versi lama
  const req = u => new Request(u, { cache: 'reload' });
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(req)).then(() => Promise.all(FONTS.map(u => c.add(req(u)).catch(() => {})))).then(() => self.skipWaiting())));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Apps Script selalu lewat jaringan, tidak disimpan
  if (url.hostname.endsWith('script.google.com') || url.hostname.endsWith('googleusercontent.com')) return;
  const sameOrigin = url.origin === self.location.origin;
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !fonts) return;
  // Pakai yang tersimpan dulu supaya langsung terbuka walau tanpa sinyal, lalu perbarui di belakang
  e.respondWith(caches.open(VERSION).then(async cache => {
    const hit = await cache.match(req, { ignoreSearch: sameOrigin });
    // File aplikasi sendiri selalu dicek ulang ke server (no-cache), font boleh dari cache browser
    const net = (sameOrigin ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(req)).then(res => {
      if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    const res = await net;
    if (res) return res;
    if (req.mode === 'navigate') return cache.match('./index.html');
    return new Response('', { status: 504 });
  }));
});
