// Açıcı — service worker.
// 1) Çevrimdışı kabuk: açıcının kendi dosyaları (ağ önce, ağ yoksa önbellek).
// 2) Tam ekran açma: ./ac/<dosya adı> isteğini, kullanıcının BU CİHAZDA sakladığı dosyadan
//    (IndexedDB "acici") sunar. Dosya hiçbir sunucuya gitmez; GitHub'da yalnız bu kod durur.
//    Sunulan sayfanın sonuna sol kenarda küçük bir "listeye dön" sekmesi eklenir.
const SURUM = 'acici-v2';
const KABUK = ['./', './index.html', './manifest.webmanifest', './icon-180.png', './icon-512.png'];
const ROTA = { 'ac/': 'acici', 'ac-test/': 'acici-test' }; // ac-test yalnız öz-test içindir

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SURUM).then(c => c.addAll(KABUK)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(L => Promise.all(L.filter(k => k !== SURUM).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

function dosyaAl(dbAd, id) {
  return new Promise((res, rej) => {
    const r = indexedDB.open(dbAd, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('dosyalar', { keyPath: 'id' });
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const db = r.result;
      try {
        const q = db.transaction('dosyalar', 'readonly').objectStore('dosyalar').get(id);
        q.onsuccess = () => { res(q.result || null); db.close(); };
        q.onerror = () => { rej(q.error); db.close(); };
      } catch (err) { db.close(); rej(err); }
    };
  });
}

function donusEkle(html, liste) {
  const ek = '<style>@media print{#acici-don{display:none!important}}#acici-don:active{transform:translateY(-50%) scale(.94)}</style>' +
    '<a id="acici-don" href="' + liste + '" aria-label="Dosya listesine dön" title="Dosya listesine dön" ' +
    'style="position:fixed;z-index:2147483000;left:0;top:50%;transform:translateY(-50%);width:calc(18px + env(safe-area-inset-left,0px));height:52px;' +
    'padding-left:env(safe-area-inset-left,0px);box-sizing:border-box;border-radius:0 12px 12px 0;background:rgba(20,38,41,.42);color:#fff;' +
    'display:flex;align-items:center;justify-content:center;font:13px/1 -apple-system,system-ui,sans-serif;text-decoration:none;' +
    '-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);-webkit-tap-highlight-color:transparent">☰</a>';
  let i = html.lastIndexOf('</body>');
  if (i < 0) i = html.lastIndexOf('</BODY>');
  return i >= 0 ? html.slice(0, i) + ek + html.slice(i) : html + ek;
}

function sayfa(baslik, metin, liste, durum) {
  return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + baslik + '</title><body style="font:16px/1.5 -apple-system,system-ui,sans-serif;padding:2rem;max-width:32rem;margin:auto">' +
    '<h1 style="font-size:1.3rem">' + baslik + '</h1><p>' + metin + '</p><p><a href="' + liste + '">Dosya listesine dön</a></p>',
    { status: durum, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function sun(rota, id) {
  const kok = self.registration.scope;
  const liste = kok + '?liste=1';
  if (id === '__ping') return new Response('acici-ok', { headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
  let kayit = null;
  try { kayit = await dosyaAl(ROTA[rota], id); } catch (_) { /* depolama kapalı */ }
  if (!kayit) return sayfa('Dosya bulunamadı', 'Bu dosya bu cihazda saklı değil. Listeden yeniden seç.', liste, 404);
  return new Response(donusEkle(String(kayit.html || ''), liste), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Acici': '2' }
  });
}

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const url = new URL(r.url);
  if (url.origin !== self.location.origin) return; // dış adreslere (yazı tipi, kütüphane) dokunma
  const kokYol = new URL(self.registration.scope).pathname;
  if (url.pathname.startsWith(kokYol)) {
    const ic = url.pathname.slice(kokYol.length);
    for (const rota of Object.keys(ROTA)) {
      if (ic.startsWith(rota)) {
        let id = ic.slice(rota.length);
        try { id = decodeURIComponent(id); } catch (_) {}
        e.respondWith(sun(rota, id));
        return;
      }
    }
  }
  // açıcının kendi dosyaları: ağ önce (4 sn), sonra önbellek
  e.respondWith((async () => {
    const zaman = new Promise(res => setTimeout(() => res(null), 4000));
    try {
      const ag = await Promise.race([fetch(r), zaman]);
      if (ag && ag.ok) { const kopya = ag.clone(); caches.open(SURUM).then(c => c.put(r, kopya)); return ag; }
    } catch (_) { /* ağ yok */ }
    const onbellek = await caches.match(r, { ignoreSearch: true });
    return onbellek || (r.mode === 'navigate' ? caches.match('./index.html') : Response.error());
  })());
});
