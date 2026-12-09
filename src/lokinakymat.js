// Havaintolokin näkymät (vaihe 4): Loki-välilehti, merkinnän lomake, oman kuvan katselu ja varmuuskopio.
// Puhtaita funktioita tilasta merkkijonoon; tapahtumat käsitellään tiedostossa src/app.js.
import { iso } from './dates.js';
import { esc, luku, fiPv, mallinArvot, RYHMAT } from './nakymat.js';
import { nimiOsat } from './tilanne.js';
import { vaiheNimi } from './kuvat.js';
import { merkinnanLaji, suodataLoki, KUVA_MAX, MITTAUS, ENSIMMAINEN_PAIVA } from './loki.js';

/** Järvi tai koski: vesi ja lämpösumma lasketaan (yläpuolisen) järven jäidenlähdöstä. */
const jaaKohde = (k) => Boolean(k?.vesityyppi) && k.vesityyppi !== 'pieni_joki';
const paivaksi = (aika) => new Date(aika).toLocaleDateString('fi-FI');
/** Koko megatavuina tai alle megatavun kilotavuina. */
const koko = (tavua) => (tavua < 1e6 ? `${Math.max(1, Math.round(tavua / 1e3))}\u00a0kt` : `${(tavua / 1e6).toLocaleString('fi-FI', { maximumFractionDigits: 1 })}\u00a0Mt`);
const lajinNimi = (l) => nimiOsat(l.nimi).paa;

// ---------------------------------------------------------------------------
// Loki-välilehti

function merkintaKortti(m, lajit) {
  const l = merkinnanLaji(m, lajit);
  const lajiTeksti = m.laji ? `${l ? lajinNimi(l) : `${m.laji.nimi} (ei enää lajilistassa)`}${m.vaihe ? ` · ${vaiheNimi(m.vaihe, l?.ryhma)}` : ''}` : '';
  const kuvat = (m.kuvat ?? []).length
    ? `<div class="mk-kuvat">${m.kuvat.map((id, i) => `<button class="mk-kuva" data-oma-kuva="${esc(id)}" aria-label="Avaa kuva ${i + 1}"><img data-kuva="oma:${esc(id)}:pieni" alt=""></button>`).join('')}</div>`
    : '';
  return `<li class="merkinta">
    <button class="mk-paa" data-loki="${esc(m.id)}" aria-label="Muokkaa havaintoa ${esc(fiPv(m.paiva))}">
      <span class="mk-pvm">${esc(fiPv(m.paiva))} · ${esc(m.kohde?.nimi ?? '')}</span>
      ${lajiTeksti ? `<span class="mk-laji">${esc(lajiTeksti)}</span>` : ''}
      ${m.teksti ? `<span class="mk-teksti">${esc(m.teksti)}</span>` : ''}
      <span class="mk-arvot">${esc(mallinArvot(m, l))}</span>
    </button>
    ${kuvat}
    ${l ? `<p class="mk-linkit"><button class="linkki" data-laji="${esc(l.id)}">Lajikortti</button></p>` : ''}
  </li>`;
}

/**
 * @param o.loki merkinnät, o.lajit, o.kohde valittu kohde, o.suodatin 'kaikki' tai kohteen tunniste
 * @param o.varmuus varmuuskopio-osion HTML
 */
export function lokiNakyma({ loki, lajit, kohde, suodatin = 'kaikki', varmuus = '', testi = false }) {
  const nakyvat = suodataLoki(loki, suodatin);
  const vuodet = new Map();
  for (const m of nakyvat) {
    const y = m.paiva.slice(0, 4);
    if (!vuodet.has(y)) vuodet.set(y, []);
    vuodet.get(y).push(m);
  }
  const sirut = kohde && loki.length
    ? `<p class="sirut">${[['kaikki', 'Kaikki kohteet'], [kohde.id, kohde.nimi]]
        .map(([id, nimi]) => `<button class="siru${id === suodatin ? ' valittu' : ''}" data-loki-suodatin="${esc(id)}" aria-pressed="${id === suodatin}">${esc(nimi)}</button>`)
        .join('')}</p>`
    : '';
  let lista;
  if (!loki.length) lista = '<p class="tyhja iso">Ei vielä havaintoja. Kirjaa esimerkiksi hätsi, kalan kutu tai luonnon merkki, kuten "rentukka kukkii".</p>';
  else if (!nakyvat.length) lista = '<p class="tyhja iso">Tältä kohteelta ei ole havaintoja.</p>';
  else lista = [...vuodet.entries()].map(([y, ms]) => `<h3 class="loki-vuosi">${y} <span class="lkm">${ms.length}</span></h3><ul class="loki">${ms.map((m) => merkintaKortti(m, lajit)).join('')}</ul>`).join('');
  return `<section class="osio">
      <div class="loki-otsake"><h2>Havaintoloki <span class="lkm">${loki.length}</span></h2>
        ${testi ? '' : '<button class="ensisijainen" data-toiminto="uusi-havainto">+ Uusi havainto</button>'}</div>
      <p class="huom">Loki on kirjanpito eikä muuta ennusteita. Merkintään tallentuu kohteen lämpösumma ja veden arvio sinä päivänä, jotta voit verrata niitä omiin havaintoihisi.${testi ? ' Testitilassa havaintoja ei voi kirjata.' : ''}</p>
      ${sirut}
      ${lista}
    </section>
    ${varmuus}`;
}

// ---------------------------------------------------------------------------
// Merkinnän lomake (lajikortin paikalla)

/** Mallin arvot, jotka tallentuvat merkintään. */
export function lomakkeenTila({ malli, laskee, virhe, kohde }) {
  if (laskee) return '<p class="lk-tila">Lasketaan lämpösummaa ja veden arviota…</p>';
  if (virhe) return `<p class="lk-tila v-heikko">Mallin arvoja ei voi laskea (${esc(virhe)}). Merkintä tallentuu ilman niitä.</p>`;
  if (!malli) return '<p class="lk-tila">Mallin arvot lasketaan, kun päivä ja kohde on valittu.</p>';
  const a = malli;
  const rivit = [];
  if (a.lamposumma != null) {
    const alku = a.lamposummaAlku ? (jaaKohde(kohde) ? ` jäidenlähdöstä ${fiPv(a.lamposummaAlku)}` : ' 1.3. alkaen') : '';
    rivit.push(`Lämpösumma <strong>${Math.round(a.lamposumma)}&nbsp;°Cvrk</strong>${esc(alku)}${a.lamposummaMaa != null ? ` (1.3. alkaen ${Math.round(a.lamposummaMaa)})` : ''}`);
  } else rivit.push('Lämpösumma: laskenta ei ole vielä alkanut');
  if (a.vesi != null) rivit.push(`veden arvio <strong>${luku(a.vesi)}&nbsp;°C</strong>`);
  else if (jaaKohde(kohde) && !a.jaidenlahto) rivit.push('jäässä (arvio)');
  const tapahtumat = [a.jaidenlahto && `jäidenlähtö ${fiPv(a.jaidenlahto)}`, a.terminenKevat && `terminen kevät ${fiPv(a.terminenKevat)}`].filter(Boolean);
  const saa = { arkisto: 'havaittu sää', ennuste: 'ennuste', keskimääräinen: 'keskimääräinen sää (säätiedot vanhoja)' }[a.saa] ?? '';
  return `<p class="lk-tila">Tallentuu: ${rivit.join(' · ')}<br><span class="pieni">${esc([...tapahtumat, saa].filter(Boolean).join(' · '))}</span></p>`;
}

/** Lomakkeen kuvat. kuvat: [{id, osoite?}] (osoite = uuden kuvan esikatselu). */
export function lomakkeenKuvat(kuvat, kasittelee = 0) {
  const kortit = kuvat
    .map((k, i) => `<figure class="lk-kuva">${k.osoite ? `<img src="${esc(k.osoite)}" alt="">` : `<img data-kuva="oma:${esc(k.id)}:pieni" alt="">`}
      <button type="button" class="lk-poista" data-poista-kuva="${esc(k.id)}" aria-label="Poista kuva ${i + 1}">×</button></figure>`)
    .join('');
  const tila = kasittelee ? `<p class="pieni">Käsitellään ${kasittelee} kuva${kasittelee > 1 ? 'a' : ''}…</p>` : '';
  return `${kortit ? `<div class="lk-kuvat">${kortit}</div>` : ''}${tila}`;
}

/** Elinvaiheen valinta lajin kuvattavista vaiheista. */
export function vaiheValinta(laji, vaihe) {
  if (!laji) return '';
  return `<option value="">– ei valittu –</option>${laji.kuvat.vaiheet
    .map((v) => `<option value="${esc(v.vaihe)}" ${v.vaihe === vaihe ? 'selected' : ''}>${esc(vaiheNimi(v.vaihe, laji.ryhma))}</option>`)
    .join('')}`;
}

function lajiValinta(lajit, valittu, { nyt = [], vanha = null }) {
  const opt = (l) => `<option value="${esc(l.id)}" ${l.id === valittu ? 'selected' : ''}>${esc(lajinNimi(l))}</option>`;
  const j = (r) => (RYHMAT.includes(r) ? RYHMAT.indexOf(r) : RYHMAT.length);
  const ryhmat = [...new Set(lajit.map((l) => l.ryhma))].sort((a, b) => j(a) - j(b));
  const nytOsa = nyt.length ? `<optgroup label="Käynnissä tai alkamassa kohteella">${nyt.map((l) => `<option value="${esc(l.id)}">${esc(lajinNimi(l))}</option>`).join('')}</optgroup>` : '';
  const vanhaOsa = vanha ? `<option value="__vanha" ${valittu === '__vanha' ? 'selected' : ''}>${esc(vanha.nimi)} (ei enää lajilistassa)</option>` : '';
  return `<option value="">– ei lajia (luonnon merkki tai muu havainto) –</option>${vanhaOsa}${nytOsa}${ryhmat
    .map((r) => `<optgroup label="${esc(r)}">${lajit.filter((l) => l.ryhma === r).map(opt).join('')}</optgroup>`)
    .join('')}`;
}

/**
 * @param o.lomake {id, luonnos: {paiva, kohdeId, teksti, lajiId, vaihe, vesiTeksti}, kuvat, malli, laskee, tilaVirhe, virhe, kasittelee, alkuperainen}
 * @param o.kohteet tallennetut kohteet, o.lajit, o.nyt kohteella käynnissä tai alkamassa olevat lajit, o.tanaan päivänumero
 */
export function lomakeNakyma({ lomake: L, kohteet, lajit, nyt = [], tanaan }) {
  const lu = L.luonnos;
  const vanhaKohde = L.alkuperainen && !kohteet.some((k) => k.id === L.alkuperainen.kohde.id) ? L.alkuperainen.kohde : null;
  const kohde = kohteet.find((k) => k.id === lu.kohdeId) ?? vanhaKohde;
  const laji = lajit.find((l) => l.id === lu.lajiId) ?? null;
  const vanhaLaji = L.alkuperainen?.laji && !merkinnanLaji(L.alkuperainen, lajit) ? L.alkuperainen.laji : null;
  return `<header class="kortti-otsake">
      <button class="sulje" data-toiminto="sulje-lomake" aria-label="Takaisin">←</button>
      <div><p class="laji-ryhma">Havaintoloki</p><h2>${L.id ? 'Muokkaa havaintoa' : 'Uusi havainto'}</h2></div>
    </header>
    <div class="kortti-sisalto">
    <form class="lokilomake" data-lomake="loki" novalidate>
      <div class="lk-rivi">
        <label>Päivä <input type="date" name="paiva" value="${esc(lu.paiva)}" min="${ENSIMMAINEN_PAIVA}" max="${iso(tanaan)}" required></label>
        <label>Kohde <select name="kohde">${kohteet.map((k) => `<option value="${esc(k.id)}" ${k.id === lu.kohdeId ? 'selected' : ''}>${esc(k.nimi)}</option>`).join('')}${vanhaKohde ? `<option value="${esc(vanhaKohde.id)}" ${vanhaKohde.id === lu.kohdeId ? 'selected' : ''}>${esc(vanhaKohde.nimi)} (poistettu kohde)</option>` : ''}</select></label>
      </div>
      <div id="lk-tila">${lomakkeenTila({ malli: L.malli, laskee: L.laskee, virhe: L.tilaVirhe, kohde })}</div>
      <label>Havainto <textarea name="teksti" rows="3" maxlength="2000" placeholder="esim. rentukka kukkii, E. danica -hätsi illalla, särki kutee rannassa">${esc(lu.teksti)}</textarea></label>
      <label>Laji <select name="laji">${lajiValinta(lajit, vanhaLaji && !lu.lajiId ? '' : lu.lajiId, { nyt, vanha: vanhaLaji })}</select></label>
      <label id="lk-vaihe" ${laji ? '' : 'hidden'}>Elinvaihe <select name="vaihe">${vaiheValinta(laji, lu.vaihe)}</select></label>
      <label>Oma mitattu veden lämpötila, °C <input name="vesi" inputmode="decimal" autocomplete="off" placeholder="valinnainen, esim. 12,5" value="${esc(lu.vesiTeksti)}"></label>
      <fieldset><legend>Kuvat</legend>
        <div id="lk-kuvat">${lomakkeenKuvat(L.kuvat.map((k) => ({ id: k.id, osoite: L.uudet?.get(k.id)?.osoite })), L.kasittelee)}</div>
        <label class="tiedostonappi">Lisää kuvia<input type="file" name="kuvat" accept="image/*" multiple class="sr"></label>
        <p class="huom">Kuvat pienennetään (pidempi sivu ${KUVA_MAX} px) ja tallennetaan vain laitteelle; sijaintitiedot poistuvat. Kuvan voi asettaa lajikortin kuvaksi.</p>
      </fieldset>
      <p class="virhe" id="lk-virhe" role="alert">${esc(L.virhe ?? '')}</p>
      <div class="napit">
        <button type="submit" class="ensisijainen">Tallenna</button>
        <button type="button" data-toiminto="sulje-lomake">Peru</button>
        ${L.id ? '<button type="button" class="vaarallinen" data-toiminto="poista-havainto">Poista</button>' : ''}
      </div>
      <p class="huom">Mitattu lämpötila ${MITTAUS.min}…${MITTAUS.max} °C. Lämpösumma ja veden arvio lasketaan kohteen säästä merkinnän päivälle, eikä merkintä muuta ennusteita.</p>
    </form></div>`;
}

// ---------------------------------------------------------------------------
// Oman kuvan katselu ja asetus lajikortin kuvaksi

export function kuvaKatselu({ kuvaId, merkinta: m, laji, valinnat }) {
  const lajiOsa = laji
    ? `<section><h3>Lajikortin kuva</h3>
        <p class="huom">Valitse elinvaihe, jonka kuvana tätä käytetään lajikortissa. Valinta lukittuu kuten Vaihda kuva -ruudukossa.</p>
        <div class="napit">${laji.kuvat.vaiheet
          .map((v) => {
            const on = valinnat.get(`${laji.id}:${v.vaihe}`)?.kuva?.omaId === kuvaId;
            return `<button data-aseta-vaihe="${esc(v.vaihe)}" aria-pressed="${on}" class="${on ? 'valittu' : ''}">${on ? '✓ ' : ''}${esc(vaiheNimi(v.vaihe, laji.ryhma))}</button>`;
          })
          .join('')}</div></section>`
    : `<p class="huom">${m.laji ? 'Merkinnän lajia ei ole enää lajilistassa.' : 'Valitse merkinnälle laji, niin kuvan voi asettaa lajikortin kuvaksi.'}</p>`;
  return `<header class="kortti-otsake">
      <button class="sulje" data-toiminto="sulje-katselu" aria-label="Takaisin">←</button>
      <div><p class="laji-ryhma">Oma kuva</p><h2>${esc(fiPv(m.paiva))} · ${esc(m.kohde?.nimi ?? '')}</h2>${laji ? `<p class="tieteellinen">${esc(lajinNimi(laji))}${m.vaihe ? `, ${esc(vaiheNimi(m.vaihe, laji.ryhma).toLowerCase())}` : ''}</p>` : ''}</div>
    </header>
    <div class="kortti-sisalto">
      <div class="katselu"><img data-kuva="oma:${esc(kuvaId)}" alt="Oma kuva"></div>
      ${m.teksti ? `<p>${esc(m.teksti)}</p>` : ''}
      ${lajiOsa}
      <p><button class="toissijainen" data-loki="${esc(m.id)}">Muokkaa havaintoa</button></p>
    </div>`;
}

// ---------------------------------------------------------------------------
// Varmuuskopio

/**
 * @param o.maara merkintöjä, o.kuvia omia kuvia, o.tavua niiden koko
 * @param o.viime {aika, loki, kuvat} viimeisin vienti, o.muuttuneet merkinnät sen jälkeen
 * @param o.tuonti {luotu, s: tuontiSuunnitelma} vahvistettava tuonti
 */
export function varmuuskopioOsio({ maara, kuvia, tavua, viime, muuttuneet, pysyva, jaa, tyo = '', viesti = '', virhe = '', tuonti = null }) {
  let tila;
  if (!viime) tila = maara ? '<strong>Varmuuskopiota ei ole vielä viety.</strong>' : '';
  else tila = `Viimeisin vienti ${esc(paivaksi(viime.aika))}${muuttuneet ? `: <strong>${muuttuneet} merkintää lisätty tai muutettu sen jälkeen.</strong>` : ', ei muutoksia sen jälkeen.'}`;
  let vahvistus = '';
  if (tuonti) {
    const s = tuonti.s;
    const yht = s.lokiUudet.length + s.lokiPaivittyvat.length + s.kohteet.length + s.kuvat.length + s.valinnat.length;
    vahvistus = `<div class="tuonti" role="alert"><p><strong>Tuodaanko varmuuskopio${tuonti.luotu ? ` (${esc(paivaksi(tuonti.luotu))})` : ''}?</strong></p>
      <ul><li>Merkintöjä: ${s.lokiUudet.length} uutta, ${s.lokiPaivittyvat.length} päivittyy, ${s.lokiEnnallaan} jo laitteella</li>
      <li>Omia kuvia ${s.kuvat.length}, kohteita ${s.kohteet.length}, lajikorttien kuvavalintoja ${s.valinnat.length}</li></ul>
      <p class="huom">Mitään ei poisteta. Jos sama merkintä on sekä laitteella että varmuuskopiossa, uudemmin muokattu jää voimaan.</p>
      <div class="napit">${yht ? '<button class="ensisijainen" data-toiminto="vahvista-tuonti">Tuo</button>' : '<span class="pieni">Kaikki on jo laitteella.</span>'}<button data-toiminto="peru-tuonti">${yht ? 'Peru' : 'Sulje'}</button></div></div>`;
  }
  const kiire = Boolean(tyo);
  return `<section class="osio" id="varmuuskopio"><h2>Varmuuskopio</h2>
    <p class="huom">Loki ja omat kuvat ovat vain tällä laitteella. Selain voi tyhjentää sivuston tiedot (iPhonessa esimerkiksi, jos sovellusta ei ole lisätty Koti-valikkoon), joten vie varmuuskopio säännöllisesti ja tallenna se muualle.</p>
    <p>Laitteella ${maara} merkintää ja ${kuvia} omaa kuvaa${tavua ? ` (${koko(tavua)})` : ''}. ${tila}</p>
    ${pysyva ? '<p class="pieni">Selain on luvannut säilyttää tiedot pysyvästi.</p>' : ''}
    <div class="napit">
      <button data-toiminto="vie-varmuuskopio" ${kiire ? 'disabled' : ''}>Lataa varmuuskopio</button>
      ${jaa ? `<button data-toiminto="jaa-varmuuskopio" ${kiire ? 'disabled' : ''}>Jaa varmuuskopio…</button>` : ''}
      <button data-toiminto="vie-csv" ${kiire || !maara ? 'disabled' : ''}>Lataa CSV</button>
      <label class="tiedostonappi${kiire ? ' pois' : ''}">Tuo varmuuskopio<input type="file" accept=".json,application/json" class="sr" data-tuo ${kiire ? 'disabled' : ''}></label>
    </div>
    ${tyo ? `<p class="lataus pieni">${esc(tyo)}</p>` : ''}
    ${viesti ? `<p class="ok">${esc(viesti)}</p>` : ''}
    ${virhe ? `<p class="virhe">${esc(virhe)}</p>` : ''}
    ${vahvistus}
    <p class="huom">Varmuuskopiossa (JSON) ovat merkinnät, omat kuvat, kohteet ja itse valitut lajikorttien kuvat. iNaturalist-kuvat ja säätiedot haetaan uudelleen verkosta. CSV on lokin taulukko taulukko-ohjelmaan (puolipiste, desimaalipilkku); siinä ei ole kuvia, eikä sitä voi tuoda takaisin.</p>
  </section>`;
}
