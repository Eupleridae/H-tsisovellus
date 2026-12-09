// Näkymien HTML: Nyt ja seuraavaksi, Kauden aikajana, lajikortti ja kohteet.
// Puhtaita funktioita tilanteesta (src/tilanne.js) merkkijonoon; tapahtumat käsitellään tiedostossa src/app.js.
import { dateOf, ymd, fi, dayNum } from './dates.js';
import { VESITYYPIT, MAARYHMAT } from './model.js';
import { jaottele, aikajanaVali, merkitTeksti, nimiOsat, LAHIPAIVAT } from './tilanne.js';
import { LISENSSIT, vaiheNimi, tarkkuusTeksti, tarkkuusLyhyt, ruudukonKuvat, KYNNYS } from './kuvat.js';

// ---------------------------------------------------------------------------
// Muotoilu

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const pvm = (d) => {
  const { m, d: p } = ymd(d);
  return `${p}.${m}.`;
};
export const luku = (x, des = 1) => x.toLocaleString('fi-FI', { minimumFractionDigits: des, maximumFractionDigits: des });
export function suhde(paiva, d) {
  const n = d - paiva;
  if (n === 0) return 'tänään';
  if (n === 1) return 'huomenna';
  if (n === -1) return 'eilen';
  return n > 0 ? `${n} vrk päästä` : `${-n} vrk sitten`;
}
const pieni = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);
/** 'YYYY-MM-DD' → '12.6.2026' */
export const fiPv = (s) => (s ? fi(dayNum(s)) : '');

/** Ryhmien järjestys aikajanalla ja suodattimissa. */
export const RYHMAT = ['Päivänkorennot', 'Koskikorennot', 'Vesiperhoset', 'Kaksisiipiset', 'Muut vesihyönteiset', 'Maahyönteiset', 'Syöttikalat', 'Muut ravintokohteet'];
const ryhmaJarjestys = (r) => {
  const i = RYHMAT.indexOf(r);
  return i < 0 ? RYHMAT.length : i;
};

const TILA_TEKSTI = {
  kaynnissa: 'käynnissä', alkamassa: 'alkamassa', tuleva: 'tulossa', paattynyt: 'päättyi äskettäin', mennyt: 'päättynyt',
  kokoKausi: 'koko kauden', ennenKautta: 'ei vielä alkanut', puute: 'ajoitus puuttuu',
};

/** Lajin sääntö kohteen vesityypillä (järvi/joki). */
export function saantoKohteelle(laji, n, vesiLaji) {
  const ik = laji.ikkunat.find((x) => x.n === n);
  return ik.saanto[vesiLaji] ?? ik.saanto.kaikki;
}

/** Laukaisijan lyhyt kuvaus listaan. */
export function laukaisijaLyhyt(s) {
  switch (s.tyyppi) {
    case 'vesiNousee': return s.kynnys == null ? 'veden lämpötila (kynnys puuttuu)' : `kun vesi ≥ ${luku(s.kynnys, 0)} °C`;
    case 'vesiLaskee': return s.kynnys == null ? 'laskeva vesi (kynnys puuttuu)' : `kun vesi laskee ${luku(s.kynnys, 0)} °C:een`;
    case 'jaidenlahto': return s.viive ? `jäidenlähtö + ${s.viive} vrk` : 'jäidenlähdöstä';
    case 'terminenKevat': return s.viive == null ? 'terminen kevät (viive puuttuu)' : `terminen kevät + ${s.viive} vrk`;
    case 'lamposumma': return 'lämpösumman mukaan';
    case 'kiintea': return 'kiinteä kalenteri-ikkuna';
    case 'kokoKausi': return 'koko avovesikausi';
    default: return s.teksti;
  }
}

function aikaTeksti(ik, paiva) {
  const vali = `${pvm(ik.alku)}–${ik.loppu == null ? '?' : pvm(ik.loppu)}`;
  switch (ik.tila) {
    case 'kaynnissa': return ik.loppu == null ? `alkoi ${pvm(ik.alku)} · loppu ei tiedossa` : `${vali} · päättyy ${suhde(paiva, ik.loppu)}`;
    case 'alkamassa': return `alkaa ${suhde(paiva, ik.alku)} · ${vali}`;
    case 'paattynyt': return `päättyi ${suhde(paiva, ik.loppu)} · ${vali}`;
    default: return vali;
  }
}

const varmuusLuokka = (v) => `v-${String(v ?? '').toLowerCase()}`;

// ---------------------------------------------------------------------------
// Nyt ja seuraavaksi

function lajiRivi({ laji, ik }, t) {
  const { paa, tarkennus } = nimiOsat(laji.nimi);
  const s = saantoKohteelle(laji, ik.n, t.par.laji);
  const lisat = [laukaisijaLyhyt(s)];
  const ajoitus = laji.varmuus?.ajoitus;
  if (ajoitus) lisat.push(`<span class="${varmuusLuokka(ajoitus)}">ajoitus ${pieni(ajoitus)}</span>`);
  if (ik.merkinnat?.some((m) => m.startsWith('kesto arvio'))) lisat.push('kesto arvio');
  const ikkuna = laji.ikkunat.length > 1 ? ` <span class="ikkuna-n">ikkuna ${ik.n}/${laji.ikkunat.length}</span>` : '';
  return `<li><button class="laji tila-${ik.tila}" data-laji="${esc(laji.id)}">
    <span class="laji-ryhma">${esc(laji.ryhma)}${ikkuna}</span>
    <span class="laji-nimi">${esc(paa)}</span>${tarkennus ? `<span class="laji-tarkennus">${esc(tarkennus)}</span>` : ''}
    <span class="laji-aika">${esc(aikaTeksti(ik, t.paiva))}</span>
    <span class="laji-lisa">${lisat.map((x) => (x.startsWith('<') ? x : esc(x))).join(' · ')}</span>
  </button></li>`;
}

function osio(otsikko, alkiot, t, { tyhja = '', huom = '' } = {}) {
  if (!alkiot.length && !tyhja) return '';
  return `<section class="osio">
    <h2>${esc(otsikko)} <span class="lkm">${alkiot.length}</span></h2>
    ${huom ? `<p class="huom">${esc(huom)}</p>` : ''}
    ${alkiot.length ? `<ul class="lajit">${alkiot.map((a) => lajiRivi(a, t)).join('')}</ul>` : `<p class="tyhja">${esc(tyhja)}</p>`}
  </section>`;
}

function seuraava(t) {
  let paras = null;
  for (const { laji, ikkunat } of t.rivit) {
    for (const ik of ikkunat) {
      if (ik.tila === 'tuleva' && (!paras || ik.alku < paras.ik.alku)) paras = { laji, ik };
    }
  }
  return paras;
}

function tilaKortti(t, saaRivi) {
  const r = [];
  if (t.vesi) {
    const huomiot = [];
    if (t.kohde?.vesityyppi === 'pieni_joki' && ymd(t.paiva).m <= 6) huomiot.push('Kevättulvaa malli ei huomioi.');
    if (t.kohde?.alue === 'Finnmark') huomiot.push('Finnmarkissa vesimallia ei ole testattu.');
    r.push(`<div class="mittari">
      <span class="mittari-arvo">${luku(t.vesi.arvo)} °C</span>
      <span class="mittari-selite">veden arvioitu lämpötila, ${esc(t.vesi.epavarmuus)}<br><span class="${varmuusLuokka(t.vesi.varmuus)}">varmuus ${esc(t.vesi.varmuus)}</span>${huomiot.length ? ` · ${esc(huomiot.join(' '))}` : ''}</span>
    </div>`);
  } else if (t.jaidenlahto) {
    r.push(`<div class="mittari"><span class="mittari-arvo">jäässä</span><span class="mittari-selite">veden lämpötilaa lasketaan jäidenlähdöstä alkaen</span></div>`);
  }
  if (t.jaidenlahto) {
    const j = t.jaidenlahto;
    const tav = j.tavallisesti != null ? `, tavallisesti ${pvm(j.tavallisesti)}` : '';
    const pohj = t.par.jaa.alue === 'pohjoinen' ? ' Parametrit Kilpisjärveltä; muihin tunturijärviin testaamatta.' : '';
    r.push(`<p><strong>Jäidenlähtö</strong> ${j.paiva == null ? 'ei arvioitavissa' : `${t.paiva >= j.paiva ? '' : 'arviolta '}${pvm(j.paiva)}`} <span class="pieni">(${esc(j.epavarmuus)}${tav}; <span class="${varmuusLuokka(j.varmuus)}">varmuus ${esc(j.varmuus)}</span>)${esc(pohj)}</span></p>`);
  }
  if (t.lamposumma.arvo > 0) {
    const e = t.lamposumma.edella;
    const viite = t.viitepaikka ? `${t.viitepaikka.nimi}n keskimääräiseen vuoteen` : 'kohteen keskimääräiseen vuoteen';
    let tahti = '';
    if (e != null) tahti = Math.abs(e) <= 1 ? `Kausi etenee keskimääräisessä tahdissa (verrattuna ${viite} 1991–2020).` : `Kausi on n. ${Math.abs(e)} vrk ${e > 0 ? 'edellä' : 'jäljessä'} verrattuna ${viite} 1991–2020.`;
    r.push(`<p><strong>Lämpösumma</strong> ${Math.round(t.lamposumma.arvo)} °Cvrk <span class="pieni">(${t.par.lamposummaJaidenlahdosta ? 'jäidenlähdöstä' : '1.3. alkaen'})</span>${tahti ? `<br><span class="pieni">${esc(tahti)}</span>` : ''}</p>`);
  }
  if (t.terminenKevat != null && !t.jaidenlahto) r.push(`<p><strong>Terminen kevät</strong> ${t.paiva >= t.terminenKevat ? 'alkoi' : 'alkaa arviolta'} ${pvm(t.terminenKevat)}</p>`);
  r.push(`<p class="saa">${saaRivi}</p>`);
  return `<section class="tilakortti">${r.join('')}</section>`;
}

export function saaRivi(saa, paiva) {
  const osat = [];
  if (saa.lahde === 'testiaineisto') {
    osat.push(`Testiaineisto: Open-Meteo-arkisto ${fi(saa.havaittuAsti)} asti, ei ennustetta.`);
  } else {
    if (saa.havaittuAsti != null) osat.push(`arkisto ${pvm(saa.havaittuAsti)} asti`);
    if (saa.ennusteAsti != null) osat.push(`ennuste ${pvm(saa.ennusteAsti)} asti`);
  }
  const loppu = saa.ennusteAsti ?? saa.havaittuAsti;
  const normaali = loppu != null && loppu < dateOf(ymd(paiva).y, 12, 31) ? ', sen jälkeen keskimääräinen sää (1991–2020)' : '';
  const haettu = saa.ennusteHaettu ?? saa.arkistoHaettu;
  const aika = haettu && saa.lahde !== 'testiaineisto' ? ` Haettu ${new Date(haettu).toLocaleString('fi-FI', { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' })}.` : '';
  const virhe = saa.virhe ? ` <span class="virhe">Päivitys epäonnistui (${esc(saa.virhe)}); näytetään viimeisin haku.</span>` : '';
  const alku = saa.lahde === 'testiaineisto' ? esc(osat.join('')) : `Sää: ${esc(osat.join(', '))}${esc(normaali)}.`;
  return `${alku}${esc(aika)}${virhe}`;
}

export function nytNakyma(t, saa) {
  const j = jaottele(t);
  const merkit = [...j.kaynnissa, ...j.alkamassa]
    .map(({ laji }) => ({ laji, teksti: merkitTeksti(laji) }))
    .filter((m, i, a) => m.teksti && a.findIndex((x) => x.laji.id === m.laji.id) === i);
  let tyhja = '';
  if (!j.kaynnissa.length && !j.alkamassa.length) {
    const s = seuraava(t);
    tyhja = s
      ? `Seuraavaksi alkaa ${nimiOsat(s.laji.nimi).paa} arviolta ${pvm(s.ik.alku)} (${suhde(t.paiva, s.ik.alku)}).`
      : 'Tämän vuoden ikkunat ovat päättyneet. Valitse päivä ensi keväältä nähdäksesi tulevan kauden arvion.';
  }
  return `${tilaKortti(t, saaRivi(saa, t.paiva))}
    ${tyhja ? `<p class="tyhja iso">${esc(tyhja)}</p>` : ''}
    ${osio('Käynnissä', j.kaynnissa, t)}
    ${osio(`Alkaa ${LAHIPAIVAT.alkamassa / 7} viikon sisällä`, j.alkamassa, t)}
    ${merkit.length ? `<section class="osio"><h2>Havainnoi luonnossa</h2><ul class="merkit">${merkit.map((m) => `<li><button class="linkki" data-laji="${esc(m.laji.id)}">${esc(nimiOsat(m.laji.nimi).paa)}</button>: ${esc(m.teksti)}</li>`).join('')}</ul></section>` : ''}
    ${osio(`Päättyi viimeisen ${LAHIPAIVAT.paattynyt / 7} viikon aikana`, j.paattynyt, t, { huom: 'Luonto voi olla mallia jäljessä: tarkista rannalla.' })}
    ${j.kokoKausi.length ? `<section class="osio"><h2>Koko avovesikauden ravinto</h2><p class="sirut">${j.kokoKausi.map(({ laji }) => `<button class="siru" data-laji="${esc(laji.id)}">${esc(nimiOsat(laji.nimi).paa)}</button>`).join('')}</p></section>` : ''}
    ${j.puute.length ? `<section class="osio"><details><summary><h2>Ajoitus puuttuu <span class="lkm">${j.puute.length}</span></h2></summary><p class="huom">Näille ei lasketa ikkunaa, koska tieto puuttuu lajilistasta.</p><ul class="puutteet">${j.puute.map(({ laji, ik }) => `<li><button class="linkki" data-laji="${esc(laji.id)}">${esc(nimiOsat(laji.nimi).paa)}</button>${laji.ikkunat.length > 1 ? ` (ikkuna ${ik.n})` : ''}: ${esc(ik.puuttuu)}</li>`).join('')}</ul></details></section>` : ''}`;
}

// ---------------------------------------------------------------------------
// Kauden aikajana

const KUUT = ['tammi', 'helmi', 'maalis', 'huhti', 'touko', 'kesä', 'heinä', 'elo', 'syys', 'loka', 'marras', 'joulu'];

function vesiKayra(t, vali, pros) {
  const pisteet = [];
  const y0 = dateOf(t.vuosi, 1, 1);
  const MAX = 24;
  for (let d = vali.alku; d <= vali.loppu; d++) {
    const v = t.nyt.vesi[d - y0 + 1];
    if (v != null) pisteet.push([pros(d), v]);
  }
  if (pisteet.length < 2) return '';
  const raja = t.saa.normaaliAlkaen;
  const polku = (xs) => xs.map(([x, v]) => `${x.toFixed(2)},${(MAX - Math.min(v, MAX)).toFixed(2)}`).join(' ');
  const ennen = raja == null ? pisteet : pisteet.filter(([x]) => x <= pros(raja));
  const jalkeen = raja == null ? [] : pisteet.filter(([x]) => x >= pros(raja));
  const viivat = [4, 8, 12, 16, 20].map((c) => `<line x1="0" x2="100" y1="${MAX - c}" y2="${MAX - c}" class="vk-ruutu"/>`).join('');
  const tekstit = [4, 8, 12, 16, 20].map((c) => `<span style="top:${((MAX - c) / MAX) * 100}%">${c}</span>`).join('');
  return `<div class="vesikayra" aria-label="Veden arvioitu lämpötila">
    <svg viewBox="0 0 100 ${MAX}" preserveAspectRatio="none">${viivat}
      ${ennen.length > 1 ? `<polyline points="${polku(ennen)}" class="vk-viiva"/>` : ''}
      ${jalkeen.length > 1 ? `<polyline points="${polku(jalkeen)}" class="vk-viiva vk-normaali"/>` : ''}
    </svg><div class="vk-asteet">${tekstit}</div><span class="vk-otsikko">vesi °C</span></div>`;
}

export function aikajanaNakyma(t, suodatin = 'kaikki', tanaan = null) {
  const vali = aikajanaVali(t);
  const pituus = vali.loppu - vali.alku + 1;
  const pros = (d) => ((Math.min(Math.max(d, vali.alku), vali.loppu + 1) - vali.alku) / pituus) * 100;
  // Kuukausiviivat ja nimet
  const kuut = [];
  const { y } = ymd(vali.alku);
  for (let m = 1; m <= 12; m++) {
    const a = dateOf(y, m, 1);
    const b = dateOf(y, m + 1, 1);
    if (b <= vali.alku || a > vali.loppu) continue;
    kuut.push({ m, x: pros(Math.max(a, vali.alku)), x2: pros(Math.min(b, vali.loppu + 1)) });
  }
  const akseli = kuut.map((k) => `<span class="aj-kuu" style="left:${k.x}%;width:${k.x2 - k.x}%">${KUUT[k.m - 1]}</span>`).join('');
  const viivat = kuut.map((k) => `<span class="aj-kuuviiva" style="left:${k.x}%"></span>`).join('');
  const tanaanX = t.paiva >= vali.alku && t.paiva <= vali.loppu ? pros(t.paiva + 0.5) : null;
  const normX = t.saa.normaaliAlkaen != null && t.saa.normaaliAlkaen < vali.loppu ? pros(Math.max(t.saa.normaaliAlkaen + 1, vali.alku)) : null;

  const ryhmat = new Map();
  for (const r of t.rivit) {
    if (suodatin !== 'kaikki' && r.laji.ryhma !== suodatin) continue;
    if (!ryhmat.has(r.laji.ryhma)) ryhmat.set(r.laji.ryhma, []);
    ryhmat.get(r.laji.ryhma).push(r);
  }
  const ekaAlku = (r) => Math.min(...r.ikkunat.map((ik) => ik.alku ?? Infinity));
  const lohkot = [...ryhmat.entries()]
    .sort((a, b) => ryhmaJarjestys(a[0]) - ryhmaJarjestys(b[0]))
    .map(([ryhma, rivit]) => {
      rivit.sort((a, b) => ekaAlku(a) - ekaAlku(b));
      return `<h3 class="aj-ryhma">${esc(ryhma)}</h3>${rivit.map((r) => aikajanaRivi(r, t, vali, pros)).join('')}`;
    })
    .join('');

  const ryhmatKohteella = [...new Set(t.rivit.map((r) => r.laji.ryhma))].sort((a, b) => ryhmaJarjestys(a) - ryhmaJarjestys(b));
  const sirut = ['kaikki', ...ryhmatKohteella]
    .map((r) => `<button class="siru${r === suodatin ? ' valittu' : ''}" data-suodatin="${esc(r)}" aria-pressed="${r === suodatin}">${r === 'kaikki' ? 'Kaikki' : esc(r)}</button>`)
    .join('');

  return `<div class="sirut suodattimet">${sirut}</div>
    <p class="selite"><span class="sel sel-mennyt"></span>mennyt <span class="sel sel-kaynnissa"></span>käynnissä <span class="sel sel-tuleva"></span>tuleva <span class="sel sel-heikko"></span>ajoitus heikko${normX != null ? ' <span class="sel sel-normaali"></span>keskimääräinen sää' : ''}</p>
    <div class="aikajana">
      <div class="aj-akseli">${akseli}${tanaanX != null ? `<span class="aj-tanaan-merkki" style="left:${tanaanX}%">${t.paiva === tanaan ? 'tänään' : pvm(t.paiva)}</span>` : ''}</div>
      ${vesiKayra(t, vali, pros)}
      <div class="aj-runko">
        ${viivat}
        ${normX != null ? `<span class="aj-normaali" style="left:${normX}%"></span>` : ''}
        ${tanaanX != null ? `<span class="aj-tanaan" style="left:${tanaanX}%"></span>` : ''}
        ${lohkot || '<p class="tyhja">Ei lajeja tällä suodattimella.</p>'}
      </div>
    </div>`;
}

function aikajanaRivi({ laji, ikkunat }, t, vali, pros) {
  const { paa } = nimiOsat(laji.nimi);
  const heikko = laji.varmuus?.ajoitus === 'Heikko' ? ' heikko' : '';
  const palkit = ikkunat
    .map((ik) => {
      if (ik.alku == null) return `<span class="aj-puute">${esc(laji.ikkunat.length > 1 ? `ikkuna ${ik.n}: ` : '')}${esc(ik.puuttuu)}</span>`;
      const avoin = ik.loppu == null;
      const loppu = avoin ? vali.loppu + 1 : ik.loppu + 1;
      const x = pros(ik.alku);
      const w = Math.max(pros(loppu) - x, 0.8);
      const tila = ik.tila === 'paattynyt' ? 'mennyt' : ik.tila === 'alkamassa' || ik.tila === 'ennenKautta' ? 'tuleva' : ik.tila === 'kokoKausi' ? 'kaynnissa' : ik.tila;
      const kuvaus = `${paa}${laji.ikkunat.length > 1 ? `, ikkuna ${ik.n}` : ''}: ${pvm(ik.alku)}–${avoin ? (ik.kokoKausi ? 'koko kausi' : '?') : pvm(ik.loppu)}, ${TILA_TEKSTI[ik.tila]}`;
      return `<button class="aj-palkki aj-${tila}${heikko}${avoin ? ' avoin' : ''}" style="left:${x}%;width:${w}%" data-laji="${esc(laji.id)}" aria-label="${esc(kuvaus)}" title="${esc(kuvaus)}"></button>`;
    })
    .join('');
  const ajat = ikkunat.filter((ik) => ik.alku != null).map((ik) => `${pvm(ik.alku)}–${ik.loppu == null ? (ik.kokoKausi ? '' : '?') : pvm(ik.loppu)}`).join(', ');
  return `<div class="aj-rivi">
    <button class="aj-nimi" data-laji="${esc(laji.id)}"><span>${esc(paa)}</span>${ajat ? ` <span class="aj-ajat">${esc(ajat)}</span>` : ''}</button>
    <div class="aj-raita">${palkit}</div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Lajikortti

function kappaleet(teksti) {
  if (!teksti) return '';
  const osat = teksti.split(/\s*•\s*/).map((s) => s.trim()).filter(Boolean);
  if (osat.length > 1) return `<ul>${osat.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>`;
  return `<p>${esc(teksti)}</p>`;
}

function lahteet(teksti) {
  if (!teksti) return '<p class="huom">Ei lähteitä.</p>';
  const rivit = teksti.split('\n').map((r) => r.trim()).filter(Boolean);
  return `<ul class="lahteet">${rivit
    .map((r) => {
      const m = r.match(/^\[(.+)\]\((https?:\/\/[^\s)]+)\)$/);
      return m ? `<li><a href="${esc(m[2])}" target="_blank" rel="noopener noreferrer">${esc(m[1])}</a></li>` : `<li>${esc(r)}</li>`;
    })
    .join('')}</ul>`;
}

const VARMUUS_NIMET = { laukaisija: 'Laukaisija', kynnys: 'Kynnys', ajoitus: 'Ajoitus', kayttaytyminen: 'Käyttäytyminen' };
const ulos = (href, teksti) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(teksti)}</a>`;

/** Kuvaaja, lisenssi ja linkki havaintoon. */
export function kuvaTekija(kuva, linkki = 'iNaturalist-havainto') {
  if (kuva.oma) return `Kuvattu ${esc(fiPv(kuva.pvm) || '–')}${kuva.kohde ? ` · ${esc(kuva.kohde)}` : ''} · <button class="linkki" data-loki="${esc(kuva.lokiId)}">havainto</button>`;
  const l = LISENSSIT[kuva.lisenssi];
  const nimi = kuva.tekija ? `${kuva.lisenssi === 'cc0' ? '' : '© '}${esc(kuva.tekija)}` : 'Kuvaaja ei tiedossa';
  return `${nimi} · ${l ? ulos(l.url, l.lyhyt) : esc(kuva.lisenssi)} · ${ulos(kuva.havainto, linkki)}`;
}

const SYYT = {
  eiKuvaa: 'iNaturalistissa on liian vähän tällä elinvaiheella merkittyjä kuvia (lajilista: ei kuvaa). Valitse kuva ruudukosta, jossa näkyvät myös merkitsemättömät kuvat.',
  alleKynnyksen: `Lajista, suvusta tai heimosta ei löytynyt vähintään ${KYNNYS} elinvaiheella merkittyä kuvaa. Valitse kuva ruudukosta.`,
  taksoniPuuttuu: 'Lajin taksonia ei löytynyt iNaturalistista.',
};

/** Yhden elinvaiheen kuva tai puutemerkintä. tila: {verkossa, haetaan:Set, virheet:Map, laitteella:Set}. */
export function kuvaKortti(laji, v, { valinta, taksonit, tila = {}, jaljiteltava = false, vaihdaNappi = true } = {}) {
  const k = `${laji.id}:${v.vaihe}`;
  const otsake = `<figcaption class="kv-otsake"><strong>${esc(vaiheNimi(v.vaihe, laji.ryhma))}</strong>${jaljiteltava ? ' <span class="kv-merkki kv-jalj">jäljiteltävä vaihe</span>' : ''}${valinta?.lukittu ? ' <span class="kv-merkki">oma valinta</span>' : ''}</figcaption>`;
  const nappi = vaihdaNappi ? `<button class="toissijainen pieni-nappi" data-ruudukko="${esc(v.vaihe)}">${valinta?.kuva ? 'Vaihda kuva' : 'Valitse kuva'}</button>` : '';
  const kuva = valinta?.kuva;
  if (!kuva) {
    let syy;
    if (valinta?.syy) syy = SYYT[valinta.syy];
    else if (tila.virheet?.get(k)) syy = `Kuvan haku epäonnistui: ${tila.virheet.get(k)}`;
    else if (tila.haetaan?.has(k)) syy = 'Haetaan kuvaa iNaturalistista…';
    else if (tila.verkossa === false) syy = 'Kuvaa ei ole ladattu laitteelle. Lataa kuvat verkossa: Kohteet → Kuvat.';
    else syy = 'Kuvaa ei ole vielä haettu.';
    const haetaan = tila.haetaan?.has(k) && !valinta?.syy;
    return `<figure class="kuva${haetaan ? ' haetaan' : ' puuttuu'}">${otsake}
      <div class="kv-kuva kv-tyhja"><span>${haetaan ? 'Haetaan…' : 'Ei kuvaa'}</span></div>
      <p class="kv-teksti">${esc(syy)}</p>${haetaan ? '' : nappi}</figure>`;
  }
  const laitteella = tila.laitteella && !kuva.oma ? (tila.laitteella.has(kuva.kuva) ? '' : ' · <span class="v-heikko">ei vielä laitteella</span>') : '';
  const merkinta = kuva.vaihe || kuva.oma ? '' : ' · elinvaihetta ei ole merkitty iNaturalistissa';
  return `<figure class="kuva">${otsake}
    <div class="kv-kuva"><img data-kuva="${esc(kuva.kuva)}" alt="${esc(`${vaiheNimi(v.vaihe, laji.ryhma)}: ${kuva.taksoni ?? laji.tieteellinen}`)}"></div>
    <p class="kv-teksti">${esc(tarkkuusTeksti(kuva, taksonit))}${esc(merkinta)}</p>
    <p class="kv-tekija">${kuvaTekija(kuva)}${laitteella}</p>${nappi}</figure>`;
}

/** Lajikortin kuvaosio: jäljiteltävä vaihe ensin, jokaisesta elinvaiheesta kuva tai näkyvä puute. */
export function kuvaOsio(laji, { valinnat = new Map(), taksonit = null, tila = {} } = {}) {
  const kv = laji.kuvat;
  const huom = [];
  if (laji.tarkkuus !== 'Laji') huom.push(`Kuvat ovat nipun edustajasta ${kv.edustaja}; nipussa on muitakin lajeja.`);
  if (!kv.jaljiteltava) huom.push('Jäljiteltävää vaihetta ei ole vielä määritetty, joten kuvat ovat elinkierron järjestyksessä.');
  const kortit = kv.vaiheet
    .map((v, i) => kuvaKortti(laji, v, { valinta: valinnat.get(`${laji.id}:${v.vaihe}`), taksonit, tila, jaljiteltava: i === 0 && kv.jaljiteltava === v.vaihe }))
    .join('');
  return `<section class="kuvaosio"><h3>Kuvat</h3>${huom.map((h) => `<p class="huom">${esc(h)}</p>`).join('')}<div class="kuvanauha">${kortit}</div></section>`;
}

/** Merkinnän mallin arvot ja oma mittaus lyhyesti. Maahyönteisille lämpösumma 1.3. alkaen, jos se on tallennettu. */
export function mallinArvot(m, laji = null) {
  const a = m.malli;
  const osat = [];
  if (!a) osat.push('mallin arvot puuttuvat');
  else {
    const maa = laji && MAARYHMAT.includes(laji.ryhma) && a.lamposummaMaa != null;
    const ls = maa ? a.lamposummaMaa : a.lamposumma;
    if (ls != null) osat.push(`lämpösumma ${Math.round(ls)}\u00a0°Cvrk${maa ? ' (1.3. alkaen)' : ''}`);
    if (a.vesi != null) osat.push(`vesi arvio ${luku(a.vesi)}\u00a0°C`);
    else if (m.kohde?.vesityyppi && m.kohde.vesityyppi !== 'pieni_joki' && a.jaidenlahto == null) osat.push('jäässä (arvio)');
  }
  if (m.vesiMitattu != null) osat.push(`mitattu ${luku(m.vesiMitattu)}\u00a0°C`);
  return osat.join(' · ');
}

const lyhenna = (s, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

function omaRivi(m, laji) {
  const vaihe = m.vaihe ? ` · ${vaiheNimi(m.vaihe, laji.ryhma)}` : '';
  const kuvia = m.kuvat?.length ? ` · ${m.kuvat.length} kuva${m.kuvat.length > 1 ? 'a' : ''}` : '';
  const teksti = m.teksti ? `<br>${esc(lyhenna(m.teksti))}` : '';
  return `<li><button class="linkki" data-loki="${esc(m.id)}">${esc(fiPv(m.paiva))}</button> ${esc(m.kohde?.nimi ?? '')}${esc(vaihe)}${esc(kuvia)}<br><span class="pieni">${esc(mallinArvot(m, laji))}</span>${teksti}</li>`;
}

/** Lajikortin omat havainnot (havaintoloki): kolme uusinta näkyvissä, loput avattavina. */
function omatHavainnot(laji, omat) {
  if (!omat) return '';
  const h = omat.havainnot ?? [];
  const nappi = omat.kirjaa ? '<button class="toissijainen pieni-nappi" data-toiminto="kirjaa-laji">Kirjaa havainto</button>' : '';
  if (!h.length) return `<div class="omat"><p class="pieni">Ei omia havaintoja lokissa.</p>${nappi}</div>`;
  const nako = h.slice(0, 3).map((m) => omaRivi(m, laji)).join('');
  const loput = h.length > 3 ? `<details><summary>Kaikki ${h.length} havaintoa</summary><ul class="omat-lista">${h.slice(3).map((m) => omaRivi(m, laji)).join('')}</ul></details>` : '';
  return `<div class="omat"><p class="omat-otsake"><strong>Omat havainnot</strong> <span class="lkm">${h.length}</span></p><ul class="omat-lista">${nako}</ul>${loput}${nappi}</div>`;
}

/** Luonnon merkit omasta lokista: lajin havaintojen kanssa samaan aikaan ja lähellä kirjatut merkinnät. */
function omatMerkit(omat) {
  const m = omat?.merkit ?? [];
  if (!m.length) return '';
  const r = omat.rajat ?? {};
  return `<p class="pieni">Omasta lokista: lajin omien havaintojen kanssa ±${r.paivia ?? '?'} vrk:n sisällä ja alle ${r.km ?? '?'} km:n päässä kirjatut merkinnät.</p>
    <ul class="omat-lista">${m.map((x) => `<li><button class="linkki" data-loki="${esc(x.id)}">${esc(fiPv(x.paiva))}</button> ${esc(x.kohde?.nimi ?? '')}: ${esc(lyhenna(x.teksti, 140))}</li>`).join('')}</ul>`;
}

export function lajikortti(laji, t, kuvat = {}, omat = null) {
  const k = laji.kortti ?? {};
  const rivi = t?.rivit.find((r) => r.laji.id === laji.id);
  const alue = t?.kohde?.alue;
  const ikkunat = rivi
    ? `<ul class="kortti-ikkunat">${rivi.ikkunat
        .map((ik) => {
          const s = saantoKohteelle(laji, ik.n, t.par.laji);
          const kal = laji.ikkunat.find((x) => x.n === ik.n).kalenteri[alue];
          const kalTeksti = kal?.alku ? `${pvm(dateOf(t.vuosi, ...kal.alku.split('-').map(Number)))}–${pvm(dateOf(t.vuosi, ...kal.loppu.split('-').map(Number)))}` : null;
          const aika = ik.alku == null ? `<span class="virhe">${esc(ik.puuttuu)}</span>` : `<strong>${esc(aikaTeksti(ik, t.paiva))}</strong> <span class="tila-merkki tila-${ik.tila}">${TILA_TEKSTI[ik.tila]}</span>`;
          const keskim = kalTeksti && s.tyyppi === 'lamposumma' ? `<br><span class="pieni">Keskimääräinen vuosi${t.viitepaikka ? ` (${esc(t.viitepaikka.nimi)})` : ''}: ${kalTeksti}; siirretty lämpösumman mukaan.</span>` : kalTeksti && s.tyyppi === 'kiintea' ? '<br><span class="pieni">Kiinteä kalenteri-ikkuna.</span>' : '';
          const merk = (ik.merkinnat ?? []).filter((m) => !m.startsWith('koko kausi'));
          return `<li>${rivi.ikkunat.length > 1 ? `Ikkuna ${ik.n}: ` : ''}${aika}<br><span class="pieni">Laukaisija: ${esc(s.teksti)}${merk.length ? ` · ${esc(merk.join('; '))}` : ''}</span>${keskim}</li>`;
        })
        .join('')}</ul>`
    : `<p class="huom">Laji ei esiinny valitun kohteen alueella tai vesityypissä.</p>`;
  const ajoitukset = Object.entries(k.ajoitus ?? {});
  const omaAjoitus = ajoitukset.find(([a]) => a === alue);
  const muutAjoitukset = ajoitukset.filter(([a]) => a !== alue);
  const varmuudet = Object.entries(VARMUUS_NIMET)
    .map(([avain, nimi]) => `<span class="varmuus ${varmuusLuokka(laji.varmuus?.[avain])}">${nimi}: ${esc(pieni(laji.varmuus?.[avain] ?? 'puuttuu'))}</span>`)
    .join('');
  const osa = (otsikko, sisalto) => (sisalto ? `<section><h3>${esc(otsikko)}</h3>${sisalto}</section>` : '');
  return `<header class="kortti-otsake">
      <button class="sulje" data-toiminto="sulje-kortti" aria-label="Sulje lajikortti">←</button>
      <div>
        <p class="laji-ryhma">${esc(laji.ryhma)} · ${esc(pieni(laji.tarkkuus))}</p>
        <h2>${esc(nimiOsat(laji.nimi).paa)}</h2>
        <p class="tieteellinen">${esc(laji.tieteellinen)}</p>
      </div>
    </header>
    <div class="kortti-sisalto">
      ${nimiOsat(laji.nimi).tarkennus ? `<p class="kortti-nimet">${esc(nimiOsat(laji.nimi).tarkennus)}</p>` : ''}
      ${t ? `<p class="huom">${esc(t.kohde?.nimi ?? '')}, ${fi(t.paiva)}</p>` : ''}
      ${osa('Ajoitus', `${ikkunat}${omatHavainnot(laji, omat)}`)}
      <div id="kortin-kuvat">${kuvaOsio(laji, kuvat)}</div>
      ${osa('Tunnistus ja koko', kappaleet(k.tunnistus))}
      ${osa('Perhot ja koukkukoko', kappaleet(k.perhot))}
      ${osa('Elinvaiheet', `${kappaleet(k.elinvaiheet)}${omaAjoitus ? `<p><strong>${esc(omaAjoitus[0])}:</strong> ${esc(omaAjoitus[1])}</p>` : ''}${muutAjoitukset.length ? `<details><summary>Muut alueet</summary>${muutAjoitukset.map(([a, v]) => `<p><strong>${esc(a)}:</strong> ${esc(v)}</p>`).join('')}</details>` : ''}`)}
      ${osa('Laukaisija, kynnys ja perustelu', `<p><strong>${esc(laji.laukaisija)}.</strong> ${esc(laji.kynnysTeksti)}</p>${kappaleet(k.perustelu)}`)}
      ${osa('Vuorokaudenaika ja sää', kappaleet(k.vuorokausi))}
      ${osa('Presentaatio', kappaleet(k.presentaatio))}
      ${osa('Luonnon merkit', `${kappaleet(merkitTeksti(laji) || (omat?.merkit?.length ? '' : 'Ei lähteistä. Kirjaa lajin havainto ja samaan aikaan näkyvät luonnon merkit lokiin ilman lajia, niin ne näkyvät tässä.'))}${omatMerkit(omat)}`)}
      ${osa('Varmuus, lähteet ja puutteet', `<p class="varmuudet">${varmuudet}</p>${k.puuttuvat ? `<p><strong>Puuttuu:</strong> ${esc(k.puuttuvat)}</p>` : ''}${lahteet(k.lahteet)}`)}
    </div>`;
}

// ---------------------------------------------------------------------------
// Vaihda kuva -ruudukko ja kuvien läpikäynti

function korttiOtsake(laji, yla, takaisin) {
  return `<header class="kortti-otsake">
      <button class="sulje" data-toiminto="${takaisin}" aria-label="Takaisin">←</button>
      <div>
        <p class="laji-ryhma">${esc(yla)}</p>
        <h2>${esc(nimiOsat(laji.nimi).paa)}</h2>
        <p class="tieteellinen">${esc(laji.tieteellinen)}</p>
      </div>
    </header>`;
}

/** Ruudukko: 9 kuvaa kerrallaan, merkityt ensin. haku = kuvahakujen tulos laitteelta. */
export function ruudukkoNakyma(laji, vaihe, { haku, valinta, taksonit, sivuja = 1, lataa = false, virhe = '', verkossa = true, takaisin = 'sulje-ruudukko', omat = [] }) {
  const { kuvat, lisaa } = ruudukonKuvat(haku, sivuja);
  const valittu = valinta?.lukittu ? valinta.kuva?.id : null;
  const omatHtml = omat.length
    ? `<section class="omat-kuvat"><h3>Omat kuvat</h3><p class="huom">Havaintolokin kuvat tästä lajista. Valittu kuva lukittuu.</p><ul class="ruudukko">${omat
        .map((x, i) => `<li><button class="rk-kuva${x.kuva.id === valittu ? ' valittu' : ''}" data-oma-valitse="${i}" aria-label="Valitse oma kuva ${i + 1}" aria-pressed="${x.kuva.id === valittu}"><img data-kuva="${esc(x.kuva.pieni)}" alt=""></button>
          <p class="rk-tiedot">${esc(fiPv(x.kuva.pvm))}${x.vaihe ? ` · ${esc(vaiheNimi(x.vaihe, laji.ryhma))}` : ''}<br>${esc(x.kuva.kohde ?? '')}</p></li>`)
        .join('')}</ul></section>`
    : '';
  const ruudut = kuvat
    .map((kuva, i) => `<li><button class="rk-kuva${kuva.id === valittu ? ' valittu' : ''}" data-valitse="${i}" aria-label="Valitse kuva ${i + 1}" aria-pressed="${kuva.id === valittu}">
        <img src="${esc(kuva.pieni)}" alt="" loading="lazy"></button>
        <p class="rk-tiedot"><span class="${kuva.vaihe ? '' : 'v-heikko'}">${kuva.vaihe ? 'merkitty' : 'ei merkintää'}</span> · ${esc(tarkkuusLyhyt(kuva))}<br><i>${esc(kuva.taksoni ?? '')}</i><br>${kuvaTekija(kuva, 'havainto')}</p></li>`)
    .join('');
  let tilaRivi = '';
  if (lataa) tilaRivi = '<p class="lataus">Haetaan kuvia iNaturalistista…</p>';
  else if (virhe) tilaRivi = `<p class="virhe">${esc(virhe)}</p>`;
  else if (!kuvat.length) tilaRivi = `<p class="tyhja">${verkossa ? 'Sopivia kuvia ei löytynyt.' : 'Kuvan vaihtaminen tarvitsee verkkoyhteyden.'}</p>`;
  return `${korttiOtsake(laji, `Vaihda kuva · ${vaiheNimi(vaihe, laji.ryhma)}`, takaisin)}
    <div class="kortti-sisalto">
      ${omatHtml}
      ${omatHtml ? '<h3>iNaturalist</h3>' : ''}
      <p class="huom">Ensin kuvat, joihin elinvaihe on merkitty iNaturalistissa (laji, sitten suku ja heimo; EU = Euroopasta), sitten kuvat ilman merkintää. Valitsemasi kuva lukittuu. Vain CC-lisensoituja tutkimustason kuvia.</p>
      ${ruudut ? `<ul class="ruudukko">${ruudut}</ul>` : ''}
      ${tilaRivi}
      <div class="napit">
        ${lisaa && !lataa ? '<button data-toiminto="lisaa-kuvia">Näytä lisää</button>' : ''}
        ${valinta?.lukittu ? '<button data-toiminto="palauta-auto">Palauta automaattinen valinta</button>' : ''}
      </div>
    </div>`;
}

/** Läpikäyntitila: yksi elinvaihe kerrallaan, hyväksy tai vaihda. */
export function lapikayntiNakyma(laji, vaihe, { valinta, taksonit, tila, i, n }) {
  const v = laji.kuvat.vaiheet.find((x) => x.vaihe === vaihe);
  return `${korttiOtsake(laji, `Kuvien läpikäynti ${i + 1}/${n}`, 'lopeta-lapikaynti')}
    <div class="kortti-sisalto">
      <div class="kuvanauha yksi">${kuvaKortti(laji, v, { valinta, taksonit, tila, jaljiteltava: laji.kuvat.jaljiteltava === vaihe, vaihdaNappi: false })}</div>
      <div class="napit">
        <button class="ensisijainen" data-toiminto="lk-hyvaksy" ${valinta?.kuva ? '' : 'disabled'}>Hyväksy</button>
        <button data-toiminto="lk-vaihda">Vaihda kuva</button>
        <button data-toiminto="lk-ohita">Ohita</button>
      </div>
      <p class="huom">Hyväksytty kuva lukittuu. Ohitettu vaihe jää automaattiselle valinnalle.</p>
    </div>`;
}

/** Kohteet-näkymän kuvaosio: tila, lataus laitteelle ja läpikäynti. */
export function kuvatAsetukset({ maara, tavua, valittuja, lukittuja, vaiheita, lataus, virhe, verkossa }) {
  const mt = (tavua / 1e6).toLocaleString('fi-FI', { maximumFractionDigits: 1 });
  const edistyminen = lataus
    ? `<p><progress max="${lataus.n}" value="${lataus.i}"></progress> ${lataus.i}/${lataus.n} ${esc(lataus.teksti ?? '')} <button class="pieni-nappi" data-toiminto="keskeyta-lataus">Keskeytä</button></p>`
    : '';
  return `<section class="osio"><h2>Kuvat</h2>
    <p class="huom">Kuvat ovat iNaturalistin tutkimustason havainnoista, ja vain CC-lisensoituja kuvia käytetään. Kuvaaja, lisenssi ja linkki havaintoon näkyvät jokaisen kuvan alla. Lataa kuvat laitteelle ennen reissua, niin ne näkyvät ilman verkkoa.</p>
    <p>Laitteella ${maara} kuvaa${tavua ? ` (${mt} Mt)` : ''}. Valittu ${valittuja}/${vaiheita} elinvaiheelle, joista ${lukittuja} itse.</p>
    ${edistyminen}
    ${virhe ? `<p class="virhe">${esc(virhe)}</p>` : ''}
    <div class="napit">
      ${lataus ? '' : `<button data-toiminto="lataa-kuvat" ${verkossa ? '' : 'disabled'}>Lataa kuvat laitteelle</button>`}
      <button data-toiminto="lapikaynti" ${lataus ? 'disabled' : ''}>Käy kuvat läpi</button>
    </div>
    ${verkossa ? '' : '<p class="huom">Ei verkkoyhteyttä: kuvien lataus ja vaihto eivät ole käytettävissä.</p>'}
  </section>`;
}

// ---------------------------------------------------------------------------
// Kohteet

export const ALUEET = ['E-Suomi', 'Lappi', 'Finnmark'];

/** Kohdelomakkeen sijaintirivi. */
export function sijaintiTeksti(uusi) {
  if (uusi.lat == null) return 'Napauta kohteen paikka kartalta. Raahaa siirtääksesi, nipistä tai käytä painikkeita zoomataksesi.';
  return `${esc(uusi.tarkenne || 'Valittu paikka')} (${luku(uusi.lat, 4)}, ${luku(uusi.lon, 4)}). Napauta karttaa siirtääksesi.`;
}
const VESITYYPPI_OHJE = {
  pieni_jarvi: 'keskisyvyys alle 5 m tai pinta-ala alle 2 km²',
  iso_jarvi: 'keskisyvyys vähintään 5 m ja pinta-ala vähintään 2 km²',
  koski: 'vesi tulee yläpuolisesta järvestä',
  pieni_joki: 'ei järveä yläpuolella; malli testattu yhdellä joella (varmuus heikko)',
};

export function kohteetNakyma({ kohteet, valittu, haku, tulokset, uusi, virhe, testi }) {
  const lista = kohteet.length
    ? `<ul class="kohteet">${kohteet
        .map((k) => `<li class="${k.id === valittu ? 'valittu' : ''}">
          <button class="kohde-valinta" data-kohde="${esc(k.id)}"><strong>${esc(k.nimi)}</strong><span>${esc(VESITYYPIT[k.vesityyppi].nimi)}${k.vesityyppi === 'koski' ? ` (${k.ylajarvi === 'iso_jarvi' ? 'iso' : 'pieni'} järvi yllä)` : ''} · ${esc(k.alue)}</span></button>
          <button class="poista" data-poista="${esc(k.id)}" aria-label="Poista ${esc(k.nimi)}">Poista</button>
        </li>`)
        .join('')}</ul>`
    : '<p class="tyhja iso">Ei tallennettuja kohteita. Lisää ensimmäinen kohde hakemalla nimellä.</p>';
  let lisays;
  if (uusi) {
    lisays = `<form class="kohdelomake" data-lomake="kohde">
      <h2>Uusi kohde</h2>
      <div id="kartta" class="kartta"></div>
      <p class="huom" id="kt-sijainti">${sijaintiTeksti(uusi)}</p>
      <label>Nimi <input name="nimi" required maxlength="60" value="${esc(uusi.nimi)}"></label>
      <fieldset><legend>Vesityyppi</legend>
        ${Object.entries(VESITYYPIT).map(([id, v]) => `<label class="valinta"><input type="radio" name="vesityyppi" value="${id}" ${uusi.vesityyppi === id ? 'checked' : ''} required> <span><strong>${esc(v.nimi)}</strong><br><span class="pieni">${esc(VESITYYPPI_OHJE[id])}</span></span></label>`).join('')}
      </fieldset>
      <fieldset class="ylajarvi" ${uusi.vesityyppi === 'koski' ? '' : 'hidden'}><legend>Yläpuolisen järven koko</legend>
        <label class="valinta"><input type="radio" name="ylajarvi" value="pieni_jarvi" ${uusi.ylajarvi === 'pieni_jarvi' ? 'checked' : ''}> Pieni järvi</label>
        <label class="valinta"><input type="radio" name="ylajarvi" value="iso_jarvi" ${uusi.ylajarvi === 'iso_jarvi' ? 'checked' : ''}> Iso järvi</label>
      </fieldset>
      <label>Alue <select name="alue">${ALUEET.map((a) => `<option ${a === uusi.alue ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
      <p class="huom">Alue on arvattu paikasta; tarkista se. Alue ratkaisee, mitkä lajit ja ajoitukset ovat mukana.</p>
      <div class="napit"><button type="submit" class="ensisijainen">Tallenna kohde</button> <button type="button" data-toiminto="peru-lisays">Peru</button></div>
    </form>`;
  } else {
    lisays = `<form class="haku" data-lomake="haku" role="search">
      <label>Lisää kohde <input name="q" type="search" placeholder="Paikan nimi tai koordinaatit (61.5, 23.8)" value="${esc(haku ?? '')}" autocomplete="off"></label>
      <button type="submit" class="ensisijainen">Hae</button>
    </form>
    <p><button type="button" class="toissijainen" data-toiminto="kartalta">Valitse kartalta</button></p>
    ${tulokset ? (tulokset.length ? `<ul class="tulokset">${tulokset.map((p, i) => `<li><button data-tulos="${i}"><strong>${esc(p.nimi)}</strong><span>${esc(p.tarkenne)}</span></button></li>`).join('')}</ul>` : '<p class="tyhja">Ei osumia. Kokeile toista nimeä tai anna koordinaatit.</p>') : ''}`;
  }
  return `<section class="osio"><h2>Kohteet</h2>${lista}</section>
    <section class="osio">${lisays}${virhe ? `<p class="virhe">${esc(virhe)}</p>` : ''}</section>
    ${testi ? `<section class="osio"><h2>Testiaineisto</h2><p class="huom">Näkymiä voi katsoa vaiheen 1 testiaineistolla (sää 1990–2024, ei ennustetta).</p><p class="sirut">${testi.map((k) => `<a class="siru" href="?testi=${esc(k.id)}&amp;paiva=2024-06-15">${esc(k.nimi)}</a>`).join('')}</p></section>` : ''}`;
}

