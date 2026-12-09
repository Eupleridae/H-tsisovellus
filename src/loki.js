// Havaintoloki (vaihe 4): merkinnät, omat kuvat sekä vienti ja tuonti varmuuskopioksi.
// Loki on kirjanpito eikä muuta ennusteita (suunnitelma). Merkintään tallennetaan kohteen lämpösumma ja mallin
// vesiarvio sillä hetkellä, jotta ikkunoita ja vesimallia voi myöhemmin verrata omiin havaintoihin.
// Puhtaat funktiot testataan Nodessa (tests/loki.test.mjs); tallennus ja kuvankäsittely toimivat selaimessa.
import * as db from './db.js';
import { dayNum, iso } from './dates.js';
import { VESITYYPIT } from './model.js';
import { vaiheNimi } from './kuvat.js';

/** Omat kuvat pienennetään (pidempi sivu, px). Pienennys poistaa myös EXIF-tiedot, kuten sijainnin. */
export const KUVA_MAX = 1600;
export const PIENI_MAX = 400;
export const JPEG_LAATU = 0.85;
/** Lajikortin luonnon merkit lokista: lajin havainnon kanssa samaan aikaan ja lähellä kirjatut merkinnät. */
export const SAMANAIKAISET = { paivia: 7, km: 50 };
export const MITTAUS = { min: -1, max: 35 };
export const ENSIMMAINEN_PAIVA = '1991-01-01';
export const VARMUUSKOPIO = { sovellus: 'hatsisovellus', tyyppi: 'varmuuskopio', versio: 1 };

// ---------------------------------------------------------------------------
// Puhtaat funktiot

export const uusiId = (etuliite) => `${etuliite}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** '12,5' → 12.5; tyhjä → null; muu teksti → NaN. */
export function lueLuku(s) {
  const t = String(s ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!t) return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : NaN;
}

/** Kohteen tiedot merkintään: säilyvät, vaikka kohde poistettaisiin. */
export const kohdeMerkintaan = (k) => ({
  id: k.id, nimi: k.nimi, alue: k.alue, vesityyppi: k.vesityyppi, ...(k.ylajarvi ? { ylajarvi: k.ylajarvi } : {}), lat: k.lat, lon: k.lon,
});

/** Laji merkintään: tunniste, nimi ja tieteellinen nimi (tunniste muuttuu, jos lajilistan rivejä siirretään). */
export const lajiMerkintaan = (l) => (l ? { id: l.id, nimi: l.nimi, tieteellinen: l.tieteellinen } : null);

/**
 * Merkinnän laji nykyisestä lajilistasta. Tunniste on lajilistan rivinumero, joten se tarkistetaan nimistä;
 * jos rivejä on siirretty, laji haetaan nimillä. Null, jos lajia ei enää ole.
 */
export function merkinnanLaji(m, lajit) {
  const x = m?.laji;
  if (!x) return null;
  const sama = (l) => l.tieteellinen === x.tieteellinen;
  return (
    lajit.find((l) => l.id === x.id && sama(l) && l.nimi === x.nimi)
    ?? lajit.find((l) => sama(l) && l.nimi === x.nimi)
    ?? lajit.find((l) => l.id === x.id && sama(l))
    ?? (lajit.filter(sama).length === 1 ? lajit.find(sama) : null)
  );
}

const r1 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);
const pvIso = (d) => (d == null ? null : iso(d));

/**
 * Mallin arvot merkintään tilanteesta (laskeTilanne merkinnän päivälle ja kohteelle).
 * Jäidenlähtö ja terminen kevät tallennetaan vain, jos ne ovat merkinnän päivänä jo tapahtuneet.
 */
export function tilannekuva(t, { taulukko = null } = {}) {
  const ennen = (d) => (d != null && d <= t.paiva ? iso(d) : null);
  const s = t.saa ?? {};
  let saa = 'keskimääräinen';
  if (s.havaittuAsti != null && t.paiva <= s.havaittuAsti) saa = 'arkisto';
  else if (s.ennusteAsti != null && t.paiva <= s.ennusteAsti) saa = 'ennuste';
  const ls = t.lamposumma.alku != null && t.paiva >= t.lamposumma.alku ? r1(t.lamposumma.arvo) : null;
  return {
    lamposumma: ls,
    lamposummaAlku: pvIso(t.lamposumma.alku),
    lamposummaMaa: t.par?.lamposummaJaidenlahdosta ? r1(t.lamposummaMaa) : null,
    vesi: t.vesi ? r1(t.vesi.arvo) : null,
    jaidenlahto: ennen(t.jaidenlahto?.paiva),
    terminenKevat: ennen(t.terminenKevat),
    saa,
    taulukko,
  };
}

/** Merkinnän tarkistus ennen tallennusta. Palauttaa virheet (tyhjä = kunnossa). */
export function tarkistaMerkinta(m, { tanaan, kohteet = null, lajit = null }) {
  const v = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(m.paiva ?? '') || iso(dayNum(m.paiva)) !== m.paiva) v.push('Päivä puuttuu tai on virheellinen.');
  else if (m.paiva > iso(tanaan)) v.push('Päivä ei voi olla tulevaisuudessa.');
  else if (m.paiva < ENSIMMAINEN_PAIVA) v.push('Säätietoja on vuodesta 1991 alkaen.');
  if (!m.kohde?.id) v.push('Valitse kohde.');
  else if (kohteet && !kohteet.some((k) => k.id === m.kohde.id)) v.push('Kohdetta ei ole tallennettu.');
  if (!String(m.teksti ?? '').trim() && !m.laji && !(m.kuvat ?? []).length) v.push('Kirjoita havainto, valitse laji tai lisää kuva.');
  if (Number.isNaN(m.vesiMitattu)) v.push('Mitattu veden lämpötila ei ole luku.');
  else if (m.vesiMitattu != null && (m.vesiMitattu < MITTAUS.min || m.vesiMitattu > MITTAUS.max)) v.push(`Mitatun veden lämpötilan pitää olla ${MITTAUS.min}…${MITTAUS.max} °C.`);
  if (m.vaihe && !m.laji) v.push('Elinvaihe tarvitsee lajin.');
  if (m.vaihe && m.laji && lajit) {
    const l = merkinnanLaji(m, lajit);
    if (l && !l.kuvat.vaiheet.some((x) => x.vaihe === m.vaihe)) v.push('Lajilla ei ole tätä elinvaihetta.');
  }
  return v;
}

/** Lajin omat havainnot, uusin ensin. */
export function lajinHavainnot(loki, laji, lajit) {
  return loki.filter((m) => merkinnanLaji(m, lajit)?.id === laji.id).sort(uusinEnsin);
}

export const uusinEnsin = (a, b) => (a.paiva === b.paiva ? String(b.luotu).localeCompare(String(a.luotu)) : b.paiva.localeCompare(a.paiva));

/** Etäisyys kilometreinä (isoympyrä). */
export function etaisyysKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Lajikortin luonnon merkit lokista: merkinnät ilman lajia, jotka on kirjattu enintään `paivia` vrk:n ja
 * `km` kilometrin päässä jostakin lajin omasta havainnosta. Uusin ensin.
 */
export function samanaikaisetMerkit(loki, laji, lajit, { paivia = SAMANAIKAISET.paivia, km = SAMANAIKAISET.km } = {}) {
  const omat = lajinHavainnot(loki, laji, lajit);
  if (!omat.length) return [];
  return loki
    .filter((m) => !m.laji && String(m.teksti ?? '').trim())
    .filter((m) => omat.some((o) => Math.abs(dayNum(m.paiva) - dayNum(o.paiva)) <= paivia && etaisyysKm(m.kohde, o.kohde) <= km))
    .sort(uusinEnsin);
}

/** Merkinnät suodattimella ('kaikki' tai kohteen tunniste), uusin ensin. */
export const suodataLoki = (loki, suodatin) => loki.filter((m) => suodatin === 'kaikki' || m.kohde?.id === suodatin).sort(uusinEnsin);

// CSV taulukko-ohjelmaan: puolipiste ja desimaalipilkku (suomalainen Excel), UTF-8 BOM.
const CSV_SARAKKEET = [
  'Päivä', 'Kohde', 'Alue', 'Vesityyppi', 'Leveys', 'Pituus', 'Laji', 'Tieteellinen nimi', 'Elinvaihe', 'Havainto',
  'Oma mittaus °C', 'Veden arvio °C', 'Lämpösumma °Cvrk', 'Lämpösumman alku', 'Lämpösumma 1.3. alkaen °Cvrk',
  'Jäidenlähtö (arvio)', 'Terminen kevät', 'Sää', 'Kuvia', 'Taulukon revisio', 'Lisätty', 'Muokattu', 'Tunniste',
];

export function lokiCsv(loki, lajit) {
  const luku = (x) => (x == null ? '' : String(x).replace('.', ','));
  const solu = (x) => {
    const s = String(x ?? '');
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rivit = [...loki].sort((a, b) => -uusinEnsin(a, b)).map((m) => {
    const l = merkinnanLaji(m, lajit);
    const k = m.kohde ?? {};
    const mm = m.malli ?? {};
    return [
      m.paiva, k.nimi, k.alue, VESITYYPIT[k.vesityyppi]?.nimi ?? k.vesityyppi, luku(k.lat), luku(k.lon),
      l?.nimi ?? m.laji?.nimi ?? '', l?.tieteellinen ?? m.laji?.tieteellinen ?? '', m.vaihe ? vaiheNimi(m.vaihe, l?.ryhma) : '', m.teksti ?? '',
      luku(m.vesiMitattu), luku(mm.vesi), luku(mm.lamposumma), mm.lamposummaAlku ?? '', luku(mm.lamposummaMaa),
      mm.jaidenlahto ?? '', mm.terminenKevat ?? '', mm.saa ?? '', (m.kuvat ?? []).length, mm.taulukko ?? '', m.luotu ?? '', m.muokattu ?? '', m.id,
    ];
  });
  return `﻿${[CSV_SARAKKEET, ...rivit].map((r) => r.map(solu).join(';')).join('\r\n')}\r\n`;
}

const onIso = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Varmuuskopion rakenne. Palauttaa {virheet, kopio} (kopio täydennettynä tyhjillä listoilla). */
export function tarkistaVarmuuskopio(o) {
  const virheet = [];
  if (!o || o.sovellus !== VARMUUSKOPIO.sovellus || o.tyyppi !== VARMUUSKOPIO.tyyppi) return { virheet: ['Tiedosto ei ole Hätsisovelluksen varmuuskopio.'], kopio: null };
  if (!(o.versio >= 1)) virheet.push('Varmuuskopion versio puuttuu.');
  if (o.versio > VARMUUSKOPIO.versio) virheet.push('Varmuuskopio on tehty uudemmalla sovelluksen versiolla. Päivitä sovellus ja yritä uudelleen.');
  const kopio = { ...o, loki: o.loki ?? [], kuvat: o.kuvat ?? [], kohteet: o.kohteet ?? [], kuvavalinnat: o.kuvavalinnat ?? [] };
  for (const a of ['loki', 'kuvat', 'kohteet', 'kuvavalinnat']) if (!Array.isArray(kopio[a])) virheet.push(`Kohta ${a} ei ole lista.`);
  if (virheet.length) return { virheet, kopio: null };
  kopio.loki.forEach((m, i) => {
    if (!m?.id || !onIso(m.paiva) || !m.kohde?.id || !m.kohde?.nimi) virheet.push(`Merkintä ${i + 1}: tunniste, päivä tai kohde puuttuu.`);
  });
  kopio.kuvat.forEach((k, i) => {
    if (!k?.id || !/^data:image\/[a-z+]+;base64,/.test(String(k.data ?? '').slice(0, 40))) virheet.push(`Kuva ${i + 1}: tunniste tai kuvadata puuttuu.`);
  });
  kopio.kohteet.forEach((k, i) => {
    if (!k?.id || !k.nimi || !Number.isFinite(k.lat) || !Number.isFinite(k.lon) || !VESITYYPIT[k.vesityyppi]) virheet.push(`Kohde ${i + 1}: tiedot puutteelliset.`);
  });
  kopio.kuvavalinnat.forEach((v, i) => {
    if (!v?.id || !v.kuva) virheet.push(`Kuvavalinta ${i + 1}: tiedot puutteelliset.`);
  });
  return { virheet: virheet.slice(0, 5).concat(virheet.length > 5 ? [`…ja ${virheet.length - 5} muuta virhettä.`] : []), kopio: virheet.length ? null : kopio };
}

const aika = (s) => Date.parse(s ?? '') || 0;

/**
 * Tuonnin suunnitelma: varmuuskopio yhdistetään laitteen tietoihin, mitään ei poisteta.
 * Merkintä: uusi lisätään; jos sama merkintä on laitteella, uudemmin muokattu jää voimaan.
 * Kohde ja kuva: lisätään, jos laitteella ei ole samaa. Kuvavalinta: vain itse valitut (lukitut), uudempi voittaa.
 * @param laite {loki, kohteet, kuvaIdt: Set, valinnat: Map}
 */
export function tuontiSuunnitelma(laite, kopio) {
  const loki = new Map(laite.loki.map((m) => [m.id, m]));
  const kohteet = new Set(laite.kohteet.map((k) => k.id));
  const s = { lokiUudet: [], lokiPaivittyvat: [], lokiEnnallaan: 0, kohteet: [], kuvat: [], valinnat: [] };
  for (const m of kopio.loki) {
    const vanha = loki.get(m.id);
    if (!vanha) s.lokiUudet.push(m);
    else if (aika(m.muokattu) > aika(vanha.muokattu)) s.lokiPaivittyvat.push(m);
    else s.lokiEnnallaan += 1;
  }
  s.kohteet = kopio.kohteet.filter((k) => !kohteet.has(k.id));
  const tuotavat = new Set([...s.lokiUudet, ...s.lokiPaivittyvat].flatMap((m) => m.kuvat ?? []));
  s.kuvat = kopio.kuvat.filter((k) => !laite.kuvaIdt.has(k.id) && tuotavat.has(k.id));
  const kuvaIdt = new Set([...laite.kuvaIdt, ...s.kuvat.map((k) => k.id)]);
  s.valinnat = kopio.kuvavalinnat.filter((v) => {
    if (!v.lukittu) return false;
    if (v.kuva?.oma && !kuvaIdt.has(v.kuva.omaId)) return false;
    const vanha = laite.valinnat.get(v.id);
    return !vanha?.lukittu || aika(v.aika) > aika(vanha.aika);
  });
  return s;
}

/** Oma kuva lajikortin kuvavalinnaksi (lukitaan kuten ruudukosta valittu). */
export function omaKuvaValinnaksi(m, kuvaId, vaihe) {
  return {
    oma: true, id: `oma:${kuvaId}`, kuva: `oma:${kuvaId}`, pieni: `oma:${kuvaId}:pieni`, omaId: kuvaId, lokiId: m.id,
    pvm: m.paiva, kohde: m.kohde?.nimi ?? null, vaihe, taso: 'oma', taksoni: m.laji?.tieteellinen ?? null,
    tekija: null, lisenssi: null, havainto: null,
  };
}

// ---------------------------------------------------------------------------
// Selain: tallennus, kuvat, vienti ja tuonti

/** Pienentää kuvan JPEGiksi. Selain kääntää kuvan EXIF-suunnan mukaan. */
export async function pienenna(blob, max, laatu = JPEG_LAATU) {
  let kuva;
  try {
    kuva = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    kuva = await new Promise((ok, virhe) => {
      const img = new Image();
      const u = URL.createObjectURL(blob);
      img.onload = () => {
        URL.revokeObjectURL(u);
        ok(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(u);
        virhe(new Error('Kuvaa ei voi avata. Kokeile JPEG- tai PNG-kuvaa.'));
      };
      img.src = u;
    });
  }
  const w0 = kuva.width ?? kuva.naturalWidth;
  const h0 = kuva.height ?? kuva.naturalHeight;
  const s = Math.min(1, max / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * s));
  const h = Math.max(1, Math.round(h0 * s));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.drawImage(kuva, 0, 0, w, h);
  kuva.close?.();
  const tulos = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', laatu));
  if (!tulos) throw new Error('Kuvan pienentäminen epäonnistui.');
  return { blob: tulos, leveys: w, korkeus: h };
}

/** Valittu tiedosto → oma kuva (ei vielä tallennettu): pienennetty kuva ja esikatselukuva. */
export async function valmisteleKuva(tiedosto) {
  const iso_ = await pienenna(tiedosto, KUVA_MAX);
  const pieni = await pienenna(iso_.blob, PIENI_MAX, 0.8);
  return { id: uusiId('kuva'), blob: iso_.blob, pieni: pieni.blob, leveys: iso_.leveys, korkeus: iso_.korkeus, koko: iso_.blob.size + pieni.blob.size, lisatty: new Date().toISOString() };
}

/** Poistaa kuvavalinnat, jotka käyttävät poistettavia omia kuvia (lajikortti palaa automaattiseen valintaan). */
export async function vapautaOmatValinnat(kuvaIdt) {
  const idt = new Set(kuvaIdt);
  const vapautetut = [];
  if (!idt.size) return vapautetut;
  for (const v of await db.kaikki('kuvavalinnat')) {
    if (v.kuva?.oma && idt.has(v.kuva.omaId)) {
      await db.poista('kuvavalinnat', v.id);
      vapautetut.push(v.id);
    }
  }
  return vapautetut;
}

/**
 * Tallentaa merkinnän: uudet kuvat ensin, sitten merkintä, lopuksi poistettujen kuvien siivous.
 * @returns {merkinta, vapautetut} vapautetut = kuvavalinnat, jotka palasivat automaattiseen valintaan
 */
export async function tallennaMerkinta(m, { uudetKuvat = [], poistetutKuvat = [] } = {}) {
  for (const k of uudetKuvat) await db.tallenna('omatKuvat', { ...k, lokiId: m.id });
  await db.tallenna('loki', m);
  for (const id of poistetutKuvat) await db.poista('omatKuvat', id);
  const vapautetut = await vapautaOmatValinnat(poistetutKuvat);
  return { merkinta: m, vapautetut };
}

export async function poistaMerkinta(m) {
  for (const id of m.kuvat ?? []) await db.poista('omatKuvat', id);
  await db.poista('loki', m.id);
  return vapautaOmatValinnat(m.kuvat ?? []);
}

/** Omien kuvien tiedot ilman kuvadataa: Map(id → {id, lokiId, koko, leveys, korkeus}). */
export async function omienKuvienTiedot() {
  const m = new Map();
  for (const k of await db.kaikki('omatKuvat')) m.set(k.id, { id: k.id, lokiId: k.lokiId, koko: k.koko ?? 0, leveys: k.leveys, korkeus: k.korkeus });
  return m;
}

/** Pyytää selainta säilyttämään laitteen tiedot (ei siivota tilan loppuessa). */
export async function pyydaPysyva() {
  try {
    if (await navigator.storage?.persisted?.()) return true;
    return Boolean(await navigator.storage?.persist?.());
  } catch {
    return false;
  }
}

export async function onPysyva() {
  try {
    return Boolean(await navigator.storage?.persisted?.());
  } catch {
    return false;
  }
}

const dataUrl = (blob) => new Promise((ok, virhe) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => virhe(r.error);
  r.readAsDataURL(blob);
});

/**
 * Varmuuskopio: loki, omat kuvat (pienennetyt kuvat, esikatselukuvat tehdään tuonnissa uudelleen), kohteet ja
 * itse valitut kuvavalinnat. iNaturalist-kuvat ja säädata haetaan uudelleen verkosta, joten niitä ei viedä.
 * Tiedosto kootaan osista, jotta suurta kuvadataa ei tarvitse yhdistää yhdeksi merkkijonoksi.
 */
export async function teeVarmuuskopio({ taulukko = null } = {}) {
  const [loki, kohteet, valinnat, kuvat] = await Promise.all(['loki', 'kohteet', 'kuvavalinnat', 'omatKuvat'].map((s) => db.kaikki(s)));
  const meta = {
    ...VARMUUSKOPIO, luotu: new Date().toISOString(), taulukko,
    loki: loki.sort((a, b) => -uusinEnsin(a, b)), kohteet, kuvavalinnat: valinnat.filter((v) => v.lukittu),
  };
  const alku = JSON.stringify(meta, null, 1);
  const osat = [`${alku.slice(0, -2)},\n "kuvat": [`];
  for (const [i, k] of kuvat.entries()) {
    const { blob, pieni, ...tiedot } = k;
    const json = JSON.stringify({ ...tiedot, data: await dataUrl(blob) });
    osat.push(`${i ? ',' : ''}\n  ${json}`);
  }
  osat.push('\n ]\n}\n');
  return {
    blob: new Blob(osat, { type: 'application/json' }),
    maara: { loki: loki.length, kuvat: kuvat.length, kohteet: kohteet.length, valinnat: meta.kuvavalinnat.length },
  };
}

/** Lukee varmuuskopiotiedoston. Palauttaa {virheet, kopio}. */
export async function lueVarmuuskopio(tiedosto) {
  let o;
  try {
    o = JSON.parse(await tiedosto.text());
  } catch {
    return { virheet: ['Tiedosto ei ole JSON-muotoinen varmuuskopio.'], kopio: null };
  }
  return tarkistaVarmuuskopio(o);
}

/** Suorittaa tuonnin suunnitelman mukaan. Kuvien esikatselukuvat tehdään uudelleen. */
export async function tuo(suunnitelma, { edistys = () => {} } = {}) {
  const s = suunnitelma;
  for (const k of s.kohteet) await db.tallenna('kohteet', k);
  for (const [i, k] of s.kuvat.entries()) {
    edistys(`Kuva ${i + 1}/${s.kuvat.length}`);
    const blob = await (await fetch(k.data)).blob();
    const pieni = await pienenna(blob, PIENI_MAX, 0.8);
    const { data, ...tiedot } = k;
    await db.tallenna('omatKuvat', { ...tiedot, blob, pieni: pieni.blob, koko: blob.size + pieni.blob.size });
  }
  for (const m of [...s.lokiUudet, ...s.lokiPaivittyvat]) await db.tallenna('loki', m);
  for (const v of s.valinnat) await db.tallenna('kuvavalinnat', v);
  return { loki: s.lokiUudet.length + s.lokiPaivittyvat.length, kuvat: s.kuvat.length, kohteet: s.kohteet.length, valinnat: s.valinnat.length };
}

/** Tiedoston lataus laitteelle. */
export function lataaTiedosto(blob, nimi) {
  const u = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = u;
  a.download = nimi;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60_000);
}

/** Jakaa tiedoston (esim. Driveen tai sähköpostiin), jos selain tukee tiedostojen jakamista. */
export const voiJakaa = () => {
  try {
    return typeof navigator !== 'undefined' && Boolean(navigator.canShare?.({ files: [new File(['x'], 'x.json', { type: 'application/json' })] }));
  } catch {
    return false;
  }
};

export async function jaaTiedosto(blob, nimi) {
  const f = new File([blob], nimi, { type: blob.type });
  await navigator.share({ files: [f], title: nimi });
}
