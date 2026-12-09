// Kohteen tilanne valittuna päivänä: lajien ikkunat ja niiden tila, veden lämpötila, jäidenlähtö ja lämpösumma.
// Puhtaita funktioita (selain ja Node). Näkymät (src/app.js) vain esittävät tämän tuloksen.
import { dateOf, doy, yearOf } from './dates.js';
import {
  VERTAILUKAUSI, ilmastonormaali, taydennetty, kohteenParametrit, vuodenTila, keskimaarainenVuosi,
  lajinIkkunat, viitepaikka, pvTavallinen, maanParametrit,
} from './model.js';

/** Suunnitelma: alkamassa = 1–2 viikon sisällä, päättynyt = viimeisen kahden viikon aikana. */
export const LAHIPAIVAT = { alkamassa: 14, paattynyt: 14 };

/** Viitevuoden muunnelma (data/viite.json): riippuu vain jäämallista. */
export const viiteAvain = (par) => (par.lamposummaJaidenlahdosta ? par.jaa.tyyppi : 'joki');

/** Valmiiksi laskettu viitepaikan keskimääräinen vuosi (scripts/viite.mjs) samassa muodossa kuin keskimaarainenVuosi. */
export function viiteVuosi(viite, alue, par) {
  const a = viite?.alueet?.[alue];
  const m = a?.muunnelmat?.[viiteAvain(par)];
  if (!m) return null;
  return {
    kausi: viite.meta.vertailukausi,
    vuosia: m.vuosia,
    jaidenlahto: m.jaidenlahto,
    terminenKevat: m.terminenKevat,
    lamposummaAlku: m.lamposummaAlku,
    lamposumma: Float64Array.from(m.lamposumma),
    paikka: a.paikka,
  };
}

/**
 * Ikkunan tila päivänä `paiva`.
 * puute | tuleva | alkamassa | kaynnissa | paattynyt | mennyt | kokoKausi | ennenKautta (koko kausi, ei vielä alkanut)
 */
export function ikkunanTila(ik, paiva, lahi = LAHIPAIVAT) {
  if (ik.puuttuu || ik.alku == null) return 'puute';
  if (ik.kokoKausi) return paiva >= ik.alku ? 'kokoKausi' : 'ennenKautta';
  if (paiva < ik.alku) return ik.alku - paiva <= lahi.alkamassa ? 'alkamassa' : 'tuleva';
  if (ik.loppu == null || paiva <= ik.loppu) return 'kaynnissa';
  return paiva - ik.loppu <= lahi.paattynyt ? 'paattynyt' : 'mennyt';
}

/** Ensimmäinen päivä, jona keskimääräisen vuoden lämpösumma saavuttaa arvon h (vuoden päivä, tavallinen vuosi). */
function kaPaiva(ka, h) {
  for (let i = 1; i <= 365; i++) if (ka.lamposumma[i] >= h) return i;
  return null;
}

/**
 * Kohteen tilanne.
 * @param o.kohde {alue, vesityyppi, ylajarvi?}
 * @param o.ilma Map(päivä → °C): havainnot ja ennuste; vähintään vertailukausi 1991–2020 ilmastonormaalia varten
 * @param o.vm data/vesimalli.json, o.lajit data/lajit.json:n lajit, o.viite data/viite.json
 * @param o.paiva tarkastelupäivä (päivänumero)
 * @param o.saa {havaittuAsti?, ennusteAsti?}: päivät, joihin asti sää on havaittua tai ennustettua; sen jälkeen ilmastonormaali
 */
export function laskeTilanne({ kohde, ilma, vm, lajit, viite, paiva, saa = {} }) {
  const par = kohteenParametrit(kohde, vm);
  const ta = taydennetty(ilma, ilmastonormaali(ilma, VERTAILUKAUSI));
  const vuosi = yearOf(paiva);
  const y0 = dateOf(vuosi, 1, 1);
  const nyt = vuodenTila(ta, vuosi, par);
  const oma = keskimaarainenVuosi(ta, par);
  const vp = viitepaikka(kohde.alue);
  const ka = vp ? viiteVuosi(viite, kohde.alue, par) : oma;
  if (!ka) throw new Error(`Viitevuosi puuttuu: ${kohde.alue} ${viiteAvain(par)} (aja scripts/viite.mjs)`);

  // Maahyönteisten lämpösumma 1.3. alkaen myös järvillä (E-Suomessa viitevuoden joki-muunnelma)
  let maa = null;
  if (par.lamposummaJaidenlahdosta) {
    const pm = maanParametrit(par);
    maa = { nyt: vuodenTila(ta, vuosi, pm), ka: vp ? viiteVuosi(viite, kohde.alue, pm) : keskimaarainenVuosi(ta, pm) };
  }

  const rivit = [];
  for (const laji of lajit) {
    const ikkunat = lajinIkkunat(laji, kohde, nyt, ka, par, undefined, maa);
    if (!ikkunat) continue;
    rivit.push({ laji, ikkunat: ikkunat.map((ik) => ({ ...ik, tila: ikkunanTila(ik, paiva) })) });
  }

  // Lämpösumman edistyminen: monesko keskimääräisen vuoden päivä vastaa tämän päivän lämpösummaa.
  // Lasketaan vain kauden aikana (laskennan alusta 30.9. asti), koska syksyllä summa ei enää kasva.
  const i = doy(paiva);
  const h = nyt.lamposumma ? nyt.lamposumma[i] : null;
  let edella = null;
  if (h > 0 && nyt.lamposummaAlku != null && paiva >= nyt.lamposummaAlku && paiva <= dateOf(vuosi, 9, 30)) {
    const kp = kaPaiva(ka, h);
    if (kp != null) edella = kp - pvTavallinen(paiva); // + = kausi edellä keskimääräistä
  }
  const vesi = nyt.vesi[i];
  return {
    kohde,
    paiva,
    vuosi,
    par,
    nyt,
    ka,
    viitepaikka: vp ? ka.paikka : null,
    saa: { ...saa, normaaliAlkaen: saa.ennusteAsti ?? saa.havaittuAsti ?? null },
    vesi: vesi == null ? null : { arvo: vesi, epavarmuus: par.vesi.epavarmuus, varmuus: par.vesi.varmuus },
    jaidenlahto: par.jaa
      ? { paiva: nyt.jaidenlahto, tavallisesti: oma.jaidenlahto.pv == null ? null : y0 + oma.jaidenlahto.pv - 1, epavarmuus: par.jaa.epavarmuus, varmuus: par.jaa.varmuus }
      : null,
    terminenKevat: nyt.terminenKevat,
    lamposumma: { arvo: h, alku: nyt.lamposummaAlku, edella },
    // Järvillä ja koskilla maahyönteisten lämpösumma 1.3. alkaen (havaintolokiin); joilla sama kuin lamposumma
    lamposummaMaa: maa?.nyt.lamposumma ? maa.nyt.lamposumma[i] : null,
    rivit,
  };
}

/** Tila → näkymän osio. */
const OSIO = { kaynnissa: 'kaynnissa', alkamassa: 'alkamassa', paattynyt: 'paattynyt', kokoKausi: 'kokoKausi', puute: 'puute' };

/**
 * "Nyt ja seuraavaksi" -näkymän osiot. Jokainen alkio on yksi ikkuna: {laji, ik}.
 * Kahden ikkunan laji voi olla kahdessa osiossa.
 */
export function jaottele(tilanne) {
  const out = { kaynnissa: [], alkamassa: [], paattynyt: [], kokoKausi: [], puute: [] };
  for (const { laji, ikkunat } of tilanne.rivit) {
    for (const ik of ikkunat) {
      const o = OSIO[ik.tila];
      if (o) out[o].push({ laji, ik });
    }
  }
  out.kaynnissa.sort((a, b) => b.ik.alku - a.ik.alku); // juuri alkaneet ensin
  out.alkamassa.sort((a, b) => a.ik.alku - b.ik.alku);
  out.paattynyt.sort((a, b) => b.ik.loppu - a.ik.loppu);
  return out;
}

/** Aikajanan väli: vähintään 1.4.–31.10., laajennetaan ikkunoiden ja tarkastelupäivän mukaan (7 vrk reunaa). */
export function aikajanaVali(tilanne) {
  const { vuosi, paiva } = tilanne;
  let alku = dateOf(vuosi, 4, 1);
  let loppu = dateOf(vuosi, 10, 31);
  for (const { ikkunat } of tilanne.rivit) {
    for (const ik of ikkunat) {
      if (ik.alku != null) alku = Math.min(alku, ik.alku - 7);
      if (ik.loppu != null) loppu = Math.max(loppu, ik.loppu + 7);
    }
  }
  alku = Math.min(alku, paiva - 7);
  loppu = Math.max(loppu, paiva + 7);
  return { alku: Math.max(alku, dateOf(vuosi, 1, 1)), loppu: Math.min(loppu, dateOf(vuosi, 12, 31)) };
}

/** Luonnon merkit ilman vakiolausetta "täydennetään havaintolokista". Tyhjä, jos lähteistä ei ole merkkejä. */
export function merkitTeksti(laji) {
  const t = laji.kortti?.merkit ?? '';
  if (!t || /^Ei lähteistä/i.test(t)) return '';
  return t
    .replace(/\s*(Muut|Muuten)\b.*?täydennetään havaintolokista\.?/gi, '')
    .replace(/\s*Muuten ei lähteitä[^.]*\.?/gi, '')
    .trim();
}

/** Lajin nimi kahdessa osassa: pääosa ja sulkeissa oleva tarkennus (esim. nipun jäsenet). */
export function nimiOsat(nimi) {
  const i = nimi.indexOf(' (');
  if (i < 0 || !nimi.endsWith(')')) return { paa: nimi, tarkennus: '' };
  return { paa: nimi.slice(0, i), tarkennus: nimi.slice(i + 2, -1) };
}
