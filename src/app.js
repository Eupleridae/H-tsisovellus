// Sovelluksen tila ja tapahtumat. Laskenta: src/tilanne.js, HTML: src/nakymat.js, säädata: src/saa.js.
import { dayNum, iso, yearOf, fi } from './dates.js';
import { laskeTilanne } from './tilanne.js';
import { nytNakyma, aikajanaNakyma, lajikortti, kohteetNakyma, sijaintiTeksti, esc, kuvaOsio, ruudukkoNakyma, lapikayntiNakyma, kuvatAsetukset, RYHMAT } from './nakymat.js';
import * as kuvat from './kuvat.js';
import * as db from './db.js';
import { kohteenSaa, haePaikka, haeKoordinaateista, arvaaAlue, lueKoordinaatit, tanaan, testiAineisto } from './saa.js';
import { Kartta } from './kartta.js';

const S = {
  data: null,
  kohteet: [],
  kohdeId: null,
  saa: null,
  tilanne: null,
  tanaan: tanaan(),
  paiva: tanaan(),
  nakyma: 'nyt',
  suodatin: 'kaikki',
  lataa: false,
  viesti: '',
  virhe: '',
  haku: '',
  tulokset: null,
  uusi: null,
  kohdeVirhe: '',
  testi: null,
  testikohteet: null,
  hakuNro: 0,
  kartta: null,
  karttaNakyma: null,
  verkossa: navigator.onLine !== false,
  korttiId: null,
  ruudukko: null, // {lajiId, vaihe, sivuja, lataa, virhe, haku, lapikaynnista}
  lapikaynti: null, // {jono: [{lajiId, vaihe}], i}
  kuvat: {
    taksonit: null,
    valinnat: new Map(),
    laitteella: new Set(),
    haetaan: new Set(),
    virheet: new Map(),
    maara: 0,
    tavua: 0,
    lataus: null,
    latausVirhe: '',
  },
};

const $ = (s) => document.querySelector(s);
const LYHYET = { pieni_jarvi: 'Pieni järvi', iso_jarvi: 'Iso järvi', koski: 'Koski tai laskujoki', pieni_joki: 'Pieni joki tai puro' };
const nykyinen = () => S.kohteet.find((k) => k.id === S.kohdeId) ?? null;

async function haeData(polku) {
  const r = await fetch(polku);
  if (!r.ok) throw new Error(`${polku}: HTTP ${r.status}`);
  return r.json();
}

function laske() {
  const k = nykyinen();
  if (!k || !S.saa) {
    S.tilanne = null;
    return;
  }
  try {
    S.tilanne = laskeTilanne({ kohde: k, ilma: S.saa.ilma, vm: S.data.vm, lajit: S.data.lajit, viite: S.data.viite, paiva: S.paiva, saa: S.saa });
    S.virhe = '';
  } catch (e) {
    S.tilanne = null;
    S.virhe = `Laskenta epäonnistui: ${e.message}`;
  }
}

async function lataaSaa(pakota = false) {
  const k = nykyinen();
  if (!k || S.testi) return;
  const nro = ++S.hakuNro;
  S.lataa = true;
  S.viesti = 'Haetaan säätietoja…';
  render();
  try {
    const saa = await kohteenSaa(k, {
      pakota,
      tila: (v) => {
        if (nro !== S.hakuNro) return;
        S.viesti = v;
        render();
      },
    });
    if (nro !== S.hakuNro) return;
    S.saa = saa;
    laske();
  } catch (e) {
    if (nro !== S.hakuNro) return;
    S.saa = null;
    S.tilanne = null;
    S.virhe = `Säätietojen haku epäonnistui: ${e.message}. Ensimmäinen haku tarvitsee verkkoyhteyden.`;
  }
  S.lataa = false;
  S.viesti = '';
  render();
}

// ---------------------------------------------------------------------------
// Näkymät

function otsake() {
  const k = nykyinen();
  const kohde = k
    ? `<button class="kohdenappi" data-nakyma="kohteet" aria-label="Vaihda kohdetta"><span class="kn-nimi">${esc(k.nimi)}</span><span class="kn-tiedot">${esc(LYHYET[k.vesityyppi])} · ${esc(k.alue)}</span></button>`
    : '<span class="sovellus">Hätsisovellus</span>';
  const paiva = `<div class="paivavalinta">
      <label title="Tarkastelupäivä">${S.paiva === S.tanaan ? `Tänään ${fi(S.paiva).replace(/\d{4}$/, '')}` : fi(S.paiva)}<input type="date" id="paiva" aria-label="Tarkastelupäivä" value="${iso(S.paiva)}" min="1991-01-01" max="${yearOf(S.tanaan) + 1}-12-31"></label>
      ${S.paiva !== S.tanaan ? '<button class="pieni-nappi" data-toiminto="tanaan">Tänään</button>' : ''}
    </div>`;
  const valilehdet = k
    ? `<nav class="valilehdet" role="tablist">${[['nyt', 'Nyt ja seuraavaksi'], ['aikajana', 'Kauden aikajana']]
        .map(([id, nimi]) => `<button role="tab" data-nakyma="${id}" aria-selected="${S.nakyma === id}">${nimi}</button>`)
        .join('')}</nav>`
    : '';
  return `<div class="otsake-rivi">${kohde}${paiva}</div>${valilehdet}`;
}

function sisalto() {
  const testi = S.testi ? `<p class="banneri">Testitila: sää testiaineistosta, ei tallennu laitteelle. <a href="./">Poistu testitilasta</a></p>` : '';
  const offline = S.verkossa ? '' : '<p class="banneri offline">Ei verkkoyhteyttä. Näytetään laitteelle tallennetut tiedot.</p>';
  const banneri = offline + testi;
  if (S.nakyma === 'kohteet') {
    return banneri + kohteetNakyma({
      kohteet: S.testi ? [] : S.kohteet,
      valittu: S.kohdeId,
      haku: S.haku,
      tulokset: S.tulokset,
      uusi: S.uusi,
      virhe: S.kohdeVirhe,
      testi: S.testikohteet,
    }) + `<div id="kuva-asetukset">${kuvaAsetuksetHtml()}</div>` + (nykyinen() ? '<p class="paivitys"><button data-nakyma="nyt">Valmis</button></p>' : '');
  }
  if (!S.tilanne) {
    if (S.virhe && !S.lataa) return `${banneri}<p class="virhe iso">${esc(S.virhe)}</p><p class="paivitys"><button data-toiminto="paivita">Yritä uudelleen</button></p>`;
    return `${banneri}<p class="lataus">${esc(S.viesti || 'Ladataan…')}</p>`;
  }
  if (S.nakyma === 'aikajana') return banneri + aikajanaNakyma(S.tilanne, S.suodatin, S.tanaan);
  const paivita = S.testi ? '' : `<p class="paivitys"><button data-toiminto="paivita" ${S.lataa ? 'disabled' : ''}>${S.lataa ? esc(S.viesti) : 'Päivitä sää'}</button></p>`;
  return banneri + nytNakyma(S.tilanne, S.saa) + paivita;
}

function render() {
  $('#otsake').innerHTML = otsake();
  $('#sisalto').innerHTML = sisalto();
  document.documentElement.style.setProperty('--otsake', `${$('#otsake').offsetHeight}px`);
  liitaKartta();
}

// ---------------------------------------------------------------------------
// Kartta kohdelomakkeessa. Näkymä säilyy uudelleenpiirrossa (S.karttaNakyma).

function liitaKartta() {
  S.kartta?.tuhoa();
  S.kartta = null;
  const el = document.getElementById('kartta');
  if (!el || !S.uusi) return;
  const k = S.testi ? null : nykyinen();
  const v = S.karttaNakyma
    ?? (S.uusi.lat != null ? { lat: S.uusi.lat, lon: S.uusi.lon, zoom: 12 } : k ? { lat: k.lat, lon: k.lon, zoom: 9 } : { lat: 65.5, lon: 25.5, zoom: 4 });
  S.kartta = new Kartta(el, {
    ...v,
    merkki: S.uusi.lat != null ? { lat: S.uusi.lat, lon: S.uusi.lon } : null,
    valitse: kartaltaValittu,
    liikkui: (n) => {
      S.karttaNakyma = n;
    },
  });
}

let kaannosNro = 0;
async function kartaltaValittu(lat, lon) {
  S.uusi = { ...S.uusi, lat, lon, tarkenne: 'Kartalta valittu' };
  S.karttaNakyma = S.kartta?.nakyma() ?? S.karttaNakyma;
  const paivitaTeksti = () => {
    const el = document.getElementById('kt-sijainti');
    if (el) el.innerHTML = sijaintiTeksti(S.uusi);
  };
  paivitaTeksti();
  const nro = ++kaannosNro;
  let p = null;
  try {
    p = await haeKoordinaateista(lat, lon);
  } catch { /* ei verkkoa: alue arvataan koordinaateista */ }
  if (nro !== kaannosNro || !S.uusi) return;
  const alue = arvaaAlue(p ?? { maa: null, lat, lon });
  S.uusi = { ...S.uusi, alue, tarkenne: p?.tarkenne || 'Kartalta valittu' };
  if (p?.nimi && (!S.uusi.nimi || S.uusi.nimi === S.uusi.nimiEhdotus)) S.uusi = { ...S.uusi, nimi: p.nimi, nimiEhdotus: p.nimi };
  const f = document.querySelector('form[data-lomake="kohde"]');
  if (f) {
    f.elements.nimi.value = S.uusi.nimi;
    f.elements.alue.value = alue;
  }
  paivitaTeksti();
}

// ---------------------------------------------------------------------------
// Lajikortti: avautuu päällimmäiseksi, ja selaimen takaisin-painike sulkee sen.
// Kortin päällä voi olla Vaihda kuva -ruudukko tai kuvien läpikäynti (src/kuvat.js).

const lajiIdlla = (id) => S.data.lajit.find((l) => l.id === id);
const kuvaTila = () => ({ verkossa: S.verkossa, haetaan: S.kuvat.haetaan, virheet: S.kuvat.virheet, laitteella: S.kuvat.laitteella });
const kuvaArgs = (lajiId) => ({ valinnat: S.kuvat.valinnat, taksonit: S.kuvat.taksonit?.taksonit?.[lajiId] ?? null, tila: kuvaTila() });

/** Asettaa kuvien osoitteet: laitteelle tallennettu kuva tai alkuperäinen osoite. */
async function taytaKuvat(juuri) {
  for (const img of juuri.querySelectorAll('img[data-kuva]:not([src])')) {
    img.src = await kuvat.kuvanOsoite(img.dataset.kuva);
  }
}

function piirraKortti() {
  const art = $('#kortti .kortti');
  const r = S.ruudukko;
  if (r) {
    const laji = lajiIdlla(r.lajiId);
    art.innerHTML = ruudukkoNakyma(laji, r.vaihe, {
      haku: r.haku, valinta: S.kuvat.valinnat.get(`${r.lajiId}:${r.vaihe}`), taksonit: S.kuvat.taksonit?.taksonit?.[r.lajiId],
      sivuja: r.sivuja, lataa: r.lataa, virhe: r.virhe, verkossa: S.verkossa,
    });
  } else if (S.lapikaynti) {
    const lk = S.lapikaynti;
    const { lajiId, vaihe } = lk.jono[lk.i];
    art.innerHTML = lapikayntiNakyma(lajiIdlla(lajiId), vaihe, { valinta: S.kuvat.valinnat.get(`${lajiId}:${vaihe}`), taksonit: S.kuvat.taksonit?.taksonit?.[lajiId], tila: kuvaTila(), i: lk.i, n: lk.jono.length });
  } else if (S.korttiId) {
    art.innerHTML = lajikortti(lajiIdlla(S.korttiId), S.tilanne, kuvaArgs(S.korttiId));
  }
  taytaKuvat(art);
}

/** Piirtää vain kortin kuvaosion, jotta luettava kohta ei hyppää. */
function piirraKortinKuvat() {
  if (S.ruudukko) return;
  if (S.lapikaynti) return piirraKortti();
  const el = document.getElementById('kortin-kuvat');
  if (!el || !S.korttiId) return;
  el.innerHTML = kuvaOsio(lajiIdlla(S.korttiId), kuvaArgs(S.korttiId));
  taytaKuvat(el);
}

function avaaKortti(id, lisaaHistoriaan = true) {
  const laji = lajiIdlla(id);
  if (!laji) return;
  Object.assign(S, { korttiId: id, ruudukko: null, lapikaynti: null });
  piirraKortti();
  const art = $('#kortti .kortti');
  $('#kortti').hidden = false;
  document.body.classList.add('kortti-auki');
  art.scrollTop = 0;
  if (lisaaHistoriaan) history.pushState({ kortti: id }, '', `#${id}`);
  art.querySelector('.sulje')?.focus({ preventScroll: true });
  haeLajinKuvat(laji);
}

function suljeKortti() {
  Object.assign(S, { korttiId: null, ruudukko: null, lapikaynti: null });
  $('#kortti').hidden = true;
  document.body.classList.remove('kortti-auki');
}

window.addEventListener('popstate', (e) => {
  const st = e.state;
  if (st?.lapikaynti) {
    S.ruudukko = null;
    if (S.lapikaynti) piirraKortti();
    else suljeKortti();
  } else if (st?.kortti) {
    if (st.ruudukko && S.ruudukko?.vaihe === st.ruudukko) return;
    if (S.korttiId === st.kortti && !st.ruudukko) {
      S.ruudukko = null;
      piirraKortti();
      return;
    }
    avaaKortti(st.kortti, false);
  } else suljeKortti();
});

// ---------------------------------------------------------------------------
// Kuvat: haku, valinnat ja tallennus laitteelle

let taksonitLupaus = null;
function varmistaTaksonit() {
  if (S.kuvat.taksonit && !S.kuvat.taksonit.virheet?.length) return Promise.resolve(S.kuvat.taksonit);
  if (!taksonitLupaus) {
    taksonitLupaus = kuvat
      .ratkaiseTaksonit(S.data.lajit)
      .then((t) => (S.kuvat.taksonit = t))
      .finally(() => (taksonitLupaus = null));
  }
  return taksonitLupaus;
}

/** Tallentaa valitun kuvan laitteelle taustalla. */
function tallennaTaustalla(kuva) {
  if (!kuva || S.kuvat.laitteella.has(kuva.kuva) || !S.verkossa) return Promise.resolve();
  return kuvat
    .tallennaKuva(kuva.kuva)
    .then(() => {
      S.kuvat.laitteella.add(kuva.kuva);
      S.kuvat.maara = S.kuvat.laitteella.size;
    })
    .catch(() => {});
}

/** Hakee lajin puuttuvat kuvavalinnat (verkossa) ja tallentaa kuvat laitteelle. */
async function haeVaiheenKuva(laji, vaihe) {
  const k = `${laji.id}:${vaihe}`;
  if (S.kuvat.haetaan.has(k)) return;
  let v = S.kuvat.valinnat.get(k);
  if (!v) {
    const tarvitseeVerkon = laji.kuvat.vaiheet.find((x) => x.vaihe === vaihe)?.saatavuus !== 'ei kuvaa';
    if (tarvitseeVerkon && !S.verkossa) return;
    S.kuvat.haetaan.add(k);
    S.kuvat.virheet.delete(k);
    piirraKortinKuvat();
    try {
      const t = tarvitseeVerkon ? await varmistaTaksonit() : S.kuvat.taksonit;
      v = await kuvat.varmistaValinta(laji, vaihe, t?.taksonit?.[laji.id] ?? null);
      if (v) S.kuvat.valinnat.set(k, v);
    } catch (e) {
      S.kuvat.virheet.set(k, e.message);
    }
    S.kuvat.haetaan.delete(k);
  }
  await tallennaTaustalla(v?.kuva);
  piirraKortinKuvat();
}

async function haeLajinKuvat(laji) {
  for (const v of laji.kuvat.vaiheet) {
    if (S.korttiId !== laji.id && !S.lapikaynti) return;
    await haeVaiheenKuva(laji, v.vaihe);
  }
}

async function avaaRuudukko(vaihe, { lapikaynnista = false } = {}) {
  const lajiId = lapikaynnista ? S.lapikaynti.jono[S.lapikaynti.i].lajiId : S.korttiId;
  const laji = lajiIdlla(lajiId);
  const k = `${lajiId}:${vaihe}`;
  S.ruudukko = { lajiId, vaihe, sivuja: 1, lataa: true, virhe: '', haku: (await db.hae('kuvahaut', k).catch(() => null)) ?? null, lapikaynnista };
  if (!lapikaynnista) history.pushState({ kortti: lajiId, ruudukko: vaihe }, '', `#${lajiId}`);
  piirraKortti();
  $('#kortti .kortti').scrollTop = 0;
  if (!S.verkossa) {
    S.ruudukko.lataa = false;
    return piirraKortti();
  }
  try {
    const t = (await varmistaTaksonit())?.taksonit?.[lajiId] ?? null;
    await kuvat.haeMerkityt(laji, vaihe, t, { kunnes: 'ruudukko' });
    const haku = await kuvat.haeMerkitsemattomat(laji, vaihe, t);
    if (S.ruudukko?.lajiId === lajiId && S.ruudukko.vaihe === vaihe) S.ruudukko.haku = haku;
  } catch (e) {
    if (S.ruudukko) S.ruudukko.virhe = `Haku epäonnistui: ${e.message}`;
  }
  if (S.ruudukko?.lajiId === lajiId) {
    S.ruudukko.lataa = false;
    piirraKortti();
  }
}

function suljeRuudukko() {
  const r = S.ruudukko;
  if (r?.lapikaynnista) {
    S.ruudukko = null;
    piirraKortti();
  } else if (history.state?.ruudukko) history.back();
  else {
    S.ruudukko = null;
    piirraKortti();
  }
}

async function valitseRuudusta(i) {
  const r = S.ruudukko;
  const kuva = kuvat.ruudukonKuvat(r.haku, r.sivuja).kuvat[i];
  if (!kuva) return;
  const v = await kuvat.lukitse(r.lajiId, r.vaihe, kuva);
  S.kuvat.valinnat.set(v.id, v);
  tallennaTaustalla(kuva).then(() => (S.ruudukko ? null : piirraKortinKuvat()));
  if (r.lapikaynnista) {
    S.ruudukko = null;
    return seuraavaLapikaynnissa();
  }
  suljeRuudukko();
}

async function palautaAuto() {
  const r = S.ruudukko;
  await kuvat.vapauta(r.lajiId, r.vaihe);
  S.kuvat.valinnat.delete(`${r.lajiId}:${r.vaihe}`);
  const laji = lajiIdlla(r.lajiId);
  suljeRuudukko();
  haeVaiheenKuva(laji, r.vaihe);
}

// Läpikäynti
function aloitaLapikaynti() {
  const jono = kuvat.lapikayntiJono(S.data.lajit, S.kuvat.valinnat, (r) => {
    const i = RYHMAT.indexOf(r);
    return i < 0 ? RYHMAT.length : i;
  });
  if (!jono.length) return alert('Kaikki kuvat on jo hyväksytty.');
  Object.assign(S, { lapikaynti: { jono, i: 0 }, korttiId: null, ruudukko: null });
  $('#kortti').hidden = false;
  document.body.classList.add('kortti-auki');
  history.pushState({ lapikaynti: true }, '', '#kuvat');
  naytaLapikaynti();
}

function naytaLapikaynti() {
  const lk = S.lapikaynti;
  if (!lk) return;
  if (lk.i >= lk.jono.length) {
    S.lapikaynti = null;
    history.state?.lapikaynti ? history.back() : suljeKortti();
    paivitaKuvaAsetukset();
    return;
  }
  piirraKortti();
  $('#kortti .kortti').scrollTop = 0;
  const { lajiId, vaihe } = lk.jono[lk.i];
  haeVaiheenKuva(lajiIdlla(lajiId), vaihe);
}

function seuraavaLapikaynnissa() {
  S.lapikaynti.i += 1;
  naytaLapikaynti();
}

async function hyvaksyLapikaynnissa() {
  const { lajiId, vaihe } = S.lapikaynti.jono[S.lapikaynti.i];
  const v0 = S.kuvat.valinnat.get(`${lajiId}:${vaihe}`);
  if (!v0?.kuva) return;
  const v = await kuvat.lukitse(lajiId, vaihe, v0.kuva);
  S.kuvat.valinnat.set(v.id, v);
  seuraavaLapikaynnissa();
}

// Lataus laitteelle (Kohteet → Kuvat)
function kuvaAsetuksetHtml() {
  const vaiheita = S.data.lajit.reduce((s, l) => s + l.kuvat.vaiheet.length, 0);
  const valinnat = [...S.kuvat.valinnat.values()];
  return kuvatAsetukset({
    maara: S.kuvat.laitteella.size, tavua: S.kuvat.tavua, vaiheita,
    valittuja: valinnat.filter((v) => v.kuva).length, lukittuja: valinnat.filter((v) => v.lukittu).length,
    lataus: S.kuvat.lataus, virhe: S.kuvat.latausVirhe, verkossa: S.verkossa,
  });
}

function paivitaKuvaAsetukset() {
  const el = document.getElementById('kuva-asetukset');
  if (el) el.innerHTML = kuvaAsetuksetHtml();
}

async function lataaKuvat() {
  if (S.kuvat.lataus || !S.verkossa) return;
  const tehtavat = S.data.lajit.flatMap((l) => l.kuvat.vaiheet.map((v) => ({ laji: l, vaihe: v.vaihe })));
  const lataus = { i: 0, n: tehtavat.length, teksti: '', keskeyta: false };
  Object.assign(S.kuvat, { lataus, latausVirhe: '' });
  const virheet = [];
  try {
    lataus.teksti = 'Haetaan taksoneja…';
    paivitaKuvaAsetukset();
    await varmistaTaksonit();
    for (const { laji, vaihe } of tehtavat) {
      if (lataus.keskeyta || !S.verkossa) break;
      lataus.teksti = laji.kuvat.edustaja;
      paivitaKuvaAsetukset();
      try {
        const k = `${laji.id}:${vaihe}`;
        let v = S.kuvat.valinnat.get(k);
        if (!v) {
          v = await kuvat.varmistaValinta(laji, vaihe, S.kuvat.taksonit?.taksonit?.[laji.id] ?? null);
          if (v) S.kuvat.valinnat.set(k, v);
        }
        if (v?.kuva && !S.kuvat.laitteella.has(v.kuva.kuva)) {
          await kuvat.tallennaKuva(v.kuva.kuva);
          S.kuvat.laitteella.add(v.kuva.kuva);
        }
      } catch (e) {
        virheet.push(`${laji.kuvat.edustaja} (${vaihe}): ${e.message}`);
      }
      lataus.i += 1;
    }
  } catch (e) {
    virheet.push(e.message);
  }
  const t = await kuvat.tallennetut().catch(() => null);
  if (t) S.kuvat.tavua = t.tavua;
  S.kuvat.lataus = null;
  if (lataus.keskeyta) S.kuvat.latausVirhe = 'Lataus keskeytettiin. Jatka lataamalla uudelleen.';
  else if (!S.verkossa) S.kuvat.latausVirhe = 'Verkkoyhteys katkesi. Jatka lataamalla uudelleen.';
  else if (virheet.length) S.kuvat.latausVirhe = `${virheet.length} kuvaa jäi lataamatta: ${virheet.slice(0, 3).join('; ')}${virheet.length > 3 ? ' …' : ''}`;
  paivitaKuvaAsetukset();
}

async function alustaKuvat() {
  try {
    S.kuvat.valinnat = await kuvat.valinnat();
    const tallennetut = await db.kaikki('kuvat');
    S.kuvat.laitteella = new Set(tallennetut.map((x) => x.id));
    S.kuvat.tavua = tallennetut.reduce((s, x) => s + (x.koko ?? 0), 0);
    if (typeof caches !== 'undefined') {
      for (const r of await (await caches.open(kuvat.KUVA_VALIMUISTI)).keys()) S.kuvat.laitteella.add(r.url);
    }
    S.kuvat.taksonit = (await db.hae('kuvahaut', '_taksonit')) ?? null;
  } catch { /* tallennustila ei käytettävissä: kuvat haetaan verkosta */ }
  paivitaKuvaAsetukset();
}

// ---------------------------------------------------------------------------
// Kohteet

async function valitseKohde(id) {
  S.kohdeId = id;
  S.saa = null;
  S.tilanne = null;
  S.virhe = '';
  S.nakyma = 'nyt';
  await db.tallenna('asetukset', id, 'valittu');
  render();
  lataaSaa();
}

async function tallennaKohde(lomake) {
  const f = new FormData(lomake);
  const vesityyppi = f.get('vesityyppi');
  const ylajarvi = f.get('ylajarvi');
  if (S.uusi.lat == null) return void (S.kohdeVirhe = 'Valitse kohteen paikka kartalta.');
  if (!vesityyppi) return void (S.kohdeVirhe = 'Valitse vesityyppi.');
  if (vesityyppi === 'koski' && !ylajarvi) return void (S.kohdeVirhe = 'Valitse yläpuolisen järven koko.');
  const k = {
    id: `k${Date.now().toString(36)}`,
    nimi: String(f.get('nimi')).trim() || S.uusi.nimi || 'Kohde',
    lat: Math.round(S.uusi.lat * 1e4) / 1e4,
    lon: Math.round(S.uusi.lon * 1e4) / 1e4,
    alue: f.get('alue'),
    vesityyppi,
    ...(vesityyppi === 'koski' ? { ylajarvi } : {}),
    lisatty: new Date().toISOString(),
  };
  await db.tallenna('kohteet', k);
  S.kohteet.push(k);
  Object.assign(S, { uusi: null, tulokset: null, haku: '', kohdeVirhe: '', karttaNakyma: null });
  await valitseKohde(k.id);
}

async function poistaKohde(id) {
  const k = S.kohteet.find((x) => x.id === id);
  if (!k || !confirm(`Poistetaanko kohde ${k.nimi}?`)) return;
  await db.poista('kohteet', id);
  await db.poista('saa', id);
  S.kohteet = S.kohteet.filter((x) => x.id !== id);
  if (S.kohdeId === id) {
    S.kohdeId = S.kohteet[0]?.id ?? null;
    S.saa = null;
    S.tilanne = null;
    await db.tallenna('asetukset', S.kohdeId, 'valittu');
    if (S.kohdeId) lataaSaa();
  }
  render();
}

async function hae(q) {
  S.haku = q;
  S.kohdeVirhe = '';
  const k = lueKoordinaatit(q);
  if (k) {
    S.uusi = { nimi: '', ...k, tarkenne: 'Koordinaatit', alue: arvaaAlue({ ...k, maa: null }) };
    S.karttaNakyma = null;
    return;
  }
  if (q.trim().length < 2) return void (S.kohdeVirhe = 'Kirjoita vähintään kaksi merkkiä.');
  try {
    S.tulokset = await haePaikka(q.trim());
  } catch (e) {
    S.tulokset = null;
    S.kohdeVirhe = `Haku epäonnistui: ${e.message}`;
  }
}

/** Testiaineiston kohteet Kohteet-näkymän linkkeihin (vaiheen 1 aineisto, ei tallennu). */
function lataaTestikohteet() {
  if (S.testikohteet) return;
  haeData('tests/fixtures/kohteet.json')
    .then((k) => {
      S.testikohteet = k.kohteet.filter((x) => x.vesityyppi).map((x) => ({ id: x.id, nimi: x.nimi }));
      if (S.nakyma === 'kohteet') render();
    })
    .catch(() => {});
}

// ---------------------------------------------------------------------------
// Tapahtumat

document.addEventListener('click', async (e) => {
  if (e.target.id === 'paiva') {
    try {
      e.target.showPicker();
    } catch { /* selain avaa valitsimen itse */ }
    return;
  }
  const el = e.target.closest('button, a, .kortti-tausta');
  if (!el) return;
  if (el.id === 'kortti') {
    if (e.target === el && !S.lapikaynti && !S.ruudukko) history.state?.kortti ? history.back() : suljeKortti();
    return;
  }
  const d = el.dataset;
  if (d.laji) return avaaKortti(d.laji);
  if (d.toiminto === 'sulje-kortti') return history.state?.kortti ? history.back() : suljeKortti();
  if (d.ruudukko) return avaaRuudukko(d.ruudukko);
  if (d.valitse != null) return valitseRuudusta(Number(d.valitse));
  if (d.toiminto === 'sulje-ruudukko') return suljeRuudukko();
  if (d.toiminto === 'lisaa-kuvia') {
    S.ruudukko.sivuja += 1;
    return piirraKortti();
  }
  if (d.toiminto === 'palauta-auto') return palautaAuto();
  if (d.toiminto === 'lataa-kuvat') return lataaKuvat();
  if (d.toiminto === 'keskeyta-lataus') {
    if (S.kuvat.lataus) S.kuvat.lataus.keskeyta = true;
    return;
  }
  if (d.toiminto === 'lapikaynti') return aloitaLapikaynti();
  if (d.toiminto === 'lopeta-lapikaynti') {
    S.lapikaynti = null;
    paivitaKuvaAsetukset();
    return history.state?.lapikaynti ? history.back() : suljeKortti();
  }
  if (d.toiminto === 'lk-hyvaksy') return hyvaksyLapikaynnissa();
  if (d.toiminto === 'lk-ohita') return seuraavaLapikaynnissa();
  if (d.toiminto === 'lk-vaihda') return avaaRuudukko(S.lapikaynti.jono[S.lapikaynti.i].vaihe, { lapikaynnista: true });
  if (d.nakyma) {
    S.nakyma = d.nakyma;
    if (d.nakyma === 'kohteet') lataaTestikohteet();
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (d.suodatin) {
    S.suodatin = d.suodatin;
    return render();
  }
  if (d.toiminto === 'tanaan') {
    S.paiva = S.tanaan;
    laske();
    return render();
  }
  if (d.toiminto === 'paivita') return lataaSaa(true);
  if (d.toiminto === 'peru-lisays') {
    Object.assign(S, { uusi: null, karttaNakyma: null, kohdeVirhe: '' });
    return render();
  }
  if (d.toiminto === 'kartalta') {
    Object.assign(S, { uusi: { nimi: '', lat: null, lon: null, alue: 'E-Suomi', tarkenne: '' }, karttaNakyma: null, kohdeVirhe: '' });
    return render();
  }
  if (d.kohde) return valitseKohde(d.kohde);
  if (d.poista) return poistaKohde(d.poista);
  if (d.tulos != null) {
    const p = S.tulokset[Number(d.tulos)];
    S.uusi = { ...p, alue: arvaaAlue(p) };
    S.karttaNakyma = null;
    return render();
  }
});

document.addEventListener('submit', async (e) => {
  const f = e.target;
  e.preventDefault();
  if (f.dataset.lomake === 'haku') await hae(String(new FormData(f).get('q') ?? ''));
  if (f.dataset.lomake === 'kohde') await tallennaKohde(f);
  render();
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'paiva' && el.value) {
    S.paiva = dayNum(el.value);
    laske();
    render();
  }
  if (el.name === 'vesityyppi') {
    S.uusi = { ...S.uusi, vesityyppi: el.value };
    el.form.querySelector('.ylajarvi').hidden = el.value !== 'koski';
  }
  if (el.name === 'ylajarvi') S.uusi = { ...S.uusi, ylajarvi: el.value };
  if (el.name === 'alue' && S.uusi) S.uusi = { ...S.uusi, alue: el.value };
});

document.addEventListener('input', (e) => {
  if (e.target.name === 'nimi' && S.uusi) S.uusi = { ...S.uusi, nimi: e.target.value };
});

window.addEventListener('resize', () => document.documentElement.style.setProperty('--otsake', `${$('#otsake').offsetHeight}px`));

function verkkoMuuttui() {
  S.verkossa = navigator.onLine !== false;
  render();
  if (!$('#kortti').hidden) piirraKortti();
  if (S.verkossa && nykyinen() && !S.testi && S.saa?.virhe) lataaSaa();
}
window.addEventListener('online', verkkoMuuttui);
window.addEventListener('offline', verkkoMuuttui);

// Offline-tila: service worker tallentaa sovelluksen ja datan laitteelle (sw.js).
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ---------------------------------------------------------------------------
// Käynnistys

async function aloita() {
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  const [lajit, vm, viite] = await Promise.all(['data/lajit.json', 'data/vesimalli.json', 'data/viite.json'].map(haeData));
  S.data = { lajit: lajit.lajit, meta: lajit.meta, vm, viite };
  alustaKuvat();
  const p = new URLSearchParams(location.search);
  if (/^\d{4}-\d{2}-\d{2}$/.test(p.get('paiva') ?? '')) S.paiva = dayNum(p.get('paiva'));
  if (p.get('nakyma') === 'aikajana') S.nakyma = 'aikajana';
  if (p.get('testi')) {
    const a = await testiAineisto(p.get('testi'));
    Object.assign(S, { testi: a.kohde, kohteet: [a.kohde], kohdeId: a.kohde.id, saa: a.saa, testikohteet: a.testikohteet });
    laske();
    return render();
  }
  try {
    S.kohteet = await db.kaikki('kohteet');
    S.kohdeId = await db.hae('asetukset', 'valittu');
  } catch (e) {
    S.kohdeVirhe = `Laitteen tallennustila ei ole käytettävissä (${e.message}).`;
  }
  if (!nykyinen()) S.kohdeId = S.kohteet[0]?.id ?? null;
  if (!S.kohdeId) {
    S.nakyma = 'kohteet';
    lataaTestikohteet();
    render();
    return;
  }
  render();
  lataaSaa();
}

aloita().catch((e) => {
  $('#sisalto').innerHTML = `<p class="virhe iso">Sovellus ei käynnistynyt: ${esc(e.message)}</p>`;
});
