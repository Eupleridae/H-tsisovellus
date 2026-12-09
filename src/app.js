// Sovelluksen tila ja tapahtumat. Laskenta: src/tilanne.js, HTML: src/nakymat.js, säädata: src/saa.js.
import { dayNum, iso, yearOf, fi } from './dates.js';
import { laskeTilanne } from './tilanne.js';
import { nytNakyma, aikajanaNakyma, lajikortti, kohteetNakyma, sijaintiTeksti, esc } from './nakymat.js';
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
  const banneri = S.testi ? `<p class="banneri">Testitila: sää testiaineistosta, ei tallennu laitteelle. <a href="./">Poistu testitilasta</a></p>` : '';
  if (S.nakyma === 'kohteet') {
    return banneri + kohteetNakyma({
      kohteet: S.testi ? [] : S.kohteet,
      valittu: S.kohdeId,
      haku: S.haku,
      tulokset: S.tulokset,
      uusi: S.uusi,
      virhe: S.kohdeVirhe,
      testi: S.testikohteet,
    }) + (nykyinen() ? '<p class="paivitys"><button data-nakyma="nyt">Valmis</button></p>' : '');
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

function avaaKortti(id, lisaaHistoriaan = true) {
  const laji = S.data.lajit.find((l) => l.id === id);
  if (!laji) return;
  const art = $('#kortti .kortti');
  art.innerHTML = lajikortti(laji, S.tilanne);
  $('#kortti').hidden = false;
  document.body.classList.add('kortti-auki');
  art.scrollTop = 0;
  if (lisaaHistoriaan) history.pushState({ kortti: id }, '', `#${id}`);
  art.querySelector('.sulje')?.focus({ preventScroll: true });
}

function suljeKortti() {
  $('#kortti').hidden = true;
  document.body.classList.remove('kortti-auki');
}

window.addEventListener('popstate', (e) => {
  if (e.state?.kortti) avaaKortti(e.state.kortti, false);
  else suljeKortti();
});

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
    if (e.target === el) history.state?.kortti ? history.back() : suljeKortti();
    return;
  }
  const d = el.dataset;
  if (d.laji) return avaaKortti(d.laji);
  if (d.toiminto === 'sulje-kortti') return history.state?.kortti ? history.back() : suljeKortti();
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

// ---------------------------------------------------------------------------
// Käynnistys

async function aloita() {
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  const [lajit, vm, viite] = await Promise.all(['data/lajit.json', 'data/vesimalli.json', 'data/viite.json'].map(haeData));
  S.data = { lajit: lajit.lajit, meta: lajit.meta, vm, viite };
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
