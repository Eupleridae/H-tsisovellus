// Lajikorttien kuvat iNaturalistista: haku elinvaiheittain, lisenssisuodatus, tasot (laji → suku → heimo),
// valinnat ja tallennus laitteelle. Kuvia ei tallenneta repoon: selain hakee ne iNaturalistista ja säilyttää
// laitteella (IndexedDB, tai Cache Storage, jos kuvapalvelin ei salli CORS-hakua).
// Puhtaat funktiot (URL:t, suodatus, järjestys, kuvatekstit) testataan Nodessa: tests/kuvat.test.mjs.
import * as db from './db.js';

export const API = 'https://api.inaturalist.org/v1';
/** iNaturalistin paikka Europe. */
export const EUROOPPA = 97391;
/** Animalia ja Insecta (sukunimen tunnistus). */
const ELAIMET = 1;
/** Life Stage -merkinnän termi ja arvot: Larva 6, Nymph 5, Pupa 4, Subimago 16, Adult 2, Juvenile 8. */
export const ELINVAIHE_TERMI = 1;
export const VAIHE_ARVOT = { toukka: [6, 5], kotelo: [4], subimago: [16], aikuinen: [2], poikanen: [8] };
/** Elinvaiheen kuva on saatavilla tasolla, jolla on vähintään näin monta merkittyä havaintoa (suunnitelma 2.12.2026). */
export const KYNNYS = 3;
export const HAKU_KOKO = 30;
export const RUUDUKKO = { koko: 9, merkittyja: 6 };
/** Pienin väli iNaturalist-kutsujen välillä (palvelu pyytää enintään n. 60 kutsua minuutissa). */
export const KUTSUVALI_MS = 1100;
export const KUVA_VALIMUISTI = 'hatsi-kuvat-v1';
const TAKSONI_VERSIO = 1;
const UUSINTA_MS = 30 * 864e5;

/** Sallitut lisenssit (suunnitelma 2.12.2026). Kuvat, joihin on pidätetty kaikki oikeudet, jätetään pois. */
export const LISENSSIT = {
  cc0: { lyhyt: 'CC0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  'cc-by': { lyhyt: 'CC BY', url: 'https://creativecommons.org/licenses/by/4.0/' },
  'cc-by-sa': { lyhyt: 'CC BY-SA', url: 'https://creativecommons.org/licenses/by-sa/4.0/' },
  'cc-by-nc': { lyhyt: 'CC BY-NC', url: 'https://creativecommons.org/licenses/by-nc/4.0/' },
  'cc-by-nc-sa': { lyhyt: 'CC BY-NC-SA', url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/' },
  'cc-by-nd': { lyhyt: 'CC BY-ND', url: 'https://creativecommons.org/licenses/by-nd/4.0/' },
  'cc-by-nc-nd': { lyhyt: 'CC BY-NC-ND', url: 'https://creativecommons.org/licenses/by-nc-nd/4.0/' },
};

export const VAIHE_NIMET = { toukka: 'Toukka', kotelo: 'Kotelo', subimago: 'Subimago (dun)', aikuinen: 'Aikuinen', poikanen: 'Poikanen' };
const NYMFIRYHMAT = ['Päivänkorennot', 'Koskikorennot', 'Muut vesihyönteiset'];

/** Elinvaiheen nimi kortille: vaillinaisen muodonvaihdoksen ryhmillä toukka on nymfi, päivänkorennoilla aikuinen spinner. */
export function vaiheNimi(vaihe, ryhma) {
  if (vaihe === 'toukka' && NYMFIRYHMAT.includes(ryhma)) return 'Nymfi (toukka)';
  if (vaihe === 'aikuinen' && ryhma === 'Päivänkorennot') return 'Aikuinen (spinner)';
  return VAIHE_NIMET[vaihe];
}

const avain = (lajiId, vaihe) => `${lajiId}:${vaihe}`;
export const sukuNimi = (edustaja) => String(edustaja).trim().split(/\s+/)[0];

// ---------------------------------------------------------------------------
// Puhtaat funktiot

const TASOT = ['laji', 'suku', 'heimo'];

/**
 * Hakutasot sarakkeen 12 saatavuuden mukaan: laji (kaikkialta) → suku (Eurooppa, sitten muualta) → heimo (Eurooppa).
 * Haku alkaa sarakkeen tasosta; 'tarkistamatta' ja 'ei kuvaa' alkavat lajista.
 */
export function hakuTasot(saatavuus, t) {
  if (!t) return [];
  const kaikki = [
    t.laji && { taso: 'laji', taksoni: t.laji, paikka: null },
    t.suku && { taso: 'suku', taksoni: t.suku, paikka: EUROOPPA },
    t.suku && { taso: 'suku', taksoni: t.suku, paikka: null },
    t.heimo && { taso: 'heimo', taksoni: t.heimo, paikka: EUROOPPA },
  ].filter(Boolean);
  const alku = TASOT.indexOf(['suku', 'heimo'].includes(saatavuus) ? saatavuus : 'laji');
  return kaikki.filter((x) => TASOT.indexOf(x.taso) >= alku);
}

/** Havaintohaun URL. vaihe = null hakee havainnot, joilla ei ole elinvaihemerkintää. */
export function havaintoUrl({ taksoni, paikka = null, vaihe = null, sivu = 1, koko = HAKU_KOKO }) {
  const p = new URLSearchParams({
    taxon_id: String(taksoni),
    quality_grade: 'research',
    photos: 'true',
    photo_license: Object.keys(LISENSSIT).join(','),
    order_by: 'votes',
    order: 'desc',
    per_page: String(koko),
    page: String(sivu),
  });
  if (paikka) p.set('place_id', String(paikka));
  if (vaihe) {
    p.set('term_id', String(ELINVAIHE_TERMI));
    p.set('term_value_id', VAIHE_ARVOT[vaihe].join(','));
  } else {
    p.set('without_term_id', String(ELINVAIHE_TERMI));
  }
  return `${API}/observations?${p}`;
}

/** Kelpaako kuva: sallittu lisenssi, ei piilotettu, ei avointa tekijänoikeusilmoitusta, tavallinen kuvaosoite. */
export function kuvaKelpaa(p) {
  if (!p || !LISENSSIT[String(p.license_code ?? '').toLowerCase()]) return false;
  if (p.hidden) return false;
  if ((p.flags ?? []).some((f) => !f.resolved && /copyright|artificially/i.test(String(f.flag)))) return false;
  return /\/photos\/\d+\/square\.(jpe?g|png|gif|webp)(\?.*)?$/i.test(String(p.url ?? ''));
}

/** Kuvaajan nimi iNaturalistin attribuutiosta '(c) Nimi, some rights reserved (CC BY-NC)'. */
export function tekijaAttribuutiosta(a) {
  const m = String(a ?? '').match(/^\(c\)\s*(.+?),\s*(?:some|all) rights reserved/i);
  return m ? m[1].trim() : null;
}

const https = (u) => String(u).replace(/^http:/, 'https:');

/** Havaintohaun vastaus → ehdokkaat (yksi kuva havaintoa kohden: ensimmäinen kelpaava). */
export function ehdokkaatVastauksesta(json, { taso, paikka = null, vaihe = null }) {
  const out = [];
  for (const h of json?.results ?? []) {
    const p = (h.photos ?? []).find(kuvaKelpaa);
    if (!p) continue;
    const url = https(p.url);
    out.push({
      id: p.id,
      kuva: url.replace('/square.', '/medium.'),
      pieni: url.replace('/square.', '/small.'),
      lisenssi: String(p.license_code).toLowerCase(),
      tekija: tekijaAttribuutiosta(p.attribution) || h.user?.name || h.user?.login || null,
      attribuutio: p.attribution ?? null,
      havainto: https(h.uri || `https://www.inaturalist.org/observations/${h.id}`),
      havaintoId: h.id,
      taksoni: h.taxon?.name ?? null,
      taksoniTaso: h.taxon?.rank ?? null,
      paikka: h.place_guess ?? null,
      pvm: h.observed_on ?? null,
      taso,
      eurooppa: paikka === EUROOPPA,
      vaihe,
    });
  }
  return out;
}

/** Automaattinen valinta: ensimmäinen taso, jolla on vähintään KYNNYS merkittyä havaintoa, ja sen ensimmäinen kuva. */
export function autoValinta(tasot) {
  for (const t of tasot ?? []) {
    if (t.total >= KYNNYS && t.ehdokkaat.length) return t.ehdokkaat[0];
  }
  return null;
}

/** Ruudukon kuvat sivuittain: kussakin yhdeksän kuvan erässä ensin enintään kuusi merkittyä, loput merkitsemättömiä. */
export function ruudukonKuvat(haku, sivuja = 1) {
  const nahty = new Set();
  const uniikit = (xs) => xs.filter((x) => !nahty.has(x.havaintoId) && nahty.add(x.havaintoId));
  const A = uniikit((haku?.tasot ?? []).flatMap((t) => t.ehdokkaat));
  const U = uniikit(haku?.merkitsemattomat?.ehdokkaat ?? []);
  const out = [];
  let a = 0;
  let u = 0;
  while (out.length < RUUDUKKO.koko * sivuja && (a < A.length || u < U.length)) {
    const era = [];
    while (era.length < RUUDUKKO.merkittyja && a < A.length) era.push(A[a++]);
    while (era.length < RUUDUKKO.koko && u < U.length) era.push(U[u++]);
    while (era.length < RUUDUKKO.koko && a < A.length) era.push(A[a++]);
    out.push(...era);
  }
  return { kuvat: out, lisaa: a < A.length || u < U.length };
}

/** Kuvan tarkkuus kuvatekstiin: laji, suku vai heimo, ja mitä kuvassa on. */
export function tarkkuusTeksti(kuva, t) {
  if (!kuva) return '';
  if (kuva.oma) return 'Oma kuva';
  const nimi = { laji: t?.laji?.nimi, suku: t?.suku?.nimi, heimo: t?.heimo?.nimi }[kuva.taso] ?? kuva.taksoni;
  if (kuva.taso === 'laji') return `Lajin kuva: ${kuva.taksoni ?? nimi}`;
  const alue = kuva.eurooppa ? ' (Eurooppa)' : '';
  const kuvassa = kuva.taksoni && kuva.taksoni !== nimi ? ` – kuvassa ${kuva.taksoni}` : '';
  return `${kuva.taso === 'suku' ? 'Suvun' : 'Heimon'} kuva: ${nimi}${alue}${kuvassa}`;
}

/** Lyhyt tarkkuus ruudukkoon: Laji, Suku (EU), Suku tai Heimo (EU). */
export function tarkkuusLyhyt(kuva) {
  const t = { laji: 'Laji', suku: 'Suku', heimo: 'Heimo' }[kuva.taso] ?? '';
  return kuva.eurooppa ? `${t} (EU)` : t;
}

/** iNaturalistin taksonit (laji, suku, heimo) lajeille taksonitietojen perusteella. */
export function taksonitLajeille(lajit, tiedot, suvut) {
  const out = {};
  const virheet = [];
  const nimi = (x) => (x ? { id: x.id, nimi: x.name } : null);
  for (const l of lajit) {
    const perus = l.kuvat.inaturalist ?? suvut.get(sukuNimi(l.kuvat.edustaja)) ?? null;
    const t = perus == null ? null : tiedot.get(perus);
    if (!t) {
      virheet.push(`${l.id}: ${l.kuvat.inaturalist ? `taksonia ${l.kuvat.inaturalist}` : `sukua ${sukuNimi(l.kuvat.edustaja)}`} ei löytynyt`);
      out[l.id] = null;
      continue;
    }
    const esi = (r) => (t.rank === r ? t : (t.ancestors ?? []).find((a) => a.rank === r));
    out[l.id] = {
      laji: ['genus', 'family', 'subfamily', 'tribe', 'order', 'superfamily'].includes(t.rank) ? null : nimi(t),
      suku: nimi(esi('genus')),
      heimo: nimi(esi('family')),
    };
  }
  return { taksonit: out, virheet };
}

/** Lajin kuvattavat vaiheet näyttöjärjestyksessä (jäljiteltävä ensin; generoitu data on valmiiksi järjestyksessä). */
export const lajinVaiheet = (laji) => laji.kuvat.vaiheet;

/** Läpikäynnin jono: vaiheet, joilla on automaattinen haku ja joiden valintaa ei ole lukittu. */
export function lapikayntiJono(lajit, valinnat, ryhmaJarjestys = () => 0) {
  return [...lajit]
    .sort((a, b) => ryhmaJarjestys(a.ryhma) - ryhmaJarjestys(b.ryhma) || a.rivi - b.rivi)
    .flatMap((l) => l.kuvat.vaiheet.filter((v) => v.saatavuus !== 'ei kuvaa' && !valinnat.get(avain(l.id, v.vaihe))?.lukittu).map((v) => ({ lajiId: l.id, vaihe: v.vaihe })));
}

// ---------------------------------------------------------------------------
// Haku (selain)

let edellinen = 0;
let jono = Promise.resolve();
const nuku = (ms) => new Promise((r) => setTimeout(r, ms));

/** iNaturalist-kutsu jonossa, vähintään KUTSUVALI_MS välein. HTTP 429 → odotus ja yksi uusi yritys. */
export function haeJson(url, { fetchFn = (...a) => fetch(...a) } = {}) {
  const tulos = jono.then(async () => {
    const odota = edellinen + KUTSUVALI_MS - Date.now();
    if (odota > 0) await nuku(odota);
    edellinen = Date.now();
    let r = await fetchFn(url, { headers: { Accept: 'application/json' } });
    if (r.status === 429) {
      await nuku(10_000);
      edellinen = Date.now();
      r = await fetchFn(url, { headers: { Accept: 'application/json' } });
    }
    if (!r.ok) throw new Error(`iNaturalist vastasi HTTP ${r.status}`);
    return r.json();
  });
  jono = tulos.catch(() => {});
  return tulos;
}

const verkossa = () => typeof navigator === 'undefined' || navigator.onLine !== false;

/** Ratkaisee lajien suku- ja heimotaksonit kerran ja tallentaa ne laitteelle. */
export async function ratkaiseTaksonit(lajit, { pakota = false } = {}) {
  const vanha = await db.hae('kuvahaut', '_taksonit');
  const kaikilla = vanha && lajit.every((l) => l.id in vanha.taksonit && (vanha.taksonit[l.id] || !verkossa()));
  if (!pakota && vanha?.versio === TAKSONI_VERSIO && kaikilla) return vanha;
  if (!verkossa()) {
    if (vanha) return vanha;
    throw new Error('Ei verkkoyhteyttä');
  }
  const suvut = new Map();
  for (const n of [...new Set(lajit.filter((l) => l.kuvat.inaturalist == null).map((l) => sukuNimi(l.kuvat.edustaja)))]) {
    const j = await haeJson(`${API}/taxa?${new URLSearchParams({ q: n, rank: 'genus', is_active: 'true', per_page: '10' })}`);
    const osumat = (j.results ?? []).filter((x) => x.name?.toLowerCase() === n.toLowerCase() && (x.ancestor_ids ?? []).includes(ELAIMET));
    if (osumat.length === 1) suvut.set(n, osumat[0].id);
  }
  const idt = [...new Set([...lajit.map((l) => l.kuvat.inaturalist).filter((x) => x != null), ...suvut.values()])];
  const tiedot = new Map();
  for (let i = 0; i < idt.length; i += 30) {
    const j = await haeJson(`${API}/taxa/${idt.slice(i, i + 30).join(',')}`);
    for (const t of j.results ?? []) tiedot.set(t.id, { id: t.id, name: t.name, rank: t.rank, ancestors: (t.ancestors ?? []).map((a) => ({ id: a.id, name: a.name, rank: a.rank })) });
  }
  const tulos = { id: '_taksonit', versio: TAKSONI_VERSIO, aika: new Date().toISOString(), ...taksonitLajeille(lajit, tiedot, suvut) };
  await db.tallenna('kuvahaut', tulos);
  return tulos;
}

/**
 * Elinvaiheella merkityt ehdokkaat tasoittain. kunnes = 'auto': kunnes jokin taso ylittää kynnyksen;
 * 'ruudukko': kunnes merkittyjä on ruudukon verran tai tasot loppuvat. Haut tallennetaan laitteelle.
 */
export async function haeMerkityt(laji, vaihe, taksonit, { kunnes = 'auto' } = {}) {
  const k = avain(laji.id, vaihe);
  const h = (await db.hae('kuvahaut', k)) ?? { id: k, tasot: [], merkitsemattomat: null };
  const saatavuus = laji.kuvat.vaiheet.find((v) => v.vaihe === vaihe)?.saatavuus;
  const valmis = () => (kunnes === 'auto' ? autoValinta(h.tasot) != null : h.tasot.reduce((s, t) => s + t.ehdokkaat.length, 0) >= RUUDUKKO.merkittyja);
  let muuttui = false;
  for (const taso of hakuTasot(saatavuus, taksonit)) {
    if (valmis()) break;
    if (h.tasot.some((t) => t.taso === taso.taso && t.paikka === taso.paikka)) continue;
    if (!verkossa()) break;
    const j = await haeJson(havaintoUrl({ taksoni: taso.taksoni.id, paikka: taso.paikka, vaihe }));
    h.tasot.push({ taso: taso.taso, paikka: taso.paikka, total: j.total_results ?? 0, ehdokkaat: ehdokkaatVastauksesta(j, { taso: taso.taso, paikka: taso.paikka, vaihe }) });
    muuttui = true;
  }
  if (muuttui) {
    h.haettu = new Date().toISOString();
    await db.tallenna('kuvahaut', h);
  }
  return h;
}

/** Ruudukon merkitsemättömät kuvat: lajista (kaikkialta) tai, jos lajia ei ole, suvusta Euroopasta. */
export async function haeMerkitsemattomat(laji, vaihe, taksonit) {
  const k = avain(laji.id, vaihe);
  const h = (await db.hae('kuvahaut', k)) ?? { id: k, tasot: [], merkitsemattomat: null };
  if (h.merkitsemattomat || !verkossa()) return h;
  const taso = taksonit?.laji ? { taso: 'laji', taksoni: taksonit.laji, paikka: null } : taksonit?.suku ? { taso: 'suku', taksoni: taksonit.suku, paikka: EUROOPPA } : null;
  if (!taso) return h;
  const j = await haeJson(havaintoUrl({ taksoni: taso.taksoni.id, paikka: taso.paikka, vaihe: null }));
  h.merkitsemattomat = { taso: taso.taso, paikka: taso.paikka, total: j.total_results ?? 0, ehdokkaat: ehdokkaatVastauksesta(j, { taso: taso.taso, paikka: taso.paikka, vaihe: null }) };
  h.haettu = new Date().toISOString();
  await db.tallenna('kuvahaut', h);
  return h;
}

// ---------------------------------------------------------------------------
// Valinnat ja tallennus laitteelle

export async function valinnat() {
  const m = new Map();
  for (const v of await db.kaikki('kuvavalinnat')) m.set(v.id, v);
  return m;
}

/** Valinta vaiheelle: tallennettu tai automaattinen (haetaan verkosta, jos ei ole). Palauttaa null, jos ei voi hakea. */
export async function varmistaValinta(laji, vaihe, taksonit) {
  const k = avain(laji.id, vaihe);
  const vanha = await db.hae('kuvavalinnat', k);
  // Tyhjä automaattinen tulos haetaan uudelleen kuukauden kuluttua, koska iNaturalistiin tulee uusia kuvia.
  const vanhentunut = vanha && !vanha.kuva && !vanha.lukittu && vanha.syy !== 'eiKuvaa' && Date.now() - Date.parse(vanha.aika) > UUSINTA_MS;
  if (vanha && !(vanhentunut && verkossa())) return vanha;
  if (vanhentunut) await db.poista('kuvahaut', k);
  const saatavuus = laji.kuvat.vaiheet.find((v) => v.vaihe === vaihe)?.saatavuus;
  let v;
  if (saatavuus === 'ei kuvaa') v = { id: k, kuva: null, lukittu: false, syy: 'eiKuvaa' };
  else {
    if (!verkossa()) return null;
    if (!taksonit) v = { id: k, kuva: null, lukittu: false, syy: 'taksoniPuuttuu' };
    else {
      const h = await haeMerkityt(laji, vaihe, taksonit, { kunnes: 'auto' });
      const kuva = autoValinta(h.tasot);
      v = { id: k, kuva, lukittu: false, syy: kuva ? null : 'alleKynnyksen' };
    }
  }
  v.aika = new Date().toISOString();
  await db.tallenna('kuvavalinnat', v);
  return v;
}

export async function lukitse(lajiId, vaihe, kuva) {
  const v = { id: avain(lajiId, vaihe), kuva, lukittu: true, syy: null, aika: new Date().toISOString() };
  await db.tallenna('kuvavalinnat', v);
  return v;
}

/** Palauttaa automaattisen valinnan (poistaa lukituksen). */
export async function vapauta(lajiId, vaihe) {
  await db.poista('kuvavalinnat', avain(lajiId, vaihe));
}

/**
 * Tallentaa kuvan laitteelle. Ensisijaisesti IndexedDB:hen (vaatii CORS-luvan kuvapalvelimelta);
 * jos se ei onnistu, Cache Storageen, josta service worker palvelee kuvan offline-tilassa.
 */
export async function tallennaKuva(url) {
  if (onOmaKuva(url)) return 'laite';
  if (await db.hae('kuvat', url)) return 'laite';
  try {
    const r = await fetch(url, { mode: 'cors', cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const blob = await r.blob();
    await db.tallenna('kuvat', { id: url, blob, koko: blob.size, aika: new Date().toISOString() });
    return 'laite';
  } catch (e) {
    if (typeof caches === 'undefined') throw e;
    const c = await caches.open(KUVA_VALIMUISTI);
    if (await c.match(url)) return 'valimuisti';
    const r = await fetch(url, { mode: 'no-cors' });
    await c.put(url, r);
    return 'valimuisti';
  }
}

/** Onko kuva tallennettu laitteelle (IndexedDB tai Cache Storage). */
export async function onTallennettu(url) {
  if (await db.hae('kuvat', url)) return true;
  if (typeof caches === 'undefined') return false;
  return Boolean(await (await caches.open(KUVA_VALIMUISTI)).match(url));
}

const osoitteet = new Map();
/** Oma kuva (havaintoloki): 'oma:<id>' tai esikatselukuva 'oma:<id>:pieni'. */
export const onOmaKuva = (url) => String(url).startsWith('oma:');

/**
 * Näytettävä osoite: laitteelle tallennettu kuva objektiosoitteena, muuten alkuperäinen (service worker tai verkko).
 * Omat kuvat ovat aina laitteella (IndexedDB omatKuvat); jos kuva on poistettu, palautetaan tyhjä osoite.
 */
export async function kuvanOsoite(url) {
  if (osoitteet.has(url)) return osoitteet.get(url);
  if (onOmaKuva(url)) {
    const [, id, koko] = url.split(':');
    try {
      const t = await db.hae('omatKuvat', id);
      const blob = koko === 'pieni' ? t?.pieni ?? t?.blob : t?.blob;
      if (blob) {
        const o = URL.createObjectURL(blob);
        osoitteet.set(url, o);
        return o;
      }
    } catch { /* tallennustila ei käytettävissä */ }
    return '';
  }
  try {
    const t = await db.hae('kuvat', url);
    if (t?.blob) {
      const o = URL.createObjectURL(t.blob);
      osoitteet.set(url, o);
      return o;
    }
  } catch { /* tallennustila ei käytettävissä */ }
  return url;
}

/** Vapauttaa poistetun oman kuvan objektiosoitteet. */
export function unohdaOmaKuva(id) {
  for (const u of [`oma:${id}`, `oma:${id}:pieni`]) {
    if (osoitteet.has(u)) URL.revokeObjectURL(osoitteet.get(u));
    osoitteet.delete(u);
  }
}

/** Tallennettujen kuvien määrä ja koko (IndexedDB; Cache Storagen kokoa ei voi lukea). */
export async function tallennetut() {
  const k = await db.kaikki('kuvat');
  let valimuisti = 0;
  if (typeof caches !== 'undefined') valimuisti = (await (await caches.open(KUVA_VALIMUISTI)).keys()).length;
  return { maara: k.length + valimuisti, tavua: k.reduce((s, x) => s + (x.koko ?? 0), 0), valimuisti };
}
