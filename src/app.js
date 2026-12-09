// Sovelluksen tila ja tapahtumat. Laskenta: src/tilanne.js, HTML: src/nakymat.js, säädata: src/saa.js.
import { dayNum, iso, yearOf, fi } from './dates.js';
import { laskeTilanne } from './tilanne.js';
import { nytNakyma, aikajanaNakyma, lajikortti, kohteetNakyma, sijaintiTeksti, esc, kuvaOsio, ruudukkoNakyma, lapikayntiNakyma, kuvatAsetukset, RYHMAT } from './nakymat.js';
import { lokiNakyma, lomakeNakyma, lomakkeenTila, lomakkeenKuvat, vaiheValinta, kuvaKatselu, varmuuskopioOsio } from './lokinakymat.js';
import * as kuvat from './kuvat.js';
import * as loki from './loki.js';
import * as db from './db.js';
import { kohteenSaa, haePaikka, haeKoordinaateista, arvaaAlue, lueKoordinaatit, tanaan, testiAineisto, koostaIlma } from './saa.js';
import { jaottele } from './tilanne.js';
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
  // Havaintoloki (vaihe 4)
  loki: [],
  omatKuvat: new Map(), // id → {id, lokiId, koko, leveys, korkeus}; kuvadata on IndexedDB:ssä
  lokiSuodatin: 'kaikki',
  lomake: null, // merkinnän lomake lajikortin paikalla
  katselu: null, // {kuvaId}: oman kuvan katselu
  varmuus: { viime: null, pysyva: false, tyo: '', viesti: '', virhe: '', tuonti: null },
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
    ? `<nav class="valilehdet" role="tablist">${[['nyt', 'Nyt ja seuraavaksi'], ['aikajana', 'Kauden aikajana'], ['loki', 'Loki']]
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
    }) + `<div id="kuva-asetukset">${kuvaAsetuksetHtml()}</div>` + varmuusHtml() + (nykyinen() ? '<p class="paivitys"><button data-nakyma="nyt">Valmis</button></p>' : '');
  }
  if (S.nakyma === 'loki') {
    return banneri + lokiNakyma({ loki: S.loki, lajit: S.data.lajit, kohde: S.testi ? null : nykyinen(), suodatin: S.lokiSuodatin, varmuus: S.testi ? '' : varmuusHtml(), testi: Boolean(S.testi) });
  }
  if (!S.tilanne) {
    if (S.virhe && !S.lataa) return `${banneri}<p class="virhe iso">${esc(S.virhe)}</p><p class="paivitys"><button data-toiminto="paivita">Yritä uudelleen</button></p>`;
    return `${banneri}<p class="lataus">${esc(S.viesti || 'Ladataan…')}</p>`;
  }
  if (S.nakyma === 'aikajana') return banneri + aikajanaNakyma(S.tilanne, S.suodatin, S.tanaan);
  const paivita = S.testi ? '' : `<p class="paivitys"><button data-toiminto="uusi-havainto">Kirjaa havainto</button> <button data-toiminto="paivita" ${S.lataa ? 'disabled' : ''}>${S.lataa ? esc(S.viesti) : 'Päivitä sää'}</button></p>`;
  return banneri + nytNakyma(S.tilanne, S.saa) + paivita;
}

function render() {
  $('#otsake').innerHTML = otsake();
  $('#sisalto').innerHTML = sisalto();
  document.documentElement.style.setProperty('--otsake', `${$('#otsake').offsetHeight}px`);
  liitaKartta();
  taytaKuvat($('#sisalto'));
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
  if (S.lomake) {
    art.innerHTML = lomakeNakyma({ lomake: S.lomake, kohteet: S.kohteet, lajit: S.data.lajit, nyt: lomakkeenNytLajit(), tanaan: S.tanaan });
  } else if (S.katselu) {
    const m = S.loki.find((x) => x.kuvat?.includes(S.katselu.kuvaId));
    if (!m) return suljePeitto();
    art.innerHTML = kuvaKatselu({ kuvaId: S.katselu.kuvaId, merkinta: m, laji: loki.merkinnanLaji(m, S.data.lajit), valinnat: S.kuvat.valinnat });
  } else if (r) {
    const laji = lajiIdlla(r.lajiId);
    art.innerHTML = ruudukkoNakyma(laji, r.vaihe, {
      haku: r.haku, valinta: S.kuvat.valinnat.get(`${r.lajiId}:${r.vaihe}`), taksonit: S.kuvat.taksonit?.taksonit?.[r.lajiId],
      sivuja: r.sivuja, lataa: r.lataa, virhe: r.virhe, verkossa: S.verkossa, omat: omatKuvatRuudukkoon(laji, r.vaihe),
    });
  } else if (S.lapikaynti) {
    const lk = S.lapikaynti;
    const { lajiId, vaihe } = lk.jono[lk.i];
    art.innerHTML = lapikayntiNakyma(lajiIdlla(lajiId), vaihe, { valinta: S.kuvat.valinnat.get(`${lajiId}:${vaihe}`), taksonit: S.kuvat.taksonit?.taksonit?.[lajiId], tila: kuvaTila(), i: lk.i, n: lk.jono.length });
  } else if (S.korttiId) {
    const laji = lajiIdlla(S.korttiId);
    art.innerHTML = lajikortti(laji, S.tilanne, kuvaArgs(S.korttiId), omatArgs(laji));
  }
  taytaKuvat(art);
}

/** Piirtää vain kortin kuvaosion, jotta luettava kohta ei hyppää. */
function piirraKortinKuvat() {
  if (S.ruudukko || S.lomake || S.katselu) return;
  if (S.lapikaynti) return piirraKortti();
  const el = document.getElementById('kortin-kuvat');
  if (!el || !S.korttiId) return;
  el.innerHTML = kuvaOsio(lajiIdlla(S.korttiId), kuvaArgs(S.korttiId));
  taytaKuvat(el);
}

function avaaKortti(id, lisaaHistoriaan = true) {
  const laji = lajiIdlla(id);
  if (!laji) return;
  Object.assign(S, { korttiId: id, ruudukko: null, lapikaynti: null, katselu: null });
  if (S.lomake) lopetaLomake();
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
  if (S.lomake) lopetaLomake();
  Object.assign(S, { korttiId: null, ruudukko: null, lapikaynti: null, katselu: null });
  $('#kortti').hidden = true;
  document.body.classList.remove('kortti-auki');
}

/** Sulkee päällimmäisen näkymän (lomake, katselu, ruudukko tai kortti) selaimen historian kautta. */
function suljePeitto() {
  if (history.state?.lomake || history.state?.katselu || history.state?.kortti || history.state?.lapikaynti) history.back();
  else suljeKortti();
}

window.addEventListener('popstate', (e) => {
  const st = e.state;
  // Lomake ja kuvan katselu ovat päällimmäisinä: takaisin sulkee ne ja palaa alla olevaan näkymään
  // (katselu, lajikortti tai päänäkymä).
  if (st?.lomake) return;
  let suljettiin = false;
  if (S.lomake) {
    lopetaLomake();
    suljettiin = true;
  }
  if (st?.katselu) {
    if (suljettiin) piirraKortti();
    return;
  }
  if (S.katselu) {
    S.katselu = null;
    suljettiin = true;
  }
  if (suljettiin) {
    if (S.nakyma === 'loki' || S.nakyma === 'kohteet') render();
    if (st?.kortti && S.korttiId === st.kortti && !st.ruudukko) return piirraKortti();
    if (!st) return suljeKortti();
  }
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
  if (!kuva || kuva.oma || S.kuvat.laitteella.has(kuva.kuva) || !S.verkossa) return Promise.resolve();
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
        if (v?.kuva && !v.kuva.oma && !S.kuvat.laitteella.has(v.kuva.kuva)) {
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
// Havaintoloki (vaihe 4): merkinnät, omat kuvat, vienti ja tuonti. Logiikka: src/loki.js, HTML: src/lokinakymat.js.

const merkintaIdlla = (id) => S.loki.find((m) => m.id === id);

/** Lajikortin omat havainnot ja lokista kootut luonnon merkit. */
function omatArgs(laji) {
  return {
    havainnot: loki.lajinHavainnot(S.loki, laji, S.data.lajit),
    merkit: loki.samanaikaisetMerkit(S.loki, laji, S.data.lajit),
    rajat: loki.SAMANAIKAISET,
    kirjaa: !S.testi,
  };
}

/** Vaihda kuva -ruudukon omat kuvat: lajin merkintöjen kuvat, ruudukon elinvaiheen kuvat ensin. */
function omatKuvatRuudukkoon(laji, vaihe) {
  return loki
    .lajinHavainnot(S.loki, laji, S.data.lajit)
    .flatMap((m) => (m.kuvat ?? []).map((id) => ({ kuva: loki.omaKuvaValinnaksi(m, id, vaihe), vaihe: m.vaihe })))
    .sort((a, b) => (b.vaihe === vaihe) - (a.vaihe === vaihe));
}

/** Lomakkeen lajivalinnan ensimmäinen ryhmä: valitun kohteen käynnissä olevat ja alkavat lajit. */
function lomakkeenNytLajit() {
  if (!S.tilanne || S.lomake?.luonnos.kohdeId !== S.kohdeId) return [];
  const j = jaottele(S.tilanne);
  const lajit = [...j.kaynnissa, ...j.alkamassa].map((x) => x.laji);
  return lajit.filter((l, i) => lajit.indexOf(l) === i);
}

function avaaPeitto() {
  $('#kortti').hidden = false;
  document.body.classList.add('kortti-auki');
}

function avaaLomake(m = null, { lajiId = null } = {}) {
  if (S.testi) return alert('Testitilassa havaintoja ei tallenneta. Poistu testitilasta ja lisää oma kohde.');
  if (!S.kohteet.length) return alert('Lisää ensin kohde.');
  const lajiNyt = m ? loki.merkinnanLaji(m, S.data.lajit) : null;
  const luonnos = m
    ? { paiva: m.paiva, kohdeId: m.kohde.id, teksti: m.teksti ?? '', lajiId: lajiNyt?.id ?? '', vaihe: m.vaihe ?? '', vesiTeksti: m.vesiMitattu == null ? '' : String(m.vesiMitattu).replace('.', ',') }
    : { paiva: iso(S.tanaan), kohdeId: nykyinen()?.id ?? S.kohteet[0].id, teksti: '', lajiId: lajiId ?? '', vaihe: '', vesiTeksti: '' };
  S.lomake = {
    id: m?.id ?? null, alkuperainen: m, luonnos, kuvat: (m?.kuvat ?? []).map((id) => ({ id })), uudet: new Map(), poistetut: [],
    malli: m ? m.malli ?? null : null, laskee: false, tilaVirhe: '', virhe: '', kasittelee: 0, lupaus: null,
  };
  avaaPeitto();
  history.pushState({ lomake: true, kortti: S.korttiId ?? undefined, katselu: undefined }, '', location.hash || '#loki');
  piirraKortti();
  $('#kortti .kortti').scrollTop = 0;
  if (!m) laskeLomakkeenMalli();
}

/** Lopettaa lomakkeen: vapauttaa tallentamattomien kuvien esikatselut. */
function lopetaLomake() {
  for (const k of S.lomake?.uudet.values() ?? []) URL.revokeObjectURL(k.osoite);
  S.lomake = null;
}

function paivitaLomakkeenTila() {
  const L = S.lomake;
  const el = document.getElementById('lk-tila');
  if (!L || !el) return;
  const kohde = S.kohteet.find((k) => k.id === L.luonnos.kohdeId) ?? L.alkuperainen?.kohde;
  el.innerHTML = lomakkeenTila({ malli: L.malli, laskee: L.laskee, virhe: L.tilaVirhe, kohde });
}

function paivitaLomakkeenKuvat() {
  const el = document.getElementById('lk-kuvat');
  if (!el || !S.lomake) return;
  el.innerHTML = lomakkeenKuvat(S.lomake.kuvat.map((k) => ({ id: k.id, osoite: S.lomake.uudet.get(k.id)?.osoite })), S.lomake.kasittelee);
  taytaKuvat(el);
}

let malliNro = 0;
/** Mallin arvot merkinnän päivälle ja kohteelle (kohteen säädata laitteelta). */
function laskeLomakkeenMalli() {
  const L = S.lomake;
  if (!L) return;
  const nro = ++malliNro;
  L.laskee = true;
  L.tilaVirhe = '';
  paivitaLomakkeenTila();
  L.lupaus = (async () => {
    let malli = null;
    let virhe = '';
    try {
      const kohde = S.kohteet.find((k) => k.id === L.luonnos.kohdeId);
      if (!kohde) throw new Error('kohdetta ei ole tallennettu');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(L.luonnos.paiva)) throw new Error('päivä puuttuu');
      const paiva = dayNum(L.luonnos.paiva);
      let saa = kohde.id === S.kohdeId && S.saa ? S.saa : null;
      if (!saa) {
        const t = await db.hae('saa', kohde.id);
        if (!t?.arkisto) throw new Error('kohteen säätietoja ei ole vielä haettu; avaa kohde kerran verkossa');
        saa = koostaIlma(t);
      }
      if (paiva > (saa.ennusteAsti ?? saa.havaittuAsti ?? -Infinity)) throw new Error('säätiedot eivät ulotu tähän päivään; päivitä sää');
      const t = laskeTilanne({ kohde, ilma: saa.ilma, vm: S.data.vm, lajit: S.data.lajit, viite: S.data.viite, paiva, saa });
      malli = loki.tilannekuva(t, { taulukko: S.data.meta.revisio });
    } catch (e) {
      virhe = e.message;
    }
    if (nro !== malliNro || S.lomake !== L) return;
    Object.assign(L, { malli, laskee: false, tilaVirhe: virhe, lupaus: null });
    paivitaLomakkeenTila();
  })();
}

async function lisaaKuvat(tiedostot) {
  const L = S.lomake;
  if (!L || !tiedostot.length) return;
  L.kasittelee += tiedostot.length;
  paivitaLomakkeenKuvat();
  const virheet = [];
  for (const f of tiedostot) {
    try {
      const k = await loki.valmisteleKuva(f);
      if (S.lomake !== L) return;
      L.uudet.set(k.id, { ...k, osoite: URL.createObjectURL(k.pieni) });
      L.kuvat.push({ id: k.id });
    } catch (e) {
      virheet.push(`${f.name}: ${e.message}`);
    }
    L.kasittelee -= 1;
    paivitaLomakkeenKuvat();
  }
  if (virheet.length) {
    L.virhe = virheet.join(' ');
    const el = document.getElementById('lk-virhe');
    if (el) el.textContent = L.virhe;
  }
}

function poistaLomakkeenKuva(id) {
  const L = S.lomake;
  L.kuvat = L.kuvat.filter((k) => k.id !== id);
  const uusi = L.uudet.get(id);
  if (uusi) {
    URL.revokeObjectURL(uusi.osoite);
    L.uudet.delete(id);
  } else L.poistetut.push(id);
  paivitaLomakkeenKuvat();
}

/** Päivittää tilan tallennuksen tai poiston jälkeen. */
function lokiMuuttui({ merkinta = null, poistettu = null, uudetKuvat = [], poistetutKuvat = [], vapautetut = [] }) {
  if (poistettu) S.loki = S.loki.filter((m) => m.id !== poistettu);
  if (merkinta) S.loki = [...S.loki.filter((m) => m.id !== merkinta.id), merkinta];
  for (const k of uudetKuvat) S.omatKuvat.set(k.id, { id: k.id, lokiId: merkinta?.id, koko: k.koko, leveys: k.leveys, korkeus: k.korkeus });
  for (const id of poistetutKuvat) {
    S.omatKuvat.delete(id);
    kuvat.unohdaOmaKuva(id);
  }
  for (const v of vapautetut) S.kuvat.valinnat.delete(v);
}

async function tallennaLomake() {
  const L = S.lomake;
  if (!L) return;
  const naytaVirhe = (v) => {
    L.virhe = v;
    const el = document.getElementById('lk-virhe');
    if (el) el.textContent = v;
  };
  if (L.kasittelee) return naytaVirhe('Odota, kuvia käsitellään vielä.');
  if (L.lupaus) await L.lupaus;
  const lu = L.luonnos;
  const alkup = L.alkuperainen;
  const kohde = S.kohteet.find((k) => k.id === lu.kohdeId);
  const laji = lajiIdlla(lu.lajiId);
  const nyt = new Date().toISOString();
  const m = {
    id: L.id ?? loki.uusiId('h'),
    luotu: alkup?.luotu ?? nyt,
    muokattu: nyt,
    paiva: lu.paiva,
    kohde: kohde ? loki.kohdeMerkintaan(kohde) : alkup?.kohde.id === lu.kohdeId ? alkup.kohde : null,
    teksti: lu.teksti.trim(),
    laji: laji ? loki.lajiMerkintaan(laji) : lu.lajiId === '__vanha' ? alkup?.laji ?? null : null,
    vaihe: laji && lu.vaihe ? lu.vaihe : lu.lajiId === '__vanha' ? alkup?.vaihe ?? null : null,
    vesiMitattu: loki.lueLuku(lu.vesiTeksti),
    kuvat: L.kuvat.map((k) => k.id),
    malli: L.malli,
  };
  const kohteet = alkup ? [...S.kohteet, alkup.kohde] : S.kohteet;
  const virheet = loki.tarkistaMerkinta(m, { tanaan: S.tanaan, kohteet, lajit: S.data.lajit });
  if (virheet.length) return naytaVirhe(virheet.join(' '));
  const uudetKuvat = L.kuvat.map((k) => L.uudet.get(k.id)).filter(Boolean).map(({ osoite, ...k }) => k);
  try {
    const { vapautetut } = await loki.tallennaMerkinta(m, { uudetKuvat, poistetutKuvat: L.poistetut });
    lokiMuuttui({ merkinta: m, uudetKuvat, poistetutKuvat: L.poistetut, vapautetut });
  } catch (e) {
    return naytaVirhe(`Tallennus epäonnistui: ${e.message}`);
  }
  if (!S.varmuus.pysyva) loki.pyydaPysyva().then((p) => (S.varmuus.pysyva = p));
  suljePeitto();
}

async function poistaHavainto() {
  const m = merkintaIdlla(S.lomake?.id);
  if (!m) return;
  const n = m.kuvat?.length ?? 0;
  if (!confirm(`Poistetaanko havainto ${m.paiva.split('-').reverse().join('.')}${n ? ` ja sen ${n} kuva${n > 1 ? 'a' : ''}` : ''}?`)) return;
  const vapautetut = await loki.poistaMerkinta(m);
  lokiMuuttui({ poistettu: m.id, poistetutKuvat: m.kuvat ?? [], vapautetut });
  suljePeitto();
}

function avaaKatselu(kuvaId) {
  S.katselu = { kuvaId };
  avaaPeitto();
  history.pushState({ katselu: true, kortti: S.korttiId ?? undefined }, '', location.hash || '#loki');
  piirraKortti();
  $('#kortti .kortti').scrollTop = 0;
}

/** Asettaa katseltavan oman kuvan lajikortin elinvaiheen kuvaksi (lukittu valinta). */
async function asetaOmaKuva(vaihe) {
  const m = S.loki.find((x) => x.kuvat?.includes(S.katselu?.kuvaId));
  const laji = m && loki.merkinnanLaji(m, S.data.lajit);
  if (!laji) return;
  const v = await kuvat.lukitse(laji.id, vaihe, loki.omaKuvaValinnaksi(m, S.katselu.kuvaId, vaihe));
  S.kuvat.valinnat.set(v.id, v);
  piirraKortti();
}

async function valitseOmaRuudusta(i) {
  const r = S.ruudukko;
  const x = omatKuvatRuudukkoon(lajiIdlla(r.lajiId), r.vaihe)[i];
  if (!x) return;
  const v = await kuvat.lukitse(r.lajiId, r.vaihe, x.kuva);
  S.kuvat.valinnat.set(v.id, v);
  if (r.lapikaynnista) {
    S.ruudukko = null;
    return seuraavaLapikaynnissa();
  }
  suljeRuudukko();
}

// Varmuuskopio

function varmuusHtml() {
  const V = S.varmuus;
  const tavua = [...S.omatKuvat.values()].reduce((s, k) => s + (k.koko ?? 0), 0);
  const muuttuneet = V.viime ? S.loki.filter((m) => (m.muokattu ?? '') > V.viime.aika).length : 0;
  return varmuuskopioOsio({
    maara: S.loki.length, kuvia: S.omatKuvat.size, tavua, viime: V.viime, muuttuneet, pysyva: V.pysyva, jaa: loki.voiJakaa(),
    tyo: V.tyo, viesti: V.viesti, virhe: V.virhe, tuonti: V.tuonti,
  });
}

function paivitaVarmuus() {
  const el = document.getElementById('varmuuskopio');
  if (el) el.outerHTML = varmuusHtml();
}

const varmuusTila = (o) => {
  Object.assign(S.varmuus, { viesti: '', virhe: '', ...o });
  paivitaVarmuus();
};

async function vieVarmuuskopio(jaa = false) {
  varmuusTila({ tyo: 'Kootaan varmuuskopiota…', tuonti: null });
  try {
    const { blob, maara } = await loki.teeVarmuuskopio({ taulukko: S.data.meta.revisio });
    const nimi = `hatsisovellus-varmuuskopio-${iso(tanaan())}.json`;
    if (jaa) await loki.jaaTiedosto(blob, nimi);
    else loki.lataaTiedosto(blob, nimi);
    const viime = { aika: new Date().toISOString(), loki: maara.loki, kuvat: maara.kuvat };
    await db.tallenna('asetukset', viime, 'viimeVienti');
    S.varmuus.viime = viime;
    const mt = (blob.size / 1e6).toLocaleString('fi-FI', { maximumFractionDigits: 1 });
    varmuusTila({ tyo: '', viesti: `Varmuuskopio ${nimi} (${blob.size < 1e5 ? '< 0,1' : mt} Mt): ${maara.loki} merkintää, ${maara.kuvat} kuvaa, ${maara.kohteet} kohdetta. Tallenna tiedosto laitteen ulkopuolelle.` });
  } catch (e) {
    varmuusTila({ tyo: '', virhe: e.name === 'AbortError' ? 'Jakaminen peruttiin.' : `Varmuuskopion teko epäonnistui: ${e.message}` });
  }
}

function vieCsv() {
  const nimi = `hatsisovellus-loki-${iso(tanaan())}.csv`;
  loki.lataaTiedosto(new Blob([loki.lokiCsv(S.loki, S.data.lajit)], { type: 'text/csv;charset=utf-8' }), nimi);
  varmuusTila({ viesti: `Loki ladattu taulukkona (${nimi}).` });
}

async function valmisteleTuonti(tiedosto) {
  if (!tiedosto) return;
  varmuusTila({ tyo: 'Luetaan varmuuskopiota…', tuonti: null });
  const { virheet, kopio } = await loki.lueVarmuuskopio(tiedosto);
  if (virheet.length) return varmuusTila({ tyo: '', virhe: virheet.join(' ') });
  const s = loki.tuontiSuunnitelma({ loki: S.loki, kohteet: S.kohteet, kuvaIdt: new Set(S.omatKuvat.keys()), valinnat: S.kuvat.valinnat }, kopio);
  varmuusTila({ tyo: '', tuonti: { luotu: kopio.luotu, s } });
  document.getElementById('varmuuskopio')?.querySelector('.tuonti')?.scrollIntoView({ block: 'nearest' });
}

async function vahvistaTuonti() {
  const t = S.varmuus.tuonti;
  if (!t) return;
  varmuusTila({ tyo: 'Tuodaan…', tuonti: null });
  try {
    const n = await loki.tuo(t.s, { edistys: (v) => varmuusTila({ tyo: `Tuodaan… ${v}` }) });
    await alustaLoki();
    S.kohteet = await db.kaikki('kohteet');
    S.kuvat.valinnat = await kuvat.valinnat();
    if (!S.varmuus.pysyva) S.varmuus.pysyva = await loki.pyydaPysyva();
    Object.assign(S.varmuus, { tyo: '', virhe: '', viesti: `Tuotu ${n.loki} merkintää, ${n.kuvat} kuvaa, ${n.kohteet} kohdetta ja ${n.valinnat} kuvavalintaa.` });
    if (!nykyinen() && S.kohteet.length) {
      const nakyma = S.nakyma;
      await valitseKohde(S.kohteet[0].id);
      S.nakyma = nakyma;
    }
  } catch (e) {
    Object.assign(S.varmuus, { tyo: '', virhe: `Tuonti keskeytyi: ${e.message}. Jo tuodut tiedot säilyvät; voit tuoda saman tiedoston uudelleen.` });
  }
  render();
}

async function alustaLoki() {
  try {
    S.loki = await db.kaikki('loki');
    S.omatKuvat = await loki.omienKuvienTiedot();
    S.varmuus.viime = (await db.hae('asetukset', 'viimeVienti')) ?? null;
    S.varmuus.pysyva = await loki.onPysyva();
  } catch { /* tallennustila ei käytettävissä: virhe näytetään kohteiden latauksessa */ }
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
  const n = S.loki.filter((m) => m.kohde?.id === id).length;
  if (!k || !confirm(`Poistetaanko kohde ${k.nimi}?${n ? ` Sen ${n} havaintoa säilyvät lokissa.` : ''}`)) return;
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
    if (e.target === el && !S.lapikaynti && !S.ruudukko && !S.lomake) suljePeitto();
    return;
  }
  const d = el.dataset;
  // Havaintoloki
  if (d.toiminto === 'uusi-havainto') return avaaLomake();
  if (d.toiminto === 'kirjaa-laji') return avaaLomake(null, { lajiId: S.korttiId });
  if (d.loki) {
    const m = merkintaIdlla(d.loki);
    return m ? avaaLomake(m) : null;
  }
  if (d.toiminto === 'sulje-lomake' || d.toiminto === 'sulje-katselu') return suljePeitto();
  if (d.toiminto === 'poista-havainto') return poistaHavainto();
  if (d.poistaKuva) return poistaLomakkeenKuva(d.poistaKuva);
  if (d.omaKuva) return avaaKatselu(d.omaKuva);
  if (d.asetaVaihe) return asetaOmaKuva(d.asetaVaihe);
  if (d.omaValitse != null) return valitseOmaRuudusta(Number(d.omaValitse));
  if (d.lokiSuodatin) {
    S.lokiSuodatin = d.lokiSuodatin;
    return render();
  }
  if (d.toiminto === 'vie-varmuuskopio') return vieVarmuuskopio(false);
  if (d.toiminto === 'jaa-varmuuskopio') return vieVarmuuskopio(true);
  if (d.toiminto === 'vie-csv') return vieCsv();
  if (d.toiminto === 'vahvista-tuonti') return vahvistaTuonti();
  if (d.toiminto === 'peru-tuonti') return varmuusTila({ tuonti: null });
  if (d.laji) return avaaKortti(d.laji);
  if (d.toiminto === 'sulje-kortti') return suljePeitto();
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
  if (f.dataset.lomake === 'loki') return tallennaLomake();
  if (f.dataset.lomake === 'haku') await hae(String(new FormData(f).get('q') ?? ''));
  if (f.dataset.lomake === 'kohde') await tallennaKohde(f);
  render();
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.matches('input[data-tuo]')) {
    valmisteleTuonti(el.files?.[0]);
    el.value = '';
    return;
  }
  if (el.form?.dataset.lomake === 'loki' && S.lomake) {
    const lu = S.lomake.luonnos;
    if (el.name === 'paiva' || el.name === 'kohde') {
      if (el.name === 'paiva') lu.paiva = el.value;
      else lu.kohdeId = el.value;
      laskeLomakkeenMalli();
    } else if (el.name === 'laji') {
      lu.lajiId = el.value;
      const laji = lajiIdlla(el.value);
      if (!laji?.kuvat.vaiheet.some((v) => v.vaihe === lu.vaihe)) lu.vaihe = '';
      const rivi = document.getElementById('lk-vaihe');
      rivi.hidden = !laji;
      rivi.querySelector('select').innerHTML = vaiheValinta(laji, lu.vaihe);
    } else if (el.name === 'vaihe') lu.vaihe = el.value;
    else if (el.name === 'kuvat') {
      lisaaKuvat([...el.files]);
      el.value = '';
    }
    return;
  }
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
  const el = e.target;
  if (el.form?.dataset.lomake === 'loki' && S.lomake) {
    if (el.name === 'teksti') S.lomake.luonnos.teksti = el.value;
    if (el.name === 'vesi') S.lomake.luonnos.vesiTeksti = el.value;
    return;
  }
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
  if (['aikajana', 'loki'].includes(p.get('nakyma'))) S.nakyma = p.get('nakyma');
  if (p.get('testi')) {
    const a = await testiAineisto(p.get('testi'));
    Object.assign(S, { testi: a.kohde, kohteet: [a.kohde], kohdeId: a.kohde.id, saa: a.saa, testikohteet: a.testikohteet });
    laske();
    return render();
  }
  try {
    S.kohteet = await db.kaikki('kohteet');
    S.kohdeId = await db.hae('asetukset', 'valittu');
    await alustaLoki();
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
