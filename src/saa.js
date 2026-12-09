// Säädata Open-Meteosta (arkisto ja ennuste) ja välimuisti laitteelle.
// Haku tehdään selaimessa, koska Open-Meteo ei aukea kehitysympäristöstä. Sarjojen yhdistäminen on puhdasta
// koodia ja testataan Nodessa (tests/saa.test.mjs).
import { dayNum, iso, dateOf } from './dates.js';
import * as db from './db.js';

/** Arkisto haetaan tästä alkaen: vertailukausi 1991–2020 ja jäämallin edellinen syksy (1.10.) mahtuvat. */
export const ILMA_ALKU = '1990-09-01';
/** Sama aikavyöhyke kuin mallin sovituksessa (testisivu). */
export const AIKAVYOHYKE = 'Europe/Helsinki';
export const RAJAT = { arkistoTunteja: 12, ennusteTunteja: 3, ennustePaivia: 16, menneitaPaivia: 14 };

const ARKISTO = 'https://archive-api.open-meteo.com/v1/archive';
const ENNUSTE = 'https://api.open-meteo.com/v1/forecast';
const PAIKAT = 'https://geocoding-api.open-meteo.com/v1/search';
const KAANTEINEN = 'https://nominatim.openstreetmap.org/reverse';
const TUNTI = 3600e3;

/** Laitteen kalenteripäivä päivänumerona. */
export function tanaan(nyt = new Date()) {
  return dateOf(nyt.getFullYear(), nyt.getMonth() + 1, nyt.getDate());
}

/** Tiheä sarja {alku: 'YYYY-MM-DD', arvot: [...]} → Map(päivä → °C); null-arvot ohitetaan. */
export function sarjaMapiksi(s) {
  const m = new Map();
  if (!s) return m;
  const a = dayNum(s.alku);
  s.arvot.forEach((v, i) => {
    if (typeof v === 'number' && Number.isFinite(v)) m.set(a + i, v);
  });
  return m;
}

/** Map → tiheä sarja (puuttuvat päivät null). */
export function mapSarjaksi(m) {
  if (!m.size) return null;
  const paivat = [...m.keys()];
  const a = Math.min(...paivat);
  const b = Math.max(...paivat);
  const arvot = new Array(b - a + 1).fill(null);
  for (const [d, v] of m) arvot[d - a] = v;
  return { alku: iso(a), arvot };
}

/** Yhdistää kaksi tiheää sarjaa; uuden sarjan arvot (ei null) korvaavat vanhat. */
export function yhdistaSarjat(vanha, uusi) {
  const m = sarjaMapiksi(vanha);
  for (const [d, v] of sarjaMapiksi(uusi)) m.set(d, v);
  return mapSarjaksi(m);
}

const viimeinen = (m) => (m.size ? Math.max(...m.keys()) : null);

/**
 * Mallin syöte välimuistin tietueesta: arkiston arvot ensin (malli on sovitettu arkistodatalla),
 * ennusteen arvot vain päiville, joita arkistossa ei ole.
 * @returns {ilma: Map, havaittuAsti, ennusteAsti}
 */
export function koostaIlma(tietue) {
  const ilma = sarjaMapiksi(tietue.arkisto);
  const havaittuAsti = viimeinen(ilma);
  const ennuste = sarjaMapiksi(tietue.ennuste);
  for (const [d, v] of ennuste) if (!ilma.has(d)) ilma.set(d, v);
  const ennusteAsti = viimeinen(ennuste);
  return { ilma, havaittuAsti, ennusteAsti: ennusteAsti != null && ennusteAsti > (havaittuAsti ?? -Infinity) ? ennusteAsti : null };
}

async function haeJson(url) {
  let r;
  try {
    r = await fetch(url);
  } catch {
    throw new Error('Ei yhteyttä säätietoihin');
  }
  if (!r.ok) {
    let syy = '';
    try {
      syy = (await r.json()).reason ?? '';
    } catch { /* ei JSON-vastausta */ }
    const e = new Error(`Open-Meteo: HTTP ${r.status}${syy ? ` (${syy})` : ''}`);
    e.status = r.status;
    throw e;
  }
  return r.json();
}

const koordinaatit = (k) => `latitude=${k.lat.toFixed(4)}&longitude=${k.lon.toFixed(4)}`;

function paivittaisetSarjaksi(j) {
  const t = j?.daily?.time;
  const v = j?.daily?.temperature_2m_mean;
  if (!Array.isArray(t) || !Array.isArray(v) || t.length !== v.length) throw new Error('Open-Meteo: odottamaton vastaus');
  const m = new Map();
  t.forEach((d, i) => {
    if (typeof v[i] === 'number') m.set(dayNum(d), v[i]);
  });
  return mapSarjaksi(m);
}

async function haeArkisto(k, alku, loppu) {
  const url = (l) => `${ARKISTO}?${koordinaatit(k)}&start_date=${alku}&end_date=${l}&daily=temperature_2m_mean&timezone=${encodeURIComponent(AIKAVYOHYKE)}`;
  try {
    return paivittaisetSarjaksi(await haeJson(url(loppu)));
  } catch (e) {
    // Jos loppupäivä on arkiston sallitun välin ulkopuolella, haetaan viikkoa lyhyempi jakso.
    if (e.status !== 400) throw e;
    return paivittaisetSarjaksi(await haeJson(url(iso(dayNum(loppu) - 7))));
  }
}

async function haeEnnuste(k) {
  const url = `${ENNUSTE}?${koordinaatit(k)}&daily=temperature_2m_mean&past_days=${RAJAT.menneitaPaivia}&forecast_days=${RAJAT.ennustePaivia}&timezone=${encodeURIComponent(AIKAVYOHYKE)}`;
  return paivittaisetSarjaksi(await haeJson(url));
}

/**
 * Kohteen säädata välimuistista ja tarvittaessa Open-Meteosta.
 * Ensimmäinen haku tuo arkiston 1.9.1990 alkaen (kerran kohdetta kohden), myöhemmin haetaan vain uudet päivät.
 * Jos haku epäonnistuu ja välimuistissa on dataa, palautetaan välimuisti ja virhe.
 * @param kohde {id, lat, lon}
 * @param o.pakota hae vaikka välimuisti on tuore
 * @param o.tila(teksti) etenemisviesti näkymälle
 */
export async function kohteenSaa(kohde, { pakota = false, tila = () => {} } = {}) {
  let t = await db.hae('saa', kohde.id);
  if (t && (t.lat !== kohde.lat || t.lon !== kohde.lon)) t = null;
  const nyt = Date.now();
  const paiva = iso(tanaan());
  let virhe = null;
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (offline) {
    if (!t?.arkisto) throw new Error('ei verkkoyhteyttä');
    return { ...koostaIlma(t), arkistoHaettu: t.arkistoHaettu, ennusteHaettu: t.ennusteHaettu || null, virhe: 'ei verkkoyhteyttä', lahde: 'Open-Meteo' };
  }
  try {
    if (!t?.arkisto) {
      tila('Haetaan säähistoriaa vuodesta 1990 (kerran kohdetta kohden)…');
      const arkisto = await haeArkisto(kohde, ILMA_ALKU, paiva);
      t = { id: kohde.id, lat: kohde.lat, lon: kohde.lon, arkisto, arkistoHaettu: nyt, ennuste: null, ennusteHaettu: 0 };
      await db.tallenna('saa', t);
    } else if (pakota || nyt - t.arkistoHaettu > RAJAT.arkistoTunteja * TUNTI) {
      tila('Päivitetään säähistoriaa…');
      const viim = viimeinen(sarjaMapiksi(t.arkisto));
      const uusi = await haeArkisto(kohde, iso(viim - 10), paiva);
      t = { ...t, arkisto: yhdistaSarjat(t.arkisto, uusi), arkistoHaettu: nyt };
      await db.tallenna('saa', t);
    }
    if (pakota || nyt - (t.ennusteHaettu ?? 0) > RAJAT.ennusteTunteja * TUNTI) {
      tila('Haetaan ennustetta…');
      t = { ...t, ennuste: await haeEnnuste(kohde), ennusteHaettu: nyt };
      await db.tallenna('saa', t);
    }
  } catch (e) {
    if (!t?.arkisto) throw e;
    virhe = e.message;
  }
  return { ...koostaIlma(t), arkistoHaettu: t.arkistoHaettu, ennusteHaettu: t.ennusteHaettu || null, virhe, lahde: 'Open-Meteo' };
}

/** Paikkahaku nimellä (Open-Meteo Geocoding). */
export async function haePaikka(nimi) {
  const j = await haeJson(`${PAIKAT}?name=${encodeURIComponent(nimi)}&count=10&language=fi&format=json`);
  return (j.results ?? []).map((r) => ({
    nimi: r.name,
    lat: r.latitude,
    lon: r.longitude,
    maa: r.country_code,
    tarkenne: [r.admin2, r.admin1, r.country].filter(Boolean).join(', '),
  }));
}

/**
 * Kartalta valitun paikan nimi ja hallinnollinen alue (OpenStreetMap Nominatim, käänteinen haku).
 * Kutsutaan vain napautuksesta (palvelun käyttöehdot: enintään yksi haku sekunnissa).
 */
export async function haeKoordinaateista(lat, lon) {
  const j = await haeJson(`${KAANTEINEN}?format=jsonv2&lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&zoom=14&accept-language=fi`);
  if (j.error) return null;
  const a = j.address ?? {};
  return {
    nimi: j.name || a.village || a.hamlet || a.town || a.city || a.municipality || '',
    maa: a.country_code ? a.country_code.toUpperCase() : null,
    tarkenne: [a.municipality ?? a.city ?? a.town, a.state, a.country].filter(Boolean).join(', '),
  };
}

/**
 * Alueen arvaus paikasta: Norja → Finnmark, Lapin maakunta → Lappi, muuten E-Suomi.
 * Käyttäjä tarkistaa valinnan tallennettaessa.
 */
export function arvaaAlue(p) {
  if (p.maa === 'NO') return 'Finnmark';
  if (/\bLappi\b|Lapin maakunta|Lapland/i.test(p.tarkenne ?? '')) return 'Lappi';
  if (p.maa == null && p.lat >= 66) return 'Lappi';
  return 'E-Suomi';
}

/** "61.5, 23.8" tai "61,5 23,8" → {lat, lon}; muuten null. */
export function lueKoordinaatit(teksti) {
  const m = teksti.trim().match(/^(-?\d{1,2}(?:[.,]\d+)?)\s*[;,\s]\s*(-?\d{1,3}(?:[.,]\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1].replace(',', '.'));
  const lon = Number(m[2].replace(',', '.'));
  if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) return null;
  return { lat, lon };
}

// ---------------------------------------------------------------------------
// Testitila: sää testiaineistosta (tests/fixtures), jotta näkymiä voi katsoa ilman Open-Meteota.

const dms = (s) => Number(s.slice(0, 2)) + Number(s.slice(2, 4)) / 60 + Number(s.slice(4, 6)) / 3600;

export async function testiAineisto(id, polku = 'tests/fixtures/') {
  const [konf, aineisto] = await Promise.all([
    fetch(`${polku}kohteet.json`).then((r) => r.json()),
    fetch(`${polku}testiaineisto.json`).then((r) => r.json()),
  ]);
  const k = konf.kohteet.find((x) => x.id === id && x.vesityyppi);
  if (!k || !aineisto.ilma[id]) throw new Error(`Testikohdetta ${id} ei ole`);
  const kohde = { id: `testi:${id}`, nimi: `${k.nimi} (testiaineisto)`, lat: dms(k.lat), lon: dms(k.lon), alue: k.alue, vesityyppi: k.vesityyppi, ylajarvi: k.ylajarvi };
  const a = aineisto.ilma[id];
  const ilma = sarjaMapiksi({ alku: a.alku, arvot: a.arvot });
  return {
    kohde,
    saa: { ilma, havaittuAsti: viimeinen(ilma), ennusteAsti: null, arkistoHaettu: Date.parse(aineisto.meta.haettu), virhe: null, lahde: 'testiaineisto' },
    testikohteet: konf.kohteet.filter((x) => x.vesityyppi && aineisto.ilma[x.id]).map((x) => ({ id: x.id, nimi: x.nimi })),
  };
}
