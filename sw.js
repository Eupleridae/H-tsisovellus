// Service worker: sovellus ja sen data laitteelle offline-käyttöä varten (vaihe 3; vaihe 4 lisää lokin moduulit).
// Sovelluksen tiedostot: verkko ensin (tuore versio aina, kun yhteys toimii), hitaalla yhteydellä tai
// ilman verkkoa laitteen kopio. Kuvat: ne, jotka sovellus on tallentanut Cache Storageen (src/kuvat.js),
// palvellaan laitteelta. Säädata, iNaturalist-haut ja karttatiilet kulkevat suoraan verkkoon.
const VERSIO = 'hatsi-v4';
const SOVELLUS = `${VERSIO}-sovellus`;
const KUVAT = 'hatsi-kuvat-v1'; // sama kuin KUVA_VALIMUISTI tiedostossa src/kuvat.js
const TIEDOSTOT = [
  './',
  'index.html',
  'app.css',
  'manifest.webmanifest',
  'ikonit/ikoni-192.png',
  'ikonit/ikoni-512.png',
  'ikonit/ikoni-maskable-512.png',
  'src/app.js',
  'src/dates.js',
  'src/db.js',
  'src/kartta.js',
  'src/kuvat.js',
  'src/loki.js',
  'src/lokinakymat.js',
  'src/model.js',
  'src/nakymat.js',
  'src/saa.js',
  'src/tilanne.js',
  'data/lajit.json',
  'data/vesimalli.json',
  'data/viite.json',
];
const KUVAPALVELIMET = ['inaturalist-open-data.s3.amazonaws.com', 'static.inaturalist.org'];
const AIKARAJA_MS = 4000;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(SOVELLUS)
      .then((c) => c.addAll(TIEDOSTOT.map((t) => new Request(t, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((nimet) => Promise.all(nimet.filter((n) => n.startsWith('hatsi-v') && n !== SOVELLUS).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

/** Sovelluksen oma tiedosto (ei testiaineistoa): polku suhteessa service workerin juureen. */
function sovelluksenTiedosto(url) {
  const juuri = new URL(self.registration.scope);
  if (url.origin !== juuri.origin || !url.pathname.startsWith(juuri.pathname)) return null;
  const polku = url.pathname.slice(juuri.pathname.length);
  if (polku === '' || polku === 'index.html') return 'index.html';
  if (TIEDOSTOT.includes(polku) || /^(src|data|ikonit)\//.test(polku)) return polku;
  return null;
}

async function verkkoEnsin(pyynto, polku) {
  const c = await caches.open(SOVELLUS);
  const verkko = fetch(pyynto).then((v) => {
    if (v.ok) c.put(polku, v.clone());
    return v;
  });
  verkko.catch(() => {});
  const aikaraja = new Promise((ok) => setTimeout(ok, AIKARAJA_MS, 'aikaraja'));
  try {
    const v = await Promise.race([verkko, aikaraja]);
    if (v !== 'aikaraja') return v;
    const kopio = await c.match(polku);
    return kopio ?? (await verkko);
  } catch {
    const kopio = await c.match(polku);
    if (kopio) return kopio;
    throw new Error('Ei verkkoa eikä tallennettua kopiota');
  }
}

self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const url = new URL(r.url);
  if (KUVAPALVELIMET.includes(url.hostname)) {
    e.respondWith(
      caches
        .open(KUVAT)
        .then((c) => c.match(r.url))
        .then((m) => m ?? fetch(r)),
    );
    return;
  }
  const polku = sovelluksenTiedosto(url);
  if (polku) e.respondWith(verkkoEnsin(r, polku));
});
